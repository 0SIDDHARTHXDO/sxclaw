import { MAX_DESKTOP_PROJECTS } from './desktop-limits'
/**
 * IDE contracts (Phase 8): language servers and debug adapters.
 *
 * A deliberate design point: there is no `connected: true` field anywhere in
 * these shapes. Availability and session state are separate values because
 * they are separate facts — a server binary can exist while a session fails to
 * start, and the UI must be able to say exactly which. Collapsing them into a
 * single boolean is how an interface ends up claiming a capability the machine
 * does not have.
 */

import { z } from 'zod'

export const ideServerKindSchema = z.enum(['lsp', 'dap'])
export const ideTransportSchema = z.enum(['stdio', 'tcp'])

/**
 * What the filesystem probe found. `available` asserts only that the
 * executable exists; it is never evidence that the server works.
 */
export const ideServerSchema = z.object({
  id: z.string().min(1).max(120),
  kind: ideServerKindSchema,
  label: z.string().min(1).max(160),
  languages: z.array(z.string().min(1).max(60)).max(24),
  available: z.boolean(),
  /** Absolute path found, or null when absent. */
  resolvedPath: z.string().max(1_024).nullable(),
  /** Exact command a user can run to install it. Shown verbatim when absent. */
  installHint: z.string().min(1).max(300),
  notes: z.array(z.string().max(300)).max(6)
}).strict()

export const ideServersSchema = z.object({
  servers: z.array(ideServerSchema).max(64),
  workspaceRoot: z.string().max(1_024).nullable(),
  scannedAt: z.number().int().nonnegative()
}).strict()

export const ideSeveritySchema = z.enum(['error', 'warning', 'info', 'hint'])

export const ideDiagnosticSchema = z.object({
  uri: z.string().min(1).max(2_048),
  /** Workspace-relative path when it could be derived, else null. */
  file: z.string().max(1_024).nullable(),
  line: z.number().int().nonnegative(),
  character: z.number().int().nonnegative(),
  severity: ideSeveritySchema,
  message: z.string().min(1).max(2_000),
  source: z.string().max(120).nullable()
}).strict()

export const ideSymbolSchema = z.object({
  name: z.string().min(1).max(300),
  /** LSP SymbolKind number, passed through for the UI to map to an icon. */
  kind: z.number().int().nonnegative(),
  line: z.number().int().nonnegative(),
  character: z.number().int().nonnegative()
}).strict()

export const ideLocationSchema = z.object({
  symbol: z.string().max(256).optional(),
  uri: z.string().min(1).max(2_048),
  file: z.string().max(1_024).nullable(),
  line: z.number().int().nonnegative(),
  character: z.number().int().nonnegative()
}).strict()

export const ideSessionStateSchema = z.enum(['starting', 'ready', 'failed', 'stopped'])

export const ideSessionSchema = z.object({
  id: z.uuid(),
  serverId: z.string().min(1).max(120),
  kind: ideServerKindSchema,
  languageId: z.string().min(1).max(60),
  /** Absolute path of the file being analysed, or null for a workspace-only session. */
  filePath: z.string().max(1_024).nullable(),
  state: ideSessionStateSchema,
  /** Populated when `state` is `failed`; null otherwise. */
  error: z.string().max(2_000).nullable(),
  startedAt: z.number().int().nonnegative(),
  diagnostics: z.array(ideDiagnosticSchema).max(500),
  /**
   * Whether the server has published diagnostics for this file yet.
   *
   * Without this, an empty `diagnostics` array is ambiguous: it means either
   * "still analysing" or "clean", and a UI that assumes the latter announces a
   * clean bill of health for a file no server has looked at.
   */
  diagnosticsReceived: z.boolean(),
  /** Counters so the UI can prove what actually happened rather than imply it. */
  openedDocuments: z.number().int().nonnegative(),
  requestsSent: z.number().int().nonnegative(),
  /**
   * The features this server ADVERTISED in `initialize`, projected to the four
   * the editor consumes. `false` means "do not ask": the service refuses the
   * query with a typed error instead of sending a request the server never
   * claimed to support. A registry entry is not a capability.
   */
  features: z.object({
    hover: z.boolean(),
    definition: z.boolean(),
    references: z.boolean(),
    documentSymbol: z.boolean(),
    completion: z.boolean(),
    rename: z.boolean()
  }).strict()
}).strict()

