import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { DapClient, type DapTransport } from '@openassist/computer-use'
import { sanitiseEnv } from './process-utils'

export type NativeBinaryArchitecture = 'x64' | 'x86' | 'arm64' | 'unknown'
export interface NativeAdapterProbe {
  readonly adapterId: 'lldb-dap' | 'gdb'
  readonly path: string
  readonly identityValid: boolean
  readonly version: string | null
  readonly architecture: NativeBinaryArchitecture
  readonly transport: 'stdio'
  readonly transportVerified: boolean
  readonly supportsConfigurationDone: boolean
  readonly code: string | null
  readonly note: string
}

const IDENTITY_TIMEOUT_MS = 4_000
const INITIALIZE_TIMEOUT_MS = 5_000
const CLEANUP_TIMEOUT_MS = 1_000
const MAX_IDENTITY_BYTES = 32 * 1024
const MAX_DAP_BYTES = 1024 * 1024
const MAX_CHILDREN = 4
const MAX_PROBES = 2
const MAX_CACHE = 32
const PROBE_TTL_MS = 60_000
const cache = new Map<string, { readonly at: number; readonly result: NativeAdapterProbe }>()
const inFlight = new Map<string, Promise<NativeAdapterProbe>>()
// An unconfirmed exit keeps its slot. Repeated refreshes cannot accumulate
// unbounded children even if the operating system refuses a termination.
const children = new Set<ChildProcess>()

interface BinaryHeader { readonly architecture: NativeBinaryArchitecture; readonly format: 'pe' | 'elf' | 'macho'; readonly executable: boolean }
const architectureOf = (machine: number): NativeBinaryArchitecture => ({
  0x8664: 'x64', 0x14c: 'x86', 0xaa64: 'arm64',
  62: 'x64', 3: 'x86', 183: 'arm64',
  0x01000007: 'x64', 7: 'x86', 0x0100000c: 'arm64'
} as Record<number, NativeBinaryArchitecture>)[machine] ?? 'unknown'
const compatibleArchitecture = (arch: NativeBinaryArchitecture): boolean =>
  arch === (process.arch === 'ia32' ? 'x86' : process.arch) || (process.arch === 'x64' && arch === 'x86' && process.platform !== 'darwin')

