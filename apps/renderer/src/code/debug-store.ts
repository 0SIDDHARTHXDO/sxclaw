/**
 * Debug store (PRDIDE run/debug) — the CODE section's own zustand domain for
 * the Debug Adapter Protocol surface.
 *
 * It owns three things: the breakpoint map (the single source of truth for both
 * the Monaco glyph gutter and a launch request — see {@link ./code-breakpoints}),
 * the live DAP sessions, and the user's watch/console state. Every session row is
 * a REAL main-process event (RULE B): the store never fabricates a session, it
 * only mirrors what `ide-service` reports over `window.desktopApi.dap.onEvent`
 * and returns from launch/attach/control/selectFrame. It subscribes ONCE for the
 * section's lifetime.
 *
 * Breakpoints use workspace-relative paths, which `ide-service` confines to
 * absolute paths against the workspace root before handing them to the adapter.
 * They persist per workspace: the code store folds this map into the saved UI
 * state and calls {@link restoreBreakpoints} when a workspace's layout loads.
 * Editing a condition/logpoint while a session is live is pushed to that
 * session, so the change reaches the real debugger immediately.
 */

import type { DapDotnetStatus, DapNativeStatus, DapSession, DapSessionState, DebugLaunchConfigs, IdeServer } from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError, type OpError } from '../errors/opError'
import type { DebugOp } from './codeErrorModel'
import {
  breakpointsForFile,
  clearFile,
  setBreakpointDetails,
  normalizeBreakpointMap,
  toLaunchGroups,
  toggleBreakpoint as toggleBreakpointLine,
  type BreakpointEntry,
  type BreakpointMap,
  type PersistedBreakpoint
} from './code-breakpoints'

export type DebugControlAction =
  | 'continue' | 'pause' | 'step-over' | 'step-in' | 'step-out' | 'restart' | 'disconnect'

/** The three stepping actions — the only ones a global step key issues. */
export type DebugStepAction = Extract<DebugControlAction, 'step-over' | 'step-in' | 'step-out'>

/** One watch expression and its latest evaluation. */
export interface WatchResult {
  readonly expression: string
  readonly value: string | null
  readonly error: string | null
}

/** A Debug Console entry: what the user asked, or what came back. */
export interface ConsoleEntry {
  readonly kind: 'input' | 'result' | 'error'
  readonly text: string
}

interface DebugState {
  /** Path → sorted breakpoints; the gutter and a launch both read this. */
  readonly breakpoints: BreakpointMap
  /** Live DAP sessions, mirrored from main (never invented here). */
  readonly sessions: readonly DapSession[]
  /** Installed DAP adapters, filtered from the IDE server probe. */
  readonly adapters: readonly IdeServer[]
  readonly launching: boolean
  readonly attaching: boolean
  /** The in-flight control action (or `frame:<id>`), so buttons can disable. */
  readonly busy: string | null
  /** The last failure as a locale-free op id + normalized cause (§31). */
  readonly error: OpError<DebugOp> | null
  /** The breakpoint whose condition/logpoint is being edited. */
  readonly selectedBreakpoint: { readonly path: string; readonly line: number } | null
  readonly watches: readonly string[]
  readonly watchResults: readonly WatchResult[]
  /** Local console history (input/results); adapter output comes from the session. */
  readonly consoleLines: readonly ConsoleEntry[]
  /** .NET readiness read from main (launcher/SDK/runtime/adapter/projects). */
  readonly dotnetStatus: DapDotnetStatus | null
  readonly dotnetLoading: boolean
  /** True once a status probe finished (success or failure); stops auto-retry loops. */
  readonly dotnetChecked: boolean
  readonly dotnetLaunching: boolean
  /** C/C++ readiness read from main (compilers/build systems/adapters/projects). */
  readonly nativeStatus: DapNativeStatus | null
  readonly nativeLoading: boolean
  readonly nativeChecked: boolean
  readonly nativeLaunching: boolean
  /** Flutter/Dart launch through the official adapter. */
  readonly flutterLaunching: boolean
  /** `.vscode/launch.json` configs and refusals, read by MAIN. */
  readonly launchConfigs: DebugLaunchConfigs | null
  readonly launchConfigLoading: boolean
  readonly launchConfigStarting: string | null