export const ideOpenSessionInputSchema = z.object({
  /**
   * Which server to use. When omitted the best available server for the
   * file's language is chosen; when given it is honoured, so an explicit
   * choice of pyright over pylsp is never silently overridden.
   */
  serverId: z.string().min(1).max(120).nullable().default(null),
  /** Workspace-relative or absolute path to analyse. */
  filePath: z.string().min(1).max(1_024)
}).strict()

export const ideSessionIdSchema = z.object({
  sessionId: z.uuid()
}).strict()

/**
 * A whole-document change for an open language-server document.
 *
 * The FULL text is sent (TextDocumentSyncKind.Full) rather than a range delta.
 * A delta client must mirror the server's edit bookkeeping exactly, and any
 * disagreement produces diagnostics for text that is not on screen — the worst
 * possible failure for a diagnostics surface. The cost of full sync is one
 * string copy per settled edit, bounded here by the schema.
 */
export const ideDocumentChangeInputSchema = z.object({
  sessionId: z.uuid(),
  text: z.string().max(2_000_000)
}).strict()

/** Notify the server that a document is no longer open (didClose). */
export const ideDocumentCloseInputSchema = z.object({
  sessionId: z.uuid()
}).strict()

export const idePositionSchema = z.object({
  /** Only the definition endpoint interprets navigation. No arbitrary LSP method passes IPC. */
  navigation: z.enum(['implementation', 'typeDefinition', 'declaration', 'incomingCalls', 'outgoingCalls']).optional(),
  sessionId: z.uuid(),
  line: z.number().int().nonnegative(),
  character: z.number().int().nonnegative(),
  /**
   * Caller-chosen id for a query that may be cancelled.
   *
   * The editor passes one per hover/definition/references request so that a
   * cancelled interaction (the pointer moved, the token was disposed) can be
   * cancelled all the way down to a JSON-RPC `$/cancelRequest` instead of leaving
   * a wedged request in flight.
   */
  requestId: z.string().min(1).max(64).optional()
}).strict()

/** Cancel one in-flight editor query (no-op when it already answered). */
export const ideCancelQueryInputSchema = z.object({
  sessionId: z.uuid(),
  requestId: z.string().min(1).max(64)
}).strict()

/** Payload of a hover/definition/references/symbols query. */
export const MAX_IDE_LOCATIONS = 8_192
export const ideQueryDataSchema = z.object({
  signatures: z.object({
    activeSignature: z.number().int().nonnegative(), activeParameter: z.number().int().nonnegative(),
    signatures: z.array(z.object({
      label: z.string().max(2048), parameters: z.array(z.object({ label: z.string().max(2048) })).max(100)
    })).max(30)
  }).optional(),
  fixes: z.object({
    hash: z.string().length(64),
    actions: z.array(z.object({
      title: z.string().min(1).max(240), preferred: z.boolean(),
      edits: z.array(z.object({
        startLineNumber: z.number().int().positive(), startColumn: z.number().int().positive(),
        endLineNumber: z.number().int().positive(), endColumn: z.number().int().positive(),
        text: z.string().max(65536)
      })).min(1).max(100)
    })).max(24)
  }).optional(),
  /** Present for hover queries. */
  hover: z.string().max(4_000).nullable(),
  // A large TS project can have thousands of imports and call sites.
  locations: z.array(ideLocationSchema).max(MAX_IDE_LOCATIONS),
  symbols: z.array(ideSymbolSchema).max(500)
}).strict()

/** Completion query (LANG-002). Position is 0-based at the protocol boundary. */
export const ideCompletionInputSchema = idePositionSchema.extend({
  /** LSP CompletionTriggerKind: 1 invoked, 2 trigger character, 3 incomplete. */
  triggerKind: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  triggerCharacter: z.string().min(1).max(4).optional()
}).strict()

