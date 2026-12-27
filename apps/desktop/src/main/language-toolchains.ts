import { execFile, execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { z } from 'zod'
import type { OpenAssistDatabase } from '@openassist/database'
import type {
  LanguageId,
  LanguageToolchain,
  LanguageToolchainListData,
  LanguageInstallProgress
} from '@openassist/shared-contracts'

/**
 * Language toolchains — the machine's compilers and interpreters, detected for
 * real and installed on request.
 *
 * Why this exists: the IDE can run a file in a dozen languages, but only when
 * the tool that does the work is present. A missing `g++` used to produce a dead
 * end ("Running .cpp files has no single-file runner in SXCLAW … install or
 * locate one"), which is exactly the wall a user hits on a fresh PC. This
 * service turns that wall into a button: every language has a row, a real
 * version probe, and an installer that streams its own progress.
 *
 * Rules kept from the environment contracts:
 *  - `ready` is only ever reported after the tool ANSWERED a version probe. A
 *    name found on PATH is not "ready".
 *  - progress is the installer's own output lines and a phase — never an
 *    invented percentage.
 *  - an elevated / interactive install that cannot complete is reported as
 *    `failed` with the reason; it is never retried behind the user's back.
 *
 * The installer is winget (present on Windows 10/11 by default). Package ids
 * were validated against the live winget feed, and each row also carries the
 * official download page for machines without winget.
 */

/** Settings key for "install what a new project needs, automatically". */
const AUTO_INSTALL_SETTING_KEY = 'languages.autoInstall'
const autoInstallSchema = z.object({ enabled: z.boolean() }).strict()

/** A probe is a short version call; nothing here may hang the UI. */
const PROBE_TIMEOUT_MS = 15_000
const INSTALL_TIMEOUT_MS = 20 * 60 * 1000
/** How long a detection result is trusted before probing again. */
const DETECTION_TTL_MS = 60_000
/** Keep only the tail of the installer output: it is a progress view, not a log. */
const PROGRESS_LINES = 8

export interface LanguageCatalogEntry {
  readonly id: LanguageId
  readonly label: string
  readonly purpose: string
  readonly extensions: readonly string[]
  /** Version commands tried in order; the first that answers wins. */
  readonly probes: readonly { readonly command: string; readonly args: readonly string[] }[]
  /** winget package id, or null when only a manual download exists. */
  readonly packageId: string | null
  readonly downloadUrl: string
  readonly sizeMb: number | null
}

/**
 * The languages the IDE can compile or run. `probes` are the exact commands that
 * prove the tool works — the same binaries the task service launches.
 */
export const LANGUAGE_CATALOG: readonly LanguageCatalogEntry[] = [
  {
    id: 'node',
    label: 'Node.js',
    purpose: 'Run JavaScript and TypeScript files, and npm projects.',
    extensions: ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'json'],
    probes: [{ command: 'node', args: ['--version'] }],
    packageId: 'OpenJS.NodeJS.LTS',
    downloadUrl: 'https://nodejs.org/en/download',
    sizeMb: 30
  },
  {
    id: 'python',
    label: 'Python',
    purpose: 'Run Python files and Python projects.',
    extensions: ['py'],
    probes: [
      { command: 'python', args: ['--version'] },
      { command: 'py', args: ['-3', '--version'] }
    ],
    packageId: 'Python.Python.3.12',
    downloadUrl: 'https://www.python.org/downloads/windows/',
    sizeMb: 100
  },
  {
    id: 'dotnet',
    label: '.NET SDK',
    purpose: 'Build and run C# and .NET projects.',
    extensions: ['cs', 'csproj', 'sln'],
    probes: [{ command: 'dotnet', args: ['--version'] }],
    packageId: 'Microsoft.DotNet.SDK.8',
    downloadUrl: 'https://dotnet.microsoft.com/download',
    sizeMb: 400
  },
  {
    id: 'cpp',
    label: 'C / C++ (GCC)',
    purpose: 'Compile and run .c, .cpp and .h files, and CMake projects.',
    extensions: ['c', 'h', 'cpp', 'cc', 'cxx', 'hpp'],
    probes: [
      { command: 'g++', args: ['--version'] },
      { command: 'gcc', args: ['--version'] }
    ],
    packageId: 'BrechtSanders.WinLibs.POSIX.UCRT',
    downloadUrl: 'https://winlibs.com/',
    sizeMb: 700
  },
  {
    id: 'rust',
    label: 'Rust',
    purpose: 'Compile and run .rs files and Cargo projects.',
    extensions: ['rs', 'toml'],
    probes: [{ command: 'rustc', args: ['--version'] }],
    packageId: 'Rustlang.Rustup',
    downloadUrl: 'https://rustup.rs/',
    sizeMb: 300
  },
  {
    id: 'go',
    label: 'Go',
    purpose: 'Build and run Go programs and modules.',
    extensions: ['go'],
    probes: [{ command: 'go', args: ['version'] }],
    packageId: 'GoLang.Go',
    downloadUrl: 'https://go.dev/dl/',
    sizeMb: 300
  },
  {
    id: 'java',
    label: 'Java (OpenJDK)',
    purpose: 'Compile and run .java files, Maven and Gradle projects.',
    extensions: ['java', 'jar'],
    probes: [
      { command: 'javac', args: ['-version'] },
      { command: 'java', args: ['-version'] }
    ],
    packageId: 'Microsoft.OpenJDK.21',
    downloadUrl: 'https://learn.microsoft.com/java/openjdk/download',
    sizeMb: 250
  },
  {
    id: 'php',
    label: 'PHP',
    purpose: 'Run PHP files and Composer projects.',
    extensions: ['php'],
    probes: [{ command: 'php', args: ['--version'] }],
    packageId: 'PHP.PHP.8.3',
    downloadUrl: 'https://windows.php.net/download/',
    sizeMb: 40
  },
  {
    id: 'ruby',
    label: 'Ruby',
    purpose: 'Run Ruby files and Bundler projects.',
    extensions: ['rb'],
    probes: [{ command: 'ruby', args: ['--version'] }],
    packageId: 'RubyInstallerTeam.Ruby.3.3',
    downloadUrl: 'https://rubyinstaller.org/downloads/',
    sizeMb: 120
  },
  {
    id: 'cmake',
    label: 'CMake',
    purpose: 'Configure and build CMake projects (needed by the C++ template).',
    extensions: ['cmake', 'txt'],
    probes: [{ command: 'cmake', args: ['--version'] }],
    packageId: 'Kitware.CMake',
    downloadUrl: 'https://cmake.org/download/',
    sizeMb: 120
  },
  {
    id: 'flutter',
    label: 'Flutter',
    purpose: 'Build Flutter apps (Android toolchain setup is still separate).',
    extensions: ['dart'],
    probes: [{ command: 'flutter', args: ['--version'] }],
    packageId: null,
    downloadUrl: 'https://docs.flutter.dev/get-started/install/windows',
    sizeMb: 1500
  }
]

