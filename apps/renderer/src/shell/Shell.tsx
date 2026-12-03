// Shell (PRD §8) — the assembled application shell: the ShellFrame grid wired to the
// five regions (Top Chrome, Rail, Stage, Inspector, Spine), an in-memory router, the
// §8.2 responsive metrics, Rail collapse (Ctrl+B), the Inspector toggle (Ctrl+Alt+I)
// with per-screen width persistence + a left-edge Splitter, and F6 region cycling
// (§4.5). Stage content is a per-screen placeholder for M3; real screens land later.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ShellFrame } from './ShellFrame'
import { Stage } from './Stage'
import { Rail, type RailTask, type RailBadges } from './Rail'
import { TopChrome } from './TopChrome'
import { Spine } from './Spine'
import { Inspector } from './Inspector'
import type { Platform } from './chromeModel'
import {
  type ScreenId,
  type RailDestinationId,
  parseRoute,
  buildPath,
  activeDestination,
  DEFAULT_ROUTE,
} from './routerModel'
import { stageMetrics } from './layoutModel'
import { type NavHistory, initNavHistory, navCurrent, navPush, navBack, navForward } from './navHistoryModel'
import {
  type InspectorSelectionKind,
  resolveInspectorWidth,
  inspectorWidthKey,
  matchesInspectorToggle,
} from './inspectorModel'
import { inspectorBody, inspectorTitle } from './inspectorContentModel'
import { InspectorContent } from './InspectorContent'
import { type RegionId, nextRegion } from './regionModel'
import { railBadges, railTasks, taskRunCounts, agentStatusFromTasks, isCustodyEngaged, spineModelSegment, activeWorkspaceChrome, nextNeedsYouTaskId } from './shellChromeModel'
import { breadcrumbTrail, isNavigableCrumb } from './breadcrumbModel'
import { Palette } from '../palette/Palette'
import { searchPalette, pinSelection } from '../palette/paletteSearch'
import { commandById, commandChord, type ScopeKind } from '../palette/commandRegistry'
import {
  paletteSearchItems, paletteTaskItems, paletteFileItems, paletteContextItems, paletteWorkspaceItems, paletteSkillItems, paletteAgentItems, paletteModelItems, paletteAutomationItems, paletteSettingItems, paletteSuggestions, paletteAlternateLabel, resolvePaletteResult, paletteContextLine,
} from './paletteCommands'
import { recordUsage, recentIds, usageStats, type UsageEvent } from './paletteUsageModel'
import { resolveShortcut } from './shellShortcutModel'
import { derivePaletteContext } from './paletteContextModel'
import { Toaster, subscribeToasts, getToasts } from '../primitives'
import { SettingsScreen, sectionFromParam, settingsPathForSection } from '../settings'
import { AutomationsScreen } from '../automations'
import { AgentsScreen } from '../agents'
import { ContextScreen } from '../files/ContextScreen'
import { WorkspacesScreen } from '../workspaces/WorkspacesScreen'
import { TasksScreen } from '../tasks/TasksScreen'
import { TaskSummaryScreen } from '../tasks/TaskSummaryScreen'
import { isLiveRun } from '../tasks/taskSummaryModel'
import { SkillsScreen } from '../skills/SkillsScreen'
import { FilesScreen } from '../files/FilesScreen'
import { ModelsScreen } from '../models/ModelsScreen'
import { ModelInspector } from '../models/ModelInspector'
import { SkillInspector } from '../skills/SkillInspector'
import { AgentProfileEditor } from '../agents/AgentProfileEditor'
import { BUILTIN_PROFILES } from '../agents/agentsModel'
import { AutomationDetail } from '../automations/AutomationDetail'
import { ComputerScreen } from '../computer/ComputerScreen'
import { CommandCenter } from '../command/CommandCenter'
import { MissionControl } from '../mission/MissionControl'
import {
  FIXTURE_NOW,
  FIXTURE_CONTEXT_ITEMS,
  FIXTURE_WORKSPACES,
  FIXTURE_WORKSPACE_ID,
  FIXTURE_WORKSPACE_REFS,
  FIXTURE_TASKS,
  FIXTURE_SKILLS,
  FIXTURE_FOLDERS,
  FIXTURE_FILES_BY_FOLDER,
  FIXTURE_PROVIDERS,
  FIXTURE_MODELS,
  FIXTURE_COMPUTE,
  FIXTURE_ROLES,
  FIXTURE_OS_PLATFORM,
  FIXTURE_CUSTODY,
  FIXTURE_COMPUTER_PLATFORM,
  FIXTURE_DISPLAYS,
  FIXTURE_SCOPE,
  FIXTURE_ALWAYS_ASK,
  FIXTURE_SAFETY_TOGGLES,
  FIXTURE_ACTION_GAP_MS,
  FIXTURE_APPS,
  FIXTURE_PERMISSION_STATUSES,
  FIXTURE_READOUT,
  FIXTURE_CC_WORKSPACE,
  FIXTURE_CC_MODELS,
  FIXTURE_CC_AGENTS,
  FIXTURE_RUN_STORE,
  FIXTURE_RUN_ID,
  FIXTURE_MODEL_DETAIL,
  FIXTURE_SKILL_DETAIL,
  FIXTURE_AGENT_PROFILE,
  FIXTURE_AGENT_MODEL_REFS,
  FIXTURE_AUTOMATION,
  FIXTURE_AUTOMATIONS,
  FIXTURE_AUTOMATION_AGENT_REFS,
  FIXTURE_AUTOMATION_MODEL_REFS,
  FIXTURE_INSPECTOR_DATA,
} from './screenFixtures'