export const ideCompletionItemSchema = z.object({
  label: z.string().min(1).max(200),
  /** LSP CompletionItemKind (1–25); 0 when the server sent none. */
  kind: z.number().int().min(0).max(25),
  detail: z.string().max(500).nullable(),
  documentation: z.string().max(4_000).nullable(),
  insertText: z.string().max(2_000),
  /** Insert as a snippet (`insertTextFormat: 2`); the text is passed through unchanged. */
  isSnippet: z.boolean(),
  filterText: z.string().max(200).nullable(),
  sortText: z.string().max(200).nullable()
}).strict()

export const ideCompletionDataSchema = z.object({
  items: z.array(ideCompletionItemSchema).max(100),
  /** The server said the list is incomplete (more can be requested). */
  isIncomplete: z.boolean()
}).strict()

/**
 * Rename (LANG-006). The server's WorkspaceEdit is normalized into per-file text edits
 * with a BASE HASH; applying is a separate, confirmed operation so a stale buffer can
 * never be overwritten by an unseen edit.
 */
export const ideRenameInputSchema = idePositionSchema.extend({
  newName: z.string().trim().min(1).max(200)
}).strict()

export const projectRefactorInputSchema = z.object({
  action: z.enum(['move', 'extractFunction', 'extractConstant', 'fixImports']),
  path: z.string().min(1).max(1024),
  baseHash: z.string().regex(/^[a-f0-9]{64}$/),
  start: z.number().int().min(0).max(2097152),
  end: z.number().int().min(0).max(2097152),
  value: z.string().trim().max(1024)
}).strict()
export type ProjectRefactorInput = z.infer<typeof projectRefactorInputSchema>

export const ideRenameEditSchema = z.object({
  startLine: z.number().int().nonnegative(),
  startCharacter: z.number().int().nonnegative(),
  endLine: z.number().int().nonnegative(),
  endCharacter: z.number().int().nonnegative(),
  newText: z.string().max(10_000)
}).strict()

export const ideRenameFileSchema = z.object({
  created: z.boolean().optional(),
  /** Workspace-relative path (POSIX separators). */
  path: z.string().min(1).max(1_024),
  /** Content hash the preview was computed against; apply refuses a mismatch. */
  baseHash: z.string().min(1).max(128),
  edits: z.array(ideRenameEditSchema).min(1).max(500),
  /** First line of the changed text, for the preview list. */
  preview: z.string().max(300)
}).strict()

export const MAX_IDE_RENAME_FILES = 1_024

export const ideRenamePreviewSchema = z.object({
  planId: z.uuid(),
  files: z.array(ideRenameFileSchema).min(1).max(MAX_IDE_RENAME_FILES),
  totalEdits: z.number().int().positive(),
  expiresAt: z.number().int().nonnegative()
}).strict()

export const ideRenamePlanInputSchema = z.object({ planId: z.uuid() }).strict()

export const ideRenameAppliedSchema = z.object({
  undoPlanId: z.uuid().optional(),
  filesChanged: z.array(z.string().min(1).max(1_024)).max(MAX_IDE_RENAME_FILES),
  totalEdits: z.number().int().nonnegative()
}).strict()

// --- Debug adapters ---------------------------------------------------------

export const dapBreakpointSchema = z.object({
  id: z.number().int().nullable(),
  verified: z.boolean(),
  line: z.number().int().nonnegative(),
  /** Workspace-relative source the breakpoint was requested for. */
  path: z.string().max(1_024).nullable().default(null),
  /** Evaluated by the debugger itself; null for an unconditional breakpoint. */
  condition: z.string().max(2_000).nullable().default(null),
  /** A logpoint: the debugger evaluates and prints this instead of pausing. */
  logMessage: z.string().max(2_000).nullable().default(null),
  /** Why an unverified breakpoint could not be bound (e.g. an invalid condition). */
  message: z.string().max(1_000).nullable().default(null)
}).strict()

