// Palette → Shell bridge (PRD §12.2). The command palette's pure engine (../palette: commandRegistry +
// paletteSearch) is fully built and node-tested, but nothing mapped an ACTIVATED command back onto a Shell
// action. This module is that bridge, and it is pure/DOM-free so it stays node-testable: it (1) projects the
// Action command registry into the SearchItem[] index the palette searches, and (2) resolves an activated
// command id into a typed PaletteIntent the Shell can honestly execute. Commands whose target the additive
// shell does NOT yet own (a live run, the composer, zoom, the shortcut sheet) resolve to {kind:'none'} rather
// than pretending to act — the overlay just closes. No Date.now / Math.random here.
import type { ScreenId } from './routerModel'
import { COMMAND_REGISTRY, COMMAND_SECTION_LABEL, GROUP_PAGE_SIZE, commandById, type ResultType } from '../palette/commandRegistry'
import type { PaletteResult, SearchItem } from '../palette/paletteSearch'
import { taskTimestamp, type Task } from '../tasks/taskModel'
import { formatRelativeTime } from '../tasks/taskFormat'
import type { FileItem, FolderScope } from '../files/filesModel'
import { CONTEXT_KIND_LABEL, contextScopeLabel, type ContextItem } from '../files/contextModel'
import { CAPABILITY_CLASS_LABEL, type Skill } from '../skills/skillsModel'
import { modeChipLabel, type AgentProfile } from '../agents/agentsModel'
import { MODEL_RESIDENCY_LABEL, placementBadgeLabel, type ModelEntry, type ProviderEntry } from '../models/modelsModel'
import { triggerSentence, TRIGGER_LABEL, type Automation } from '../automations/automationsModel'
import { RESIDENCY_LABEL as WORKSPACE_RESIDENCY_LABEL, workspaceActivityLine, type Workspace } from '../workspaces/workspacesModel'
import { settingsPaletteEntries, type SettingsPaletteEntry, type SettingsSection } from '../settings/settingsModel'
import { sectionFromParam } from '../settings/settingsSectionRoute'

/** A resolved, shell-executable outcome of activating a palette command. `none` = no honest action wired. */
export type PaletteIntent =
  | { kind: 'navigate'; screen: ScreenId }
  | { kind: 'open-task'; taskId: string }
  | { kind: 'open-skill'; skillId: string }
  | { kind: 'open-agent'; profileId: string }
  | { kind: 'open-model'; providerId: string; modelId: string }
  | { kind: 'open-automation'; automationId: string }
  | { kind: 'open-setting'; section: SettingsSection }
  | { kind: 'toggle-rail' }
  | { kind: 'toggle-inspector' }
  | { kind: 'toggle-focus-mode' }
  | { kind: 'none' }

// The 'go.*' navigate commands (§12.7 Ctrl+1–9) map 1:1 onto a param-free screen route.
const GO_TO_SCREEN: Record<string, ScreenId> = {
  'go.command': 'command',
  'go.tasks': 'tasks',
  'go.computer': 'computer',
  'go.files': 'files',
  'go.context': 'context',
  'go.automations': 'automations',
  'go.skills': 'skills',
  'go.agents': 'agents',
  'go.models': 'models',
  'go.settings': 'settings',
}

/** Project the Action command registry (§12.2) into the palette's searchable index. One SearchItem per
 *  runnable command, typed 'action', carrying its keywords + live-context boost so ranking works unchanged. */
export function paletteSearchItems(): SearchItem[] {
  return COMMAND_REGISTRY.map((c) => ({
    id: c.id,
    type: 'action' as const,
    title: c.title,
    ...(c.keywords ? { keywords: c.keywords } : {}),
    ...(c.boostOn ? { boostOn: c.boostOn } : {}),
  }))
}