/** Header reads only: never reads the whole executable or runs a helper tool. */
function binaryHeader(path: string): BinaryHeader | null {
  let fd: number | null = null
  try {
    if (!statSync(path).isFile()) return null
    fd = openSync(path, 'r')
    const header = Buffer.alloc(64)
    if (readSync(fd, header, 0, header.length, 0) !== header.length) return null
    if (header.readUInt16LE(0) === 0x5a4d) {
      const offset = header.readUInt32LE(0x3c)
      const pe = Buffer.alloc(26)
      if (offset < 64 || offset > 16 * 1024 * 1024 || readSync(fd, pe, 0, pe.length, offset) !== pe.length || pe.readUInt32LE(0) !== 0x4550) return null
      const architecture = architectureOf(pe.readUInt16LE(4))
      const flags = pe.readUInt16LE(22)
      const magic = pe.readUInt16LE(24)
      return { architecture, format: 'pe', executable: (flags & 0x0002) !== 0 && (flags & 0x2000) === 0 && pe.readUInt16LE(20) >= 2 && magic === (architecture === 'x86' ? 0x10b : 0x20b) }
    }
    if (header.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) {
      if (![1, 2].includes(header[4]!) || ![1, 2].includes(header[5]!) || header[6] !== 1) return null
      const uint16 = (offset: number): number => header[5] === 1 ? header.readUInt16LE(offset) : header.readUInt16BE(offset)
      const architecture = architectureOf(uint16(18))
      const type = uint16(16)
      const entry = header[4] === 1
        ? BigInt(header[5] === 1 ? header.readUInt32LE(24) : header.readUInt32BE(24))
        : header[5] === 1 ? header.readBigUInt64LE(24) : header.readBigUInt64BE(24)
      return { architecture, format: 'elf', executable: [2, 3].includes(type) && entry !== 0n && header[4] === (architecture === 'x86' ? 1 : 2) }
    }
    const macho = (data: Buffer): BinaryHeader | null => {
      const magic = data.readUInt32BE(0)
      if (![0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(magic)) return null
      const little = magic === 0xcefaedfe || magic === 0xcffaedfe
      return { architecture: architectureOf(little ? data.readUInt32LE(4) : data.readUInt32BE(4)), format: 'macho', executable: (little ? data.readUInt32LE(12) : data.readUInt32BE(12)) === 2 }
    }
    const thin = macho(header)
    if (thin !== null) return thin
    const magic = header.readUInt32BE(0)
    if (![0xcafebabe, 0xcafebabf, 0xbebafeca, 0xbfbafeca].includes(magic)) return null
    const little = magic === 0xbebafeca || magic === 0xbfbafeca
    const wide = magic === 0xcafebabf || magic === 0xbfbafeca
    const count = little ? header.readUInt32LE(4) : header.readUInt32BE(4)
    if (count === 0 || count > 32) return null
    const entry = Buffer.alloc(wide ? 32 : 20)
    for (let index = 0; index < count; index += 1) {
      if (readSync(fd, entry, 0, entry.length, 8 + index * entry.length) !== entry.length) return null
      const arch = architectureOf(little ? entry.readUInt32LE(0) : entry.readUInt32BE(0))
      if (!compatibleArchitecture(arch)) continue
      const offset = wide ? Number(little ? entry.readBigUInt64LE(8) : entry.readBigUInt64BE(8)) : little ? entry.readUInt32LE(8) : entry.readUInt32BE(8)
      if (!Number.isSafeInteger(offset) || offset < 8 + count * entry.length || readSync(fd, header, 0, header.length, offset) !== header.length) return null
      const selected = macho(header)
      return selected?.architecture === arch ? selected : null
    }
    return null
  } catch {
    return null
  } finally {
    if (fd !== null) { try { closeSync(fd) } catch { /* descriptor already closed */ } }
  }
}

/** Kept independent of selections so selection validation can call the probe. */
export function binaryArchitecture(path: string): NativeBinaryArchitecture {
  return binaryHeader(path)?.architecture ?? 'unknown'
}

/** Reject scripts, directories, DLLs, foreign formats/architectures and non-executable files. */
export function nativeExecutableArchitecture(path: string): NativeBinaryArchitecture | null {
  const header = binaryHeader(path)
  if (header === null || !header.executable || !compatibleArchitecture(header.architecture)) return null
  const expected = process.platform === 'win32' ? 'pe' : process.platform === 'darwin' ? 'macho' : 'elf'
  if (header.format !== expected) return null
  try {
    if (process.platform === 'win32') { if (!/\.exe$/iu.test(path)) return null }
    else accessSync(path, constants.X_OK)
    return header.architecture
  } catch { return null }
}

// Probes need runtime/library discovery, not user application credentials. In
// particular, do not pass arbitrary *_TOKEN, passwords, proxies or loader hooks.
const SAFE_ENV_KEYS = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'TEMP', 'TMP', 'TMPDIR',
  'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'TZ', 'PYTHONHOME', 'PYTHONPATH',
  'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'DYLD_FALLBACK_LIBRARY_PATH', 'TERM', 'COLORTERM'
])
function probeEnvironment(input: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const env: Record<string, string> = {}
  let bytes = 0
  for (const [key, value] of Object.entries(sanitiseEnv(input)).sort(([a], [b]) => a.localeCompare(b))) {
    if (!SAFE_ENV_KEYS.has(key.toUpperCase())) continue
    if (value.includes('\0')) throw new Error('Invalid probe environment.')
    bytes += Buffer.byteLength(key) + Buffer.byteLength(value)
    if (bytes > 128 * 1024) throw new Error('Probe environment is too large.')
    env[process.platform === 'win32' ? key.toUpperCase() : key] = value
  }
  return env
}