  readonly start: () => void
  readonly refresh: () => Promise<void>
  readonly toggleBreakpoint: (path: string, line: number) => void
  readonly clearFileBreakpoints: (path: string) => void
  /** Drop every breakpoint in the workspace (palette "Remove All Breakpoints"). */
  readonly clearAllBreakpoints: () => void
  /** Replace the whole breakpoint map — used when a workspace's saved layout loads. */
  readonly restoreBreakpoints: (breakpoints: Readonly<Record<string, readonly PersistedBreakpoint[]>>) => void
  readonly selectBreakpoint: (path: string, line: number) => void
  /** Persist a condition/logpoint and push it to every live session. */
  readonly updateBreakpoint: (path: string, line: number, details: { readonly condition?: string | null; readonly logMessage?: string | null }) => Promise<void>
  readonly launch: (program: string, stopOnEntry: boolean) => Promise<void>
  readonly refreshLaunchConfigs: () => Promise<void>
  readonly launchFromConfig: (name: string) => Promise<void>
  /** Attach to `NNNN` (port) or a `ws://` loopback inspector URL. */
  readonly attach: (target: string) => Promise<void>
  readonly control: (session: DapSession, action: DebugControlAction) => Promise<void>
  /**
   * One entry point for the F5 / palette "Start · Continue" key: resume the
   * paused session if there is one, otherwise do nothing while a session is
   * already live, otherwise launch `program`.
   */
  readonly startOrContinue: (program: string | null) => Promise<void>
  /** Step the paused session (F10 / F11 / Shift+F11); a no-op when none is stopped. */
  readonly step: (action: DebugStepAction) => Promise<void>
  /** Disconnect the session a global key targets — the stopped one, else the newest live one. */
  readonly stopActive: () => Promise<void>
  readonly inspectThreads: (session:DapSession, threadId?:number) => Promise<boolean>
  readonly selectFrame: (session: DapSession, frameId: number, variablesReference?: number | null) => Promise<void>
  readonly addWatch: (expression: string) => void
  readonly removeWatch: (expression: string) => void
  /** Evaluate one console expression against the current session/frame. */
  readonly evaluateConsole: (expression: string) => Promise<void>
  /** Read the real .NET toolchain/adapter state; never cached beyond the call. */
  readonly refreshDotnet: () => Promise<void>
  /** Build (as a managed task) and launch a C# project under NetCoreDbg. */
  readonly launchDotnet: (input: {
    readonly mixed?: boolean
    readonly portableJit?: boolean
    readonly args?: string[]
    readonly project: string
    readonly configuration: 'Debug' | 'Release'
    readonly build: boolean
    readonly stopOnEntry: boolean
  }) => Promise<void>
  /** Read the real C/C++ toolchain and adapter state. */
  readonly refreshNative: () => Promise<void>
  /** Build (CMake) and launch a native target under LLDB-DAP or GDB. */
  readonly launchNative: (input: {
    readonly args?: string[]
    readonly adapterId?: 'lldb-dap' | 'gdb'
    readonly project: string | null
    readonly executable: string | null
    readonly target: string | null
    readonly configuration?: 'Debug' | 'Release'
    readonly generator?: 'auto' | 'Ninja' | 'Ninja Multi-Config' | 'Visual Studio 17 2022'
    readonly build: boolean
    readonly stopOnEntry: boolean
  }) => Promise<void>
  /** Debug a Flutter app on ONE device through the official Flutter DAP adapter. */
  readonly launchFlutter: (input: {
    readonly project: string
    readonly target: string
    readonly deviceId: string
    readonly stopOnEntry: boolean
  }) => Promise<void>
  /** The adapter's documented custom requests for a live Flutter session. */
  readonly flutterCommand: (session: DapSession, command: 'hotReload' | 'hotRestart') => Promise<void>
  readonly dismissError: () => void
}