/** Resolve an activated palette result id (§12.2) into a Shell-executable intent. Navigate + the three
 *  layout toggles the shell already owns are honoured; 'New task' and the workspace switcher route to the
 *  composer / Workspaces screen; 'Ask SXCLAW' opens the composer. Everything the additive shell can't yet
 *  perform (run controls, compose pickers, zoom, computer-access toggle, notifications, shortcut sheet,
 *  new workspace, check-updates) resolves to {kind:'none'} — the overlay closes without faking the action. */
export function resolvePaletteCommand(id: string): PaletteIntent {
  const screen = GO_TO_SCREEN[id]
  if (screen !== undefined) return { kind: 'navigate', screen }
  switch (id) {
    case 'run.new':
    case 'ask:sxclaw':
      return { kind: 'navigate', screen: 'command' }
    case 'workspace.switcher':
      return { kind: 'navigate', screen: 'workspaces' }
    case 'layout.rail':
      return { kind: 'toggle-rail' }
    case 'layout.inspector':
      return { kind: 'toggle-inspector' }
    case 'layout.focusMode':
      return { kind: 'toggle-focus-mode' }
    default:
      return { kind: 'none' }
  }
}

/** The universal empty-query Suggested backstop (§12.3) — always-useful, always-performable commands that
 *  keep the empty palette from ever being bare, appended after any screen-specific suggestions. */
const UNIVERSAL_SUGGESTED: readonly string[] = ['run.new', 'go.command', 'go.tasks', 'go.settings']

/** Screen-relevant empty-query suggestions (§12.3 "commands for the current screen"), most-relevant first.
 *  The run screen carries the PRD's Mission Control set (Pause, Stop, Take over) — those resolve to 'none'
 *  in the additive shell, so paletteSuggestions filters them out, but they are listed here to document the
 *  §12.3 intent and to surface automatically once the shell can honestly perform them. */
const SCREEN_SUGGESTED: Partial<Record<ScreenId, readonly string[]>> = {
  command: ['run.new', 'layout.focusMode', 'go.tasks', 'go.files'],
  tasks: ['run.new', 'layout.inspector', 'go.command'],
  task: ['run.new', 'go.tasks', 'layout.inspector'],
  run: ['run.pauseResume', 'run.stop', 'run.takeOver', 'go.tasks', 'run.new'],
  computer: ['layout.focusMode', 'run.new', 'go.command'],
  files: ['run.new', 'go.context', 'layout.inspector'],
  context: ['run.new', 'go.files', 'layout.inspector'],
  automations: ['run.new', 'workspace.switcher', 'go.command'],
  skills: ['run.new', 'go.command', 'layout.inspector'],
  agents: ['run.new', 'go.command', 'layout.inspector'],
  models: ['run.new', 'go.command', 'layout.inspector'],
  settings: ['go.command', 'run.new', 'layout.rail'],
  workspaces: ['workspace.switcher', 'run.new', 'go.command'],
}

/** The Action command ids to SUGGEST on an EMPTY palette query for the current screen (§12.3 empty query).
 *  Screen-specific suggestions come first, then the universal backstop; the current screen's own 'go.'
 *  command is dropped (never suggest navigating where you already are — this only fires on the list/home
 *  screens whose id matches a 'go.<screen>' command, not on detail routes), the list is de-duped
 *  order-preserving, and ONLY commands the additive shell can HONESTLY perform survive
 *  (resolvePaletteCommand !== 'none') — a suggestion that would do nothing is never promoted, the same
 *  honesty rule the rest of this bridge holds. Capped at `limit` (default the group page size). The result
 *  ids are all Action commands, so they resolve against the palette index that paletteSearchItems() built.
 *  Pure — no DOM, no clock. */
export function paletteSuggestions(screen: ScreenId, limit: number = GROUP_PAGE_SIZE): string[] {
  const ordered = [...(SCREEN_SUGGESTED[screen] ?? []), ...UNIVERSAL_SUGGESTED]
  const currentNav = `go.${screen}`
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of ordered) {
    if (id === currentNav || seen.has(id)) continue
    if (resolvePaletteCommand(id).kind === 'none') continue
    seen.add(id)
    out.push(id)
    if (out.length >= limit) break
  }
  return out
}