export interface ShellProps {
  /** Host platform (drives insets + window controls). Defaults to 'win'. */
  platform?: Platform
  /** Initial route path or sxclaw:// deep link. */
  initialRoute?: string
  /** Override the measured window width (tests / fixed-size verification). */
  width?: number
  /** Active workspace name shown across Chrome / Rail / Spine. */
  workspaceName?: string
  /** Workspace tint colour (a CSS colour string). */
  workspaceTint?: string
  /** App version string for the Spine. */
  version?: string
  className?: string
}

/** Human labels for the Stage placeholder + breadcrumb (one per screen, §4.5). */
const SCREEN_LABEL: Record<ScreenId, string> = {
  command: 'Command Center',
  tasks: 'Tasks',
  task: 'Task',
  run: 'Run',
  computer: 'Computer',
  files: 'Files',
  context: 'Context',
  automations: 'Automations',
  automation: 'Automation',
  skills: 'Skills',
  skill: 'Skill',
  agents: 'Agents',
  agent: 'Agent',
  models: 'Models',
  model: 'Model',
  settings: 'Settings',
  workspaces: 'Workspaces',
}

/** The palette's empty-query Suggested list is derived per-screen at render (§12.3 "commands for the current
 *  screen") by `paletteSuggestions(screen)` — screen-relevant Action commands, honesty-filtered to the ones
 *  the additive shell can actually perform. See paletteCommands.ts; the Recent list comes from real usage. */

/** Map the current screen to the Inspector's selection kind (drives its tab set, §4.7). A list
 *  screen adopts its row kind, as if the first item were selected (single-click selects into the
 *  Inspector, §11.0); its singular detail route shares that kind. Command Center shows 'nothing'. */
function screenToInspectorKind(screen: ScreenId): InspectorSelectionKind {
  switch (screen) {
    case 'tasks':
    case 'task':
      return 'task'
    case 'run':
      return 'live-run'
    case 'files':
      return 'file'
    case 'skills':
    case 'skill':
      return 'skill'
    case 'models':
    case 'model':
      return 'model'
    default:
      return 'nothing'
  }
}

/** True when focus is in a text field, so a plain chord (Ctrl+B) shouldn't hijack it. */
function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || typeof el.tagName !== 'string') return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true
}