let started = false

/** Replace the session with the same id, or append it — keeps one row per id. */
const TERMINAL_SESSION_STATES: readonly DapSessionState[] = ['exited', 'failed', 'disconnected']

const upsertSession = (sessions: readonly DapSession[], session: DapSession): DapSession[] => {
  const existing = sessions.find((candidate) => candidate.id === session.id)
  // A reply captured before the target exited can arrive after the terminal event.
  // The event wins; a finished row is never resurrected by a stale control/launch reply.
  if (existing !== undefined && TERMINAL_SESSION_STATES.includes(existing.state) && !TERMINAL_SESSION_STATES.includes(session.state)) {
    return [...sessions]
  }
  return [...sessions.filter((candidate) => candidate.id !== session.id), session]
}

/**
 * Launch/attach responses can be delivered AFTER newer streaming events for the same
 * session (the target may stop, run or exit while the IPC reply is in flight). The
 * events are authoritative; a reply only seeds a row the event channel has not seen.
 */
const seedLaunchSession = (sessions: readonly DapSession[], session: DapSession): DapSession[] =>
  sessions.some((candidate) => candidate.id === session.id) ? [...sessions] : [...sessions, session]

const dapAdapters = (servers: readonly IdeServer[]): IdeServer[] =>
  servers.filter((server) => server.kind === 'dap')

/** States in which a session is doing something a "stop" can still disconnect. */
const LIVE_STATES: readonly DapSessionState[] = ['starting', 'launching', 'running', 'stopped']

/**
 * The session a global debug key (F5/Shift+F5/step) acts on when the user
 * hasn't clicked a specific row: a paused (`stopped`) session first — that's
 * what continue/step target — else the most recently reported live one.
 */
const primarySession = (sessions: readonly DapSession[]): DapSession | null =>
  sessions.find((session) => session.state === 'stopped')
  ?? [...sessions].reverse().find((session) => LIVE_STATES.includes(session.state))
  ?? null

/** The debugger SXCLAW ships for Node attach; used when the probe lists it. */
const NODE_INSPECTOR_ID = 'node-inspector'