/** Project the live task ledger into the palette's searchable index (§12.2 universal search), one SearchItem
 *  per task typed 'task'. Subtitle is the §12.2 Task context line — `workspace · relative-time` (the task's
 *  resting timestamp via taskTimestamp, rendered by formatRelativeTime against the supplied nowMs: "2m ago",
 *  "scheduled", …), or just the relative time when the task has no workspace. Keywords fold in state, workspace,
 *  and model so those terms still match even though state moved out of the visible line. Activating a task routes
 *  to its detail ({kind:'open-task'}). Pure — the caller supplies the tasks + nowMs (no fixtures/clock imported
 *  here), so the relative time is deterministic and won't freeze at mount: pass the same fixed now the Tasks
 *  screen renders with (FIXTURE_NOW in the demo shell), which keeps the fixture-anchored labels sensible. */
export function paletteTaskItems(tasks: readonly Task[], nowMs: number): SearchItem[] {
  return tasks.map((t) => {
    const keywords = [t.state, ...(t.workspaceName ? [t.workspaceName] : []), ...(t.model ? [t.model] : [])]
    const when = formatRelativeTime(taskTimestamp(t), nowMs)
    const subtitle = t.workspaceName ? `${t.workspaceName} · ${when}` : when
    return { id: t.id, type: 'task' as const, title: t.title, subtitle, keywords }
  })
}

/** Project indexed files into the palette index (§12.2), one SearchItem per file typed 'file'. Title is the
 *  file's display name (name.ext); subtitle is its folder; keywords fold in kind + ext. Activating a file
 *  navigates to the Files screen — there is no per-file detail route yet, so this is an honest best-effort.
 *  Pure — the caller supplies the folder map + scopes. */
export function paletteFileItems(
  filesByFolder: Readonly<Record<string, readonly FileItem[]>>,
  folders: readonly FolderScope[],
): SearchItem[] {
  const folderName = new Map<string, string>(folders.map((f) => [f.id, f.name]))
  const items: SearchItem[] = []
  for (const [folderId, files] of Object.entries(filesByFolder)) {
    const scope = folderName.get(folderId)
    for (const f of files) {
      const title = f.ext ? `${f.name}.${f.ext}` : f.name
      const keywords = [f.kind, ...(f.ext ? [f.ext] : [])]
      items.push({ id: f.id, type: 'file' as const, title, ...(scope ? { subtitle: scope } : {}), keywords })
    }
  }
  return items
}

/** Project the Context items (§11.3) into the palette index (§12.2), one SearchItem per item typed 'context'
 *  — so the `@` "Files & Context" scope (§12.4, scopeAllows('file', …) admits both file AND context) and the
 *  universal search actually surface context, not just files. Title is the item's title; subtitle is the §12.2
 *  Context context line — its kind + scope ("Instruction · This workspace", "Memory · Pinned to <profile>"),
 *  built from CONTEXT_KIND_LABEL + contextScopeLabel so it reads exactly like the §11.3 row; keywords fold in
 *  the kind label, the scope line, and a Proposed marker so those terms match. Activating a context item
 *  navigates to the Context screen ({kind:'navigate', screen:'context'}) — there is no per-item detail route
 *  yet, so this is the same honest best-effort a file result makes routing to the Files screen. Pure — the
 *  caller supplies the items (no fixtures/clock imported here). */
export function paletteContextItems(items: readonly ContextItem[]): SearchItem[] {
  return items.map((item) => {
    const kindLabel = CONTEXT_KIND_LABEL[item.kind]
    const scope = contextScopeLabel(item)
    return {
      id: item.id, type: 'context' as const, title: item.title, subtitle: `${kindLabel} · ${scope}`,
      keywords: [kindLabel, scope, ...(item.proposed ? ['Proposed'] : [])],
    }
  })
}

