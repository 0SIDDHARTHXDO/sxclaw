/**
 * Code section state (PRDIDE §11.2 — workspace domain store).
 *
 * One store owns the Code workspace surface: the shared workspace pointer,
 * recents, explorer layout, and the tab list. File *contents* live in a
 * cache keyed by relative path so a tab switch never re-reads disk, and the
 * watcher event stream invalidates that cache from the outside in.
 *
 * Layout + tabs persist per workspace through `codefs.setUiState`
 * (debounced), which is why the store needs the active recents-row id.
 */

import type {
  CodeFileInspection,
  CodeFsEntry,
  CodeLayoutPreset,
  CodeProjectDescriptor,
  CodeProjectGraph,
  CodeProjectTemplate,
  CodeRecentWorkspace,
  CodeState,
  CodeUiState,
  CodeViewState,
  SxError,
  Workspace
} from '@openassist/shared-contracts'
import { sxclawProjectMetadataSchema } from '@openassist/shared-contracts'
import { toSxError } from '@openassist/shared-contracts'
import { create } from 'zustand'
import { sameWorkspace } from './run-editor-file'
import { clampPanelSize } from '../panel-size'
import { workspaceError, type WorkspaceError } from './codeErrorModel'
import * as tabOps from './tab-operations'
import { getDesignerDirtyCount } from '../window-close-bridge'
import { useDebugStore } from './debug-store'
import {
  closeInSplit,
  openInSplit,
  pruneSplit,
  remapSplit,
  reorderInSplit,
  setSplitActive,
  type SplitGroup,
  type SplitOrientation
} from './editor-split'
import { initialWorkspaceLayout, layoutPresetValues } from './layout-presets'
import { TEMPLATE_ORDER, TEMPLATE_WORKFLOW } from './project-template-copy'
import { parsePinnedIds, togglePinned } from './project-library'
import { PINNED_VIEWS_STORAGE_KEY, parsePinnedViewKeys, togglePinnedView } from './extension-ui'
import {
  deriveWorkspaceProfile,
  parseToolOverrides,
  type ActivityTab,
  type ToolOverride,
  type ToolOverrides,
  type WorkspaceProfile
} from './workspace-profile'

export interface OpenFileState {
  readonly content: string
  readonly hash: string
  readonly sizeBytes: number
  readonly modifiedAt: number
  readonly secretGuarded: boolean
}

/**
 * The result of a drag-move (FR-CODE-010). `dirty` is a deliberate refusal —
 * an affected tab has unsaved edits and moving it would strand that content —
 * so the caller can tell the user to save first rather than losing work.
 */
export type CodeMoveOutcome =
  | { readonly ok: true; readonly entry: CodeFsEntry }
  | { readonly ok: false; readonly reason: 'dirty' }
  | { readonly ok: false; readonly reason: 'error'; readonly error: SxError }

/**
 * The result of a "New Project" scaffold (FR-CODE-004). `cancelled` is the
 * clean path where the user dismissed the native folder picker — the UI closes
 * the dialog without an error banner. `error` carries the service's failure,
 * normalized to the §31 SxError (e.g. the destination already exists and is not
 * empty) for the dialog's error card — never a bare string.
 */
export type CodeCreateProjectOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly cancelled: true }
  | { readonly ok: false; readonly cancelled: false; readonly error: SxError }

/**
 * Outcome of a clone (FR-CODE-003), shaped exactly like the new-project flow:
 * `ok` once the cloned checkout is loaded, `cancelled` when the folder picker
 * was dismissed (a quiet no-op), or the service failure as a §31 SxError for the
 * dialog's error card (bad URL, destination not empty, git missing, remote
 * unreachable).
 */
export type CodeCloneOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly cancelled: true }
  | { readonly ok: false; readonly cancelled: false; readonly error: SxError }

interface CodeStoreState {
  readonly hydrated: boolean
  readonly workspaceRevision: number
  readonly workspace: Workspace | null
  readonly recents: readonly CodeRecentWorkspace[]
  /** Locally persisted pinned projects (ids from recents). */
  readonly pinnedRecentIds: readonly string[]
  /** Recents-row id for the active workspace; null when unknown/absent. */
  readonly activeRecentId: string | null
  /** Built-in tool id or a contributed container (`ext.<id>`); validated on persistence. */
  readonly sidebarTab: string
  /** Last applied named layout; null when the user has changed the layout manually. */
  readonly layoutPreset: CodeLayoutPreset | null
  /** Adaptive workspace profile from the REAL detected projects; null until loaded. */
  readonly profile: WorkspaceProfile | null
  readonly profileLoading: boolean
  /** Per-tool auto/show/hide overrides (persisted locally, not in the workspace row). */
  readonly toolOverrides: ToolOverrides
  /** Pinned contributed containers/views (`extensionId.container` / `extensionId::view`). */
  readonly pinnedViewKeys: readonly string[]
  readonly sidebarSide: 'left' | 'right'
  readonly sidebarWidth: number
  readonly sidebarCollapsed: boolean
  readonly bottomCollapsed: boolean
  readonly bottomHeight: number
  readonly bottomTab: 'terminal' | 'problems' | 'tasks' | 'tests' | 'build' | 'output'
  readonly aiDockCollapsed: boolean
  readonly aiDockWidth: number
  readonly openTabs: readonly string[]
  readonly activeTab: string | null
  /**
   * Pinned tabs (FR-CODE-014). Held as a set-like list kept as a contiguous
   * prefix of `openTabs`; persisted per workspace so pins survive a restart, and
   * protected (with dirty tabs) from every bulk-close operation.
   */
  readonly pinnedTabs: readonly string[]
  /**
   * Most-recently-used tab order, most recent first (FR-CODE-014). Ephemeral —
   * it drives the Ctrl+Tab switcher and the next-active choice after a close, so
   * it is rebuilt on restore rather than persisted.
   */
  readonly mruOrder: readonly string[]
  /**
   * Editor split view (FR-CODE-015). Null when there is a single editor group.
   * A split is a SECOND view over a subset of the open tabs — the store keeps
   * the invariant `split.tabs ⊆ openTabs`, so a file shown in the split is
   * always also a primary tab. That leaves model lifetime and unsaved-edit
   * safety entirely with `openTabs`: closing a file in the split removes only
   * that view, never the content. Ephemeral (not persisted) in v1.
   */
  readonly split: SplitGroup | null
  /** Which group Ctrl+S / the palette save target — 'primary' unless the split is focused. */
  readonly focusedGroup: 'primary' | 'secondary'
  readonly fileCache: Readonly<Record<string, OpenFileState>>
  /** Bumped on every watcher event so the explorer refetches visible dirs. */
  readonly treeVersion: number
  /** The last workspace/file failure as a locale-free op id (+ the file it concerned)
   *  and a normalized cause (§31). The workspace view localizes it into the shared
   *  ErrorAnatomy card — never a raw string. */
  readonly lastError: WorkspaceError | null
  /** Paths with unsaved edits (PHASE 3). Tabs restore clean after restart. */
  readonly dirty: Readonly<Record<string, true>>
  /** Set while a save hit E-CODE-CONFLICT and the user has not decided. */
  readonly conflictPath: string | null
  /**
   * Monotonic save signal. The command palette (and any surface without a
   * handle on the editor host) increments it via `requestSaveActive`; the
   * editor host watches it and saves the active tab. It starts at 0 so the
   * host can ignore the initial value.
   */
  readonly saveNonce: number
  /**
   * Monotonic close signal for the active tab. The palette bumps it via
   * `requestCloseActive`; the editor host closes the active tab through its
   * dirty-guard (so an unsaved tab still prompts, never discards silently).
   */
  readonly closeActiveNonce: number
  /**
   * Monotonic toggle-breakpoint signal. The palette bumps it via
   * `requestToggleBreakpoint` (it has no cursor of its own); the editor host
   * watches it and toggles a breakpoint on the active editor's cursor line.
   */
  readonly toggleBreakpointNonce: number