export const useDebugStore = create<DebugState>((set, get) => {
  /** Guards a stale watch evaluation from overwriting a newer stop's results. */
  let watchGeneration = 0
  let inspection: {session:string; frame:number} | undefined
  function focusedFrame(session:DapSession) {
    return (inspection?.session===session.id && session.stackFrames.find(f=>f.id===inspection?.frame)) || session.stackFrames[0]
  }

  const pushConsole = (entry: ConsoleEntry): void => {
    set((state) => ({ consoleLines: [...state.consoleLines, entry].slice(-100) }))
  }

  const queued = new Map<string, Set<string>>()
  async function syncFile(path: string, only?: string): Promise<void> {
    const breakpoints = (get().breakpoints[path] ?? []).map(({line, condition, logMessage}) => ({line, condition, logMessage}))
    await Promise.all(get().sessions.map(async session => {
      if (only && session.id !== only) return
      if (session.state === 'starting' || session.state === 'launching') {
        const paths = queued.get(session.id) ?? new Set<string>()
        queued.set(session.id, paths.add(path))
        return
      }
      if (session.state !== 'stopped' && session.state !== 'running') return
      try {
        const result = await window.desktopApi.dap.setBreakpoints({sessionId: session.id, path, breakpoints})
        if (!result.ok) set({ error: opError('breakpoints', result.error) })
        // The streaming event owns state and frame changes during this request.
        else set(state => ({sessions: state.sessions.map(current =>
          current.id === session.id ? {...current, breakpoints: result.data.breakpoints} : current)}))
      } catch (error) {
        set({error: opError('breakpoints', {code:'DAP_BREAKPOINT_WRITE', message: error instanceof Error ? error.message : String(error)})})
      }
    }))
  }

  const refreshWatches = async (session: DapSession): Promise<void> => {
    const watches = get().watches
    if (watches.length === 0) return
    const generation = ++watchGeneration
    const frame = focusedFrame(session)
    const results = await Promise.all(watches.map(async (expression): Promise<WatchResult> => {
      const result = await window.desktopApi.dap.evaluate({
        sessionId: session.id,
        expression,
        frameId: frame?.id ?? null
      })
      return result.ok
        ? { expression, value: result.data.result, error: null }
        : { expression, value: null, error: `${result.error.code}: ${result.error.message}` }
    }))
    if (generation === watchGeneration) set({ watchResults: results })
  }

  return {
    breakpoints: {},
    sessions: [],
    adapters: [],
    launching: false,
    attaching: false,
    busy: null,
    error: null,
    selectedBreakpoint: null,
    watches: [],
    watchResults: [],
    consoleLines: [],
    dotnetStatus: null,
    dotnetLoading: false,
    dotnetChecked: false,
    dotnetLaunching: false,
    nativeStatus: null,
    nativeLoading: false,
    nativeChecked: false,
    nativeLaunching: false,
    flutterLaunching: false,
    launchConfigs: null,
    launchConfigLoading: false,
    launchConfigStarting: null,

    start: () => {
      if (started) return
      started = true
      void get().refresh()
      // One subscription for the section's lifetime. The dap event channel also
      // carries 'servers' refreshes, so adapter availability stays live too.
      window.desktopApi.dap.onEvent((event) => {
        if (event.type === 'dap') {
          const previous = get().sessions.find(row => row.id === event.session.id)
          if (event.session.state !== 'stopped' || !event.session.stackFrames.length ||
            previous?.threadInspection?.selected !== event.session.threadInspection?.selected) {
            if (inspection?.session === event.session.id) inspection = undefined
            watchGeneration++
          }
          set((state) => ({ sessions: upsertSession(state.sessions, event.session) }))
          if (event.session.state !== 'starting' && event.session.state !== 'launching') {
            const paths = queued.get(event.session.id)
            queued.delete(event.session.id)
            paths?.forEach(path => void syncFile(path, event.session.id))
          }
          if (event.session.state === 'stopped' && event.session.stackFrames.length) void refreshWatches(event.session)
        } else if (event.type === 'dap-removed') {
          queued.delete(event.sessionId)
          set((state) => ({ sessions: state.sessions.filter((session) => session.id !== event.sessionId) }))
        } else if (event.type === 'servers') {
          set({ adapters: dapAdapters(event.servers.servers) })
        }
      })
    },

    refresh: async () => {
      const [probe, list] = await Promise.all([
        window.desktopApi.ide.probeServers(),
        window.desktopApi.dap.listSessions()
      ])
      if (probe.ok) set({ adapters: dapAdapters(probe.data.servers) })
      if (list.ok) {
        // A refresh snapshot can be captured before a session stops/runs/exits and
        // delivered after that event. Merge instead of replacing; terminal local
        // state wins, and a newly launched row is never dropped by a stale list.
        set((state) => ({
          sessions: list.data.sessions.reduce((sessions, session) => upsertSession(sessions, session), state.sessions)
        }))
      }
    },

    toggleBreakpoint: (path, line) => {
      set((state) => ({ breakpoints: toggleBreakpointLine(state.breakpoints, path, line), error: null }))
      void syncFile(path)
    },

    clearFileBreakpoints: (path) => {
      set((state) => ({ breakpoints: clearFile(state.breakpoints, path), error: null }))
      void syncFile(path)
    },

    clearAllBreakpoints: () => {
      const paths = Object.keys(get().breakpoints)
      set({ breakpoints: {}, error: null })
      paths.forEach(path => void syncFile(path))
    },

    restoreBreakpoints: (breakpoints) => set({ breakpoints: normalizeBreakpointMap(breakpoints) }),

    selectBreakpoint: (path, line) => set({ selectedBreakpoint: { path, line } }),

    updateBreakpoint: async (path, line, details) => {
      set((state) => ({ breakpoints: setBreakpointDetails(state.breakpoints, path, line, details), error: null }))
      await syncFile(path)
    },

    launch: async (program, stopOnEntry) => {
      const trimmed = program.trim()
      if (trimmed.length === 0) return
      set({ launching: true, error: null })
      try {
        // The adapter probe is async and can still be in flight when the view paints.
        // Wait for it once instead of sending an empty adapter id (which the preload
        // schema correctly refuses) and leaving the button stuck on "Launching".
        let adapters = get().adapters
        if (!adapters.some((server) => server.available)) {
          try {
            await get().refresh()
          } catch {
            // refresh() already leaves the last known list; the checks below decide.
          }
          adapters = get().adapters
        }
        const language = /\.py$/iu.test(trimmed) ? 'python' : /\.java$/iu.test(trimmed) ? 'java' : /\.kt$/iu.test(trimmed) ? 'kotlin' : /\.[cm]?[jt]sx?$/iu.test(trimmed) ? 'javascript' : null
        const preferred = language === 'java' || language === 'kotlin' ? 'jvm-jdi' : language === 'python' ? 'debugpy' : NODE_INSPECTOR_ID
        const adapterId = adapters.find(server => server.available && server.id === preferred)?.id
          ?? adapters.find(server => server.available && language !== null && server.languages.includes(language))?.id
          ?? ''
        if (adapterId.length === 0) {
          set({
            error: opError('launch', {
              code: 'E-DAP-ADAPTER-MISSING',
              message: 'No debug adapter is available for this file type yet. Check the Debug panel adapter status, install the required runtime, or use Attach for Node.'
            })
          })
          return
        }
        const result = await window.desktopApi.dap.launch({
          adapterId,
          program: trimmed,
          args: [],
          stopOnEntry,
          breakpoints: toLaunchGroups(get().breakpoints)
        })
        if (result.ok) set((state) => ({ sessions: seedLaunchSession(state.sessions, result.data) }))
        else set({ error: opError('launch', result.error) })
      } catch (caught) {
        set({
          error: opError('launch', {
            code: 'E-DAP-LAUNCH',
            message: caught instanceof Error ? caught.message : String(caught)
          })
        })
      } finally {
        set({ launching: false })
      }
    },

    refreshLaunchConfigs: async () => {
      set({ launchConfigLoading: true })
      const result = await window.desktopApi.dap.launchConfigs()
      if (result.ok) set({ launchConfigs: result.data, launchConfigLoading: false, error: null })
      else set({
        launchConfigs: { configs: [], skipped: [] },
        launchConfigLoading: false,
        error: opError('launch', result.error)
      })
    },

    launchFromConfig: async (name) => {
      set({ launchConfigStarting: name, error: null })
      try {
        const result = await window.desktopApi.dap.launchConfig({ name, breakpoints: toLaunchGroups(get().breakpoints) })
        if (result.ok) set((state) => ({ sessions: seedLaunchSession(state.sessions, result.data) }))
        else set({ error: opError('launch', result.error) })
      } catch (caught) {
        set({
          error: opError('launch', {
            code: 'E-DAP-LAUNCH',
            message: caught instanceof Error ? caught.message : String(caught)
          })
        })
      } finally {
        set({ launchConfigStarting: null })
      }
    },

    attach: async (target) => {
      const trimmed = target.trim()
      if (trimmed.length === 0) {
        set({ error: opError('attach', { code: 'E-DAP-ATTACH-TARGET', message: 'Enter an inspector port (for example 9229) or the full ws:// loopback URL.' }) })
        return
      }
      set({ attaching: true, error: null })
      const isPort = /^\d+$/u.test(trimmed)
      const adapterId = get().adapters.find((server) => server.available && server.id === NODE_INSPECTOR_ID)?.id
        ?? NODE_INSPECTOR_ID
      const result = await window.desktopApi.dap.attach({
        adapterId,
        port: isPort ? Number(trimmed) : null,
        url: isPort ? null : trimmed,
        breakpoints: toLaunchGroups(get().breakpoints)
      })
      if (result.ok) set((state) => ({ sessions: seedLaunchSession(state.sessions, result.data) }))
      else set({ error: opError('attach', result.error) })
      set({ attaching: false })
    },

    control: async (session, action) => {
      set({ busy: action, error: null })
      const result = await window.desktopApi.dap.control({ sessionId: session.id, action })
      if (result.ok) {
        if (action === 'restart') {
          // Restart returns the NEW session; the old row is already gone via
          // `dap-removed`, so replace rather than append a duplicate.
          set((state) => ({
            sessions: [...state.sessions.filter((candidate) => candidate.id !== session.id), result.data],
            watchResults: []
          }))
          void refreshWatches(result.data)
        } else {
          set((state) => ({ sessions: upsertSession(state.sessions, result.data) }))
        }
      } else {
        set({ error: opError('control', result.error) })
      }
      set({ busy: null })
    },

    startOrContinue: async (program) => {
      const sessions = get().sessions
      const paused = sessions.find((session) => session.state === 'stopped')
      if (paused !== undefined) {
        await get().control(paused, 'continue')
        return
      }
      // A session that's already starting/launching/running has nothing to start.
      const alreadyLive = sessions.some(
        (session) => session.state === 'starting'
          || session.state === 'launching'
          || session.state === 'running'
      )
      if (alreadyLive) return
      const { useCodeStore } = await import('./code-store')
      const workspace = useCodeStore.getState()
      const kind = workspace.profile?.primaryKind
      if (kind === 'cpp' || kind === 'c' || kind === 'csharp') {
        const { launchDesktop } = await import('./desktop-launch')
        await launchDesktop('debug', program)
        return
      }
      if (workspace.profile?.hasFlutter || workspace.profile?.hasAndroid) {
        workspace.setSidebarTab('debug')
        return
      }
      const trimmed = program?.trim() ?? ''
      if (trimmed.length > 0) await get().launch(trimmed, false)
    },

    step: async (action) => {
      // Stepping only means anything against a paused session.
      const paused = get().sessions.find((session) => session.state === 'stopped')
      if (paused !== undefined) await get().control(paused, action)
    },

    stopActive: async () => {
      const target = primarySession(get().sessions)
      if (target !== null) await get().control(target, 'disconnect')
    },

    inspectThreads: async (session,threadId) => {
      if (get().busy || session.state !== 'stopped' || (threadId !== undefined && !session.threadInspection)) return false
      set({busy:'threads',error:null})
      try {
        const result = await window.desktopApi.dap.control(threadId === undefined
          ? {action:'inspect-threads',sessionId:session.id}
          : {action:'select-thread',sessionId:session.id,snapshotId:session.threadInspection!.id,threadId})
        if (!result.ok) {
          set({error:opError('frame',result.error)})
          return false
        }
        // DAP events are authoritative. A control reply can arrive after resume.
        return true
      } finally { set({busy:null}) }
    },

    selectFrame: async (session, frameId, variablesReference = null) => {
      set({ busy: `frame:${frameId}` })
      const result = await window.desktopApi.dap.selectFrame({
        sessionId: session.id,
        frameId,
        variablesReference
      })
      if (result.ok) {
        inspection = {session:session.id,frame:frameId}
        set((state) => ({ sessions: upsertSession(state.sessions, result.data) }))
        void refreshWatches(result.data)
      } else {
        set({ error: opError('frame', result.error) })
      }
      set({ busy: null })
    },

    addWatch: (expression) => {
      const trimmed = expression.trim()
      if (trimmed.length === 0 || get().watches.includes(trimmed)) return
      set((state) => ({
        watches: [...state.watches, trimmed],
        watchResults: [...state.watchResults, { expression: trimmed, value: null, error: null }]
      }))
      const paused = get().sessions.find((session) => session.state === 'stopped')
      if (paused !== undefined) void refreshWatches(paused)
    },

    removeWatch: (expression) => {
      set((state) => ({
        watches: state.watches.filter((candidate) => candidate !== expression),
        watchResults: state.watchResults.filter((candidate) => candidate.expression !== expression)
      }))
    },

    evaluateConsole: async (expression) => {
      const trimmed = expression.trim()
      if (trimmed.length === 0) return
      pushConsole({ kind: 'input', text: trimmed })
      // The console targets the same session the global keys do; it must be live.
      const session = primarySession(get().sessions)
      if (session === null) {
        pushConsole({ kind: 'error', text: 'No live debug session.' })
        return
      }
      const frame = session.state === 'stopped' ? focusedFrame(session) : undefined
      const result = await window.desktopApi.dap.evaluate({
        sessionId: session.id,
        expression: trimmed,
        frameId: frame?.id ?? null
      })
      if (result.ok) pushConsole({ kind: 'result', text: result.data.result })
      else pushConsole({ kind: 'error', text: `${result.error.code}: ${result.error.message}` })
    },

    refreshDotnet: async () => {
      set({ dotnetLoading: true })
      const result = await window.desktopApi.dap.dotnetStatus()
      if (result.ok) set({ dotnetStatus: result.data })
      else set({ dotnetStatus: null, error: opError('dotnet', result.error) })
      set({ dotnetLoading: false, dotnetChecked: true })
    },

    launchDotnet: async (input) => {
      set({ dotnetLaunching: true, error: null })
      const result = await window.desktopApi.dap.launchDotnet({
        mixed:input.mixed===true,
        ...(input.portableJit ? {portableJit:true} : {}),
        project: input.project,
        configuration: input.configuration,
        build: input.build,
        args: input.args ?? [],
        stopOnEntry: input.stopOnEntry,
        breakpoints: toLaunchGroups(get().breakpoints)
      })
      if (result.ok) set((state) => ({ sessions: seedLaunchSession(state.sessions, result.data) }))
      else set({ error: opError('dotnet', result.error) })
      set({ dotnetLaunching: false })
    },

    refreshNative: async () => {
      set({ nativeLoading: true })
      const result = await window.desktopApi.dap.nativeStatus()
      if (result.ok) set({ nativeStatus: result.data })
      else set({ nativeStatus: null, error: opError('native', result.error) })
      set({ nativeLoading: false, nativeChecked: true })
    },

    launchNative: async (input) => {
      set({ nativeLaunching: true, error: null })
      const result = await window.desktopApi.dap.launchNative({
        project: input.project,
        executable: input.executable,
        target: input.target,
        ...(input.configuration === undefined ? {} : { configuration: input.configuration }),
        ...(input.generator === undefined ? {} : { generator: input.generator }),
        args: input.args ?? [],
        ...(input.adapterId ? {adapterId:input.adapterId} : {}),
        stopOnEntry: input.stopOnEntry,
        build: input.build,
        breakpoints: toLaunchGroups(get().breakpoints)
      })
      if (result.ok) set((state) => ({ sessions: seedLaunchSession(state.sessions, result.data) }))
      else set({ error: opError('native', result.error) })
      set({ nativeLaunching: false })
    },

    launchFlutter: async (input) => {
      set({ flutterLaunching: true, error: null })
      const result = await window.desktopApi.dap.launchFlutter({
        project: input.project,
        target: input.target,
        deviceId: input.deviceId,
        stopOnEntry: input.stopOnEntry,
        args: [],
        breakpoints: toLaunchGroups(get().breakpoints)
      })
      if (result.ok) set((state) => ({ sessions: seedLaunchSession(state.sessions, result.data) }))
      else set({ error: opError('flutter', result.error) })
      set({ flutterLaunching: false })
    },

    flutterCommand: async (session, command) => {
      set({ busy: command, error: null })
      const result = await window.desktopApi.dap.flutterCommand({ sessionId: session.id, command })
      if (result.ok) set((state) => ({ sessions: upsertSession(state.sessions, result.data) }))
      else set({ error: opError('flutter', result.error) })
      set({ busy: null })
    },

    dismissError: () => set({ error: null })
  }
})

/** Selector helper: the breakpoints for one file. */
export const selectBreakpointEntries = (state: DebugState, path: string): readonly BreakpointEntry[] =>
  breakpointsForFile(state.breakpoints, path)