/** Project the Skills catalogue (§11.5) into the palette index (§12.2), one SearchItem per skill typed 'skill'
 *  — so the `/` scope (§12.4 Skills) and the universal search can find them. Title is the skill's name; subtitle
 *  is its Capability Class, which the context line surfaces per the §12.2 table (Skill → Class); keywords fold in
 *  the class label + the slash command so both match. Activating a skill opens its inspector ({kind:'open-skill'}).
 *  Pure — the caller supplies the skills (no fixtures/clock imported here). */
export function paletteSkillItems(skills: readonly Skill[]): SearchItem[] {
  return skills.map((s) => {
    const className = CAPABILITY_CLASS_LABEL[s.className]
    return { id: s.id, type: 'skill' as const, title: s.name, subtitle: className, keywords: [className, s.slashCommand] }
  })
}

/** Project the Agent Profiles (§11.7) into the palette index (§12.2), one SearchItem per profile typed 'agent'.
 *  Title is the profile name; subtitle is its default mode ("Act mode"), the §12.2 Agent context line (Default
 *  mode), surfaced via paletteContextLine's subtitle fallback; keywords fold in the mode + a Built-in marker.
 *  Activating an agent opens its profile editor ({kind:'open-agent'}). Pure — the caller supplies the profiles. */
export function paletteAgentItems(profiles: readonly AgentProfile[]): SearchItem[] {
  return profiles.map((p) => {
    const mode = modeChipLabel(p.defaultMode)
    return {
      id: p.id, type: 'agent' as const, title: p.name, subtitle: `${mode} mode`,
      keywords: [mode, ...(p.builtIn ? ['Built-in'] : [])],
    }
  })
}

/** Project the Models catalogue (§11.6) into the palette index (§12.2), one SearchItem per model typed 'model'.
 *  A model's route needs TWO params (`/models/:providerId/:modelId`), so the id carries BOTH as `providerId/modelId`
 *  — resolvePaletteResult splits it back. Title is the model name; subtitle is its Residency (+ placement badge for
 *  a local model), the §12.2 Model context line (Residency/placement), surfaced via paletteContextLine's subtitle
 *  fallback; keywords fold in the residency label, provider name, and quant so those terms match. Activating a
 *  model opens its inspector ({kind:'open-model'}). Pure — the caller supplies the models + providers. */
export function paletteModelItems(
  models: readonly ModelEntry[],
  providers: readonly ProviderEntry[],
): SearchItem[] {
  const providerName = new Map<string, string>(providers.map((p) => [p.id, p.name]))
  return models.map((m) => {
    const residency = MODEL_RESIDENCY_LABEL[m.residency]
    const subtitle = m.placement ? `${residency} · ${placementBadgeLabel(m.placement)}` : residency
    const provider = providerName.get(m.providerId)
    const keywords = [residency, ...(provider ? [provider] : []), ...(m.quant ? [m.quant] : [])]
    return { id: `${m.providerId}/${m.id}`, type: 'model' as const, title: m.name, subtitle, keywords }
  })
}

/** Project the Automations catalogue (§11.8) into the palette index (§12.2), one SearchItem per automation typed
 *  'automation'. Title is the automation's name (fallback 'Untitled automation' so a blank draft is still legible);
 *  subtitle is its trigger SENTENCE — triggerSentence describes the schedule without a clock, so it is deterministic
 *  and safe in a memoized index (nextRunLabel is relative-time and would freeze at mount, so it is deliberately NOT
 *  used here). The §12.2 Automation context line ("Next run") is honoured as the trigger description we can state
 *  truthfully offline. Keywords fold in the trigger-kind label + an Enabled/Disabled marker + an Autopilot marker so
 *  those terms match. Activating an automation opens its detail ({kind:'open-automation'}). Pure — the caller supplies
 *  the automations (no fixtures/clock imported here). */