/** One requested breakpoint on a line, with its optional condition/logpoint. */
export const dapSourceBreakpointSchema = z.object({
  line: z.number().int().positive().max(10_000_000),
  condition: z.string().max(2_000).nullable().default(null),
  logMessage: z.string().max(2_000).nullable().default(null)
}).strict()

export const dapStackFrameSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1).max(300),
  line: z.number().int().nonnegative(),
  column: z.number().int().nonnegative(),
  sourcePath: z.string().max(1_024).nullable()
}).strict()

export const dapVariableSchema = z.object({
  name: z.string().min(1).max(300),
  value: z.string().max(4_000),
  variablesReference: z.number().int().nonnegative()
}).strict()

/** One selectable variable scope (Local, Closure, Global, …) for a frame. */
export const dapScopeSchema = z.object({
  name: z.string().min(1).max(120),
  variablesReference: z.number().int().nonnegative()
}).strict()

export const dapStopEventSchema = z.object({
  reason: z.string().min(1).max(120),
  threadId: z.number().int().nullable()
}).strict()

export const dapSessionStateSchema = z.enum(['starting', 'launching', 'running', 'stopped', 'exited', 'failed', 'disconnected'])

/** What THIS adapter/session actually supports; never inferred from the language. */
export const dapCapabilitiesSchema = z.object({
  conditionalBreakpoints: z.boolean(),
  logpoints: z.boolean(),
  evaluate: z.boolean(),
  restart: z.boolean(),
  attach: z.boolean(),
  /** True only when the adapter applies source maps; false is an honest statement. */
  sourceMaps: z.boolean()
}).strict()

/** One captured console line (debuggee output or a logpoint message). */
export const dapOutputSchema = z.object({
  category: z.enum(['stdout', 'stderr', 'console']),
  text: z.string().max(8_000)
}).strict()

/** One source file's requested breakpoints; shared by every debug launch input. */
export const dapBreakpointGroupSchema = z.object({
  path: z.string().min(1).max(1_024),
  items: z.array(dapSourceBreakpointSchema).max(200)
}).strict()

/**
 * A deliberately narrow launch config.
 *
 * DAP accepts an arbitrary object, but accepting one over IPC would hand the
 * renderer a tool for configuring an arbitrary process launch. Only the
 * fields a debug run genuinely needs are accepted, and the main process
 * additionally confines `program` to the workspace before spawning.
 */
export const debugLaunchConfigSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.string().min(1).max(60),
  request: z.enum(['launch', 'attach']),
  /** The adapter family MAIN resolved; absent on older producers. */
  language: z.enum(['node', 'python', 'native']).optional(),
  /** Empty for attach configurations, which have no program. */
  program: z.string().max(2_000),
  preLaunchTask: z.string().min(1).max(120).nullable(),
  /** Human-readable attach target or launch detail (never a credential). */
  detail: z.string().max(300).nullable().optional()
}).strict()
export type DebugLaunchConfig = z.infer<typeof debugLaunchConfigSchema>

export const debugLaunchConfigsSchema = z.object({
  configs: z.array(debugLaunchConfigSchema).max(50),
  skipped: z.array(z.object({ name: z.string().min(1).max(120), reason: z.string().min(1).max(500) }).strict()).max(50)
}).strict()
export type DebugLaunchConfigs = z.infer<typeof debugLaunchConfigsSchema>