export function Shell(props: ShellProps): React.JSX.Element {
  const platform = props.platform ?? 'win'
  // The workspace name/tint default to the ACTIVE workspace in the ledger (§11.4) — the same Core Platform /
  // volt row the Workspaces screen renders — so the shell's accent tracks the workspace the user is inside
  // instead of a hand-written 'var(--volt-400)' magic string. An explicit prop still overrides for embedding.
  const wsChrome = activeWorkspaceChrome(FIXTURE_WORKSPACES, FIXTURE_WORKSPACE_ID)
  const workspaceName = props.workspaceName ?? wsChrome.name
  const workspaceTint = props.workspaceTint ?? wsChrome.tintVar
  const version = props.version ?? '2.0.0'
  const className = props.className

  // Route state is a browser-style Back/forward history (§12.7 Alt+Left / Alt+Right), not a lone string: the
  // live path is the entry under the cursor. `setPath` keeps its exact prior signature (a string OR a
  // `(prev) => next` updater) by pushing onto the history, so every existing navigation call site is unchanged
  // — pushing the current path is a no-op, and a new push after going Back abandons the forward stack.
  const [navHistory, setNavHistory] = useState<NavHistory>(() => initNavHistory(props.initialRoute ?? DEFAULT_ROUTE))
  const path = navCurrent(navHistory)
  const setPath = useCallback((next: string | ((prev: string) => string)): void => {
    setNavHistory((h) => navPush(h, typeof next === 'function' ? next(navCurrent(h)) : next))
  }, [])
  const parsed = parseRoute(path)
  const screen = parsed.screen
  const selectionKind = screenToInspectorKind(screen)

  const [measuredWidth, setMeasuredWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  )
  const winWidth = props.width ?? measuredWidth
  const metrics = stageMetrics(winWidth)

  const [railCollapsed, setRailCollapsed] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [savedWidths, setSavedWidths] = useState<Partial<Record<ScreenId, number>>>({})
  const [activeTab, setActiveTab] = useState<string | undefined>(undefined)
  const [pinnedIds, setPinnedIds] = useState<string[]>([])
  const [currentRegion, setCurrentRegion] = useState<RegionId>('stage')

  // Command palette (§12.1) overlay state. The engine (paletteSearch) and the presentational <Palette>
  // are fully built; this shell owns the query, the pinned selection, and the active scope, and resolves
  // an activated command into a Shell action via resolvePaletteCommand. Opened by Ctrl+K / the TopChrome
  // search trigger; closed by Esc / scrim / activating a result.
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [paletteScope, setPaletteScope] = useState<ScopeKind | null>(null)
  const [paletteSelectedId, setPaletteSelectedId] = useState<string | null>(null)
  // A real, in-session usage log (each activation → {id, Date.now()}). It projects into the frecency `stats`
  // + empty-state Recent list the palette consumes; `paletteNow` is the clock captured when the overlay opens
  // so the §12.3 14-day decay is live yet stable while it's open. Local-only — never persisted (§12.5).
  const [paletteUsage, setPaletteUsage] = useState<readonly UsageEvent[]>([])
  const [paletteNow, setPaletteNow] = useState<number>(FIXTURE_NOW)

  // Toasts join the F6 region cycle only while at least one is visible (§15.1, §2607), and the same count
  // drives the Spine's notification bell (§4.4 seg 7). Read-only subscription to the Aperture toast store;
  // the numeric snapshot is a stable primitive, so React won't loop and the bell is honest (0 when quiet).
  const toastCount = useSyncExternalStore(
    subscribeToasts,
    () => getToasts().length,
    () => 0,
  )
  const hasToasts = toastCount > 0

  const inspectorWidth = resolveInspectorWidth(savedWidths, screen, metrics.inspectorDefaultWidth)
  const railActive: RailDestinationId = activeDestination(screen) ?? 'command'
  const activeTaskId = parsed.params['taskId']

  const rootRef = useRef<HTMLDivElement | null>(null)

  const persistWidth = useCallback((s: ScreenId, w: number): void => {
    try {
      window.localStorage.setItem(inspectorWidthKey(s), String(Math.round(w)))
    } catch {
      /* localStorage may be unavailable; the width simply isn't persisted. */
    }
  }, [])

  const focusRegion = useCallback((region: RegionId): void => {
    const root = rootRef.current
    if (!root) return
    const selector: Record<RegionId, string> = {
      'top-chrome': '.ap-shell-chrome',
      rail: '.ap-shell-rail',
      stage: '.ap-shell-stage',
      inspector: '.ap-shell-inspector',
      spine: '.ap-shell-spine',
      toasts: '.ap-toast-viewport',
    }
    const el = root.querySelector<HTMLElement>(selector[region])
    if (!el) return
    const focusable =
      el.querySelector<HTMLElement>('[tabindex="0"]') ??
      el.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
    if (focusable) {
      focusable.focus()
    } else {
      el.setAttribute('tabindex', '-1')
      el.focus()
    }
  }, [])

  // The palette searches one stable projection: the Action command registry PLUS the live task ledger and the
  // indexed files (§12.2 universal search) — so Ctrl+P's 'go' scope (tasks + files) has something to find and
  // an unscoped query spans actions, tasks, and files. A scoped view raises the page size so "Show all" reveals
  // the whole group. Real activations (recorded below) drive the frecency `stats` + the empty-state Recent list,
  // and `now` is captured at open time so ranking stays stable while open. Fixtures are module constants → deps [].
  const paletteItems = useMemo(
    () => [
      ...paletteSearchItems(),
      ...paletteTaskItems(FIXTURE_TASKS, FIXTURE_NOW),
      ...paletteFileItems(FIXTURE_FILES_BY_FOLDER, FIXTURE_FOLDERS),
      ...paletteContextItems(FIXTURE_CONTEXT_ITEMS),
      ...paletteSkillItems(FIXTURE_SKILLS),
      ...paletteAgentItems(BUILTIN_PROFILES),
      ...paletteModelItems(FIXTURE_MODELS, FIXTURE_PROVIDERS),
      ...paletteAutomationItems(FIXTURE_AUTOMATIONS),
      ...paletteSettingItems(),
      ...paletteWorkspaceItems(FIXTURE_WORKSPACES),
    ],
    [],
  )
  const paletteStats = useMemo(() => usageStats(paletteUsage), [paletteUsage])
  const paletteRecent = useMemo(() => recentIds(paletteUsage), [paletteUsage])
  // The §12.3 live context to boost by, derived from the SAME ledger + custody the chrome reads and the Stage's
  // current screen — a live custody session / running run / the composer / a list, in that urgency order (else
  // null → no boost). FIXTURE_TASKS + FIXTURE_CUSTODY are module constants, so `screen` is the only reactive dep.
  const paletteContext = useMemo(
    () => derivePaletteContext({
      screen,
      runningCount: taskRunCounts(FIXTURE_TASKS).running,
      custodyEngaged: isCustodyEngaged(FIXTURE_CUSTODY),
    }),
    [screen],
  )
  // The §12.3 empty-query Suggested list, screen-relevant + honesty-filtered (only commands the additive shell
  // can perform). `screen` is the only reactive input — the registry is static — so it re-derives on navigation.
  const paletteSuggested = useMemo(() => paletteSuggestions(screen), [screen])
  const paletteResults = useMemo(
    () =>
      searchPalette(paletteItems, paletteQuery, {
        now: paletteNow,
        scope: paletteScope,
        context: paletteContext,
        suggested: paletteSuggested,
        stats: paletteStats,
        recent: paletteRecent,
        ...(paletteScope ? { pageSize: 50 } : {}),
      }),
    [paletteItems, paletteQuery, paletteScope, paletteContext, paletteNow, paletteStats, paletteRecent, paletteSuggested],
  )
  const palettePlatform: 'mac' | 'other' = platform === 'mac' ? 'mac' : 'other'

  // Open the palette, optionally pre-scoped to a result type (§12.4). `now` is captured here so the §12.3
  // frecency decay is live yet stable while the overlay is open. Ctrl+K opens it unscoped; Ctrl+P opens the
  // 'go' scope (Go to — tasks + files, §12.7 nav.goto) and Ctrl+Shift+P the 'action' scope (nav.actions).
  const openPaletteScoped = useCallback((scope: ScopeKind | null): void => {
    setPaletteNow(Date.now())
    setPaletteQuery('')
    setPaletteScope(scope)
    setPaletteSelectedId(null)
    setPaletteOpen(true)
  }, [])
  const openPalette = useCallback((): void => { openPaletteScoped(null) }, [openPaletteScoped])

  // Resolve an activated palette result to a Shell action via the pure bridge, keyed by the result's TYPE
  // (looked up in the live results): a task opens its detail route, a skill opens its inspector, an agent opens
  // its profile editor, a model opens its inspector, an automation opens its detail route, a file navigates to
  // Files, an action/ask id routes as before. Then close. A result the additive shell can't yet honestly perform
  // resolves to
  // {kind:'none'} — the overlay just closes without faking the action, and (being a no-op) is NOT recorded
  // into usage/Recent. `paletteResults` is a dep so the type lookup sees the current ranking.
  const activatePaletteCommand = useCallback((id: string): void => {
    const type = paletteResults.flat.find((r) => r.id === id)?.type
    const intent = type ? resolvePaletteResult(id, type) : { kind: 'none' as const }
    if (intent.kind !== 'none') setPaletteUsage((log) => recordUsage(log, id, Date.now()))
    switch (intent.kind) {
      case 'navigate':
        setPath(buildPath(intent.screen))
        break
      case 'open-task':
        setPath(buildPath('task', { taskId: intent.taskId }))
        break
      case 'open-skill':
        setPath(buildPath('skill', { skillId: intent.skillId }))
        break
      case 'open-agent':
        setPath(buildPath('agent', { profileId: intent.profileId }))
        break
      case 'open-model':
        setPath(buildPath('model', { providerId: intent.providerId, modelId: intent.modelId }))
        break
      case 'open-automation':
        setPath(buildPath('automation', { id: intent.automationId }))
        break
      case 'open-setting':
        setPath(settingsPathForSection(intent.section))
        break
      case 'toggle-rail':
        setRailCollapsed((c) => !c)
        break
      case 'toggle-inspector':
        setInspectorOpen((o) => !o)
        break
      case 'toggle-focus-mode':
        setFocusMode((f) => !f)
        break
      case 'none':
        break
    }
    setPaletteOpen(false)
  }, [paletteResults])

  // Track the live window width (unless the caller pins it via the `width` prop).
  useEffect(() => {
    if (props.width !== undefined) return
    const onResize = (): void => setMeasuredWidth(window.innerWidth)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [props.width])

  // Hydrate this screen's saved Inspector width from localStorage on first visit.
  useEffect(() => {
    if (savedWidths[screen] !== undefined) return
    try {
      const raw = window.localStorage.getItem(inspectorWidthKey(screen))
      if (raw != null && raw !== '') {
        const n = Number(raw)
        if (Number.isFinite(n)) setSavedWidths((prev) => ({ ...prev, [screen]: n }))
      }
    } catch {
      /* ignore unavailable storage */
    }
  }, [screen, savedWidths])

  // Reset the Inspector tab when the selection kind changes (resolves to the first tab).
  useEffect(() => {
    setActiveTab(undefined)
  }, [selectionKind])

  // Keep the palette selection pinned to the same result across re-ranks; fall back to the first row
  // (§12.5). Runs while the palette is open and whenever its results change (a keystroke re-ranks them).
  useEffect(() => {
    if (!paletteOpen) return
    setPaletteSelectedId((prev) => pinSelection(prev, paletteResults))
  }, [paletteOpen, paletteResults])

  // Focus the palette input when the overlay opens so its keyboard nav (Up/Down/Enter/Tab/Esc) is live
  // immediately — the pure <Palette> is presentational and does not grab focus itself.
  useEffect(() => {
    if (!paletteOpen) return
    const input =
      rootRef.current?.querySelector<HTMLInputElement>('.ap-palette-input') ??
      (typeof document !== 'undefined' ? document.querySelector<HTMLInputElement>('.ap-palette-input') : null)
    input?.focus()
  }, [paletteOpen])

  // Global shell chords: Ctrl/Cmd+Alt+I toggles the Inspector, F6 cycles regions,
  // Ctrl/Cmd+B collapses the Rail (§4.5, §4.6, §4.7).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // While the command palette is open it owns the keyboard; only a global Escape closes it here as a
      // fallback (the palette input handles its own Up/Down/Enter/Tab/Backspace/Esc when focused).
      if (paletteOpen) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setPaletteOpen(false)
        }
        return
      }
      if (matchesInspectorToggle(e)) {
        e.preventDefault()
        setInspectorOpen((o) => !o)
        return
      }
      if (e.key === 'F6') {
        e.preventDefault()
        const dir = e.shiftKey ? -1 : 1
        const next = nextRegion(currentRegion, { rail: !focusMode, inspector: inspectorOpen, toasts: hasToasts }, dir)
        setCurrentRegion(next)
        focusRegion(next)
        return
      }
      // Ctrl/Cmd+K opens the command palette overlay (§12.1) — the chord the TopChrome search trigger advertises.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k' && !isTypingTarget(e.target)) {
        e.preventDefault()
        openPalette()
        return
      }
      // Ctrl/Cmd+P opens the palette pre-scoped to "Go to" (tasks + files, §12.7 nav.goto); Ctrl+Shift+P scopes
      // to Actions only (nav.actions). preventDefault suppresses the browser Print dialog. Both are honest now
      // that the index carries the task ledger + files alongside the Action commands (§12.5 universal search).
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p' && !isTypingTarget(e.target)) {
        e.preventDefault()
        openPaletteScoped(e.shiftKey ? 'action' : 'go')
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b' && !isTypingTarget(e.target)) {
        e.preventDefault()
        setRailCollapsed((c) => !c)
        return
      }
      // §12.7 global navigation the additive shell can honestly perform: Ctrl+1–9 → the nine Rail screens,
      // Ctrl+, → Settings, Ctrl+N/Ctrl+L → the Command Center (new task / focus the Composer), Ctrl+J → jump
      // to the next needs-you task, Ctrl+Shift+F → Focus mode, Ctrl+Shift+W → Workspaces, Alt+Left/Alt+Right
      // (macOS Cmd+[ / Cmd+]) → route history Back/Forward. resolveShortcut returns null for Ctrl+K/B and
      // Ctrl+Alt+I (owned above) and for any chord with no honest target (run controls, zoom, workspace-switch),
      // so those fall through untouched.
      if (!isTypingTarget(e.target)) {
        const intent = resolveShortcut({ key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey })
        if (intent) {
          e.preventDefault()
          switch (intent.kind) {
            case 'navigate':
              setPath(buildPath(intent.screen))
              break
            case 'toggle-focus-mode':
              setFocusMode((f) => !f)
              break
            case 'jump-needs-you':
              // Ctrl+J cycles through the needs-you tasks from whichever one is open. The updater reads the
              // freshest route so repeated presses advance; no target (nothing needs you) → path unchanged.
              setPath((prev) => {
                const r = parseRoute(prev)
                const current = r.screen === 'task' || r.screen === 'run' ? (r.params.taskId ?? null) : null
                const targetId = nextNeedsYouTaskId(FIXTURE_TASKS, current)
                return targetId != null ? buildPath('task', { taskId: targetId }) : prev
              })
              break
            case 'nav-back':
              // Alt+Left steps the route history back; at the start it's a no-op (navBack returns the same
              // history), so the chord never navigates nowhere.
              setNavHistory((h) => navBack(h))
              break
            case 'nav-forward':
              setNavHistory((h) => navForward(h))
              break
          }
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paletteOpen, openPalette, openPaletteScoped, currentRegion, focusMode, inspectorOpen, hasToasts, focusRegion])

  // Rail badges + Recent list and the Spine's run pips are ONE shared projection of the task ledger
  // (shellChromeModel), so the chrome never contradicts the Tasks screen (§4.2, §4.11). The demo pool is
  // FIXTURE_TASKS (1 running, 1 needs-you); custody 'ready' lights the Computer badge.
  const badges: RailBadges = railBadges(FIXTURE_TASKS, FIXTURE_CUSTODY)
  const tasks: RailTask[] = railTasks(FIXTURE_TASKS)
  const runCounts = taskRunCounts(FIXTURE_TASKS)
  // The Top-Chrome Core agent-status headline is the SAME task ledger + custody projection (§4.3): a
  // needs-you task wins → "Needs you: Draft release notes", else running work → "Running: …", else a live
  // custody session → "Ready", else "Idle". Its custody ring reads the same FIXTURE_CUSTODY the Rail badge
  // and Spine segment do, so the Core, Rail and Spine can never disagree about the session.
  const agentStatus = agentStatusFromTasks(FIXTURE_TASKS, FIXTURE_CUSTODY)
  // The Spine's active-model segment (provider, name, reachability) is the SAME catalogue the Models
  // screen renders (§11.6 Reasoning-role default), so the ledge can't drift from it. Its custody segment
  // reads FIXTURE_CUSTODY (the same source as the Rail's Computer badge, so the two agree) and its residency
  // comes from the active workspace (wsChrome.residency). Its notification bell reads the live toast count
  // (toastCount, above) — honest, 0 when quiet. Live telemetry the fixtures can't source (latency, cpu/gpu/
  // mem, egress bytes) stays a labelled demo const on the <Spine> below.
  const spineModel = spineModelSegment(FIXTURE_MODELS, FIXTURE_PROVIDERS, FIXTURE_ROLES)
  // Breadcrumb (§4.5): a detail route shows [parent list › entity name]; a list/top-level route is a
  // single crumb. The entity name comes from the same fixture the Stage renders, so the trail is honest.
  const entityLabel = ((): string | undefined => {
    switch (screen) {
      case 'task':
      case 'run':
        return 'Audit auth flow'
      case 'model':
        return FIXTURE_MODEL_DETAIL?.name
      case 'skill':
        return FIXTURE_SKILL_DETAIL.name
      case 'agent':
        return FIXTURE_AGENT_PROFILE.name
      case 'automation':
        return FIXTURE_AUTOMATION.name
      default:
        return undefined
    }
  })()
  const crumbs = breadcrumbTrail(screen, SCREEN_LABEL, entityLabel)

  const chrome = (
    <TopChrome
      platform={platform}
      windowWidth={winWidth}
      workspaceName={workspaceName}
      workspaceTint={workspaceTint}
      crumbs={crumbs}
      onCrumbClick={(id) => {
        // Navigate only to a parent list hop (params-free); the current leaf is a no-op.
        if (isNavigableCrumb(screen, id)) setPath(buildPath(id as ScreenId))
      }}
      agent={agentStatus}
      custody={isCustodyEngaged(FIXTURE_CUSTODY)}
      onAgentStatusClick={() => setPath(buildPath('tasks'))}
      inspectorOpen={inspectorOpen}
      onToggleInspector={() => setInspectorOpen((o) => !o)}
      onOpenSearch={openPalette}
      onOpenWorkspaceSwitcher={() => setPath(buildPath('workspaces'))}
    />
  )

  const rail = (
    <Rail
      activeId={railActive}
      workspaceName={workspaceName}
      workspaceTint={workspaceTint}
      collapsed={railCollapsed}
      badges={badges}
      tasks={tasks}
      pinnedIds={pinnedIds}
      onSelect={(id) => setPath(buildPath(id))}
      onOpenTask={(taskId) => setPath(buildPath('task', { taskId }))}
      onToggleCollapse={() => setRailCollapsed((c) => !c)}
      onPinnedIdsChange={setPinnedIds}
      {...(activeTaskId !== undefined ? { activeTaskId } : {})}
    />
  )

  // Real screens mount into the Aperture Stage as they are wired (§4.5). Screens not yet
  // supplied with runtime data fall back to the labelled placeholder, so every route
  // always renders something. This is the additive Aperture shell — the live App.tsx is
  // untouched. Data-heavy screens (Command Center, Mission Control, Tasks, Computer,
  // Files, Models, Skills, Workspaces) mount as their fixture/feed wiring lands.
  const screenBody = ((): React.JSX.Element => {
    switch (screen) {
      case 'command':
        return (
          <CommandCenter
            readout={FIXTURE_READOUT}
            workspaceId={FIXTURE_WORKSPACE_ID}
            workspace={FIXTURE_CC_WORKSPACE}
            models={FIXTURE_CC_MODELS}
            agents={FIXTURE_CC_AGENTS}
            onLaunch={() => {}}
          />
        )
      case 'run':
        return (
          <MissionControl
            store={FIXTURE_RUN_STORE}
            runId={FIXTURE_RUN_ID}
            objective="Audit auth flow"
            modelLabel="Opus 4.8, cloud"
          />
        )
      // §10.10 + route table: the Task screen shows Mission Control while a run is live, else the
      // Summary layout. The demo run is terminal (completed) → Summary; the branch keeps the contract.
      case 'task': {
        const taskRun = FIXTURE_RUN_STORE.runs[FIXTURE_RUN_ID]
        return taskRun && isLiveRun(taskRun) ? (
          <MissionControl
            store={FIXTURE_RUN_STORE}
            runId={FIXTURE_RUN_ID}
            objective="Audit auth flow"
            modelLabel="Opus 4.8, cloud"
          />
        ) : (
          <TaskSummaryScreen
            store={FIXTURE_RUN_STORE}
            runId={FIXTURE_RUN_ID}
            objective="Audit auth flow"
            nowMs={FIXTURE_NOW}
          />
        )
      }
      case 'settings':
        return (
          <SettingsScreen
            initialSection={sectionFromParam(parsed.params['section'])}
            onNavigateSection={(section) => setPath(settingsPathForSection(section))}
          />
        )
      case 'automations':
        return <AutomationsScreen />
      case 'agents':
        return <AgentsScreen models={[]} />
      case 'context':
        return <ContextScreen items={FIXTURE_CONTEXT_ITEMS} />
      case 'workspaces':
        return <WorkspacesScreen workspaces={FIXTURE_WORKSPACES} nowMs={FIXTURE_NOW} />
      case 'tasks':
        return <TasksScreen tasks={FIXTURE_TASKS} nowMs={FIXTURE_NOW} workspaceId={FIXTURE_WORKSPACE_ID} />
      case 'skills':
        return (
          <SkillsScreen
            skills={FIXTURE_SKILLS}
            workspaceName={workspaceName}
            workspaces={FIXTURE_WORKSPACE_REFS}
            nowMs={FIXTURE_NOW}
          />
        )
      case 'files':
        return (
          <FilesScreen
            folders={FIXTURE_FOLDERS}
            filesByFolder={FIXTURE_FILES_BY_FOLDER}
            nowMs={FIXTURE_NOW}
          />
        )
      case 'models':
        return (
          <ModelsScreen
            providers={FIXTURE_PROVIDERS}
            models={FIXTURE_MODELS}
            compute={FIXTURE_COMPUTE}
            roles={FIXTURE_ROLES}
            platform={FIXTURE_OS_PLATFORM}
          />
        )
      case 'computer':
        return (
          <ComputerScreen
            custody={FIXTURE_CUSTODY}
            workspaceName={workspaceName}
            displays={FIXTURE_DISPLAYS}
            scope={FIXTURE_SCOPE}
            alwaysAsk={FIXTURE_ALWAYS_ASK}
            apps={FIXTURE_APPS}
            safetyToggles={FIXTURE_SAFETY_TOGGLES}
            actionGapMs={FIXTURE_ACTION_GAP_MS}
            platform={FIXTURE_COMPUTER_PLATFORM}
            permissionStatuses={FIXTURE_PERMISSION_STATUSES}
          />
        )
      // Singular detail routes (§11.5–§11.8): each mounts its real single-entity component with a
      // deterministic fixture. Handlers are no-ops here — the additive shell renders these as a
      // read-only preview; live editing arrives with the runtime feeds.
      case 'model': {
        // Honour the two route params (`/models/:providerId/:modelId`) from palette activation + deep links —
        // select that model + its provider from the catalogue, falling back to the demo model for a bare/unknown id.
        const model = FIXTURE_MODELS.find(
          (m) => m.providerId === parsed.params['providerId'] && m.id === parsed.params['modelId'],
        ) ?? FIXTURE_MODEL_DETAIL
        const provider = FIXTURE_PROVIDERS.find((p) => p.id === model?.providerId)
        return (
          <ModelInspector
            model={model}
            {...(provider !== undefined ? { provider } : {})}
          />
        )
      }
      case 'skill': {
        // Honour the :skillId route param (palette activation + sxclaw://skills/:id deep links) — select that
        // skill from the catalogue, falling back to the demo skill for a bare/unknown id.
        const skill = FIXTURE_SKILLS.find((s) => s.id === parsed.params['skillId']) ?? FIXTURE_SKILL_DETAIL
        return (
          <SkillInspector
            skill={skill}
            nowMs={FIXTURE_NOW}
            workspaceName={workspaceName}
          />
        )
      }
      case 'agent': {
        // Honour the :profileId route param (palette activation + deep links) — select that built-in profile,
        // falling back to the demo profile for a bare/unknown id.
        const profile = BUILTIN_PROFILES.find((p) => p.id === parsed.params['profileId']) ?? FIXTURE_AGENT_PROFILE
        return (
          <AgentProfileEditor
            profile={profile}
            models={FIXTURE_AGENT_MODEL_REFS}
            saveState="idle"
            width={winWidth}
            onChange={() => {}}
            onToggleClass={() => {}}
            onToggleSkill={() => {}}
          />
        )
      }
      case 'automation': {
        // Honour the :id route param (palette activation + deep links) — select that automation from the
        // catalogue, falling back to the demo automation for a bare/unknown id.
        const automation = FIXTURE_AUTOMATIONS.find((a) => a.id === parsed.params['id']) ?? FIXTURE_AUTOMATION
        return (
          <AutomationDetail
            automation={automation}
            now={FIXTURE_NOW}
            width={winWidth}
            saveState="idle"
            agents={FIXTURE_AUTOMATION_AGENT_REFS}
            models={FIXTURE_AUTOMATION_MODEL_REFS}
            onChange={() => {}}
          />
        )
      }
      default:
        return (
          <div className="ap-shell-placeholder">
            <div className="ap-shell-placeholder-screen">{SCREEN_LABEL[screen]}</div>
            <div className="ap-shell-placeholder-path">{parsed.path}</div>
          </div>
        )
    }
  })()

  const stage = (
    <Stage grid={false} aria-label={`${SCREEN_LABEL[screen]} screen`}>
      {screenBody}
    </Stage>
  )

  const inspector = (
    <Inspector
      selectionKind={selectionKind}
      title={inspectorTitle(selectionKind, FIXTURE_INSPECTOR_DATA)}
      showSplitter
      width={inspectorWidth}
      renderTab={(tabId, kind) => (
        <InspectorContent body={inspectorBody(kind, tabId, FIXTURE_INSPECTOR_DATA)} />
      )}
      onResize={(w) => setSavedWidths((prev) => ({ ...prev, [screen]: w }))}
      onResizeCommit={(w) => {
        setSavedWidths((prev) => ({ ...prev, [screen]: w }))
        persistWidth(screen, w)
      }}
      onClose={() => setInspectorOpen(false)}
      onTabChange={setActiveTab}
      {...(activeTab !== undefined ? { activeTab } : {})}
    />
  )

  // The Spine's segments that have a real destination navigate the Stage like the Rail does (workspaces,
  // models, computer, runs→tasks). privacy/resources/notifications/update stay no-ops — no honest screen
  // exists for them yet, so we don't fake a jump.
  const spine = (
    <Spine
      windowWidth={winWidth}
      workspaceName={workspaceName}
      workspaceTint={workspaceTint}
      providerLabel={spineModel.providerLabel}
      modelName={spineModel.modelName}
      modelStatus={spineModel.status}
      custody={FIXTURE_CUSTODY}
      residency={wsChrome.residency}
      runsRunning={runCounts.running}
      runsNeedsYou={runCounts.needsYou}
      cpuPercent={34}
      gpuPercent={12}
      memPercent={58}
      notificationCount={toastCount}
      version={version}
      onOpenWorkspaceSwitcher={() => setPath(buildPath('workspaces'))}
      onOpenModelSelector={() => setPath(buildPath('models'))}
      onOpenComputer={() => setPath(buildPath('computer'))}
      onOpenRuns={() => setPath(buildPath('tasks'))}
    />
  )

  return (
    <div ref={rootRef} className="ap-shell-root">
      <ShellFrame
        width={winWidth}
        chrome={chrome}
        rail={rail}
        stage={stage}
        inspector={inspector}
        spine={spine}
        railCollapsed={railCollapsed}
        focusMode={focusMode}
        inspectorOpen={inspectorOpen}
        inspectorWidth={inspectorWidth}
        {...(className !== undefined ? { className } : {})}
      />
      {/* Toast viewport lives inside the shell root so it is reachable in the F6 region
          cycle (§15.1); it renders nothing until a toast is raised. */}
      <Toaster />
      {/* Command palette overlay (§12.1). Fully controlled: this shell owns the query / selection / scope
          and resolves an activated command into a Shell action. Rendered only while open. */}
      {paletteOpen ? (
        <Palette
          query={paletteQuery}
          results={paletteResults}
          selectedId={paletteSelectedId}
          scope={paletteScope}
          platform={palettePlatform}
          windowWidth={winWidth}
          contextFor={paletteContextLine}
          alternateFor={(r) => paletteAlternateLabel(r.type)}
          chordFor={(r) => {
            const cmd = commandById(r.id)
            const chord = cmd ? commandChord(cmd, platform === 'mac' ? 'mac' : 'win') : null
            return chord ?? undefined
          }}
          onQueryChange={setPaletteQuery}
          onSelectionChange={setPaletteSelectedId}
          onActivate={(id) => activatePaletteCommand(id)}
          onScope={(s) => setPaletteScope(s)}
          onRemoveScope={() => setPaletteScope(null)}
          onShowAll={(group) => setPaletteScope(group as ScopeKind)}
          onClose={() => setPaletteOpen(false)}
        />
      ) : null}
    </div>
  )
}