export function paletteAutomationItems(automations: readonly Automation[]): SearchItem[] {
  return automations.map((a) => {
    const keywords = [TRIGGER_LABEL[a.trigger.kind], a.enabled ? 'Enabled' : 'Disabled',
      ...(a.autopilot ? ['Autopilot'] : [])]
    return {
      id: a.id, type: 'automation' as const, title: a.name || 'Untitled automation',
      subtitle: triggerSentence(a.trigger), keywords,
    }
  })
}

/** Project the Settings catalogue (§11.9) into the palette index (§12.2), one SearchItem per setting typed
 *  'setting' — so the `:` scope (§12.4 Settings) and the universal search can find them. Title is the setting's
 *  label; subtitle is its section label (the §12.2 Setting context line — Section), surfaced via
 *  paletteContextLine's subtitle fallback; keywords fold in the section label + slug so `:appearance` matches.
 *  The id encodes `${section}::${key}` so resolvePaletteResult can recover the section without a schema lookup
 *  (the key alone can't name the section — e.g. sound-cue keys live under 'notifications'). Activating a setting
 *  navigates to its SECTION ({kind:'open-setting'}): the additive shell can honestly open the section that hosts
 *  the control (like a file result routing to the Files screen), not scroll-and-focus the individual row. Pure —
 *  the caller may pass a schema; defaults to the full SETTINGS_SCHEMA projection. */
export function paletteSettingItems(
  entries: readonly SettingsPaletteEntry[] = settingsPaletteEntries(),
): SearchItem[] {
  return entries.map((e) => ({
    id: `${e.section}::${e.key}`,
    type: 'setting' as const,
    title: e.title,
    subtitle: e.sectionLabel,
    keywords: [e.sectionLabel, e.section],
  }))
}

/** Project the Workspaces (§11.4) into the palette index (§12.2), one SearchItem per workspace typed 'workspace'
 *  — the LAST declared ResultType the shell had never projected, so the "Workspaces" group (already in
 *  RESULT_GROUP_ORDER/GROUP_LABEL) was always empty and a 'workspace' result resolved to a dead {kind:'none'}.
 *  Title is the workspace name; subtitle is the §12.2 Workspace context line — its running + waiting counts
 *  ("2 running · 1 waiting", "Idle" when neither), via workspaceActivityLine which is CLOCK-FREE (no relative
 *  time → safe in a memoized index, unlike switcherSubtitle's "last active" tail); keywords fold in the residency
 *  label + default agent + default model so those terms match even though they moved off the visible line.
 *  Activating a workspace navigates to the Workspaces overview ({kind:'navigate', screen:'workspaces'}) — the
 *  shell owns no live workspace-SWITCH here (§12.2 Enter "Switch to it" needs live workspace state; that gesture,
 *  Ctrl+Shift+1-8, stays deferred as borderline), so this is the same honest best-effort a file result makes
 *  routing to the Files screen: it takes you to where the workspace lives, it does not fake a switch. Pure — the
 *  caller supplies the workspaces (no fixtures/clock imported here). */
export function paletteWorkspaceItems(workspaces: readonly Workspace[]): SearchItem[] {
  return workspaces.map((w) => ({
    id: w.id, type: 'workspace' as const, title: w.name,
    subtitle: workspaceActivityLine(w),
    keywords: [WORKSPACE_RESIDENCY_LABEL[w.residency], w.defaultAgent, w.defaultModel],
  }))
}

/** Resolve an activated palette result by its result type (§12.2 universal search). Tasks open their detail
 *  route; skills open their inspector; agents open their profile editor; automations open their detail route;
 *  models open their inspector (the id carries `providerId/modelId`, split back here for the two-param route);
 *  settings open their section (the id carries `section::key`); files route to the Files screen (no per-file
 *  route yet); context items route to the Context screen (no per-item route yet — same honest best-effort);
 *  workspaces route to the Workspaces overview (no live switch here — same best-effort); action ids — and the
 *  Ask SXCLAW fallback row, whose id is a registry command — delegate to resolvePaletteCommand. Every declared
 *  ResultType now resolves to a real action; a genuinely unknown type still falls through to {kind:'none'} so the
 *  overlay just closes without faking an action. */