  readonly hydrate: () => Promise<void>
  readonly applyState: (state: CodeState) => void
  readonly noteTreeEvent: () => void
  readonly openFolder: (path?: string) => Promise<string | null>
  /**
   * Scaffold a new project from a built-in template (FR-CODE-004) and open it.
   * Resolves `{ ok: true }` once the fresh workspace is loaded, `{ cancelled }`
   * when the folder picker was dismissed, or an error message otherwise.
   */
  readonly createProject: (template: CodeProjectTemplate, name: string, openInNewWindow?: boolean, recordBrief?: string) => Promise<CodeCreateProjectOutcome>
  /**
   * Clone a git repository (FR-CODE-003) and open the checkout. `folderName` is
   * optional — an empty string lets main derive it from the URL. Resolves the
   * same three-way outcome as {@link createProject}.
   */
  readonly cloneRepository: (url: string, folderName: string) => Promise<CodeCloneOutcome>
  readonly closeFolder: () => Promise<void>
  readonly removeRecent: (workspaceId: string) => Promise<void>
  readonly togglePinRecent: (workspaceId: string) => void
  readonly setSidebarTab: (tab: string) => void
  /** Re-read the workspace's real projects so tool visibility stays adaptive. */
  readonly refreshProfile: () => Promise<void>
  /** Apply a named layout preset (existing panels only) and persist it. */
  readonly applyLayoutPreset: (preset: CodeLayoutPreset) => void
  /** Customize one activity tool: auto (capability), always show, or hide. */
  readonly setToolOverride: (tab: string, override: ToolOverride) => void
  readonly togglePinnedViewKey: (key: string) => void
  readonly setSidebarWidth: (width: number) => void
  readonly toggleSidebar: () => void
  readonly toggleBottom: () => void
  readonly setBottomHeight: (height: number) => void
  readonly setBottomTab: (tab: 'terminal' | 'problems' | 'tasks' | 'tests' | 'build' | 'output') => void
  readonly toggleAIDock: () => void
  /** Force the AI dock open (idempotent) — used by "Ask AI to Fix" (FR-CODE-030). */
  readonly openAIDock: () => void
  readonly setAIDockWidth: (width: number) => void
  /** Problems → editor jump: consumed (and cleared) by the editor host. */
  readonly pendingReveal: { readonly path: string; readonly line: number; readonly column: number } | null
  readonly requestReveal: (path: string, line: number, column: number) => Promise<void>
  readonly clearReveal: () => void
  /**
   * "The AI just wrote here" flash: the patch store raises it the moment an
   * apply really writes files, and the editor host paints the changed ranges
   * green for one fade cycle. Ranges are 1-based inclusive new-file lines from
   * the applied patch's hunks; an empty array means the whole file pulses (the
   * patch had no hunk-level ranges — e.g. a create).
   */
  readonly aiFlash: { readonly path: string; readonly ranges: ReadonlyArray<{ readonly start: number; readonly end: number }>; readonly nonce: number } | null
  readonly flashAiWrite: (path: string, ranges?: ReadonlyArray<{ readonly start: number; readonly end: number }>) => void
  readonly clearAiFlash: () => void
  /** Live editor selection, published by the Monaco host (null when empty). */
  readonly editorSelection: {
    readonly path: string
    readonly text: string
    readonly lineCount: number
    readonly startLine: number
    readonly endLine: number
  } | null
  readonly setEditorSelection: (selection: {
    path: string
    text: string
    lineCount: number
    startLine: number
    endLine: number
  } | null) => void
  /** The live cursor (1-based Ln/Col) for the status bar; null when no editor. */
  readonly cursorPosition: { readonly lineNumber: number; readonly column: number } | null
  readonly setCursorPosition: (position: { readonly lineNumber: number; readonly column: number } | null) => void
  /** The REAL Monaco language id of the active tab (extension-aware); null when closed. */
  readonly activeLanguage: string | null
  readonly setActiveLanguage: (language: string | null) => void
  /** Per-file cursor/selection/scroll, persisted with the workspace layout. */
  readonly viewStates: Record<string, CodeViewState>
  readonly setViewState: (path: string, state: CodeViewState) => void
  /** Actionable read failure per open tab (missing/unreadable source), never a silent blank. */
  readonly fileErrors: Record<string, string | CodeFileInspection>
  readonly retryFile: (path: string) => Promise<string | null>
  readonly openFile: (path: string) => Promise<string | null>
  readonly closeTab: (path: string) => void
  readonly setActiveTab: (path: string) => void
  /** Pin or unpin a tab (FR-CODE-014); pinned tabs float to the strip's front. */
  readonly togglePinTab: (path: string) => void
  /** Drag-reorder: move `from` onto `to`, keeping pinned tabs a contiguous prefix. */
  readonly reorderTab: (from: string, to: string) => void
  /** Close every tab but `keep` (pinned and dirty tabs are preserved). */
  readonly closeOtherTabs: (keep: string) => void
  /** Close every tab to the right of `from` (pinned and dirty tabs are preserved). */
  readonly closeTabsToRight: (from: string) => void
  /** Close every tab (pinned and dirty tabs are preserved). */
  readonly closeAllTabs: () => void
  /**
   * Split the editor (FR-CODE-015): open the active tab in a second group to
   * the right ('horizontal') or below ('vertical'), focusing the split.
   */
  readonly splitActiveTab: (orientation: SplitOrientation) => void
  /** Add an already-open tab to the split view (drag a primary tab into it). */
  readonly addToSplit: (path: string) => void
  /** Focus a tab inside the split group. */
  readonly setSplitActiveTab: (path: string) => void
  /** Reorder tabs within the split group (drag). */
  readonly reorderSplitTab: (from: string, to: string) => void
  /** Remove a tab from the split view (the file stays open in the primary group). */
  readonly closeSplitTab: (path: string) => void
  /** Collapse the split back to a single editor group. */
  readonly closeSplit: () => void
  /** Record which group holds focus, so a global save targets the right editor. */
  readonly setFocusedGroup: (group: 'primary' | 'secondary') => void
  /**
   * Move an entry into another directory (FR-CODE-010, explorer drag-move).
   * Refuses when any affected open tab is dirty (returns `reason: 'dirty'`) so
   * unsaved work is never stranded, and otherwise remaps `openTabs`,
   * `activeTab`, and the file cache from the old paths to the new ones.
   */
  readonly moveEntry: (sourcePath: string, toDir: string) => Promise<CodeMoveOutcome>
  readonly reloadFile: (path: string) => Promise<void>
  readonly dismissError: () => void
  readonly markDirty: (path: string) => void
  readonly clearDirty: (path: string) => void
  readonly saveFile: (path: string, content: string, options?: { overwrite?: boolean }) => Promise<'saved' | 'conflict' | 'error'>
  readonly resolveConflict: (mode: 'reload' | 'overwrite', content: string) => Promise<void>
  readonly dismissConflict: () => void
  /** Ask the editor host to save the active tab (used by the command palette). */
  readonly requestSaveActive: () => void
  /** E14.1: the editor host saves then runs the active file (0 = never asked). */
  readonly runFileNonce: number
  readonly requestRunFile: () => void
  /** Bumped after an ad-hoc run starts so the Tasks panel re-reads the real run list. */
  readonly tasksRefreshNonce: number
  readonly requestTasksRefresh: () => void
  /** The last "Run current file" refusal, shown in the editor (null = none). */
  readonly runFileError: string | null
  readonly retryRun: (() => void | Promise<void>) | null
  readonly setRunFileError: (message: string | null, retryRun?: () => void | Promise<void>) => void
  /** Ask the editor host to close the active tab through its dirty-guard. */
  readonly requestCloseActive: () => void
  /** Ask the editor host to toggle a breakpoint on the active editor's cursor line. */
  readonly requestToggleBreakpoint: () => void
}