export const debugLaunchConfigRunInputSchema = z.object({
  name: z.string().min(1).max(120),
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict()
export type DebugLaunchConfigRunInput = z.infer<typeof debugLaunchConfigRunInputSchema>

export const dapLaunchInputSchema = z.object({
  adapterId: z.string().min(1).max(120),
  program: z.string().min(1).max(1_024),
  args: z.array(z.string().max(500)).max(64).default([]),
  stopOnEntry: z.boolean().default(false),
  /** Breakpoints to set before launch, grouped by workspace-relative path. */
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict()

/**
 * Flutter/Dart debug launch. The project is workspace-relative ('' = root), the
 * target is a project-relative `.dart` entry point, and the device is a serial
 * from Flutter's own live device list. MAIN confines both paths and re-validates
 * the device before the official adapter is spawned.
 */
export const dapFlutterLaunchInputSchema = z.object({
  project: z.string().max(1_024).refine((value) => !value.startsWith('/') && !value.replaceAll('\\', '/').split('/').includes('..'), 'project must be workspace-relative'),
  target: z.string().min(1).max(1_024).refine((value) => value.endsWith('.dart') && !value.startsWith('/') && !value.replaceAll('\\', '/').split('/').includes('..'), 'target must be a project-relative .dart file'),
  deviceId: z.string().min(1).max(120),
  stopOnEntry: z.boolean().default(false),
  args: z.array(z.string().max(500)).max(64).default([]),
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict()

/** Only the adapter's own documented custom requests are accepted. */
export const dapFlutterCommandInputSchema = z.object({
  sessionId: z.uuid(),
  command: z.enum(['hotReload', 'hotRestart'])
}).strict()

/**
 * Attach to a Node.js inspector that SXCLAW does NOT own (started by the user,
 * another tool or a terminal). Exactly one of `port`/`url` is accepted, and both
 * are restricted to loopback by the service and the adapter.
 */
export const dapAttachInputSchema = z.object({
  adapterId: z.string().min(1).max(120),
  port: z.number().int().min(1).max(65_535).nullable().default(null),
  url: z.string().min(1).max(500).nullable().default(null),
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict().refine((value) => (value.port === null) !== (value.url === null), {
  message: 'Attach needs exactly one of port or url.'
})

// --- .NET managed debugging (DOT-006) ---------------------------------------

export const dapDotnetConfigurationSchema = z.enum(['Debug', 'Release'])

/**
 * Build-and-debug request for a C# project. The project path is
 * workspace-relative and confined in main; the build is a managed `dotnet build`
 * task (argv-only, cancellable from the Tasks panel).
 */
export const dapDotnetLaunchInputSchema = z.object({
  mixed: z.boolean().optional(),
  portableJit: z.boolean().optional(),
  project: z.string().min(1).max(1_024),
  configuration: dapDotnetConfigurationSchema.default('Debug'),
  /** Build before launching; false debugs an existing artifact only if fresh. */
  build: z.boolean().default(true),
  args: z.array(z.string().max(500)).max(64).default([]),
  stopOnEntry: z.boolean().default(false),
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict()

export const dotnetSdkStateSchema = z.enum([
  'sdk-ready', 'runtime-only', 'launcher-missing',
  'global-json-sdk-missing', 'global-json-invalid', 'sdk-version-invalid'
])
export type DotnetSdkState = z.infer<typeof dotnetSdkStateSchema>
export const dotnetSdkInstallationSchema = z.object({
  version: z.string().min(1).max(100),
  path: z.string().min(1).max(1_024)
}).strict()

export const dapDotnetProjectSchema = z.object({
  path: z.string().min(1).max(1_024),
  targetFrameworks: z.array(z.string().max(64)).max(10),
  assemblyName: z.string().max(200),
  /** Workspace-relative global.json used for this project, or null. */
  globalJsonPath: z.string().max(1_024).nullable(),
  requestedSdkVersion: z.string().max(100).nullable(),
  selectedSdkVersion: z.string().max(100).nullable(),
  sdkState: dotnetSdkStateSchema,
  sdkReason: z.string().max(1_600),
  buildReady: z.boolean(),
  runReady: z.boolean()
}).strict()

/**
 * Read-only .NET readiness. It deliberately separates the launcher, runtimes,
 * SDKs and the managed adapter: `dotnet --info` succeeding does NOT mean an SDK
 * or a debugger exists. `global.json` constraints are resolved per project.
 */
export const dapDotnetStatusSchema = z.object({
  dotnetPath: z.string().max(1_024).nullable(),
  launcherVersion: z.string().max(100).nullable(),
  sdkVersions: z.array(z.string().max(100)).max(20),
  sdkInstallations: z.array(dotnetSdkInstallationSchema).max(20),
  sdkState: dotnetSdkStateSchema,
  selectedSdkVersion: z.string().max(100).nullable(),
  requestedSdkVersion: z.string().max(100).nullable(),
  globalJsonPath: z.string().max(1_024).nullable(),
  sdkReason: z.string().max(1_600),
  buildReady: z.boolean(),
  runReady: z.boolean(),
  sdkNotes: z.array(z.string().max(1_000)).max(16),
  runtimes: z.array(z.object({
    name: z.string().min(1).max(200),
    version: z.string().min(1).max(100)
  }).strict()).max(30),
  adapterAvailable: z.boolean(),
  adapterPath: z.string().max(1_024).nullable(),
  adapterInstallHint: z.string().max(1_000),
  projects: z.array(dapDotnetProjectSchema).max(MAX_DESKTOP_PROJECTS)
}).strict()

// --- C / C++ native debugging (CPP-005) -------------------------------------

/**
 * Build/debug request for a native target: exactly one of a CMake project or an
 * existing executable. Paths are workspace-relative and confined in main.
 */
export const dapNativeLaunchInputSchema = z.object({
  project: z.string().max(1_024).nullable().default(null),
  executable: z.string().max(1_024).nullable().default(null),
  /** Optional add_executable() target name inside the project. */
  target: z.string().max(120).nullable().default(null),
  configuration: z.enum(['Debug', 'Release']).optional(),
  generator: z.enum(['auto', 'Ninja', 'Ninja Multi-Config', 'Visual Studio 17 2022']).optional(),
  adapterId: z.enum(['lldb-dap', 'gdb']).optional(),
  args: z.array(z.string().max(500)).max(64).default([]),
  stopOnEntry: z.boolean().default(false),
  /** Build via the detected cmake task before launching (project targets only). */
  build: z.boolean().default(true),
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict().refine((value) => (value.project === null) !== (value.executable === null), {
  message: 'Choose exactly one native target: a CMake project or an executable.'
})

export const dapNativeToolSchema = z.object({
  id: z.string().min(1).max(60),
  path: z.string().min(1).max(1_024),
  version: z.string().max(100).nullable()
}).strict()

export const dapNativeAdapterSchema = dapNativeToolSchema.extend({
  dapSupported: z.boolean(),
  installHint: z.string().max(1_000),
  label: z.string().min(1).max(120),
  architecture: z.enum(['x64', 'x86', 'arm64', 'unknown']).optional(),
  readiness: z.enum(['candidate', 'incompatible']).optional(),
  acceptance: z.literal('unverified').optional(),
  compilerFamilies: z.array(z.string().max(100)).max(10).optional(),
  debugInfoFormats: z.array(z.string().max(100)).max(10).optional(),
  capabilities: z.object({ launch: z.boolean(), attach: z.boolean(), breakpoints: z.literal('unverified'), variables: z.literal('unverified'), stepping: z.literal('unverified') }).strict().optional(),
  compatibilityNote: z.string().max(600).optional()
}).strict()

export const dapNativeProjectSchema = z.object({
  /** Workspace-relative directory; '' is the workspace root. */
  path: z.string().max(1_024),
  name: z.string().max(200).nullable(),
  targets: z.array(z.string().max(120)).max(20),
  configured: z.boolean()
}).strict()

export const dapNativeStatusSchema = z.object({
  compilers: z.array(dapNativeToolSchema).max(10),
  buildSystems: z.array(dapNativeToolSchema).max(10),
  adapters: z.array(dapNativeAdapterSchema).max(5),
  recommendedAdapterId: z.string().max(60).nullable(),
  projects: z.array(dapNativeProjectSchema).max(64)
}).strict()

export const dapSessionSchema = z.object({
  id: z.uuid(),
  adapterId: z.string().min(1).max(120),
  state: dapSessionStateSchema,
  exitCode: z.number().int().optional(),
  error: z.string().max(2_000).nullable(),
  startedAt: z.number().int().nonnegative(),
  /** Null for an attached process: SXCLAW did not launch it and does not know its file. */
  program: z.string().max(1_024).nullable(),
  /** The approved loopback endpoint for an attached session; null for a launch. */
  endpoint: z.string().max(500).nullable().default(null),
  /** True when the adapter accepted `attach` instead of `launch`. */
  attached: z.boolean(),
  capabilities: dapCapabilitiesSchema,
  breakpoints: z.array(dapBreakpointSchema).max(500),
  threads: z.array(z.object({
    id: z.number().int(),
    name: z.string().min(1).max(200)
  }).strict()).max(100),
  stackFrames: z.array(dapStackFrameSchema).max(200),
  // A snapshot belongs to one pause. No frame IDs are reused across stops.
  threadInspection: z.object({
    id: z.uuid(),
    selected: z.number().int().nullable(),
    total: z.number().int().nonnegative(),
    canSelect: z.boolean(),
    stacks: z.array(z.object({
      id: z.number().int(),
      frames: z.array(z.string().min(1).max(512)).max(12)
    }).strict()).max(32)
  }).strict().optional(),
  variables: z.array(dapVariableSchema).max(500),
  /** Scopes of the selected frame; the UI lets the user switch between them. */
  scopes: z.array(dapScopeSchema).max(20).default([]),
  /** Bounded Debug Console tail: stdout/stderr plus evaluated logpoint messages. */
  output: z.array(dapOutputSchema).max(300).default([]),
  lastStop: dapStopEventSchema.nullable()
}).strict()

export const dapSessionIdSchema = z.object({
  sessionId: z.uuid()
}).strict()

export const dapFrameInputSchema = z.object({
  sessionId: z.uuid(),
  frameId: z.number().int(),
  /** Optional scope reference; when omitted the first scope is used. */
  variablesReference: z.number().int().nonnegative().nullable().default(null)
}).strict()

export const dapControlSchema = z.union([
  z.object({
    sessionId: z.uuid(),
    action: z.enum(['continue', 'pause', 'step-over', 'step-in', 'step-out', 'restart', 'disconnect', 'inspect-threads'])
  }).strict(),
  z.object({
    sessionId: z.uuid(),
    action: z.literal('select-thread'),
    snapshotId: z.uuid(),
    threadId: z.number().int()
  }).strict()
])

export const dapSetBreakpointsInputSchema = z.object({
  sessionId: z.uuid(),
  path: z.string().min(1).max(1_024),
  breakpoints: z.array(dapSourceBreakpointSchema).max(200)
}).strict()

export const dapEvaluateInputSchema = z.object({
  sessionId: z.uuid(),
  expression: z.string().min(1).max(2_000),
  /** Evaluate in this frame's scope; null/omitted uses the top frame or global context. */
  frameId: z.number().int().positive().nullable().default(null)
}).strict()

export const dapEvaluateDataSchema = z.object({
  result: z.string().max(8_000),
  type: z.string().max(120),
  variablesReference: z.number().int().nonnegative()
}).strict()

/**
 * Events pushed to the renderer. `diagnostics` carries a whole session so the
 * UI never has to merge a delta and cannot drift from main's view.
 * `dap-removed` drops a session main has truly discarded (restart).
 */
export const ideEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('servers'), servers: ideServersSchema }).strict(),
  z.object({ type: z.literal('lsp'), session: ideSessionSchema }).strict(),
  z.object({ type: z.literal('lsp-invalidated'), workspaceRoot: z.string().max(4096), serverId: z.string().max(100), sessionIds: z.array(z.uuid()).max(256), reason: z.string().max(500) }).strict(),
  z.object({ type: z.literal('dap'), session: dapSessionSchema }).strict(),
  z.object({ type: z.literal('dap-removed'), sessionId: z.uuid() }).strict()
])

export type IdeServerKind = z.infer<typeof ideServerKindSchema>
export type IdeTransport = z.infer<typeof ideTransportSchema>
export type IdeServer = z.infer<typeof ideServerSchema>
export type IdeServers = z.infer<typeof ideServersSchema>
export type IdeSeverity = z.infer<typeof ideSeveritySchema>
export type IdeDiagnostic = z.infer<typeof ideDiagnosticSchema>
export type IdeSymbol = z.infer<typeof ideSymbolSchema>
export type IdeLocation = z.infer<typeof ideLocationSchema>
export type IdeSessionState = z.infer<typeof ideSessionStateSchema>
export type IdeSession = z.infer<typeof ideSessionSchema>
export type IdeOpenSessionInput = z.infer<typeof ideOpenSessionInputSchema>
export type IdeSessionId = z.infer<typeof ideSessionIdSchema>
export type IdeDocumentChangeInput = z.infer<typeof ideDocumentChangeInputSchema>
export type IdeCancelQueryInput = z.infer<typeof ideCancelQueryInputSchema>
export type IdeDocumentCloseInput = z.infer<typeof ideDocumentCloseInputSchema>
export type IdePosition = z.infer<typeof idePositionSchema>
export type IdeCompletionInput = z.infer<typeof ideCompletionInputSchema>
export type IdeCompletionItem = z.infer<typeof ideCompletionItemSchema>
export type IdeCompletionData = z.infer<typeof ideCompletionDataSchema>
export type IdeRenameInput = z.infer<typeof ideRenameInputSchema>
export type IdeRenameFile = z.infer<typeof ideRenameFileSchema>
export type IdeRenamePreview = z.infer<typeof ideRenamePreviewSchema>
export type IdeQueryData = z.infer<typeof ideQueryDataSchema>
export type DapBreakpoint = z.infer<typeof dapBreakpointSchema>
export type DapSourceBreakpoint = z.infer<typeof dapSourceBreakpointSchema>
export type DapStackFrame = z.infer<typeof dapStackFrameSchema>
export type DapVariable = z.infer<typeof dapVariableSchema>
export type DapScope = z.infer<typeof dapScopeSchema>
export type DapStopEvent = z.infer<typeof dapStopEventSchema>
export type DapSessionState = z.infer<typeof dapSessionStateSchema>
export type DapCapabilities = z.infer<typeof dapCapabilitiesSchema>
export type DapOutput = z.infer<typeof dapOutputSchema>
export type DapLaunchInput = z.infer<typeof dapLaunchInputSchema>
export type DapAttachInput = z.infer<typeof dapAttachInputSchema>
export type DapFlutterLaunchInput = z.infer<typeof dapFlutterLaunchInputSchema>
export type DapFlutterCommandInput = z.infer<typeof dapFlutterCommandInputSchema>
export type DapBreakpointGroup = z.infer<typeof dapBreakpointGroupSchema>
export type DapDotnetConfiguration = z.infer<typeof dapDotnetConfigurationSchema>
export type DapDotnetLaunchInput = z.infer<typeof dapDotnetLaunchInputSchema>
export type DapDotnetProject = z.infer<typeof dapDotnetProjectSchema>
export type DapDotnetStatus = z.infer<typeof dapDotnetStatusSchema>
export type DapNativeLaunchInput = z.infer<typeof dapNativeLaunchInputSchema>
export type DapNativeTool = z.infer<typeof dapNativeToolSchema>
export type DapNativeAdapter = z.infer<typeof dapNativeAdapterSchema>
export type DapNativeProject = z.infer<typeof dapNativeProjectSchema>
export type DapNativeStatus = z.infer<typeof dapNativeStatusSchema>
export type DapSession = z.infer<typeof dapSessionSchema>
export type DapSessionId = z.infer<typeof dapSessionIdSchema>
export type DapFrameInput = z.infer<typeof dapFrameInputSchema>
export type DapControl = z.infer<typeof dapControlSchema>
export type DapSetBreakpointsInput = z.infer<typeof dapSetBreakpointsInputSchema>
export type DapEvaluateInput = z.infer<typeof dapEvaluateInputSchema>
export type DapEvaluateData = z.infer<typeof dapEvaluateDataSchema>
export type IdeEvent = z.infer<typeof ideEventSchema>