export function resolvePaletteResult(id: string, type: ResultType): PaletteIntent {
  if (type === 'task') return { kind: 'open-task', taskId: id }
  if (type === 'skill') return { kind: 'open-skill', skillId: id }
  if (type === 'agent') return { kind: 'open-agent', profileId: id }
  if (type === 'automation') return { kind: 'open-automation', automationId: id }
  if (type === 'model') {
    const slash = id.indexOf('/')
    if (slash <= 0 || slash >= id.length - 1) return { kind: 'none' }
    return { kind: 'open-model', providerId: id.slice(0, slash), modelId: id.slice(slash + 1) }
  }
  if (type === 'file') return { kind: 'navigate', screen: 'files' }
  if (type === 'context') return { kind: 'navigate', screen: 'context' }
  if (type === 'workspace') return { kind: 'navigate', screen: 'workspaces' }
  if (type === 'setting') {
    // The projector encodes `${section}::${key}`; recover the section (validated → 'general' on anything
    // unexpected) and open it. A malformed id with no delimiter has no honest target → none.
    const i = id.indexOf('::')
    if (i <= 0) return { kind: 'none' }
    return { kind: 'open-setting', section: sectionFromParam(id.slice(0, i)) }
  }
  if (type === 'action' || type === 'ask') return resolvePaletteCommand(id)
  return { kind: 'none' }
}

/** The §12.2 reassurance shown as the Ask SXCLAW row's context line — it never changes anything. */
export const ASK_CONTEXT_LINE = 'Ask mode: changes nothing'

/** The §12.2 context line (text.tertiary, after the title) for a rendered palette result — the seam the
 *  shell hands <Palette> as `contextFor`. Action commands show their registry Section (Navigate / Run
 *  control / …); the Ask SXCLAW row shows the fixed reassurance; tasks + files (and any other indexed
 *  type) fall back to the subtitle their item projection already built (workspace · state / folder), so
 *  every rendered row carries the honest secondary line §12.2 specifies. Pure — no DOM, no clock. */
export function paletteContextLine(result: PaletteResult): string | undefined {
  if (result.type === 'action') {
    const cmd = commandById(result.id)
    return cmd ? COMMAND_SECTION_LABEL[cmd.section] : result.subtitle
  }
  if (result.type === 'ask') return ASK_CONTEXT_LINE
  return result.subtitle
}

/** The §12.2 Ctrl+Enter ALTERNATE actions, listed per type for the record — Task "Open in a new window",
 *  File/Context "Attach to the Composer", Skill "Insert its / command", Agent/Model "Use for the next task",
 *  Automation "Run now", Action "Run with options", Ask "Put the query in the Composer". NONE of them are
 *  performable by the additive shell (no second window, no live Composer, no run engine), so this map is
 *  intentionally empty: add a `type: 'label'` entry here the moment the shell can honestly perform that
 *  alternate, and the palette footer will start advertising it automatically. */
const ALTERNATE_PERFORMABLE: Partial<Record<ResultType, string>> = {
  // (empty today — the additive shell performs no §12.2 alternate; see paletteAlternateLabel)
}

/** The honest §12.2 Ctrl+Enter (alternate action) label the additive shell can PROMISE for a result type, or
 *  `null` to advertise no alternate at all — the seam the shell hands `<Palette>` as `alternateFor`. Every type
 *  currently returns null (nothing in ALTERNATE_PERFORMABLE), so the footer DROPS its Ctrl+Enter hint rather
 *  than advertising an action the shell would silently ignore — the same honesty rule the rest of this bridge
 *  holds: nothing promised that isn't performed. Ctrl+Enter still falls through to the PRIMARY action in the
 *  Shell (via onActivate), so it is never a broken no-op — it simply makes no extra promise. Pure — no DOM,
 *  no clock. */
export function paletteAlternateLabel(type: ResultType): string | null {
  return ALTERNATE_PERFORMABLE[type] ?? null
}