const DEFAULT_UI_STATE: CodeUiState = {
  sidebarTab: 'explorer',
  layoutPreset: null,
  sidebarSide: 'left',
  sidebarWidth: 272,
  sidebarCollapsed: false,
  openTabs: [],
  activeTab: null,
  pinnedTabs: [],
  bottomCollapsed: true,
  bottomHeight: 260,
  bottomTab: 'terminal',
  aiDockCollapsed: true,
  aiDockWidth: 460,
  viewStates: {},
  breakpoints: {}
}

let persistTimer: number | undefined
let profileGeneration = 0
const TOOL_PREFS_KEY = 'sxclaw.code.tools.v1'
const PINNED_KEY = 'sxclaw.code.pinned.v1'

/** Per-user tool visibility overrides; a malformed value falls back to adaptive defaults. */
const readToolOverrides = (): ToolOverrides => {
  try {
    return parseToolOverrides(JSON.parse(window.localStorage.getItem(TOOL_PREFS_KEY) ?? '{}'))
  } catch {
    return {}
  }
}

const readPinnedViewKeys = (): readonly string[] => {
  try {
    return parsePinnedViewKeys(window.localStorage.getItem(PINNED_VIEWS_STORAGE_KEY) ?? '[]')
  } catch {
    return []
  }
}

const readPinnedIds = (): string[] => {
  try {
    return parsePinnedIds(JSON.parse(window.localStorage.getItem(PINNED_KEY) ?? '[]'))
  } catch {
    return []
  }
}

/** Guards the debug-store breakpoint subscription from persisting a restore. */
let restoringBreakpoints = false