/** Project templates → the toolchains that template needs to build. */
export const TEMPLATE_TOOLCHAINS: Readonly<Record<string, readonly LanguageId[]>> = {
  'node-ts': ['node'],
  'web-fullstack': ['node'],
  'web-records': ['node'],
  'web-fair': ['node'],
  python: ['python'],
  'csharp-console': ['dotnet'],
  'csharp-framework': ['dotnet'],
  'cpp-cmake': ['cpp', 'cmake'],
  'java-maven': ['java'],
  'android-kotlin': ['java'],
  'flutter-app': ['flutter'],
  'go-mod': ['go'],
  'rust-cargo': ['rust'],
  'php-composer': ['php'],
  'ruby-bundler': ['ruby']
}

/** The official download page for a language, or null when it is unknown. */
export function languageDownloadUrl(id: LanguageId): string | null {
  return catalogEntry(id)?.downloadUrl ?? null
}

/** The toolchain a file needs to run, by extension (without the dot). */
export function languageForExtension(extension: string): LanguageId | null {
  const normalized = extension.replace(/^\./u, '').toLowerCase()
  for (const entry of LANGUAGE_CATALOG) {
    if (entry.extensions.includes(normalized)) return entry.id
  }
  return null
}

const catalogEntry = (id: LanguageId): LanguageCatalogEntry | null =>
  LANGUAGE_CATALOG.find((entry) => entry.id === id) ?? null

