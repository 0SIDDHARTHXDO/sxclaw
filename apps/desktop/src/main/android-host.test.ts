import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MIN_HOST_RAM_BYTES,
  RECOMMENDED_FREE_DISK_BYTES,
  deriveHypervisor,
  evaluateAndroidHost,
  parseAccelCheck,
  parseSysteminfoHypervisor,
  parseWindowsHostJson,
  probeAndroidHost,
  resolveAvdRoot
} from './android-host'

const GiB = 1024 ** 3

describe('Windows host parsing', () => {
  it('parses the CIM JSON object (video as array or single string)', () => {
    expect(parseWindowsHostJson('noise\n{"cpu":"Intel Core i7","firmware":false,"slat":"True","vmm":null,"hypervisor":true,"video":["Intel UHD","NVIDIA"]}\n')).toEqual({
      cpuModel: 'Intel Core i7',
      firmwareVirtualization: false,
      slat: true,
      vmm: null,
      hypervisorPresent: true,
      videoAdapters: ['Intel UHD', 'NVIDIA']
    })
    expect(parseWindowsHostJson('{"video":"Intel UHD"}')?.videoAdapters).toEqual(['Intel UHD'])
    expect(parseWindowsHostJson('{"video":[]}')?.videoAdapters).toEqual([])
    expect(parseWindowsHostJson('not json')).toBeNull()
  })

  it('reads the systeminfo Hyper-V requirement lines', () => {
    const detected = parseSysteminfoHypervisor(`
Hyper-V Requirements:      A hypervisor has been detected. Features required for Hyper-V will not be displayed.
`)
    expect(detected.present).toBe(true)
    const requirements = parseSysteminfoHypervisor(`
Hyper-V Requirements:      VM Monitor Mode Extensions: Yes
                           Virtualization Enabled In Firmware: No
                           Second Level Address Translation: Yes
                           Data Execution Prevention Available: Yes
`)
    expect(requirements.present).toBe(false)
    expect(requirements.requirements.join('\n')).toContain('Virtualization Enabled In Firmware: No')
    expect(parseSysteminfoHypervisor('nothing relevant').present).toBeNull()
  })

  it('classifies emulator -accel-check output without guessing', () => {
    expect(parseAccelCheck('WHPX(10.0.19045) is installed and usable.').ok).toBe(true)
    expect(parseAccelCheck('KVM (version 12) is installed and usable.').ok).toBe(true)
    expect(parseAccelCheck('HAXM is not installed').ok).toBe(false)
    expect(parseAccelCheck('Please install Intel HAXM').ok).toBe(false)
    expect(parseAccelCheck('').ok).toBeNull()
    expect(parseAccelCheck('WHPX version 10.0.19045').ok).toBeNull()
    expect(parseAccelCheck('KVM version 12').ok).toBeNull()
    expect(parseAccelCheck('something unexpected').ok).toBeNull()
  })
})

describe('hypervisor evaluation', () => {
  it('names WHPX/AEHD from the emulator message and requires accel-check for verification', () => {
    const whpx = deriveHypervisor({
      platform: 'win32',
      windows: { cpuModel: null, firmwareVirtualization: false, slat: false, vmm: false, hypervisorPresent: true, videoAdapters: [] },
      systeminfo: null,
      kvm: null,
      macHvSupport: null,
      accel: { ok: true, detail: 'WHPX(10.0.19045) is installed and usable.' }
    })
    expect(whpx).toMatchObject({ backend: 'whpx', verified: true, present: true })
    expect(whpx.detail).toContain('not proof the feature is broken')

    const unverified = deriveHypervisor({
      platform: 'win32',
      windows: { cpuModel: null, firmwareVirtualization: false, slat: null, vmm: null, hypervisorPresent: true, videoAdapters: [] },
      systeminfo: null,
      kvm: null,
      macHvSupport: null,
      accel: null
    })
    expect(unverified.backend).toBe('hyperv')
    expect(unverified.verified).toBe(false)
    expect(unverified.detail).toContain('not installed')
  })

  it('uses /dev/kvm access on Linux and kern.hv_support on macOS', () => {
    const linux = deriveHypervisor({
      platform: 'linux',
      windows: null,
      systeminfo: null,
      kvm: { exists: true, accessible: false },
      macHvSupport: null,
      accel: null
    })
    expect(linux.present).toBe(false)
    expect(linux.detail).toContain('exists but is not writable')

    const mac = deriveHypervisor({
      platform: 'darwin',
      windows: null,
      systeminfo: null,
      kvm: null,
      macHvSupport: true,
      accel: { ok: true, detail: 'HVF is installed and usable.' }
    })
    expect(mac).toMatchObject({ backend: 'hvf', verified: true, present: true })
  })
})