interface OwnedChild {
  readonly child: ChildProcess
  readonly closed: () => boolean
  readonly dispose: () => Promise<boolean>
}
function waitClosed(child: ChildProcess, closed: () => boolean, timeoutMs: number): Promise<boolean> {
  if (closed()) return Promise.resolve(true)
  return new Promise((resolveWait) => {
    const finish = (value: boolean): void => { clearTimeout(timer); child.off('close', onClose); resolveWait(value) }
    const onClose = (): void => finish(true)
    const timer = setTimeout(() => finish(false), timeoutMs)
    child.once('close', onClose)
  })
}
function trackChild(child: ChildProcess): () => boolean {
  let closed = false
  children.add(child)
  child.once('close', () => { closed = true; children.delete(child) })
  child.on('error', () => undefined)
  child.stdin?.on('error', () => undefined)
  child.stdout?.on('error', () => undefined)
  child.stderr?.on('error', () => undefined)
  return () => closed
}
async function killTree(child: ChildProcess): Promise<void> {
  // Once the owned parent exited its numeric PID can be recycled. Never use it
  // to speculate about descendants that inherited its pipes; that limitation is
  // reported as unconfirmed cleanup, not a kill against an unowned process.
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    // Absolute OS utility, no shell/PATH lookup; its own lifetime is bounded too.
    let killer: ChildProcess | undefined
    try {
      killer = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], {
        env: probeEnvironment(process.env), shell: false, stdio: 'ignore', windowsHide: true
      })
      const closed = trackChild(killer)
      if (!await waitClosed(killer, closed, CLEANUP_TIMEOUT_MS)) {
        if (killer.exitCode === null && killer.signalCode === null) killer.kill('SIGKILL')
        if (!await waitClosed(killer, closed, CLEANUP_TIMEOUT_MS)) killer.unref()
      }
    } catch { if (killer?.exitCode === null && killer.signalCode === null) { try { killer.kill('SIGKILL') } catch { /* already gone */ } } }
  } else {
    // Every probe owns a detached POSIX process group, including helper children.
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* direct kill below also covers a vanished group */ }
  }
  if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL') } catch { /* already gone */ } }
}
function spawnProbe(path: string, args: readonly string[], env: Record<string, string>): OwnedChild | null {
  if (children.size >= MAX_CHILDREN) return null
  const child = spawn(path, [...args], { env, shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' })
  const closed = trackChild(child)
  let disposal: Promise<boolean> | undefined
  return { child, closed, dispose: () => disposal ??= (async () => {
    try { child.stdin?.end() } catch { /* pipe already closed */ }
    if (!await waitClosed(child, closed, 100)) await killTree(child)
    const confirmed = await waitClosed(child, closed, CLEANUP_TIMEOUT_MS)
    // Never leave stream handles, readers or writers keeping a probe alive.
    child.stdin?.destroy(); child.stdout?.destroy(); child.stderr?.destroy()
    if (!confirmed) child.unref()
    return confirmed
  })() }
}

export interface BoundedToolProbe { readonly timedOut?: boolean; readonly code: number | null; readonly text: string; readonly cleanupVerified: boolean }
/** Shared with selected clangd/tool validation; bounded output, deadline and tree cleanup. */
export async function runBoundedToolProbe(path: string, args: readonly string[], environment: Readonly<Record<string, string>>, timeoutMs = IDENTITY_TIMEOUT_MS): Promise<BoundedToolProbe> {
  let owned: OwnedChild | null = null
  try {
    owned = spawnProbe(path, args, probeEnvironment(environment))
    if (owned === null) return { code: null, text: '', cleanupVerified: true }
    const child = owned.child
    let timedOut = false
    const response = await new Promise<{ code: number | null; text: string }>((resolveProbe) => {
      let text = ''; let bytes = 0; let settled = false
      const finish = (code: number | null): void => {
        if (settled) return
        settled = true; clearTimeout(timer)
        child.stdout?.off('data', append); child.stderr?.off('data', append)
        child.stdout?.resume(); child.stderr?.resume()
        child.off('close', onClose); child.off('error', onError)
        resolveProbe({ code, text })
      }
      const append = (chunk: Buffer): void => {
        bytes += chunk.length
        if (bytes > MAX_IDENTITY_BYTES) { finish(null); return }
        text += chunk.toString('utf8')
      }
      const onClose = (code: number | null): void => finish(code)
      const onError = (): void => finish(null)
      const timer = setTimeout(() => { timedOut = true; finish(null) }, Math.min(Math.max(timeoutMs, 1), 10_000))
      child.stdout?.on('data', append); child.stderr?.on('data', append)
      child.once('close', onClose); child.once('error', onError)
      child.stdin?.end()
    })
    const cleanupVerified = await owned.dispose()
    return { code: cleanupVerified ? response.code : null, text: response.text, cleanupVerified, ...(timedOut ? { timedOut } : {}) }
  } catch {
    return { code: null, text: '', cleanupVerified: owned === null || await owned.dispose().catch(() => false) }
  }
}

function initializeTransport(owned: OwnedChild): DapTransport {
  const { child } = owned
  if (child.stdout === null || child.stdin === null) throw new Error('The adapter did not provide stdio.')
  const dataHandlers: Array<(chunk: string | Buffer) => void> = []
  const closeHandlers: Array<() => void> = []
  let bytes = 0; let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    for (const handler of closeHandlers.splice(0)) handler()
    dataHandlers.length = 0
  }
  const onData = (chunk: Buffer): void => {
    if (closed) return
    bytes += chunk.length
    if (bytes > MAX_DAP_BYTES) { close(); return }
    for (const handler of [...dataHandlers]) handler(chunk)
  }
  child.stdout.on('data', onData)
  child.stderr?.resume() // Drain and discard; adapter diagnostics may contain secrets.
  // exit can precede the final stdout data. close follows stdout drain; DapClient
  // owns byte framing and UTF-8 validation, including split multibyte sequences.
  child.once('close', close); child.once('error', close); child.stdin.on('error', close)
  return {
    send: (payload) => {
      if (closed || child.stdin?.destroyed || child.stdin?.writableEnded) throw new Error('The adapter stdio transport is closed.')
      child.stdin?.write(payload)
    },
    onData: (handler) => { if (!closed) dataHandlers.push(handler) },
    onClose: (handler) => { if (closed || owned.closed()) handler(); else closeHandlers.push(handler) },
    dispose: async () => {
      close()
      try {
        if (!await owned.dispose()) throw new Error('Adapter probe cleanup could not be confirmed.')
      } finally {
        child.stdout?.off('data', onData)
        child.off('close', close); child.off('error', close); child.stdin?.off('error', close)
      }
    }
  }
}

async function runAdapterProbe(base: NativeAdapterProbe, env: Record<string, string>): Promise<NativeAdapterProbe> {
  // LLDB can cold-load large symbol and runtime libraries after a native build.
  const deadline = base.adapterId === 'lldb-dap' && process.platform === 'win32' ? 10_000 : IDENTITY_TIMEOUT_MS
  const versionResponse = await runBoundedToolProbe(base.path, ['--version'], env, deadline)
  let timedOut = versionResponse.timedOut
  const gdbBanner = /^\s*GNU gdb\b[^\r\n]*/imu.exec(versionResponse.text)?.[0]
  // Recent LLVM builds put the version on a second line and include the
  // liblldb version after it. Only accept the LLVM line under an LLDB heading.
  const lldbBanner = /^[ \t]*lldb-dap:[ \t]*LLVM\b[^\r\n]*\r?\n[ \t]*LLVM version[ \t]+\d+\.\d+(?:\.\d+)?/imu.exec(versionResponse.text)?.[0]
    ?? /^\s*lldb(?:-dap| DAP)?\b[^\r\n]*/imu.exec(versionResponse.text)?.[0]
  const banner = base.adapterId === 'gdb' ? gdbBanner : lldbBanner
  const version = versionResponse.code === 0 && banner !== undefined ? /\b\d+\.\d+(?:\.\d+)?\b/u.exec(banner)?.[0] ?? null : null
  let identityValid = versionResponse.code === 0 && banner !== undefined && version !== null
  let note = ''
  if (!versionResponse.cleanupVerified) return { ...base, code: 'E-NATIVE-PROBE-CLEANUP', note: 'Adapter identity probe cleanup could not be confirmed. No transport or runtime readiness was established.' }
  if (!identityValid && base.adapterId === 'lldb-dap') {
    const help = await runBoundedToolProbe(base.path, ['--help'], env, deadline)
    timedOut ||= help.timedOut
    if (!help.cleanupVerified) return { ...base, code: 'E-NATIVE-PROBE-CLEANUP', note: 'Adapter identity probe cleanup could not be confirmed. No transport or runtime readiness was established.' }
    identityValid = help.code === 0 && /\blldb-dap\b/iu.test(help.text) && /\b(?:usage|overview|debug adapter)\b/iu.test(help.text)
    if (identityValid) note = 'LLDB-DAP identified via --help; its version remains unverified. '
  }
  if (!identityValid && timedOut) return { ...base, code: 'E-NATIVE-PROBE-TIMEOUT', note: 'The debugger did not identify itself in time. Retry after the build finishes or select a local debugger executable.' }
  if (!identityValid) return { ...base, code: 'E-NATIVE-ADAPTER-IDENTITY', note: 'The executable did not identify as LLDB-DAP or GNU GDB. No diagnostic output or environment values are exposed.' }
  const identified = { ...base, identityValid: true, version }
  if (base.adapterId === 'gdb' && Number(version?.split('.')[0] ?? 0) < 14) return { ...identified, code: 'E-NATIVE-ADAPTER-VERSION', note: 'GDB 14 or newer is required, but version alone does not establish that its Python/DAP interpreter works.' }
  let owned: OwnedChild | null = null
  let client: DapClient | null = null
  let answer: NativeAdapterProbe = { ...identified, code: 'E-NATIVE-TRANSPORT-UNSUPPORTED', note: `${note}DAP initialize over stdio was not completed. A version alone does not prove a working DAP interpreter; no target was launched.` }
  try {
    owned = spawnProbe(base.path, base.adapterId === 'gdb' ? ['--interpreter=dap', '-nx', '-nh', '--quiet'] : [], env)
    if (owned === null) return { ...identified, code: 'E-NATIVE-PROBE-BUSY', note: 'Native probe capacity is in use. Retry after the current probes have closed; no readiness was established.' }
    client = new DapClient(initializeTransport(owned), { requestTimeoutMs: INITIALIZE_TIMEOUT_MS, disconnectTimeoutMs: CLEANUP_TIMEOUT_MS })
    // LLDB 18 and 23 have versioned initialize extensions to suppress init files;
    // DapClient serializes the pinned keys. This is not a universal sandbox.
    const capabilities = await client.initialize(base.adapterId, base.adapterId === 'lldb-dap' ? { sourceInitFile: false } : {})
    answer = { ...identified, transportVerified: true, supportsConfigurationDone: capabilities.supportsConfigurationDoneRequest, note: `${note}DAP initialize answered over stdio. No target was launched; native breakpoint/stack/locals acceptance remains unverified.` }
  } catch {
    // Exceptions and stderr can include commands, credentials and environment values.
  } finally {
    // Only initialize is sent. Disposal closes stdin without a launch, attach,
    // initialized-event wait, configurationDone or debuggee termination request.
    try { await client?.dispose() } catch { /* still force owned-child cleanup below */ }
    if (owned !== null && !await owned.dispose().catch(() => false)) answer = { ...identified, code: 'E-NATIVE-PROBE-CLEANUP', note: 'Adapter probe exit could not be confirmed. No transport or runtime readiness is accepted.' }
  }
  return answer
}

function binaryStatIdentity(path: string): string {
  const absolute = realpathSync(path)
  const stat = statSync(absolute)
  if (!stat.isFile()) throw new Error('Not a regular executable.')
  return JSON.stringify([process.platform === 'win32' ? absolute.toLowerCase() : absolute, stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, stat.mode])
}

/** Explicit/preflight check only: identity plus one DAP initialize, never a debuggee. */
export async function probeNativeAdapter(adapterId: 'lldb-dap' | 'gdb', path: string, environment: Readonly<Record<string, string>>, force = false): Promise<NativeAdapterProbe> {
  let base: NativeAdapterProbe = { adapterId, path, identityValid: false, version: null, architecture: 'unknown', transport: 'stdio', transportVerified: false, supportsConfigurationDone: false, code: null, note: '' }
  let key: string
  let binaryIdentity: string
  let env: Record<string, string>
  try {
    if (!isAbsolute(path) || path.length > 4096 || /[\0\r\n]/u.test(path)) throw new Error('Invalid path.')
    const absolute = realpathSync(path)
    binaryIdentity = binaryStatIdentity(absolute)
    base = { ...base, path: absolute, architecture: binaryArchitecture(absolute) }
    if (nativeExecutableArchitecture(absolute) === null) throw new Error('Not a compatible native executable.')
    env = probeEnvironment(environment)
    // Hash the effective safe child environment, never store plaintext environment
    // values in cache keys or diagnostics. Windows names/path casing are canonical.
    key = createHash('sha256').update(JSON.stringify([
      adapterId, binaryIdentity,
      Object.entries(env).sort(([a], [b]) => a.localeCompare(b))
    ])).digest('hex')
  } catch {
    return { ...base, code: 'E-NATIVE-ADAPTER-INVALID', note: 'Select an existing, readable native executable compatible with this host and a valid probe environment. Scripts, libraries, directories and invalid paths are not adapters.' }
  }
  const running = inFlight.get(key)
  if (running !== undefined) return await running // force refresh also joins identical live work
  const now = Date.now()
  for (const [cachedKey, entry] of cache) if (now - entry.at >= PROBE_TTL_MS) cache.delete(cachedKey)
  const previous = cache.get(key)
  if (!force && previous !== undefined) { cache.delete(key); cache.set(key, previous); return { ...previous.result } }
  if (inFlight.size >= MAX_PROBES || children.size >= MAX_CHILDREN) return { ...base, code: 'E-NATIVE-PROBE-BUSY', note: 'Native probe capacity is in use. Retry after the current probes have closed; no readiness was established.' }
  const work = runAdapterProbe(base, env).then((result) => {
    // Do not accept/cache an initialize from an executable replaced during the
    // probe. Its current stat must still identify the file we initially vetted.
    try { if (binaryStatIdentity(base.path) !== binaryIdentity) throw new Error('Changed adapter.') }
    catch { return { ...base, code: 'E-NATIVE-ADAPTER-INVALID', note: 'The selected adapter changed during validation. Revalidate the current binary; no readiness was established.' } }
    return result
  })
  inFlight.set(key, work)
  try {
    const result = await work
    if (result.code !== 'E-NATIVE-PROBE-TIMEOUT' && result.code !== 'E-NATIVE-PROBE-CLEANUP' && result.code !== 'E-NATIVE-PROBE-BUSY') {
      cache.set(key, { at: Date.now(), result: { ...result } })
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!)
    }
    return result
  } finally { inFlight.delete(key) }
}