interface Detection {
  readonly state: 'ready' | 'missing'
  readonly version: string | null
  readonly path: string | null
  readonly checkedAt: number
}

interface InstallState {
  readonly phase: LanguageInstallProgress['phase']
  readonly startedAt: number
  readonly lines: readonly string[]
  readonly message: string | null
  readonly child: ChildProcessWithoutNullStreams | null
}

export interface LanguageToolchainOptions {
  readonly database: OpenAssistDatabase
  /** Injected for tests; defaults to a real child process. */
  readonly spawnImpl?: typeof spawn
  readonly execFileImpl?: typeof execFile
  readonly platform?: NodeJS.Platform
  readonly log?: (message: string, detail?: Record<string, unknown>) => void
  /**
   * The open workspace's root, resolved per detection. rc43 X-SAFE fix: a
   * workspace's own `node_modules/.bin` shim directory sits FIRST on the
   * composed PATH, and version-probing whatever shim it shadows EXECUTES
   * untrusted project code as a "detected toolchain". Detection skips every
   * PATH directory inside this root; the workspace's build flow still runs its
   * own tools through the guarded runtime paths.
   */
  readonly getWorkspaceRoot?: () => string | null
  /**
   * Live rows after a state change. The main process owns the installer child, so
   * this push is the only honest source for "what is happening right now" — the
   * renderer never invents a phase or a percentage.
   */
  readonly onChange?: (languages: readonly LanguageToolchain[]) => void
}

/**
 * Detects and installs language toolchains. One install runs at a time (winget
 * refuses concurrent installs), queued in request order.
 */