describe('evaluateAndroidHost', () => {
  const base = {
    platform: 'win32' as const,
    arch: 'x64',
    cpuModel: 'CPU',
    cpuCount: 8,
    totalBytes: 16 * GiB,
    availableBytes: 8 * GiB,
    diskPath: 'C:\\Android',
    freeBytes: 100 * GiB,
    windows: { cpuModel: 'CPU', firmwareVirtualization: false, slat: false, vmm: false, hypervisorPresent: true, videoAdapters: ['GPU'] },
    systeminfo: null,
    kvm: null,
    macHvSupport: null,
    accel: { ok: true, detail: 'WHPX(10.0.19045) is installed and usable.' },
    now: 1_700_000_000_000
  }

  it('passes a host with a verified accelerator and enough memory/disk', () => {
    const report = evaluateAndroidHost(base)
    expect(report.memory.sufficient).toBe(true)
    expect(report.disk.sufficient).toBe(true)
    expect(report.hypervisor.verified).toBe(true)
    expect(report.issues).toEqual([])
  })

  it('names low RAM, low disk and an unverified accelerator with measured values', () => {
    const report = evaluateAndroidHost({
      ...base,
      totalBytes: 2 * GiB,
      availableBytes: 1 * GiB,
      freeBytes: 3 * GiB,
      accel: { ok: null, detail: 'something unexpected' }
    })
    expect(report.memory.sufficient).toBe(false)
    expect(report.disk.sufficient).toBe(false)
    expect(report.issues.join('\n')).toContain('2.0 GiB total')
    expect(report.issues.join('\n')).toContain('3.0 GiB free')
    expect(report.issues.join('\n')).toContain('did not give a usable verdict')
    expect(report.issues.join('\n')).not.toContain('currently available')
    const lowAvailable = evaluateAndroidHost({ ...base, totalBytes: 16 * GiB, availableBytes: 1 * GiB })
    expect(lowAvailable.issues.join('\n')).toContain('only 1.0 GiB is currently available')
    expect(MIN_HOST_RAM_BYTES).toBe(4 * GiB)
    expect(RECOMMENDED_FREE_DISK_BYTES).toBe(8 * GiB)
  })
})