export const useCodeStore = create<CodeStoreState>((set, get) => {
  const editRevisions = new Map<string, number>()
  const pendingSaves = new Set<string>()
  let workspaceGeneration = 0
  let fileFocusRequest = 0
  // Restore, quick-open and navigation can ask for the same tab before its
  // first IPC read returns. Share the work until closed, reloaded or switched.
  const reads = new Map<string, { promise: Promise<string | null>; generation: number }>()
  const loadFileCache = (path: string, generation: number): Promise<string | null> => {
    if (generation !== workspaceGeneration) return Promise.resolve('The workspace changed before reading the file.')
    if (get().fileCache[path] !== undefined) return Promise.resolve(null)
    const prior = reads.get(path)
    if (prior?.generation === generation) return prior.promise
    const current = () => reads.get(path) === ticket && generation === workspaceGeneration
    const ticket: { promise: Promise<string | null>; generation: number } = {
      generation,
      promise: readFileCache(path, current).finally(() => {
        if (reads.get(path) === ticket) reads.delete(path)
      })
    }
    reads.set(path, ticket)
    return ticket.promise
  }
  const readFileCache = async (path: string, current: () => boolean): Promise<string | null> => {
    const result = await window.desktopApi.codefs.readFile({ path })
    if (!current()) return 'The file was closed or replaced while loading.'
    if (!result.ok) {
      if (result.error.code === 'E-CODE-BINARY' || result.error.code === 'E-CODE-TOO-LARGE') {
        const inspected = await window.desktopApi.codefs.inspectFile({ path })
        if (!current()) return 'The file was closed or replaced while inspecting it.'
        if (inspected.ok) {
          set(state => ({ fileErrors: { ...state.fileErrors, [path]: inspected.data } }))
          return null
        }
      }
      set((state) => ({
        lastError: workspaceError('open-file', result.error, path),
        fileErrors: { ...state.fileErrors, [path]: result.error.message }
      }))
      return result.error.message
    }
    set((state) => {
      if (state.fileCache[path] !== undefined) return {}
      const fileErrors = { ...state.fileErrors }
      delete fileErrors[path]
      return { fileCache: { ...state.fileCache, [path]: {
        content: result.data.content, hash: result.data.hash, sizeBytes: result.data.sizeBytes,
        modifiedAt: result.data.modifiedAt, secretGuarded: result.data.secretGuarded
      } }, fileErrors }
    })
    return null
  }
  /** Writes the current workspace layout through codefs (debounced unless immediate). */
  const writeUiState = (): void => {
    const state = get()
    if (state.activeRecentId === null) return
    const uiState: CodeUiState = {
      sidebarTab: state.sidebarTab,
      layoutPreset: state.layoutPreset,
      sidebarSide: state.sidebarSide,
      sidebarWidth: state.sidebarWidth,
      sidebarCollapsed: state.sidebarCollapsed,
      openTabs: [...state.openTabs],
      activeTab: state.activeTab,
      pinnedTabs: [...state.pinnedTabs],
      bottomCollapsed: state.bottomCollapsed,
      bottomHeight: state.bottomHeight,
      bottomTab: state.bottomTab,
      aiDockCollapsed: state.aiDockCollapsed,
      aiDockWidth: state.aiDockWidth,
      viewStates: Object.fromEntries(state.openTabs.flatMap((path) => state.viewStates[path] === undefined ? [] : [[path, state.viewStates[path]]])),
      breakpoints: useDebugStore.getState().breakpoints
    }
    void window.desktopApi.codefs
      .setUiState({ workspaceId: state.activeRecentId, state: uiState })
      .catch(() => undefined)
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('pagehide', writeUiState)

  /** Debounced per-workspace layout persistence (PRDIDE §4.3). */
  const persistUiState = (immediate = false): void => {
    window.clearTimeout(persistTimer)
    if (immediate) {
      writeUiState()
      return
    }
    persistTimer = window.setTimeout(writeUiState, 200)
  }

  // Breakpoints live in the debug store but persist as part of this workspace's
  // UI state, so a toggle in the gutter or a cleared file saves too (debounced).
  // The restore guard stops a workspace-open reload from writing straight back.
  useDebugStore.subscribe((debug, prev) => {
    if (!restoringBreakpoints && debug.breakpoints !== prev.breakpoints) persistUiState()
  })

  const applyState = (state: CodeState): void => {
    if (get().workspace?.path !== state.workspace?.path) {
      workspaceGeneration += 1
      reads.clear()
      editRevisions.clear()
    }
    const activeRecentId = state.workspace === null
      ? null
      : state.recents.find((recent) => recent.rootPath === state.workspace?.path)?.id ?? null
    set({ workspaceRevision: workspaceGeneration, workspace: state.workspace, recents: state.recents, activeRecentId })
  }

  /** Applies a saved layout once, for the workspace that just became active. */
  const restoreUiState = async (workspaceId: string): Promise<void> => {
    const generation = workspaceGeneration
    const ui = await window.desktopApi.codefs.getUiState({ workspaceId })
    if (generation !== workspaceGeneration || get().activeRecentId !== workspaceId) return
    const saved = ui.ok ? ui.data.state : null
    if (saved === null) {
      // A new workspace must not inherit the previous project's panel choices.
      set({ ...layoutPresetValues('coding'), layoutPreset: null })
      try {
        const detected = await window.desktopApi.codefs.detectProjects()
        if (generation !== workspaceGeneration || get().activeRecentId !== workspaceId) return
        if (detected.ok) {
          const profile = deriveWorkspaceProfile(detected.data.projects, detected.data.languages ?? [])
          set({ ...initialWorkspaceLayout(profile), profile, profileLoading: false })
        }
      } catch { /* Detection can be retried from Languages; keep usable defaults. */ }
      try {
        const metadata = await window.desktopApi.codefs.readFile({ path: '.sxclaw/project.json' })
        if (generation !== workspaceGeneration || get().activeRecentId !== workspaceId) return
        if (metadata.ok) {
          const parsed = sxclawProjectMetadataSchema.safeParse(JSON.parse(metadata.data.content))
          const template = parsed.success ? TEMPLATE_ORDER.find(id => id === parsed.data.template.id) : undefined
          if (template !== undefined) await get().openFile(TEMPLATE_WORKFLOW[template].entry)
        }
      } catch { /* Imported folders need not have SXCLAW metadata. */ }
      if (generation !== workspaceGeneration || get().activeRecentId !== workspaceId) return
    }
    // Reset the shared breakpoint map to this workspace's saved set (or clear
    // it), so breakpoints never leak across a workspace switch. Bracketed by
    // the guard so this reload does not immediately persist back over itself.
    restoringBreakpoints = true
    useDebugStore.getState().restoreBreakpoints(saved?.breakpoints ?? {})
    restoringBreakpoints = false
    if (saved !== null) {
      // Only keep pins that are still open, and seed the MRU with the active tab
      // ahead of the rest so the first Ctrl+Tab lands on a real previous editor.
      const openSet = new Set(saved.openTabs)
      const pinnedTabs = saved.pinnedTabs.filter((tab) => openSet.has(tab))
      const mruOrder = saved.activeTab === null
        ? [...saved.openTabs]
        : tabOps.pushMru([...saved.openTabs], saved.activeTab)
      set({
        sidebarTab: saved.sidebarTab,
        layoutPreset: saved.layoutPreset,
        sidebarSide: saved.sidebarSide ?? 'left',
        sidebarWidth: saved.sidebarWidth,
        sidebarCollapsed: saved.sidebarCollapsed,
        openTabs: tabOps.orderByPins(saved.openTabs, new Set(pinnedTabs)),
        activeTab: saved.activeTab,
        pinnedTabs,
        mruOrder,
        bottomCollapsed: saved.bottomCollapsed,
        bottomHeight: saved.bottomHeight,
        bottomTab: saved.bottomTab,
        aiDockCollapsed: saved.aiDockCollapsed,
        aiDockWidth: saved.aiDockWidth,
        viewStates: Object.fromEntries(Object.entries(saved.viewStates).filter(([path]) => openSet.has(path)))
      })
      const paths = saved.activeTab === null ? [...saved.openTabs] : [saved.activeTab, ...saved.openTabs.filter((path) => path !== saved.activeTab)]
      // Populate saved tabs without changing the saved active tab, pins or MRU.
      // Bounded batches avoid forty simultaneous reads at startup.
      for (let index = 0; index < paths.length; index += 4) {
        if (generation !== workspaceGeneration || get().activeRecentId !== workspaceId) return
        await Promise.all(paths.slice(index, index + 4).map(async (path) => {
          if (!get().openTabs.includes(path)) return
          try { await loadFileCache(path, generation) } catch { if (generation === workspaceGeneration) set({ lastError: workspaceError('open-file', { code: 'E-CODE-READ', message: 'A restored file could not be read.' }, path) }) }
        }))
      }
    }
  }

  /**
   * Commit a bulk-close result (FR-CODE-014). `keptTabs` is what the pure
   * close-* helper decided survives (target/anchor plus every protected tab —
   * pinned ∪ dirty), so this only has to drop the closed tabs' cache, prune the
   * MRU + pins to the survivors, and pick the next active tab.
   */
  const applyClose = (keptTabs: readonly string[]): void => {
    set((state) => {
      const keptSet = new Set(keptTabs)
      const fileCache = { ...state.fileCache }
      const viewStates = { ...state.viewStates }
      const fileErrors = { ...state.fileErrors }
      for (const tab of state.openTabs) if (!keptSet.has(tab)) { reads.delete(tab); editRevisions.delete(tab); delete fileCache[tab]; delete viewStates[tab]; delete fileErrors[tab] }
      const mruOrder = tabOps.pruneMru(state.mruOrder, keptSet)
      const activeTab = tabOps.nextActiveTab(
        keptTabs,
        state.activeTab !== null && keptSet.has(state.activeTab) ? state.activeTab : null,
        mruOrder
      )
      const pinnedTabs = state.pinnedTabs.filter((tab) => keptSet.has(tab))
      // Keep the split ⊆ openTabs invariant: a bulk close that removes a file
      // shown in the split drops it from that view too (and collapses an
      // emptied split back to a single group).
      const split = pruneSplit(state.split, keptSet)
      const focusedGroup = split === null ? 'primary' : state.focusedGroup
      return { openTabs: [...keptTabs], activeTab, fileCache, viewStates, fileErrors, mruOrder, pinnedTabs, split, focusedGroup }
    })
    persistUiState()
  }

  return {
    hydrated: false,
    workspaceRevision: 0,
    workspace: null,
    recents: [],
    activeRecentId: null,
    pinnedRecentIds: readPinnedIds(),
    sidebarTab: DEFAULT_UI_STATE.sidebarTab,
    layoutPreset: DEFAULT_UI_STATE.layoutPreset,
    profile: null,
    profileLoading: false,
    toolOverrides: readToolOverrides(),
    pinnedViewKeys: readPinnedViewKeys(),
    sidebarSide: DEFAULT_UI_STATE.sidebarSide,
    sidebarWidth: DEFAULT_UI_STATE.sidebarWidth,
    sidebarCollapsed: DEFAULT_UI_STATE.sidebarCollapsed,
    bottomCollapsed: DEFAULT_UI_STATE.bottomCollapsed,
    bottomHeight: DEFAULT_UI_STATE.bottomHeight,
    bottomTab: DEFAULT_UI_STATE.bottomTab,
    aiDockCollapsed: DEFAULT_UI_STATE.aiDockCollapsed,
    aiDockWidth: DEFAULT_UI_STATE.aiDockWidth,
    openTabs: [],
    activeTab: null,
    pinnedTabs: [],
    mruOrder: [],
    split: null,
    focusedGroup: 'primary',
    fileCache: {},
    viewStates: {},
    fileErrors: {},
    treeVersion: 0,
    lastError: null,
    dirty: {},
    conflictPath: null,
    saveNonce: 0,
  runFileNonce: 0,
  tasksRefreshNonce: 0,
  runFileError: null, retryRun: null,
    closeActiveNonce: 0,
    toggleBreakpointNonce: 0,

    hydrate: async () => {
      const result = await window.desktopApi.codefs.getState()
      if (!result.ok) {
        set({ hydrated: true, lastError: workspaceError('hydrate', result.error) })
        return
      }
      applyState(result.data)
      const activeRecentId = get().activeRecentId
      if (activeRecentId !== null) await restoreUiState(activeRecentId)
      set({ hydrated: true })
      void get().refreshProfile()
    },

    applyState,
    noteTreeEvent: () => set((state) => ({ treeVersion: state.treeVersion + 1 })),

    openFolder: async (path) => {
      if (Object.keys(get().dirty).length > 0 || getDesignerDirtyCount() > 0) {
        const message = 'Save or close unsaved files before switching projects.'
        set({ lastError: workspaceError('open-folder', { code: 'E-CODE-UNSAVED', message }) })
        return message
      }
      const result = await window.desktopApi.codefs.openFolder(path === undefined ? {} : { path })
      if (!result.ok) {
        set({ lastError: workspaceError('open-folder', result.error) })
        return result.error.message
      }
      applyState(result.data)
      set({ openTabs: [], activeTab: null, pinnedTabs: [], mruOrder: [], split: null, focusedGroup: 'primary', fileCache: {}, viewStates: {}, fileErrors: {}, lastError: null })
      const activeRecentId = get().activeRecentId
      if (activeRecentId !== null) await restoreUiState(activeRecentId)
      void get().refreshProfile()
      return null
    },

    createProject: async (template, name, openInNewWindow = false, recordBrief) => {
      if (!openInNewWindow && (Object.keys(get().dirty).length > 0 || getDesignerDirtyCount() > 0)) {
        return { ok: false, cancelled: false, error: toSxError({ code: 'E-CODE-UNSAVED', message: 'Save or close unsaved files before creating another project.' }) }
      }
      const result = await window.desktopApi.codefs.createProject({ template, name, openInNewWindow, ...(template === 'web-records' && recordBrief ? {recordBrief} : {}) })
      if (!result.ok) {
        // The dialog that started this shows the failure in its own card; the
        // workspace toast would only repeat it behind the open dialog.
        return { ok: false, cancelled: false, error: toSxError(result.error) }
      }
      if (!result.data.created) {
        // The user cancelled the picker — leave the current workspace untouched.
        return { ok: false, cancelled: true }
      }
      if (openInNewWindow) {
        // Main scaffolded the project and opened it in another native window.
        // This window's editor state is untouched; only the shared recents may
        // have changed, which the next state read reflects.
        applyState(result.data.state)
        return { ok: true }
      }
      // Main already opened the scaffolded folder; adopt the fresh state and
      // reset editor surface exactly as openFolder does.
      applyState(result.data.state)
      set({ openTabs: [], activeTab: null, pinnedTabs: [], mruOrder: [], split: null, focusedGroup: 'primary', fileCache: {}, viewStates: {}, fileErrors: {}, dirty: {}, conflictPath: null, lastError: null })
      const activeRecentId = get().activeRecentId
      if (activeRecentId !== null) await restoreUiState(activeRecentId)
      void get().refreshProfile()
      return { ok: true }
    },

    cloneRepository: async (url, folderName) => {
      if (Object.keys(get().dirty).length > 0 || getDesignerDirtyCount() > 0) {
        return { ok: false, cancelled: false, error: toSxError({ code: 'E-CODE-UNSAVED', message: 'Save or close unsaved files before cloning another project.' }) }
      }
      const trimmedName = folderName.trim()
      const input = trimmedName.length > 0 ? { url, folderName: trimmedName } : { url }
      const result = await window.desktopApi.codefs.cloneRepository(input)
      if (!result.ok) {
        // Shown once, in the clone dialog's own card (see createProject).
        return { ok: false, cancelled: false, error: toSxError(result.error) }
      }
      if (!result.data.cloned) {
        // The user cancelled the picker — leave the current workspace untouched.
        return { ok: false, cancelled: true }
      }
      // Main already opened the cloned folder; adopt the fresh state and reset
      // the editor surface exactly as openFolder does.
      applyState(result.data.state)
      set({ openTabs: [], activeTab: null, pinnedTabs: [], mruOrder: [], split: null, focusedGroup: 'primary', fileCache: {}, viewStates: {}, fileErrors: {}, dirty: {}, conflictPath: null, lastError: null })
      const activeRecentId = get().activeRecentId
      if (activeRecentId !== null) await restoreUiState(activeRecentId)
      return { ok: true }
    },

    closeFolder: async () => {
      const result = await window.desktopApi.codefs.closeFolder()
      if (result.ok) {
        profileGeneration += 1
        applyState(result.data)
        set({ openTabs: [], activeTab: null, pinnedTabs: [], mruOrder: [], split: null, focusedGroup: 'primary', fileCache: {}, viewStates: {}, fileErrors: {}, dirty: {}, conflictPath: null, profile: null, profileLoading: false })
      }
    },

    removeRecent: async (workspaceId) => {
      const result = await window.desktopApi.codefs.removeRecent({ workspaceId })
      if (result.ok) applyState(result.data)
    },

    togglePinRecent: (workspaceId) => {
      const pinnedRecentIds = togglePinned(get().pinnedRecentIds, workspaceId)
      set({ pinnedRecentIds })
      try {
        window.localStorage.setItem(PINNED_KEY, JSON.stringify(pinnedRecentIds))
      } catch {
        // Session-level pin still works when storage is unavailable.
      }
    },

    refreshProfile: async () => {
      const generation = ++profileGeneration
      const root = get().workspace?.path ?? null
      if (root === null) {
        set({ profile: deriveWorkspaceProfile([], []), profileLoading: false })
        return
      }
      set({ profileLoading: true })
      try {
        const result = await window.desktopApi.codefs.detectProjects()
        if (generation !== profileGeneration || get().workspace?.path !== root) return
        if (result.ok) set({ profile: deriveWorkspaceProfile(result.data.projects, result.data.languages), profileLoading: false })
        else set({ profile: null, profileLoading: false })
      } catch {
        if (generation === profileGeneration) set({ profile: null, profileLoading: false })
      }
    },

    applyLayoutPreset: (layoutPreset) => {
      set({ ...layoutPresetValues(layoutPreset), layoutPreset })
      // A named layout is an explicit choice: persist it now so a reload cannot
      // outrun the 200 ms debounce.
      persistUiState(true)
    },

    setToolOverride: (tab, override) => {
      const toolOverrides = { ...get().toolOverrides, [tab]: override }
      set({ toolOverrides })
      try {
        window.localStorage.setItem(TOOL_PREFS_KEY, JSON.stringify(toolOverrides))
      } catch {
        // A blocked localStorage must not break the IDE; the session still honours it.
      }
    },

    togglePinnedViewKey: (key) => {
      const next = togglePinnedView(get().pinnedViewKeys, key)
      set({ pinnedViewKeys: next })
      try {
        window.localStorage.setItem(PINNED_VIEWS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Local preference persistence is best-effort.
      }
    },

    setSidebarTab: (sidebarTab) => {
      set({ sidebarTab, sidebarCollapsed: false, layoutPreset: null })
      persistUiState()
    },
    setSidebarWidth: (requested) => {
      const sidebarWidth = clampPanelSize(requested, 180, 520)
      set({ sidebarWidth, layoutPreset: null })
      persistUiState()
    },
    toggleSidebar: () => {
      set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed, layoutPreset: null }))
      persistUiState()
    },
    toggleBottom: () => {
      set((state) => ({ bottomCollapsed: !state.bottomCollapsed, layoutPreset: null }))
      persistUiState()
    },
    setBottomHeight: (requested) => {
      const bottomHeight = clampPanelSize(requested, 120, 700)
      set({ bottomHeight, layoutPreset: null })
      persistUiState()
    },
    setBottomTab: (bottomTab) => {
      set({ bottomTab, bottomCollapsed: false, layoutPreset: null })
      persistUiState()
    },
    toggleAIDock: () => {
      set((state) => ({ aiDockCollapsed: !state.aiDockCollapsed, layoutPreset: null }))
      persistUiState()
    },
    openAIDock: () => {
      if (get().aiDockCollapsed) {
        set({ aiDockCollapsed: false, layoutPreset: null })
        persistUiState()
      }
    },
    setAIDockWidth: (requested) => {
      const aiDockWidth = clampPanelSize(requested, 260, 760)
      set({ aiDockWidth, layoutPreset: null })
      persistUiState()
    },

    pendingReveal: null,
    requestReveal: async (path, line, column) => {
      // Open first (reads the file + focuses the tab), then arm the reveal —
      // the editor host consumes it once the model is attached.
      const generation = workspaceGeneration
      const error = await get().openFile(path)
      if (error !== null || generation !== workspaceGeneration || get().activeTab !== path) return
      set({ pendingReveal: { path, line, column } })
    },
    clearReveal: () => set({ pendingReveal: null }),

    aiFlash: null,
    flashAiWrite: (path, ranges) => {
      // A nonce remounts the effect even when the same file flashes twice in a
      // row; the host clears the state when the fade cycle ends.
      set({ aiFlash: { path, ranges: ranges ?? [], nonce: Date.now() } })
    },
    clearAiFlash: () => set({ aiFlash: null }),

    editorSelection: null,
    setEditorSelection: (editorSelection) => set({ editorSelection }),
    cursorPosition: null,
    setCursorPosition: (cursorPosition) => set({ cursorPosition }),
    activeLanguage: null,
    setActiveLanguage: (activeLanguage) => set({ activeLanguage }),

    setViewState: (path, viewState) => {
      if (!get().openTabs.includes(path)) return
      set((state) => ({ viewStates: { ...state.viewStates, [path]: viewState } }))
      persistUiState()
    },
    retryFile: async (path) => await loadFileCache(path, workspaceGeneration),

    openFile: async (path) => {
      const generation = workspaceGeneration
      const request = ++fileFocusRequest
      const error = await loadFileCache(path, generation)
      if (error !== null) return error
      set((state) => ({
        openTabs: state.openTabs.includes(path) ? state.openTabs : [...state.openTabs, path],
        ...(request === fileFocusRequest ? {
          activeTab: path, focusedGroup: 'primary' as const, mruOrder: tabOps.pushMru(state.mruOrder, path)
        } : {})
      }))
      persistUiState(true)
      return null
    },

    closeTab: (path) => {
      reads.delete(path)
      editRevisions.delete(path)
      set((state) => {
        const openTabs = state.openTabs.filter((tab) => tab !== path)
        const fileCache = { ...state.fileCache }
        delete fileCache[path]
        const viewStates = { ...state.viewStates }
        delete viewStates[path]
        const fileErrors = { ...state.fileErrors }
        delete fileErrors[path]
        const openSet = new Set(openTabs)
        const mruOrder = tabOps.pruneMru(state.mruOrder, openSet)
        // The next active tab is the most-recently-used survivor (FR-CODE-014),
        // not merely the last one — closing the front tab returns you to what you
        // were actually looking at before.
        const activeTab = tabOps.nextActiveTab(
          openTabs,
          state.activeTab === path ? null : state.activeTab,
          mruOrder
        )
        const pinnedTabs = state.pinnedTabs.filter((tab) => openSet.has(tab))
        // A closed file leaves the split view too (split ⊆ openTabs).
        const split = pruneSplit(state.split, openSet)
        const focusedGroup = split === null ? 'primary' : state.focusedGroup
        return { openTabs, activeTab, fileCache, viewStates, fileErrors, mruOrder, pinnedTabs, split, focusedGroup }
      })
      persistUiState()
    },

    setActiveTab: (path) => {
      fileFocusRequest += 1
      set((state) => ({ activeTab: path, focusedGroup: 'primary', mruOrder: tabOps.pushMru(state.mruOrder, path) }))
      persistUiState(true)
    },

    togglePinTab: (path) => {
      set((state) => {
        if (!state.openTabs.includes(path)) return {}
        const pinnedSet = tabOps.togglePinned(new Set(state.pinnedTabs), path)
        const openTabs = tabOps.orderByPins(state.openTabs, pinnedSet)
        return { openTabs, pinnedTabs: openTabs.filter((tab) => pinnedSet.has(tab)) }
      })
      persistUiState()
    },

    reorderTab: (from, to) => {
      set((state) => ({ openTabs: tabOps.reorderTabs(state.openTabs, from, to, new Set(state.pinnedTabs)) }))
      persistUiState()
    },

    closeOtherTabs: (keep) => {
      const state = get()
      const protectedTabs = new Set<string>([...state.pinnedTabs, ...Object.keys(state.dirty)])
      applyClose(tabOps.closeOthers(state.openTabs, keep, protectedTabs))
    },

    closeTabsToRight: (from) => {
      const state = get()
      const protectedTabs = new Set<string>([...state.pinnedTabs, ...Object.keys(state.dirty)])
      applyClose(tabOps.closeToRight(state.openTabs, from, protectedTabs))
    },

    closeAllTabs: () => {
      const state = get()
      const protectedTabs = new Set<string>([...state.pinnedTabs, ...Object.keys(state.dirty)])
      applyClose(tabOps.closeAllTabs(state.openTabs, protectedTabs))
    },

    splitActiveTab: (orientation) => {
      const { activeTab, split } = get()
      if (activeTab === null) return
      set({ split: openInSplit(split, activeTab, orientation), focusedGroup: 'secondary' })
    },

    addToSplit: (path) => {
      const { openTabs, split } = get()
      if (!openTabs.includes(path)) return
      set({ split: openInSplit(split, path, split?.orientation ?? 'horizontal'), focusedGroup: 'secondary' })
    },

    setSplitActiveTab: (path) => {
      const split = get().split
      if (split === null) return
      fileFocusRequest += 1
      set({ split: setSplitActive(split, path), focusedGroup: 'secondary' })
    },

    reorderSplitTab: (from, to) => {
      const split = get().split
      if (split === null) return
      set({ split: reorderInSplit(split, from, to) })
    },

    closeSplitTab: (path) => {
      const split = get().split
      if (split === null) return
      const next = closeInSplit(split, path)
      set(next === null ? { split: null, focusedGroup: 'primary' } : { split: next })
    },

    closeSplit: () => set({ split: null, focusedGroup: 'primary' }),

    setFocusedGroup: (group) => {
      fileFocusRequest += 1
      if (get().focusedGroup !== group) set({ focusedGroup: group })
    },

    moveEntry: async (sourcePath, toDir) => {
      const state = get()
      // Which open tabs does this move touch? The moved entry itself (a file
      // tab) and, when a directory moves, every tab nested under it.
      const prefix = `${sourcePath}/`
      const affected = state.openTabs.filter(
        (tab) => tab === sourcePath || tab.startsWith(prefix)
      )
      // Data safety (PRDIDE §7.9): never move a file with unsaved edits out
      // from under its editor — the dirty content is keyed by path in the
      // Monaco host and a move would strand it. Refuse; the caller asks the
      // user to save or discard first.
      if (affected.some((tab) => state.dirty[tab] === true)) {
        return { ok: false, reason: 'dirty' }
      }
      const result = await window.desktopApi.codefs.moveEntry({ path: sourcePath, toDir })
      if (!result.ok) {
        return { ok: false, reason: 'error', error: toSxError(result.error) }
      }
      // The service is authoritative about the new path; remap every open tab
      // and cache key through it. Affected tabs are clean, so their cached
      // bytes and hash stay valid at the new location.
      const newBase = result.data.entry.path
      const remap = (tab: string): string =>
        tab === sourcePath
          ? newBase
          : tab.startsWith(prefix)
            ? `${newBase}/${tab.slice(prefix.length)}`
            : tab
      set((current) => {
        const fileCache: Record<string, OpenFileState> = {}
        for (const [path, entry] of Object.entries(current.fileCache)) {
          fileCache[remap(path)] = entry
        }
        return {
          openTabs: current.openTabs.map(remap),
          activeTab: current.activeTab === null ? null : remap(current.activeTab),
          pinnedTabs: current.pinnedTabs.map(remap),
          mruOrder: current.mruOrder.map(remap),
          split: remapSplit(current.split, remap),
          fileErrors: Object.fromEntries(Object.entries(current.fileErrors).map(([path, value]) => [remap(path), value])),
          fileCache,
          treeVersion: current.treeVersion + 1
        }
      })
      persistUiState()
      return { ok: true, entry: result.data.entry }
    },

    reloadFile: async (path) => {
      reads.delete(path)
      // A dirty file is never clobbered by a watcher event (PRDIDE §7.9):
      // the save conflict flow owns that decision instead.
      if (get().dirty[path] === true) return
      set((state) => {
        const fileCache = { ...state.fileCache }
        delete fileCache[path]
        return { fileCache }
      })
      if (get().openTabs.includes(path)) await loadFileCache(path, workspaceGeneration)
    },

    markDirty: (path) => {
      editRevisions.set(path, (editRevisions.get(path) ?? 0) + 1)
      if (get().dirty[path] === true) return
      set((state) => ({ dirty: { ...state.dirty, [path]: true } }))
    },

    clearDirty: (path) => {
      if (get().dirty[path] !== true) return
      set((state) => {
        const dirty = { ...state.dirty }
        delete dirty[path]
        return { dirty }
      })
    },

    /**
     * Writes the editor's live content with the last-saved hash as the
     * conflict guard (PRDIDE §7.3). A conflict stops the write and loads the
     * disk state for the dialog; `overwrite` skips the guard on purpose —
     * the user explicitly chose it.
     */
    saveFile: async (path, content, options) => {
      const initial = get()
      const workspace = initial.workspace
      const saveKey = `${workspace?.path ?? ''}\0${path}`
      if (pendingSaves.has(saveKey)) return 'error'
      const revision = editRevisions.get(path) ?? 0
      const entry = get().fileCache[path]
      if (entry === undefined) {
        set({ lastError: { op: 'not-loaded', path } })
        return 'error'
      }
      pendingSaves.add(saveKey)
      try {
      const result = await window.desktopApi.codefs.writeFile({
        path,
        content,
        ...(options?.overwrite === true ? {} : { expectedHash: entry.hash })
      })
      if (!sameWorkspace(initial, get()) || get().fileCache[path] !== entry) return 'error'
      if (!result.ok) {
        if (result.error.code === 'E-CODE-CONFLICT') {
          set({ conflictPath: path })
          return 'conflict'
        }
        set({ lastError: workspaceError('save', result.error, path) })
        return 'error'
      }
      set((state) => {
        const dirty = { ...state.dirty }
        if ((editRevisions.get(path) ?? 0) === revision) delete dirty[path]
        return {
          fileCache: {
            ...state.fileCache,
            [path]: {
              content,
              hash: result.data.hash,
              sizeBytes: result.data.sizeBytes,
              modifiedAt: result.data.modifiedAt,
              secretGuarded: entry.secretGuarded
            }
          },
          dirty
        }
      })
      window.dispatchEvent?.(new CustomEvent('openassist:document-saved', { detail: { root: workspace?.path, path } }))
      return 'saved'
      } catch (error) {
        if (sameWorkspace(initial, get())) set({ lastError: workspaceError('save', { code: 'E-CODE-WRITE', message: error instanceof Error ? error.message : 'The file could not be saved.' }, path) })
        return 'error'
      } finally { pendingSaves.delete(saveKey) }
    },

    resolveConflict: async (mode, content) => {
      const initial = get()
      const path = initial.conflictPath
      if (path === null) return
      set({ conflictPath: null })
      if (mode === 'overwrite') {
        // Keep the same workspace/revision/overlap guards as an ordinary save.
        await get().saveFile(path, content, { overwrite: true })
        return
      }
      const revision = editRevisions.get(path) ?? 0
      const saveKey = `${initial.workspace?.path ?? ''}\0${path}`
      if (pendingSaves.has(saveKey)) return
      pendingSaves.add(saveKey)
      try {
      const disk = await window.desktopApi.codefs.readFile({ path })
      if (!sameWorkspace(initial, get()) || get().fileCache[path] !== initial.fileCache[path]) return
      if ((editRevisions.get(path) ?? 0) !== revision) {
        set({ conflictPath: path })
        return
      }
      if (!disk.ok) {
        set((state) => ({ lastError: workspaceError('reload', disk.error, path), fileErrors: { ...state.fileErrors, [path]: disk.error.message } }))
        return
      }
      set((state) => {
        const dirty = { ...state.dirty }
        delete dirty[path]
        const fileErrors = { ...state.fileErrors }
        delete fileErrors[path]
        return {
          fileErrors,
          fileCache: {
            ...state.fileCache,
            [path]: {
              content: disk.data.content,
              hash: disk.data.hash,
              sizeBytes: disk.data.sizeBytes,
              modifiedAt: disk.data.modifiedAt,
              secretGuarded: disk.data.secretGuarded
            }
          },
          dirty
        }
      })
      } catch (error) {
        if (sameWorkspace(initial, get())) {
          set({ lastError: workspaceError('reload', { code: 'E-CODE-READ', message: error instanceof Error ? error.message : 'The file could not be reloaded.' }, path) })
        }
      } finally { pendingSaves.delete(saveKey) }
    },

    dismissConflict: () => set({ conflictPath: null }),

    requestSaveActive: () => set((state) => ({ saveNonce: state.saveNonce + 1 })),
    requestRunFile: () => set((state) => ({ runFileNonce: state.runFileNonce + 1 })),
    requestTasksRefresh: () => set((state) => ({ tasksRefreshNonce: state.tasksRefreshNonce + 1 })),
    setRunFileError: (runFileError, retryRun) => set({ runFileError, retryRun:retryRun ?? null }),

    requestCloseActive: () => set((state) => ({ closeActiveNonce: state.closeActiveNonce + 1 })),

    requestToggleBreakpoint: () =>
      set((state) => ({ toggleBreakpointNonce: state.toggleBreakpointNonce + 1 })),

    dismissError: () => set({ lastError: null })
  }
})