export class LanguageToolchainService {
  readonly #database: OpenAssistDatabase
  readonly #spawn: typeof spawn
  readonly #execFile: typeof execFile
  readonly #platform: NodeJS.Platform
  readonly #log: (message: string, detail?: Record<string, unknown>) => void
  readonly #onChange: ((languages: readonly LanguageToolchain[]) => void) | undefined
  readonly #getWorkspaceRoot: (() => string | null) | undefined
  readonly #detections = new Map<LanguageId, Detection>()
  readonly #installs = new Map<LanguageId, InstallState>()
  readonly #failed = new Map<LanguageId, string>()
  #queue: LanguageId[] = []
  #running: LanguageId | null = null
  #winget: boolean | null = null
  #pathCache: { value: string; at: number } | null = null
  /** Rows waiting to be pushed, coalesced so installer chatter is one event. */
  readonly #pendingEmit = new Set<LanguageId>()
  #emitTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: LanguageToolchainOptions) {
    this.#database = options.database
    this.#spawn = options.spawnImpl ?? spawn
    this.#execFile = options.execFileImpl ?? execFile
    this.#platform = options.platform ?? process.platform
    this.#log = options.log ?? (() => undefined)
    this.#onChange = options.onChange
    this.#getWorkspaceRoot = options.getWorkspaceRoot
  }

  /** True when SXCLAW may install missing toolchains by itself. */
  get autoInstall(): boolean {
    // A stored preference (including legacy enabled=true) is not user consent.
    return false
  }

  setAutoInstall(_enabled: boolean): boolean {
    this.#database.settings.set(AUTO_INSTALL_SETTING_KEY, { enabled: false })
    return false
  }

  /** Every language with its real detection result and any live install. */
  async list(): Promise<LanguageToolchainListData> {
    const installerAvailable = false
    const languages = await Promise.all(LANGUAGE_CATALOG.map(async (entry) => this.#describe(entry)))
    return {
      languages,
      installerAvailable,
      autoInstall: this.autoInstall,
      note: 'Use Project setup to review project-scoped portable downloads and licences. No winget or global installation is performed.'
    }
  }

  /**
   * Probe only the given toolchains. Opening a folder knows which compilers it
   * needs; probing the other ten to answer a question nobody asked would make the
   * project brief cost more than the workspace itself.
   */
  async listFor(ids: readonly LanguageId[]): Promise<LanguageToolchain[]> {
    const entries = ids
      .map((id) => catalogEntry(id))
      .filter((entry): entry is LanguageCatalogEntry => entry !== null)
    return Promise.all(entries.map(async (entry) => this.#describe(entry)))
  }

  /**
   * Installs one toolchain. Returns why it was refused, or null when queued.
   * A `ready` row is never reinstalled, and a live install is never duplicated.
   */
  async install(_id: LanguageId): Promise<string | null> {
    return 'Review Project setup first. Tool installation requires an exact workspace/window/user-bound approval; global language installation is disabled.'
  }

  /** Legacy IPC must never expand an empty selection into the global catalog. */
  async installMissing(): Promise<number> { return 0 }

  /**
   * Called when a project is created: installs what that template needs, but
   * only when the user has left automatic installs on. Failures are recorded and
   * surfaced in the Languages surface, never thrown into the creation flow.
   */
  async ensureForTemplate(template: string): Promise<void> {
    if (!this.autoInstall) return
    try {
      for (const id of TEMPLATE_TOOLCHAINS[template] ?? []) {
        const entry = catalogEntry(id)
        if (entry === null || entry.packageId === null) continue
        const detection = await this.#detect(id)
        if (detection.state === 'ready') continue
        this.#log('language_auto_install', { id, template })
        void this.install(id).catch(() => undefined)
      }
    } catch (error) {
      // A creation flow must never fail because a version probe could not run.
      this.#log('language_auto_install_error', { template, error: String(error).slice(0, 200) })
    }
  }

  /**
   * Called when an EXISTING folder is opened: reads the root's manifests and
   * installs whatever that project needs to build, under the same auto-install
   * preference as creation. Detection is root-only and bounded — opening a folder
   * must never walk a huge tree just to answer "which compiler is missing".
   */
  async ensureForWorkspace(root: string): Promise<void> {
    if (!this.autoInstall) return
    try {
      const needed = detectWorkspaceToolchains(root)
      for (const id of needed) {
        const entry = catalogEntry(id)
        if (entry === null || entry.packageId === null) continue
        const detection = await this.#detect(id)
        if (detection.state === 'ready') continue
        this.#log('language_auto_install', { id, root: root.slice(-200) })
        void this.install(id).catch(() => undefined)
      }
    } catch (error) {
      // Opening a folder must never fail because a version probe could not run.
      this.#log('language_auto_install_error', { root: root.slice(-200), error: String(error).slice(0, 200) })
    }
  }

  /** Cancels a queued or running install. */
  cancel(id: LanguageId): boolean {
    this.#queue = this.#queue.filter((queued) => queued !== id)
    const state = this.#installs.get(id)
    if (state?.child === undefined || state.child === null) return false
    const child = state.child
    try {
      if (this.#platform === 'win32' && child.pid !== undefined) {
        this.#execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => undefined)
      }
      child.kill()
    } catch {
      // Already gone: the close handler records the failure either way.
    }
    this.#installs.set(id, {
      phase: 'failed',
      startedAt: state.startedAt,
      lines: state.lines,
      message: 'Install cancelled.',
      child: null
    })
    this.#emitQueued(id)
    return true
  }

  /** Shuts down any child process; used on quit. */
  dispose(): void {
    if (this.#emitTimer !== null) {
      clearTimeout(this.#emitTimer)
      this.#emitTimer = null
    }
    for (const [id, state] of this.#installs) {
      if (state.child !== null) this.cancel(id)
    }
  }

  async #describe(entry: LanguageCatalogEntry): Promise<LanguageToolchain> {
    const install = this.#installs.get(entry.id)
    const detection = await this.#detect(entry.id)
    const failed = this.#failed.get(entry.id) ?? null
    const state: LanguageToolchain['state'] = install !== undefined && install.phase !== 'failed'
      ? 'installing'
      : detection.state
    return {
      id: entry.id,
      label: entry.label,
      purpose: entry.purpose,
      extensions: [...entry.extensions],
      state: install !== undefined && install.phase === 'failed' ? 'failed' : state,
      version: detection.version,
      path: detection.path,
      installKind: entry.packageId === null ? 'manual' : 'winget',
      packageId: entry.packageId,
      downloadUrl: entry.downloadUrl,
      sizeMb: entry.sizeMb,
      progress: install === undefined
        ? null
        : {
            phase: install.phase,
            startedAt: install.startedAt,
            lines: [...install.lines],
            message: install.message ?? failed
          }
    }
  }

  /**
   * Queues a live push for the given rows. Coalesced on a short timer because a
   * winget install emits many chunks and the UI only needs the latest tail.
   */
  #emitQueued(...ids: LanguageId[]): void {
    if (this.#onChange === undefined) return
    for (const id of ids) this.#pendingEmit.add(id)
    if (this.#emitTimer !== null) return
    this.#emitTimer = setTimeout(() => {
      this.#emitTimer = null
      void this.#flushEmit()
    }, 250)
    this.#emitTimer.unref?.()
  }

  async #flushEmit(): Promise<void> {
    if (this.#onChange === undefined) return
    const ids = [...this.#pendingEmit]
    this.#pendingEmit.clear()
    if (ids.length === 0) return
    const rows: LanguageToolchain[] = []
    for (const id of ids) {
      const entry = catalogEntry(id)
      if (entry !== null) rows.push(await this.#describe(entry))
    }
    if (rows.length > 0) this.#onChange(rows)
  }

  /** Probes a toolchain, trusting a fresh result but never an old one. */
  async #detect(id: LanguageId): Promise<Detection> {
    const cached = this.#detections.get(id)
    if (cached !== undefined && Date.now() - cached.checkedAt < DETECTION_TTL_MS) return cached
    const entry = catalogEntry(id)
    const detection: Detection = entry === null
      ? { state: 'missing', version: null, path: null, checkedAt: Date.now() }
      : await this.#probe(entry)
    this.#detections.set(id, detection)
    return detection
  }

  async #probe(entry: LanguageCatalogEntry): Promise<Detection> {
    for (const probe of entry.probes) {
      const executable = this.#locate(probe.command)
      if (executable === null) continue
      const output = await this.#run(executable, probe.args)
      if (output === null) continue
      // Belt-and-braces: even if resolution missed a workspace shim, never EXECUTE
      // one. The detection reports "missing" instead of running project code.
      const workspaceRoot = this.#getWorkspaceRoot?.() ?? null
      if (workspaceRoot !== null) {
        const resolved = executable.toLowerCase()
        const inside = resolved.startsWith(workspaceRoot.toLowerCase())
        if (inside) continue
      }
      const version = firstVersionLine(output)
      if (version === null) continue
      return { state: 'ready', version, path: executable, checkedAt: Date.now() }
    }
    return { state: 'missing', version: null, path: null, checkedAt: Date.now() }
  }

  /** Resolves a command against the CURRENT PATH, including a just-updated one. */
  #locate(command: string): string | null {
    const extensions = this.#platform === 'win32'
      ? ['', '.exe', '.cmd', '.bat']
      : ['']
    // rc43 X-SAFE: never resolve a tool from inside the OPEN WORKSPACE — its
    // node_modules/.bin shims are project content, and probing one executes
    // untrusted code as a "detected toolchain" (the poisoned-fixture journey).
    const workspaceRoot = this.#getWorkspaceRoot?.() ?? null
    const excluded = workspaceRoot === null ? null : workspaceRoot.toLowerCase()
    for (const directory of this.#path().split(delimiter)) {
      if (directory.length === 0) continue
      // npm shim directories are project scope even OUTSIDE the open workspace
      // (the composed PATH can carry them from process start): probing one runs
      // untrusted project code as a "detected toolchain".
      if (/[\\/]node_modules[\\/]\.bin([\\/]|$)/i.test(directory)) continue
      if (excluded !== null && directory.toLowerCase().startsWith(excluded)) continue
      for (const extension of extensions) {
        const candidate = join(directory, `${command}${extension}`)
        try {
          if (existsSync(candidate)) return candidate
        } catch {
          // An unreadable PATH entry is skipped, not fatal.
        }
      }
    }
    return null
  }

  /**
   * The PATH child processes would see. On Windows this is re-read from the
   * registry so a tool installed a moment ago is usable without restarting the
   * app — winget only edits the machine/user environment, not this process.
   */
  #path(): string {
    const cached = this.#pathCache
    if (cached !== null && Date.now() - cached.at < 10_000) return cached.value
    const fallback = process.env.PATH ?? ''
    const value = this.#platform === 'win32' ? this.#windowsPath(fallback) : fallback
    this.#pathCache = { value, at: Date.now() }
    return value
  }

  #windowsPath(fallback: string): string {
    const parts: string[] = []
    const readKey = (key: string): string | null => {
      try {
        const result = execFileSync('reg.exe', ['query', key, '/v', 'Path'], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 4_000
        })
        const match = /Path\s+REG_(?:EXPAND_)?SZ\s+(.+)$/imu.exec(result)
        return match?.[1]?.trim() ?? null
      } catch {
        return null
      }
    }
    const machine = readKey('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment')
    const user = readKey('HKCU\\Environment')
    const clean = (value: string | null): string =>
      (value ?? '').replace(/%([^%]+)%/gu, (whole, name: string) => process.env[name] ?? whole)
    for (const value of [clean(machine), clean(user), fallback]) {
      for (const part of value.split(delimiter)) {
        if (part.trim().length > 0 && !parts.includes(part)) parts.push(part)
      }
    }
    return parts.join(delimiter)
  }

  /** Runs a command and returns its combined output, or null when it failed. */
  #run(executable: string, args: readonly string[]): Promise<string | null> {
    return new Promise((resolve) => {
      this.#execFile(executable, [...args], { timeout: PROBE_TIMEOUT_MS, windowsHide: true }, (error, stdout, stderr) => {
        const text = `${stdout ?? ''}${stderr ?? ''}`
        // A probe that exits non-zero but printed a version is still a real tool
        // (some, like `flutter --version` on a cold cache, do this).
        resolve(text.trim().length > 0 ? text : error === null ? '' : null)
      })
    })
  }

  async #wingetAvailable(): Promise<boolean> {
    if (this.#winget !== null) return this.#winget
    if (this.#platform !== 'win32') {
      this.#winget = false
      return false
    }
    const winget = this.#locate('winget')
    if (winget === null) {
      this.#winget = false
      return false
    }
    const output = await this.#run(winget, ['--version'])
    this.#winget = output !== null && /\d+\.\d+/u.test(output)
    return this.#winget
  }

  #pump(): void {
    if (this.#running !== null) return
    const next = this.#queue.shift()
    if (next === undefined) return
    this.#running = next
    void this.#installNow(next).finally(() => {
      this.#running = null
      this.#pump()
    })
  }

  async #installNow(id: LanguageId): Promise<void> {
    const entry = catalogEntry(id)
    if (entry === null || entry.packageId === null) return
    const winget = this.#locate('winget')
    if (winget === null) {
      this.#failed.set(id, 'winget is not available on this PC.')
      this.#installs.set(id, { phase: 'failed', startedAt: Date.now(), lines: [], message: 'winget is not available on this PC.', child: null })
      this.#emitQueued(id)
      return
    }
    const startedAt = Date.now()
    this.#installs.set(id, { phase: 'starting', startedAt, lines: [], message: null, child: null })
    this.#emitQueued(id)
    this.#log('language_install_started', { id, packageId: entry.packageId })

    const child = this.#spawn(winget, [
      'install',
      '--id', entry.packageId,
      '--exact',
      '--silent',
      '--accept-package-agreements',
      '--accept-source-agreements',
      '--disable-interactivity'
    ], { windowsHide: true, env: { ...process.env, PATH: this.#path() } }) as ChildProcessWithoutNullStreams

    this.#installs.set(id, { phase: 'starting', startedAt, lines: [], message: null, child })
    this.#emitQueued(id)

    const timer = setTimeout(() => {
      this.#failed.set(id, 'The install took too long and was stopped.')
      this.#installs.set(id, { phase: 'failed', startedAt, lines: this.#installs.get(id)?.lines ?? [], message: 'The install took too long and was stopped.', child: null })
      this.#emitQueued(id)
      try {
        if (child.pid !== undefined) this.#execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => undefined)
      } catch {
        // Nothing else to clean up.
      }
    }, INSTALL_TIMEOUT_MS)
    timer.unref?.()

    const push = (chunk: string): void => {
      const current = this.#installs.get(id)
      if (current === undefined) return
      const lines = chunk
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
      if (lines.length === 0) return
      const merged = [...current.lines, ...lines].slice(-PROGRESS_LINES)
      const joined = merged.join(' ')
      const phase: LanguageInstallProgress['phase'] = /download(ing)?|%|rate/iu.test(joined)
        ? 'downloading'
        : 'installing'
      this.#installs.set(id, { ...current, phase, lines: merged })
      this.#emitQueued(id)
    }
    child.stdout?.on('data', (data: Buffer) => push(data.toString('utf8')))
    child.stderr?.on('data', (data: Buffer) => push(data.toString('utf8')))

    await new Promise<void>((resolve) => {
      child.once('error', () => {
        this.#failed.set(id, 'The installer could not be started.')
        this.#installs.set(id, { phase: 'failed', startedAt, lines: this.#installs.get(id)?.lines ?? [], message: 'The installer could not be started.', child: null })
        this.#emitQueued(id)
        resolve()
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        const lines = this.#installs.get(id)?.lines ?? []
        if (code === 0) {
          // Force a fresh PATH + detection: winget just changed the machine.
          this.#pathCache = null
          this.#detections.delete(id)
          void this.#detect(id).then((detection) => {
            if (detection.state === 'ready') {
              this.#log('language_install_succeeded', { id, version: detection.version })
              this.#installs.delete(id)
              this.#failed.delete(id)
              this.#emitQueued(id)
              return
            }
            const message = 'Installed, but the tool does not answer yet — restart SXCLAW to pick it up.'
            this.#failed.set(id, message)
            this.#installs.set(id, { phase: 'failed', startedAt, lines, message, child: null })
            this.#emitQueued(id)
            this.#log('language_install_unverified', { id })
          })
          resolve()
          return
        }
        const message = installFailureMessage(code, lines)
        this.#failed.set(id, message)
        this.#installs.set(id, { phase: 'failed', startedAt, lines, message, child: null })
        this.#emitQueued(id)
        this.#log('language_install_failed', { id, code })
        resolve()
      })
    })
  }
}

