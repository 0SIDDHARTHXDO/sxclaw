import { AndroidToolError } from './android-process'
import { describe, expect, it } from 'vitest'
import {
  AndroidEmulatorService,
  emulatorArgs,
  isEmulatorSerial,
  parseEmulatorSerial,
  type EmulatorChildHandle
} from './android-emulator'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG = Buffer.concat([PNG_SIGNATURE, Buffer.from('fake-png-body')])

class FakeChild implements EmulatorChildHandle {
  readonly pid = 4242
  exited = false
  #exit: ((code: number | null) => void) | null = null
  #output: ((chunk: string) => void) | null = null
  onExit(listener: (code: number | null) => void): void { this.#exit = listener }
  onOutput(listener: (chunk: string) => void): void { this.#output = listener }
  emitExit(code: number | null): void { this.exited = true; this.#exit?.(code) }
  emitOutput(chunk: string): void { this.#output?.(chunk) }
}

const waitFor = async (predicate: () => boolean, timeoutMs = 1_500): Promise<void> => {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('condition not reached')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

interface Harness {
  service: AndroidEmulatorService
  children: FakeChild[]
  calls: string[][]
  killTree: number[]
  setBoot: (value: string) => void
  setState: (value: string) => void
  setDevices: (value: string) => void
}

const harness = (options: {
  emulatorPath?: string | null
  adbPath?: string | null
  registered?: boolean
  registration?: () => Promise<boolean>
  discoverDevices?: () => Promise<string>
  beforeSpawn?: () => void
  kill?: (pid: number) => Promise<void>
  getState?: () => Promise<string>
  getBoot?: () => Promise<string>
  adbStop?: () => Promise<void>
  onEvent?: (record: import('./android-emulator').ManagedEmulator) => void
  now?: () => number
  boot?: string
  state?: string
  devices?: string
  bootTimeoutMs?: number
  stopTimeoutMs?: number
  phoneShell?: (args: readonly string[]) => string
  screenshot?: (serial: string) => Promise<Buffer>
} = {}): Harness => {
  const children: FakeChild[] = []
  const calls: string[][] = []
  const killTree: number[] = []
  let boot = options.boot ?? '1'
  let state = options.state ?? 'device'
  let devices = options.devices ?? 'List of devices attached\n'
  const service = new AndroidEmulatorService({
    emulatorPath: options.emulatorPath === undefined ? 'emulator.exe' : options.emulatorPath,
    adbPath: options.adbPath === undefined ? 'adb.exe' : options.adbPath,
    environment: { TEST: '1' },
    isAvdRegistered: options.registration ?? (async () => options.registered ?? true),
    run: async (file, args) => {
      calls.push([file, ...args])
      if (args[0] === 'devices') return { stdout: options.discoverDevices === undefined ? devices : await options.discoverDevices(), stderr: '', exitCode: 0 }
      if (args[2] === 'get-state') {
        const value = options.getState === undefined ? state : await options.getState()
        return { stdout: value, stderr: '', exitCode: value.length > 0 ? 0 : 1 }
      }
      if (args[2] === 'shell' && args[3] === 'getprop') return { stdout: options.getBoot === undefined ? boot : await options.getBoot(), stderr: '', exitCode: 0 }
      if ((args[2] === 'shell' || args[2] === 'exec-out') && options.phoneShell) {
        return {stdout:options.phoneShell(args.slice(3)), stderr:'', exitCode:0}
      }
      if (args[2] === 'emu' && args[3] === 'kill') {
        await options.adbStop?.()
        return { stdout: 'OK', stderr: '', exitCode: 0 }
      }
      return { stdout: '', stderr: 'unexpected', exitCode: 2 }
    },
    spawn: ({ emulatorPath, avd, port }) => {
      options.beforeSpawn?.()
      calls.push([emulatorPath, ...emulatorArgs(avd, port)])
      const child = new FakeChild()
      children.push(child)
      return child
    },
    killTree: async (pid) => {
      killTree.push(pid)
      if (options.kill !== undefined) await options.kill(pid)
      else children.find(child => child.pid === pid && !child.exited)?.emitExit(0)
    },
    screenshot: options.screenshot ?? (async () => PNG),
    now: options.now ?? (() => Date.now()),
    onEvent: record => options.onEvent?.(record),
    pollIntervalMs: 5,
    bootTimeoutMs: options.bootTimeoutMs ?? 1_000,
    stopTimeoutMs: options.stopTimeoutMs ?? 200,
    adbTimeoutMs: 1_000
  })
  return {
    service,
    children,
    calls,
    killTree,
    setBoot: (value) => { boot = value },
    setState: (value) => { state = value },
    setDevices: (value) => { devices = value }
  }
}

describe('emulator argv and serials', () => {
  it('uses the official emulator CLI shape and emulator-<port> serials', () => {
    expect(emulatorArgs('Pixel_7', 5554)).toEqual(['-avd', 'Pixel_7', '-port', '5554', '-no-snapshot-save', '-no-boot-anim'])
    expect(parseEmulatorSerial('emulator-5554')).toBe(5554)
    expect(parseEmulatorSerial('R58M12345')).toBeNull()
    expect(isEmulatorSerial('emulator-5682')).toBe(true)
  })
})

describe('AndroidEmulatorService lifecycle', () => {
  it('spawns the real emulator argv and reaches running only after sys.boot_completed=1', async () => {
    const h = harness()
    const started = await h.service.start('Pixel_7')
    expect(started).toMatchObject({ avd: 'Pixel_7', serial: 'emulator-5554', phase: 'starting', pid: 4242 })
    const spawnCall = h.calls.find((line) => line[0] === 'emulator.exe')
    expect(spawnCall).toEqual(['emulator.exe', '-avd', 'Pixel_7', '-port', '5554', '-no-snapshot-save', '-no-boot-anim'])
    await waitFor(() => h.service.list()[0]?.phase === 'running')
    expect(h.service.list()[0]).toMatchObject({ phase: 'running', serial: 'emulator-5554' })
    expect(h.service.list()[0]?.bootedAt).not.toBeNull()

    // Stop: adb emu kill is attempted, then the owned process exit is awaited.
    const stopping = h.service.stop('Pixel_7')
    await Promise.resolve() // let the graceful ADB request start before observing close
    h.children[0]?.emitExit(0)
    await expect(stopping).resolves.toEqual({ stopped: true })
    expect(h.calls.some((line) => line.includes('emu') && line.includes('kill'))).toBe(true)
    expect(h.service.list()).toEqual([])
  })

  it('never reports running while getprop is not 1 and fails honestly on boot timeout', async () => {
    const h = harness({ boot: '0', bootTimeoutMs: 80 })
    await h.service.start('Pixel_7')
    await waitFor(() => h.service.list()[0]?.phase === 'booting')
    await waitFor(() => h.service.list()[0]?.phase === 'failed', 2_000)
    const row = h.service.list()[0]
    expect(row?.error).toContain('did not finish booting')
    expect(row?.phase).toBe('failed')
    expect(h.killTree).toContain(4242)
  })

  it('classifies an unexpected exit while running as crashed, not stopped', async () => {
    const h = harness()
    await h.service.start('Pixel_7')
    await waitFor(() => h.service.list()[0]?.phase === 'running')
    h.children[0]?.emitExit(7)
    await waitFor(() => h.service.list()[0]?.phase === 'crashed')
    expect(h.service.list()[0]).toMatchObject({ phase: 'crashed', exitCode: 7 })
    expect(h.service.list()[0]?.error).toContain('unexpectedly')
  })

  it('classifies an early exit as failed with the boot phrase', async () => {
    const h = harness({ state: '' })
    await h.service.start('Pixel_7')
    h.children[0]?.emitExit(3)
    await waitFor(() => h.service.list()[0]?.phase === 'failed')
    expect(h.service.list()[0]?.error).toContain('before Android finished booting')
  })

  it('refuses a second start for the same AVD and allocates around existing emulator serials', async () => {
    const h = harness({ state: '' })
    await h.service.start('Pixel_7')
    await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
    await h.service.shutdown()

    const used = harness({ devices: 'List of devices attached\nemulator-5554\tdevice\n' })
    await used.service.start('Pixel_7')
    expect(used.calls.find((line) => line[0] === 'emulator.exe')).toEqual(['emulator.exe', '-avd', 'Pixel_7', '-port', '5556', '-no-snapshot-save', '-no-boot-anim'])
    await used.service.shutdown()
  })

  it('reserves the AVD before registration awaits and releases a rejected attempt without killing', async () => {
    const registration = deferred<boolean>()
    let calls = 0
    const h = harness({ registration: () => ++calls === 1 ? registration.promise : Promise.resolve(true) })
    const first = h.service.start('Pixel_7')
    const failure = expect(first).rejects.toThrow('registration failed')
    expect(h.service.isActive('Pixel_7')).toBe(true)
    expect(h.service.isRunning('Pixel_7')).toBe(true)
    expect(h.service.hasActive()).toBe(true)
    expect(h.service.list()).toEqual([])
    await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
    await expect(h.service.stop('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
    await expect(h.service.restart('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
    expect(calls).toBe(1)
    registration.reject(new Error('registration failed'))
    await failure
    expect(h.service.hasActive()).toBe(false)
    expect(h.children).toHaveLength(0)
    expect(h.killTree).toEqual([])
    try {
      await expect(h.service.start('Pixel_7')).resolves.toMatchObject({ port: 5554 })
      expect(h.children).toHaveLength(1)
    } finally {
      await h.service.shutdown()
    }
  })

  it('allocates distinct reserved ports for different AVDs whose discovery completes together', async () => {
    const devices = deferred<string>()
    const bothEntered = deferred<void>()
    let calls = 0
    const h = harness({ discoverDevices: () => {
      if (++calls === 2) bothEntered.resolve()
      return devices.promise
    } })
    const first = h.service.start('Pixel_7')
    const second = h.service.start('Pixel_8')
    try {
      await bothEntered.promise
      expect(h.service.isActive('Pixel_7')).toBe(true)
      expect(h.service.isActive('Pixel_8')).toBe(true)
      devices.resolve('List of devices attached\nemulator-5554\tdevice\n')
      const records = await Promise.all([first, second])
      expect(records.map(record => record.port).sort()).toEqual([5556, 5558])
      expect(h.children).toHaveLength(2)
    } finally {
      devices.resolve('List of devices attached\n')
      await Promise.allSettled([first, second])
      await h.service.shutdown()
    }
  })

  it('releases the reservation when all ports are occupied and allows retry', async () => {
    const h = harness({ devices: 'List of devices attached\n' + Array.from({ length: 65 }, (_, i) => `emulator-${5554 + 2 * i}\tdevice`).join('\n') })
    await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-NO-PORT' })
    expect(h.service.hasActive()).toBe(false)
    expect(h.children).toHaveLength(0)
    expect(h.killTree).toEqual([])
    h.setDevices('List of devices attached\n')
    try {
      await expect(h.service.start('Pixel_7')).resolves.toMatchObject({ port: 5554 })
    } finally {
      await h.service.shutdown()
    }
  })

  it('releases a failed spawn without killing a previous exited PID or leaking its port', async () => {
    let failSpawn = false
    const h = harness({ beforeSpawn: () => { if (failSpawn) throw new Error('spawn failed') } })
    await h.service.start('Pixel_7')
    h.children[0]?.emitExit(3)
    failSpawn = true
    await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-SPAWN' })
    expect(h.service.hasActive()).toBe(false)
    expect(h.killTree).toEqual([])
    failSpawn = false
    try {
      await expect(h.service.start('Pixel_7')).resolves.toMatchObject({ port: 5554 })
      expect(h.children).toHaveLength(2)
    } finally {
      await h.service.shutdown()
    }
  })

  it('does not overwrite a failed record while its child is still owned', async () => {
    const h = harness({ boot: '0', bootTimeoutMs: 30, stopTimeoutMs: 20, kill: async () => { throw new Error('kill refused') } })
    try {
      await h.service.start('Pixel_7')
      await waitFor(() => h.service.list()[0]?.phase === 'failed')
      expect(h.service.isActive('Pixel_7')).toBe(true)
      await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
      expect(h.children).toHaveLength(1)
      h.children[0]?.emitExit(1)
      expect(h.service.isActive('Pixel_7')).toBe(false)
    } finally {
      await h.service.shutdown()
    }
  })

  it.each(['registration', 'discovery'] as const)('shutdown prevents a late spawn after pending %s', async (stage) => {
    const release = deferred<void>()
    const entered = deferred<void>()
    const h = harness({
      registration: async () => {
        if (stage === 'registration') { entered.resolve(); await release.promise }
        return true
      },
      discoverDevices: async () => {
        if (stage === 'discovery') { entered.resolve(); await release.promise }
        return 'List of devices attached\n'
      }
    })
    const starting = h.service.start('Pixel_7')
    const rejected = expect(starting).rejects.toMatchObject({ code: 'E-EMULATOR-SHUTDOWN' })
    await entered.promise
    await h.service.shutdown()
    release.resolve()
    await rejected
    expect(h.children).toHaveLength(0)
    expect(h.killTree).toEqual([])
    expect(h.service.hasActive()).toBe(false)
    await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-SHUTDOWN' })
  })

  it('refuses missing tools and an unregistered AVD', async () => {
    await expect(harness({ emulatorPath: null }).service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-MISSING' })
    await expect(harness({ adbPath: null }).service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-ADB-MISSING' })
    await expect(harness({ registered: false }).service.start('Ghost')).rejects.toMatchObject({ code: 'E-EMULATOR-AVD-UNKNOWN' })
    await expect(harness().service.stop('Ghost')).rejects.toMatchObject({ code: 'E-EMULATOR-UNKNOWN' })
  })

  it('stops by killing the owned tree when adb never reports an exit, without touching other pids', async () => {
    const h = harness({ stopTimeoutMs: 20 })
    await h.service.start('Pixel_7')
    await waitFor(() => h.service.list()[0]?.phase === 'running')
    await expect(h.service.stop('Pixel_7')).resolves.toEqual({ stopped: true })
    expect(h.killTree).toEqual([4242])
    expect(h.service.list()).toEqual([])
  })

  it.each(['refused', 'unconfirmed'] as const)('retains failed ownership when stop termination is %s; restart cannot replace it', async (mode) => {
    const h = harness({ stopTimeoutMs: 5, kill: async () => { if (mode === 'refused') throw new Error('kill refused') } })
    try {
      await h.service.start('Pixel_7')
      await expect(h.service.stop('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-STOP-UNCONFIRMED' })
      expect(h.service.list()[0]).toMatchObject({ phase: 'failed', pid: 4242, stoppedAt: null })
      expect(h.service.list()[0]?.error).toContain('ownership is retained')
      expect(h.service.isActive('Pixel_7')).toBe(true)
      expect(h.service.isRunning('Pixel_7')).toBe(true)
      expect(h.service.hasActive()).toBe(true)
      await expect(h.service.start('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-BUSY' })
      await expect(h.service.restart('Pixel_7')).rejects.toMatchObject({ code: 'E-EMULATOR-STOP-UNCONFIRMED' })
      expect(h.children).toHaveLength(1)
      h.children[0]?.emitExit(0)
      expect(h.service.hasActive()).toBe(false)
      expect(h.service.list()).toEqual([])
    } finally {
      for (const child of h.children) if (!child.exited) child.emitExit(0)
      await h.service.shutdown()
    }
  })

  it('retains failed ownership after refused shutdown, and only observed exit completes cleanup', async () => {
    const h = harness({ stopTimeoutMs: 5, kill: async () => { throw new Error('kill refused') } })
    try {
      await h.service.start('Pixel_7')
      await expect(h.service.shutdown()).rejects.toMatchObject({ code: 'E-EMULATOR-SHUTDOWN-UNCONFIRMED' })
      expect(h.service.list()[0]).toMatchObject({ phase: 'failed', pid: 4242, stoppedAt: null })
      expect(h.service.isRunning('Pixel_7')).toBe(true)
      await expect(h.service.shutdown()).rejects.toMatchObject({ code: 'E-EMULATOR-SHUTDOWN-UNCONFIRMED' })
      expect(h.killTree).toEqual([4242, 4242])
      h.children[0]?.emitExit(0)
      await h.service.shutdown()
      expect(h.service.list()).toEqual([])
      expect(h.service.hasActive()).toBe(false)
      expect(h.killTree).toEqual([4242, 4242])
    } finally {
      for (const child of h.children) if (!child.exited) child.emitExit(0)
      await h.service.shutdown()
    }
  })

  it('boot timeout never claims the process stopped when kill was refused', async () => {
    let now = 0
    const reported = deferred<void>()
    const h = harness({
      now: () => now, bootTimeoutMs: 10, stopTimeoutMs: 5,
      getState: async () => { now = 20; return '' },
      kill: async () => { throw new Error('kill refused') },
      onEvent: record => { if (record.error?.includes('ownership is retained')) reported.resolve() }
    })
    try {
      await h.service.start('Pixel_7')
      await reported.promise
      expect(h.service.list()[0]).toMatchObject({ phase: 'failed', pid: 4242, stoppedAt: null })
      expect(h.service.list()[0]?.error).toContain('exit was not observed')
      expect(h.service.list()[0]?.error).not.toContain('process was stopped')
      expect(h.service.hasActive()).toBe(true)
    } finally {
      for (const child of h.children) if (!child.exited) child.emitExit(0)
      await h.service.shutdown()
    }
  })

  it.each(['get-state', 'getprop'] as const)('ignores late %s success while stop awaits ADB', async (stage) => {
    const entered = deferred<void>()
    const response = deferred<string>()
    const stopEntered = deferred<void>()
    const releaseStop = deferred<void>()
    const phases: string[] = []
    const h = harness({
      stopTimeoutMs: 5,
      getState: async () => { if (stage === 'get-state') { entered.resolve(); return await response.promise }; return 'device' },
      getBoot: async () => { if (stage === 'getprop') { entered.resolve(); return await response.promise }; return '1' },
      adbStop: async () => { stopEntered.resolve(); await releaseStop.promise },
      onEvent: record => phases.push(record.phase)
    })
    let stopping: Promise<{ stopped: boolean }> | undefined
    try {
      await h.service.start('Pixel_7')
      await entered.promise
      stopping = h.service.stop('Pixel_7')
      await stopEntered.promise
      const eventCount = phases.length
      response.resolve(stage === 'get-state' ? 'device' : '1')
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(h.service.list()[0]).toMatchObject({ phase: 'stopping', pid: 4242, bootedAt: null })
      expect(phases.slice(eventCount)).toEqual([])
      h.children[0]?.emitExit(0)
      releaseStop.resolve()
      await expect(stopping).resolves.toEqual({ stopped: true })
      expect(phases).not.toContain('running')
      expect(h.killTree).toEqual([])
    } finally {
      response.resolve('')
      releaseStop.resolve()
      for (const child of h.children) if (!child.exited) child.emitExit(0)
      await stopping
      await h.service.shutdown()
    }
  })

  it.each(['get-state', 'getprop'] as const)('ignores old %s responses after the child exits and a replacement starts', async (stage) => {
    const entered = deferred<void>()
    const response = deferred<string>()
    let first = true
    const phases: string[] = []
    const h = harness({
      state: '', boot: '0',
      getState: async () => {
        if (stage === 'get-state' && first) { first = false; entered.resolve(); return await response.promise }
        return stage === 'getprop' && first ? 'device' : ''
      },
      getBoot: async () => { if (stage === 'getprop' && first) { first = false; entered.resolve(); return await response.promise }; return '0' },
      onEvent: record => phases.push(record.phase)
    })
    try {
      await h.service.start('Pixel_7')
      await entered.promise
      h.children[0]?.emitExit(1)
      await h.service.start('Pixel_7')
      const eventCount = phases.length
      response.resolve(stage === 'get-state' ? 'device' : '1')
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(h.children).toHaveLength(2)
      expect(h.service.list()[0]).toMatchObject({ phase: 'starting', bootedAt: null })
      expect(phases.slice(eventCount)).toEqual([])
      expect(phases).not.toContain('running')
      expect(h.killTree).toEqual([])
    } finally {
      response.resolve('')
      for (const child of h.children) if (!child.exited) child.emitExit(0)
      await h.service.shutdown()
    }
  })

  it('restart replaces the process and the same AVD boots again', async () => {
    const h = harness()
    await h.service.start('Pixel_7')
    await waitFor(() => h.service.list()[0]?.phase === 'running')
    const restarting = h.service.restart('Pixel_7')
    // The first process receives the stop path and must exit for restart to proceed.
    await new Promise((resolve) => setTimeout(resolve, 10))
    h.children[0]?.emitExit(0)
    const record = await restarting
    expect(h.children).toHaveLength(2)
    expect(record.phase).toBe('starting')
    await waitFor(() => h.service.list()[0]?.phase === 'running')
  })

  it('shutdown kills every owned process and clears the running list', async () => {
    const h = harness({ state: '' })
    await h.service.start('Pixel_7')
    await h.service.start('Pixel_8')
    await h.service.shutdown()
    expect(h.killTree.sort()).toEqual([4242, 4242])
    expect(h.service.list()).toEqual([])
  })
})

describe('Play Store on an embedded phone', () => {
  const input = {action:'phone', command:'store', serial:'emulator-5554', avd:'Pixel_7'} as const
  it('launches once and waits for actual focus while the launcher changes', async () => {
    let probes = 0
    let launched = false
    const h = harness({phoneShell: args => {
      if (args[0] === 'cmd') return 'com.android.vending/.Launcher'
      if (args[0] === 'am') launched = true
      if (!launched && args[0] === 'dumpsys') return 'mCurrentFocus=Window{abc u0 com.android.launcher/.Home}'
      if (args[0] === 'dumpsys' && ++probes === 1) return 'mCurrentFocus=null\nmFocusedApp=ActivityRecord{abcd u0 com.android.vending/.Starting}'
      if (args[0] === 'dumpsys') return 'mCurrentFocus=Window{abc u0 com.android.vending/.Main}'
      return ''
    }})
    await h.service.start(input.avd, true)
    try {
      await waitFor(() => h.service.list()[0]?.phase === 'running')
      const result = await h.service.interact(input, () => {})
      expect(result.bytes).toBe(PNG.length)
      expect(probes).toBe(2)
      const launches = h.calls.filter(args=>args.includes('am'))
      expect(launches).toHaveLength(1)
      expect(launches[0]).toContain('com.android.vending')
      expect(launches[0]).not.toContain('-W')
    } finally { await h.service.shutdown() }
  })
  it('retries only a stopped capture, never the input', async () => {
    let shots = 0
    const h = harness({
      phoneShell: args => args[0] === 'dumpsys' ? 'mCurrentFocus=Window{abc u0 com.android.launcher/.Home}' : '',
      screenshot: async () => {
        if (++shots === 1) throw new AndroidToolError('E-EMULATOR-CAPTURE-TIMEOUT', 'stopped')
        return PNG
      }
    })
    await h.service.start(input.avd, true)
    try {
      await waitFor(() => h.service.list()[0]?.phase === 'running')
      await h.service.interact({...input, command:'home'}, () => {})
      expect(shots).toBe(2)
      expect(h.calls.filter(row => row.includes('keyevent'))).toHaveLength(1)
    } finally { await h.service.shutdown() }
  })
  it('reports a blocking system error without a second launch', async () => {
    let launched = false
    const h = harness({phoneShell: args => {
      if (args[0] === 'cmd') return 'com.android.vending/.Launcher'
      if (args[0] === 'am') launched = true
      if (args[0] === 'dumpsys') return launched ? 'mCurrentFocus=Window{abc u0 Application Not Responding: com.android.systemui}' : 'mCurrentFocus=Window{abc u0 com.android.launcher/.Home}'
      return ''
    }})
    await h.service.start(input.avd, true)
    try {
      await waitFor(() => h.service.list()[0]?.phase === 'running')
      await expect(h.service.interact(input, () => {})).rejects.toThrow(/system error dialog/)
      expect(h.calls.filter(row => row.includes('am'))).toHaveLength(1)
    } finally { await h.service.shutdown() }
  })
  it('does not launch anything when the image has no Play Store', async () => {
    const h = harness({phoneShell: args => args[0] === 'dumpsys' ? 'mCurrentFocus=Window{abc u0 com.android.launcher/.Home}' : 'No activity found'})
    await h.service.start(input.avd, true)
    try {
      await waitFor(() => h.service.list()[0]?.phase === 'running')
      await expect(h.service.interact(input, () => {})).rejects.toMatchObject({code:'E-ANDROID-PLAY'})
      expect(h.calls.some(row => row.includes('am'))).toBe(false)
    } finally { await h.service.shutdown() }
  })
})

describe('screenshots', () => {
  it('returns base64 only for a real PNG payload', async () => {
    const h = harness()
    const shot = await h.service.screenshot('emulator-5554')
    expect(shot.bytes).toBe(PNG.length)
    expect(Buffer.from(shot.base64, 'base64').subarray(0, 8)).toEqual(PNG.subarray(0, 8))
  })

  it('rejects non-PNG output and invalid serials', async () => {
    const bad = harness({ screenshot: async () => Buffer.from('not a png') })
    await expect(bad.service.screenshot('emulator-5554')).rejects.toMatchObject({ code: 'E-EMULATOR-SCREENSHOT' })
    await expect(harness().service.screenshot('../x')).rejects.toMatchObject({ code: 'E-EMULATOR-SERIAL' })
  })
})

it('waits for the launcher to replace a previous tooling preview without repeating the launch', async () => {
  let focusChecks=0
  const h=harness({phoneShell:args=>{
    if(args[0]==='dumpsys' && args[1]==='package')return 'Package [com.example.orders] flags=[ DEBUGGABLE ]'
    if(args[0]==='cmd')return 'com.example.orders/.MainActivity'
    if(args[0]==='am')return 'Status: ok'
    if(args[0]==='dumpsys' && args[1]==='window'){
      const activity=++focusChecks===1?'androidx.compose.ui.tooling.PreviewActivity':'.MainActivity'
      return 'mCurrentFocus=Window{a u0 com.example.orders/'+activity+'}'
    }
    return ''
  }})
  try{
    await h.service.interact({action:'launch',serial:'emulator-5554',packageName:'com.example.orders'},()=>{})
    const launches=h.calls.filter(a=>a.includes('am'))
    expect(launches).toHaveLength(1)
    expect(launches[0]).toContain('--activity-reorder-to-front')
    expect(focusChecks).toBe(2)
  }finally{await h.service.shutdown()}
})

describe('layout inspector ownership', () => {
  const input = { action:'inspect', serial:'emulator-5554', packageName:'com.example.orders' } as const
  const fixture = (second = 'com.example.orders', debug = true) => {
    let reads = 0
    return harness({
      screenshot:async () => {
        const png = Buffer.concat([PNG_SIGNATURE,Buffer.alloc(16)])
        png.writeUInt32BE(1080,16); png.writeUInt32BE(2400,20)
        return png
      },
      phoneShell:args => {
        if (args[1] === 'package') return 'Package [com.example.orders] flags=[ '+(debug?'DEBUGGABLE':'')+' ]'
        if (args[1] === 'window') return 'cur=1080x2400\nmCurrentFocus=Window{a u0 '+(++reads===1?input.packageName:second)+'/.Orders}'
        if (args[0] === 'wm') return 'Physical density: 420'
        if (args[0] === 'uiautomator') return '<hierarchy rotation="0"><node class="View" package="com.example.orders" bounds="[2,3][5,9]"/></hierarchy>'
        return ''
      }
    })
  }
  it('reads a bounded same-window snapshot without writing a shared device file', async () => {
    const h = fixture()
    const result = await h.service.interact(input, () => {})
    expect(result).toMatchObject({layout:{width:1080,height:2400,density:420}})
    expect(h.calls.some(args=>args.slice(3).join(' ')==='exec-out uiautomator dump /dev/tty')).toBe(true)
    expect(h.calls.some(args=>args.includes('input'))).toBe(false)
  })
  it('rejects a different foreground window and a non-debuggable app', async () => {
    await expect(fixture('other.app').service.interact(input,()=>{})).rejects.toMatchObject({code:'E-ANDROID-FOCUS'})
    const locked=fixture(undefined,false)
    await expect(locked.service.interact(input,()=>{})).rejects.toMatchObject({code:'E-ANDROID-DEBUGGABLE'})
    expect(locked.calls.some(args=>args.includes('uiautomator'))).toBe(false)
  })
})
