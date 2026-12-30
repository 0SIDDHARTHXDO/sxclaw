/**
 * IDE server registry (Phase 8): honest discovery of language servers and
 * debug adapters.
 *
 * The governing rule is that a capability the machine cannot actually perform
 * must never be displayed as available. `probeIdeServers` therefore reports
 * two separate facts and never conflates them:
 *
 *   - `available` — the executable was located on disk. This is a filesystem
 *     fact, and it is the only thing this module asserts.
 *   - `handshake` — left `unknown` here, because proving a language server
 *     works requires spawning it and completing an `initialize` round trip.
 *     Only a real session does that, and only a real session may claim it.
 *
 * A probe that spawned servers would be slow and would have side effects on a
 * UI refresh, so this module deliberately stays a pure filesystem check. The
 * consequence is that `available: true` means "the binary is there", not "it
 * works" — and every consumer is told so in the doc comment rather than being
 * left to assume.
 */

import { toolchainExecutableKey } from '@openassist/shared-contracts'
import { existsSync, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

export type IdeServerKind = 'lsp' | 'dap'

export interface IdeServerSpec {
  readonly id: string
  readonly kind: IdeServerKind
  readonly label: string
  /** Editor language ids this server serves. */
  readonly languages: readonly string[]
  /** Executable name (resolved against PATH + workspace bins) or absolute path. */
  readonly command: string
  /** Args for a stdio server. Ignored when `transport` is `tcp`. */
  readonly args: readonly string[]
  /**
   * `tcp` spawns the adapter and connects to it (debugpy). `in-process` means the
   * adapter IS this codebase (see node-inspector-adapter.ts): IdeService builds a
   * DapClient over an in-memory transport and only the debuggee is a real process.
   */
  readonly transport: 'stdio' | 'tcp' | 'in-process'
  /**
   * For TCP debug adapters: the args that make the adapter listen on `port`.
   * The session spawns the process and then connects; the user's program is
   * launched by the adapter, not by us.
   *
   * Returns `null` when the adapter's entry point cannot be located — for
   * example a js-debug install whose module path cannot be resolved. The
   * session surfaces that as "not available" rather than spawning a process
   * that is certain to fail.
   */
  /**
   * The argv a TCP adapter is launched with.
   *
   * `options` is the same probe environment the adapter was resolved against, so a
   * node-module entry point is located in the environment the process will run in.
   */
  readonly tcpArgs?: (port: number, options?: ProbeOptions) => readonly string[] | null
  /** What to run to get this server. Shown verbatim in the UI when absent. */
  readonly installHint: string
  /**
   * The identifier to send in the DAP `initialize` request, when it differs
   * from the registry id. js-debug registers as `js-debug` here but expects
   * `pwa-node` on the wire; sending the wrong one fails the handshake.
   */
  readonly dapAdapterId?: string
  /** Set when the server needs a peer package to be useful. */
  readonly companionNote?: string
}

/**
 * The servers worth knowing about, in preference order per language.
 *
 * Ordering matters: `lspServersFor('typescript')` returns the TypeScript
 * server first, so a caller that takes the first available entry gets the
 * better option without encoding that preference itself.
 */
export const IDE_SERVERS: readonly IdeServerSpec[] = [
  {
    id: 'vscode-html-language-server', kind: 'lsp', label: 'HTML',
    languages: ['html'], command: 'vscode-html-language-server',
    args: ['--stdio'], transport: 'stdio',
    installHint: 'npm install -g vscode-langservers-extracted'
  },
  {
    id: 'vscode-css-language-server', kind: 'lsp', label: 'CSS / SCSS / Less',
    languages: ['css', 'scss', 'less'], command: 'vscode-css-language-server',
    args: ['--stdio'], transport: 'stdio',
    installHint: 'npm install -g vscode-langservers-extracted'
  },
  {
    id: 'typescript-language-server',
    kind: 'lsp',
    label: 'TypeScript / JavaScript',
    languages: ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
    command: 'typescript-language-server',
    args: ['--stdio'],
    transport: 'stdio',
    installHint: 'npm install -g typescript-language-server typescript',
    companionNote: 'Requires a `typescript` install resolvable from the workspace.'
  },
  {
    id: 'vscode-json-language-server',
    kind: 'lsp',
    label: 'JSON',
    languages: ['json', 'jsonc'],
    command: 'vscode-json-language-server',
    args: ['--stdio'],
    transport: 'stdio',
    installHint: 'npm install -g vscode-langservers-extracted'
  },
  {
    id: 'yaml-language-server',
    kind: 'lsp',
    label: 'YAML',
    languages: ['yaml'],
    command: 'yaml-language-server',
    args: ['--stdio'],
    transport: 'stdio',
    installHint: 'npm install -g yaml-language-server'
  },
  {
    id: 'pyright',
    kind: 'lsp',
    label: 'Python (Pyright)',
    languages: ['python'],
    command: 'pyright-langserver',
    args: ['--stdio'],
    transport: 'stdio',
    installHint: 'npm install -g pyright'
  },
  {
    id: 'pylsp',
    kind: 'lsp',
    label: 'Python (python-lsp-server)',
    languages: ['python'],
    command: 'pylsp',
    args: [],
    transport: 'stdio',
    installHint: 'py -m pip install python-lsp-server'
  },

  // --- Compiled-language LSP adapters -------------------------------------
  // These entries make SXCLAW RESOLVE and speak LSP to an already-installed
  // server. Nothing is downloaded or installed here: a missing executable is
  // reported as `needs-server` with the hint below (master prompt phase 4).
  {
    id: 'dart-language-server',
    kind: 'lsp',
    label: 'Dart (analysis server)',
    languages: ['dart'],
    command: 'dart',
    args: ['language-server', '--protocol=lsp'],
    transport: 'stdio',
    installHint: 'Select an initialized Flutter SDK or an existing Dart SDK so the official `dart language-server` is on the composed PATH. SXCLAW never downloads Dart.',
    companionNote: 'Availability is a filesystem fact only. Package analysis requires resolved dependencies; semantic acceptance still requires a real server session.'
  },
  {
    id: 'clangd',
    kind: 'lsp',
    label: 'C / C++ (clangd)',
    languages: ['c', 'cpp', 'objective-c', 'objective-cpp', 'cuda'],
    command: 'clangd',
    args: ['--background-index', '--enable-config=false'],
    transport: 'stdio',
    installHint: 'Select an existing approved clangd binary in Toolchains, or make it available on the composed PATH. SXCLAW does not download it.',
    companionNote: 'Accurate diagnostics need a validated project compilation database. SXCLAW uses the selected Ninja/Make build configuration; semantic behavior still requires a real server.'
  },
  {
    id: 'gopls',
    kind: 'lsp',
    label: 'Go (gopls)',
    languages: ['go'],
    command: 'gopls',
    args: ['serve'],
    transport: 'stdio',
    installHint: 'go install golang.org/x/tools/gopls@latest'
  },
  {
    id: 'rust-analyzer',
    kind: 'lsp',
    label: 'Rust (rust-analyzer)',
    languages: ['rust'],
    command: 'rust-analyzer',
    args: [],
    transport: 'stdio',
    installHint: 'rustup component add rust-analyzer'
  },
  {
    id: 'jdtls',
    kind: 'lsp',
    label: 'Java (Eclipse JDT)',
    languages: ['java'],
    command: 'jdtls',
    args: [],
    transport: 'stdio',
    installHint: 'Install Eclipse JDT Language Server (eclipse.jdt.ls) and put jdtls on PATH',
    companionNote: 'Needs a JDK; Maven/Gradle project import is performed by the server.'
  },
  {
    id: 'omnisharp',
    kind: 'lsp',
    label: 'C# (OmniSharp)',
    languages: ['csharp'],
    command: 'OmniSharp',
    args: ['--languageserver'],
    transport: 'stdio',
    installHint: 'Install OmniSharp-roslyn (for example dotnet tool install -g OmniSharp)',
    companionNote: 'Needs the .NET SDK.'
  },
  {
    id: 'vue-language-server',
    kind: 'lsp',
    label: 'Vue (language server)',
    languages: ['vue'],
    command: 'vue-language-server',
    args: ['--stdio'],
    transport: 'stdio',
    installHint: 'npm install -g @vue/language-server'
  },
  {
    id: 'svelte-language-server',
    kind: 'lsp',
    label: 'Svelte (language server)',
    languages: ['svelte'],
    command: 'svelte-language-server',
    args: ['--stdio'],
    transport: 'stdio',
    installHint: 'npm install -g svelte-language-server'
  },

  // --- Debug adapters -----------------------------------------------------
  {
    id: 'jvm-jdi', kind: 'dap', label: 'Java / Kotlin / Android (JDK JDI)',
    languages: ['java', 'kotlin'], command: 'java', args: [], transport: 'stdio', dapAdapterId: 'jvm-jdi',
    installHint: 'Select a JDK17+ through Project setup. The JDI adapter is bundled with SXCLAW source.',
    companionNote: 'Supports source-line breakpoints, stack, locals, stepping and explicit loopback JDWP attach. Conditional breakpoints and expression evaluation are not advertised.'
  },
  {
    id: 'flutter-debug-adapter',
    kind: 'dap',
    label: 'Flutter / Dart (official adapter)',
    languages: ['dart'],
    command: 'flutter',
    // Flutter ships its own DAP server. `flutter debug-adapter` is stdio-based
    // (the upstream command constructs DapServer over stdin/stdout) and is
    // single-use: it runs `flutter run --machine` itself and speaks DAP to the
    // Dart VM service, including breakpoints, stepping, variables and evaluate.
    args: ['debug-adapter'],
    transport: 'stdio',
    dapAdapterId: 'flutter',
    installHint: 'Install the official Flutter SDK and put flutter on PATH. SXCLAW never downloads it.',
    companionNote: 'The adapter launches the app on the selected supported Flutter target, including desktop or a connected Android device. Hot reload/restart use the adapter custom requests.'
  },
  {
    id: 'debugpy',
    kind: 'dap',
    label: 'Python (debugpy)',
    languages: ['python'],
    command: 'python',
    args: [],
    transport: 'tcp',
    // `debugpy --listen <port>` is the "run this program under the debugger" form and
    // REQUIRES a target (`<filename> | -m | -c | --pid`); used as an adapter it exits
    // with "missing target". `debugpy.adapter --port` is the real DAP server: it
    // accepts `initialize`/`launch` and starts the program the launch request names.
    // `--host 127.0.0.1` keeps the socket off every other interface.
    tcpArgs: (port) => ['-m', 'debugpy.adapter', '--host', '127.0.0.1', '--port', String(port)],
    installHint: 'py -m pip install debugpy',
    companionNote: 'The adapter starts the program named in the launch request; it listens on loopback only.'
  },
  {
    id: 'node-inspector',
    kind: 'dap',
    label: 'Node.js (built-in inspector)',
    languages: ['javascript', 'typescript'],
    // Resolved only to report availability; the adapter itself runs in-process.
    command: 'node',
    args: [],
    transport: 'in-process',
    installHint: 'Built in — uses the Node runtime already on this machine.',
    dapAdapterId: 'node-inspector',
    companionNote: 'SXCLAW speaks CDP to the real Node inspector. No third-party adapter is needed.'
  },
  {
    id: 'netcoredbg',
    kind: 'dap',
    label: 'C# / .NET (NetCoreDbg)',
    languages: ['csharp'],
    command: 'netcoredbg',
    args: ['--interpreter=vscode'],
    transport: 'stdio',
    // Use the adapter's documented standard DAP transport and own its pipes.
    // The Windows TCP server closed after initialize in real qualification.
    dapAdapterId: 'netcoredbg',
    installHint: 'Install NetCoreDbg 3.x (MIT, https://github.com/Samsung/netcoredbg/releases) and put netcoredbg on PATH. SXCLAW never downloads it for you.',
    companionNote: 'Managed CoreCLR debugger. Building the target needs a .NET SDK; running it needs a compatible .NET runtime. The target must be a Debug build with portable PDB symbols.'
  },
  {
    id: 'lldb-dap',
    kind: 'dap',
    label: 'C / C++ (LLDB DAP)',
    languages: ['c', 'cpp'],
    command: 'lldb-dap',
    args: [],
    transport: 'stdio',
    // Baseline LLVM 18.1.8 lldb-dap speaks stdio with no CLI arguments. Neither
    // --connection nor --no-lldbinit is a portable baseline launch option.
    dapAdapterId: 'lldb-dap',
    installHint: 'Select an existing approved lldb-dap binary in Toolchains, or make it available on the composed PATH. LLVM/LLDB is Apache-2.0 WITH LLVM-exception; SXCLAW does not download it or assume an LLVM installer contains it.',
    companionNote: 'Initialize over stdio verifies transport only. A debug-symbol target and real breakpoint/stack/locals acceptance are still required. An explicit adapter selection is never silently replaced by GDB.'
  },
  {
    id: 'gdb',
    kind: 'dap',
    label: 'C / C++ (GDB DAP)',
    languages: ['c', 'cpp'],
    command: 'gdb',
    args: ['--interpreter=dap', '-nx', '-nh', '--quiet'],
    transport: 'stdio',
    dapAdapterId: 'gdb',
    installHint: 'Select an existing approved GDB 14+ binary built with Python/DAP support in Toolchains, or make it available on the composed PATH. GDB is GPLv3; SXCLAW neither bundles nor downloads it.',
    companionNote: 'GDB 14 introduced DAP over stdio. The version banner alone does not prove Python/DAP support: initialize and separate real-target acceptance are required.'
  },
  {
    id: 'js-debug',
    kind: 'dap',
    label: 'Node / JavaScript (js-debug)',
    languages: ['javascript', 'typescript'],
    command: 'node',
    args: [],
    transport: 'tcp',
    tcpArgs: (port, options = {}) => {
      const entry = resolveNodeModuleFile('@vscode/js-debug', 'src/dapDebugServer.js', options)
      // Without the entry point there is nothing to run; the session reports
      // the adapter as unavailable rather than spawning a doomed process.
      return entry === null ? null : [entry, String(port)]
    },
    dapAdapterId: 'pwa-node',
    installHint: 'npm install -g @vscode/js-debug',
    companionNote: 'Runs the js-debug DAP server; it launches the target itself.'
  }
]

export interface IdeServerAvailability {
  readonly id: string
  readonly kind: IdeServerKind
  readonly label: string
  readonly languages: readonly string[]
  /** The executable was found on disk. Not a claim that a handshake succeeds. */
  readonly available: boolean
  readonly resolvedPath: string | null
  readonly installHint: string
  readonly notes: readonly string[]
}

export interface ProbeOptions {
  /** Workspace root; its `node_modules/.bin` is searched before PATH. */
  readonly workspaceRoot?: string | null
  /**
   * The environment to resolve against, as plain data.
   *
   * The IDE service passes the COMPOSED environment here (E2's main rule), so a
   * language server is resolved from the same PATH the LSP process will actually
   * be spawned with. Resolving against `process.env` while spawning with the
   * composed env is exactly the bug that produces "the server is installed" in
   * the UI and a missing executable at launch.
   *
   * This package must not import the Env Composer — `@openassist/computer-use`
   * does not depend on `@openassist/environment`, and it should not start to. The
   * composed plan therefore arrives as this plain record, never as an import.
   *
   * When it is omitted, resolution falls back to `process.env`, which is the
   * behaviour that existed before the composer was wired in.
   */
  readonly env?: Readonly<Record<string, string>>
}

/** The value of a variable in the probe environment: the composed env, else the process. */
function probeVariable(options: ProbeOptions, name: string): string | undefined {
  if (options.env !== undefined) {
    if (process.platform !== 'win32' || options.env[name] !== undefined) return options.env[name]
    const key = Object.keys(options.env).find(k => k.toUpperCase() === name)
    return key ? options.env[key] : undefined
  }
  return process.env[name]
}

/**
 * Locate `command`, checking the workspace bins first so a project-local
 * server wins over a global one of the same name.
 */
export function resolveExecutable(command: string, options: ProbeOptions = {}): string | null {
  if (isAbsolute(command)) {
    return isFile(command) ? command : null
  }
  const selected = options.env?.[toolchainExecutableKey(command)]
  if (selected !== undefined) return isAbsolute(selected) && isFile(selected) ? selected : null
  // Windows: prefer SPAWNABLE shims over the extensionless Unix shell script that
  // npm also writes into node_modules/.bin (spawning that script fails ENOENT).
  const extensions = process.platform === 'win32' ? ['.cmd', '.exe', '.bat', '.ps1', ''] : ['']
  const dirs: string[] = []
  if (options.workspaceRoot !== undefined && options.workspaceRoot !== null) {
    dirs.push(join(options.workspaceRoot, 'node_modules', '.bin'))
  }
  // The composed PATH, when one was supplied. It already ends with the inherited
  // PATH (E11's order), so a global server is still found.
  for (const dir of (probeVariable(options, 'PATH') ?? '').split(delimiter)) {
    const directory = process.platform === 'win32' ? dir.replace(/^"(.*)"$/u, '$1') : dir
    if (isAbsolute(directory)) dirs.push(directory)
  }
  for (const dir of dirs) {
    for (const extension of extensions) {
      const candidate = join(dir, `${command}${extension}`)
      if (isFile(candidate)) return candidate
    }
  }
  return null
}

function isFile(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Locate a file inside an installed node module.
 *
 * Needed because a globally installed debug adapter lives outside the
 * workspace tree, so `join(workspaceRoot, 'node_modules', ...)` alone finds
 * nothing. The candidate roots below cover the three placements that actually
 * occur: workspace-local, `NODE_PATH`-declared, and an npm global prefix
 * (derived from the running runtime rather than by shelling out to `npm root`,
 * which would be a spawn on a probe path).
 */
export function resolveNodeModuleFile(moduleName: string, relativeFile: string, options: ProbeOptions = {}): string | null {
  const roots: string[] = []
  if (options.workspaceRoot !== undefined && options.workspaceRoot !== null) {
    roots.push(join(options.workspaceRoot, 'node_modules'))
  }
  for (const entry of (probeVariable(options, 'NODE_PATH') ?? '').split(delimiter)) {
    if (entry.length > 0) roots.push(entry)
  }
  // Sibling `node_modules` of the runtime: the npm global layout on Windows.
  const runtimeDir = process.execPath.replace(/[\\/][^\\/]+$/u, '')
  roots.push(join(runtimeDir, 'node_modules'))
  const appData = probeVariable(options, 'APPDATA')
  if (appData !== undefined && appData.length > 0) {
    roots.push(join(appData, 'npm', 'node_modules'))
  }

  for (const root of roots) {
    const candidate = join(root, ...moduleName.split('/'), ...relativeFile.split('/'))
    if (isFile(candidate)) return candidate
  }
  return null
}

/** Probe every registered server. Pure filesystem work — spawns nothing. */
export function probeIdeServers(options: ProbeOptions = {}): readonly IdeServerAvailability[] {
  return probeMatching(IDE_SERVERS,options)
}

// Select candidates before probing PATH. Opening a TypeScript tab should
// never have to inspect Java, Python or any other unrelated runtime.
function probeMatching(servers:readonly IdeServerSpec[], options:ProbeOptions):readonly IdeServerAvailability[] {
  return servers.map((server) => {
    const resolved = resolveExecutable(server.command, options)
    const notes: string[] = []
    if (server.companionNote !== undefined) notes.push(server.companionNote)
    // A TCP adapter whose own entry point cannot be located is NOT available, even
    // when its runtime is: js-debug shows up merely because `node` exists, and the
    // old probe then offered a launch that could only fail.
    const entryMissing = server.transport === 'tcp' &&
      server.tcpArgs !== undefined &&
      server.tcpArgs(1, options) === null
    if (entryMissing) {
      notes.push(`Its adapter entry point was not found; reinstall it (${server.installHint}).`)
    }
    if (!resolved && server.transport === 'tcp') {
      notes.push(`The adapter runs through \`${server.command}\`; confirm that runtime is installed too.`)
    }
    return {
      id: server.id,
      kind: server.kind,
      label: server.label,
      languages: server.languages,
      available: resolved !== null && !entryMissing,
      resolvedPath: resolved,
      installHint: server.installHint,
      notes
    }
  })
}

export function lspServersFor(languageId: string, options: ProbeOptions = {}): readonly IdeServerAvailability[] {
  return probeMatching(IDE_SERVERS.filter(
    (server) => server.kind === 'lsp' && server.languages.includes(languageId)
  ),options)
}

export function dapServersFor(languageId: string, options: ProbeOptions = {}): readonly IdeServerAvailability[] {
  return probeMatching(IDE_SERVERS.filter(
    (server) => server.kind === 'dap' && server.languages.includes(languageId)
  ),options)
}

export function findServerSpec(id: string): IdeServerSpec | null {
  return IDE_SERVERS.find((server) => server.id === id) ?? null
}

/**
 * Map a file extension to an editor language id, so the UI can decide which
 * server applies without asking the user to classify their own file.
 */
export function languageIdForPath(path: string): string | null {
  const match = /\.([A-Za-z0-9]+)$/u.exec(path)
  const extension = match?.[1]?.toLowerCase()
  if (extension === undefined) return null
  switch (extension) {
    case 'htm':
    case 'html':
      return 'html'
    case 'css':
    case 'scss':
    case 'less':
    case 'go':
    case 'vue':
    case 'svelte':
      return extension
    case 'rs':
      return 'rust'
    case 'ts':
    case 'mts':
    case 'cts':
      return 'typescript'
    case 'tsx':
      return 'typescriptreact'
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'javascript'
    case 'jsx':
      return 'javascriptreact'
    case 'json':
      return 'json'
    case 'jsonc':
      return 'jsonc'
    case 'yaml':
    case 'yml':
      return 'yaml'
    case 'py':
    case 'pyi':
      return 'python'
    case 'dart':
      return 'dart'
    case 'cs':
      return 'csharp'
    case 'c':
      return 'c'
    case 'cc':
    case 'cpp':
    case 'cxx':
    case 'h':
    case 'hh':
    case 'hpp':
    case 'hxx':
      return 'cpp'
    case 'java':
      return 'java'
    default:
      return null
  }
}

/**
 * Convert an absolute path to a `file://` URI for LSP.
 *
 * Windows drive letters need the leading slash (`/C:/...`) and every segment
 * must be percent-encoded, which is why this does not simply concatenate.
 */
export function pathToFileUri(path: string): string {
  const normalised = path.replace(/\\/gu, '/')
  const withLeadingSlash = normalised.startsWith('/') ? normalised : `/${normalised}`
  return `file://${withLeadingSlash.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`
}

export function fileUriToPath(uri: string): string | null {
  if (!uri.startsWith('file://')) return null
  const withoutScheme = uri.slice('file://'.length)
  const decoded = withoutScheme.split('/').map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return segment
    }
  }).join('/')
  // `/C:/x` -> `C:/x` on Windows.
  return /^\/[A-Za-z]:/u.test(decoded) ? decoded.slice(1) : decoded
}