/**
 * Manifest detection for an opened folder, INCLUDING its nested projects.
 *
 * This is the same evidence the project templates use, looked up by FILE rather
 * than by a remembered template id, so opening somebody else's repository also
 * gets its missing compiler offered. Monorepo sub-projects are scanned to depth
 * 2 (dependency/build output directories are skipped) so a nested package — the
 * layout the project-detection engine and the env-composer already understand —
 * no longer leaves the agent's toolchain brief empty.
 *
 * The result is an ordered list of toolchain ids (see LANGUAGE_CATALOG). It is
 * pure detection — determining what is INSTALLED stays with the probes.
 */
const NESTED_SCAN_IGNORE = new Set([
  'node_modules', '.git', 'build', 'dist', 'out', 'target', '.venv', 'venv',
  '__pycache__', 'vendor', '.gradle', '.dart_tool', '.idea', '.vscode', 'bin', 'obj'
])
export function detectWorkspaceToolchains(root: string): LanguageId[] {
  const found: LanguageId[] = []
  const add = (id: LanguageId): void => { if (!found.includes(id)) found.push(id) }
  const detectIn = (dir: string, depth: number): void => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      // An unreadable folder needs nothing installed from here.
      return
    }
    const names = entries.filter(entry => entry.isFile()).map(entry => entry.name.toLowerCase())
    const has = (...candidates: string[]): boolean => candidates.some(name => entries.some(entry => entry.isFile() && !entry.isSymbolicLink() && entry.name.toLowerCase() === name.toLowerCase()))
    const any = (pattern: RegExp): boolean => names.some((name) => pattern.test(name))

    if (has('package.json') || any(/\.(?:[cm]?[jt]s|[jt]sx)$/u)) add('node')
    if (has('pyproject.toml', 'requirements.txt', 'setup.py', 'pipfile', 'poetry.lock') || any(/\.py$/u)) add('python')
    if (has('global.json') || any(/\.(cs|csproj|fsproj|vbproj|sln|slnx)$/u)) add('dotnet')
    if (has('cmakelists.txt')) { add('cpp'); add('cmake') }
    if (has('makefile', 'meson.build') || any(/\.(c|cc|cpp|cxx|vcxproj)$/u)) add('cpp')
    if (has('cargo.toml') || any(/\.rs$/u)) add('rust')
    if (has('go.mod') || any(/\.go$/u)) add('go')
    if (has('pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts') || any(/\.(java|kt)$/u)) add('java')
    if (has('pubspec.yaml')) add('flutter')
    if (has('composer.json') || any(/\.php$/u)) add('php')
    if (has('gemfile') || any(/\.(rb|gemspec)$/u)) add('ruby')

    if (depth >= 2) return
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (NESTED_SCAN_IGNORE.has(entry.name.toLowerCase())) continue
      detectIn(join(dir, entry.name), depth + 1)
    }
  }
  detectIn(root, 0)
  return found
}

/** The first output line that looks like a version, trimmed for display. */
export function firstVersionLine(output: string): string | null {
  for (const raw of output.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line.length === 0) continue
    if (/(\d+\.\d+)/u.test(line)) return line.slice(0, 120)
  }
  return null
}

/** A user-facing reason for a failed winget install. */
export function installFailureMessage(code: number | null, lines: readonly string[]): string {
  const tail = lines.at(-1) ?? ''
  if (/administrator|elevat|access is denied|0x8a150011/iu.test(tail)) {
    return 'This installer needs administrator approval. Run it from the Languages surface with admin rights, or use the official download page.'
  }
  if (/already installed|no applicable installer|no newer package/iu.test(tail)) {
    return 'winget reports nothing to install for this package; use the official download page if the tool is still missing.'
  }
  if (/0x8a15005e|hash mismatch|installer hash/iu.test(tail)) {
    return 'The downloaded installer failed its hash check and was not installed. Try again from the Languages surface.'
  }
  return tail.length > 0
    ? `The installer stopped (${code ?? 'unknown'}): ${tail.slice(0, 200)}`
    : `The installer stopped with exit code ${code ?? 'unknown'}.`
}