describe('probeAndroidHost (injected commands)', () => {
  it.each([0, -1073741502])('checks the launcher exit code %i before accepting the sibling diagnostic', async (launcherCode) => {
    const report = await probeAndroidHost({
      platform: 'win32', environment: {}, sdkRoot: null, avdRoot: null, userHome: '/home/qa',
      emulatorPath: '/sdk/emulator/emulator.exe', exists: () => true, freeBytes: () => 100 * GiB,
      run: async (file, args) => {
        if (args.includes('-accel-check')) return { stdout: '', stderr: '', exitCode: -1073741502 }
        if (args.includes('-version')) return { stdout: '', stderr: '', exitCode: launcherCode }
        if (file.endsWith('emulator-check.exe') && args[0] === 'accel') return { stdout: 'accel:\n0\nWHPX is installed and usable.\naccel', stderr: '', exitCode: 0 }
        return { stdout: '', stderr: '', exitCode: 1 }
      }
    })
    expect(report.hypervisor.verified).toBe(launcherCode === 0)
    if (launcherCode === 0) expect(report.hypervisor.backend).toBe('whpx')
    else expect(report.hypervisor.detail).toContain('Repair the Android Emulator package')
  })

  it('accepts usable AEHD when Windows reports no Hyper-V hypervisor', async () => {
    const report = await probeAndroidHost({
      platform: 'win32', environment: { SystemRoot: 'C:\\Windows' },
      userHome: 'C:\\Users\\demo', sdkRoot: null, avdRoot: null,
      emulatorPath: 'C:\\Sdk\\emulator\\emulator.exe',
      run: async (_file, args) => args.includes('-accel-check')
        ? { stdout: 'AEHD (version 2.2) is installed and usable.', stderr: '', exitCode: 0 }
        : { stdout: JSON.stringify({ hypervisor: false, video: ['GPU'] }), stderr: '', exitCode: 0 },
      memory: { totalBytes: 16 * GiB, availableBytes: 8 * GiB },
      cpus: [{ model: 'CPU' }], freeBytes: () => 100 * GiB,
      access: () => false, exists: () => true, now: () => 123
    })
    expect(report.hypervisor).toMatchObject({ backend: 'aehd', verified: true, present: true })
    expect(report.hypervisor.detail).not.toContain('No hypervisor')
    expect(report.issues).toEqual([])
  })

  it.each([-1073741502, 1, null])('keeps failed accelerator probes unverified and reports exit %s', async exitCode => {
    const report = await probeAndroidHost({
      platform: 'win32', environment: { SystemRoot: 'C:\\Windows' },
      userHome: 'C:\\Users\\demo', sdkRoot: null, avdRoot: null,
      emulatorPath: 'C:\\Sdk\\emulator\\emulator.exe',
      run: async (_file, args) => args.includes('-accel-check')
        ? { stdout: 'WHPX is installed and usable.', stderr: '', exitCode }
        : { stdout: JSON.stringify({ hypervisor: false, video: [] }), stderr: '', exitCode: 0 },
      memory: { totalBytes: 16 * GiB, availableBytes: 8 * GiB },
      cpus: [{ model: 'CPU' }], freeBytes: () => 100 * GiB,
      access: () => false, exists: () => true, now: () => 123
    })
    expect(report.hypervisor.verified).toBe(false)
    expect(report.hypervisor.detail).toContain(exitCode === null ? 'timed out or was cancelled' : `exited with code ${exitCode}`)
    if (exitCode === -1073741502) expect(report.hypervisor.detail).toContain('0xC0000142')
    expect(report.issues.join('\n')).toContain('A failed check does not establish whether hardware acceleration is available')
    expect(report.issues.join('\n')).not.toContain('Install/enable Windows')
  })

  it('runs the Windows CIM probe and reads real memory/disk inputs', async () => {
    const commands: string[] = []
    const report = await probeAndroidHost({
      platform: 'win32',
      environment: { SystemRoot: 'C:\\Windows' },
      userHome: 'C:\\Users\\demo',
      sdkRoot: null,
      avdRoot: 'C:\\Users\\demo\\.android\\avd',
      emulatorPath: 'C:\\Sdk\\emulator\\emulator.exe',
      run: async (file, args) => {
        commands.push(`${file} ${args.join(' ')}`)
        if (file.endsWith('powershell.exe')) {
          return {
            stdout: JSON.stringify({ cpu: 'CPU', firmware: false, slat: true, vmm: null, hypervisor: true, video: ['GPU'] }),
            stderr: '',
            exitCode: 0
          }
        }
        return { stdout: 'WHPX(10.0.19045) is installed and usable.\n', stderr: '', exitCode: 0 }
      },
      memory: { totalBytes: 16 * GiB, availableBytes: 8 * GiB },
      cpus: [{ model: 'CPU' }],
      freeBytes: () => 100 * GiB,
      access: () => false,
      exists: (path) => path === 'C:\\Users\\demo',
      now: () => 123
    })
    expect(report.disk.path).toBe('C:\\Users\\demo')
    expect(report.disk.freeBytes).toBe(100 * GiB)
    expect(report.hypervisor).toMatchObject({ backend: 'whpx', verified: true, present: true })
    expect(report.graphics.adapters).toEqual(['GPU'])
    expect(report.checkedAt).toBe(123)
    expect(commands.some((line) => line.includes('powershell.exe') && line.includes('Win32_Processor'))).toBe(true)
    expect(commands.some((line) => line.includes('emulator.exe -accel-check'))).toBe(true)
  })

  it('falls back to systeminfo when the CIM probe fails', async () => {
    let systeminfoCalls = 0
    const report = await probeAndroidHost({
      platform: 'win32',
      environment: { SystemRoot: 'C:\\Windows' },
      userHome: 'C:\\Users\\demo',
      sdkRoot: null,
      avdRoot: null,
      emulatorPath: null,
      run: async (file) => {
        if (file.endsWith('powershell.exe')) return { stdout: '', stderr: 'denied', exitCode: 1 }
        if (file.endsWith('systeminfo.exe')) {
          systeminfoCalls += 1
          return { stdout: 'Hyper-V Requirements:      A hypervisor has been detected. Features required for Hyper-V will not be displayed.', stderr: '', exitCode: 0 }
        }
        return { stdout: '', stderr: '', exitCode: 1 }
      },
      memory: { totalBytes: 16 * GiB, availableBytes: 8 * GiB },
      cpus: [{ model: 'CPU' }],
      freeBytes: () => 100 * GiB,
      access: () => false,
      now: () => 1
    })
    expect(systeminfoCalls).toBe(1)
    expect(report.hypervisor.present).toBe(true)
    expect(report.hypervisor.verified).toBe(false)
  })
})

describe('resolveAvdRoot', () => {
  it('prefers ANDROID_AVD_HOME, then ANDROID_USER_HOME/avd, then ~/.android/avd', () => {
    expect(resolveAvdRoot({ env: { ANDROID_AVD_HOME: 'D:\\avd' }, userHome: 'C:\\Users\\demo' })).toBe('D:\\avd')
    expect(resolveAvdRoot({ env: { ANDROID_USER_HOME: 'D:\\android' }, userHome: 'C:\\Users\\demo' })).toBe(join('D:\\android', 'avd'))
    expect(resolveAvdRoot({ env: {}, userHome: 'C:\\Users\\demo' })).toBe(join('C:\\Users\\demo', '.android', 'avd'))
  })
})
