// Model Selector model (PRD §13.8). Pure types + logic for picking a model in context:
// the filter chips, the grouped option list, per-model suitability against the current
// estimate, the 6-tick speed-bar fill, the mono context-window label, and the listbox
// aria text ("Qwen 7B, on-device, GPU, 38 tokens per second"). No DOM, no React — the
// ModelSelector component renders this and owns the popover/search/keyboard interaction.
import type { AgentState, Residency } from '../aperture'
import type { Estimate } from './estimateModel'

export type ModelProvider = 'openai' | 'anthropic' | 'google' | 'meta' | 'mistral' | 'local' | 'custom'
export type ModelPlacement = 'gpu' | 'cpu'
export type ModelStatus = 'connected' | 'available' | 'connecting' | 'unloaded' | 'offline' | 'error'

export interface Model {
  id: string
  name: string
  provider: ModelProvider
  /** Human provider name for the cloud-provider group heading and search. */
  providerLabel: string
  residency: Residency
  /** Context window in tokens (shown in mono, e.g. "128K", "1M"). */
  contextWindow: number
  /** Throughput; drives the 6-tick speed bar and the aria text. */
  tokensPerSecond: number
  status: ModelStatus
  /** Local models only: where inference runs ("GPU" / "CPU"). */
  placement?: ModelPlacement
  vision?: boolean
  computerUse?: boolean
}

export type ModelFilterId = 'all' | 'on-device' | 'cloud' | 'vision' | 'computer'
export interface ModelFilter {
  id: ModelFilterId
  label: string
}
// Filter chips in the popover, in order (§13.8 Popover contents).
export const MODEL_FILTERS: ModelFilter[] = [
  { id: 'all', label: 'All' },
  { id: 'on-device', label: 'On-device' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'vision', label: 'Vision' },
  { id: 'computer', label: 'Computer use' },
]

export function modelIsOnDevice(m: Model): boolean {
  return m.residency === 'local' || m.residency === 'hybrid'
}
export function modelIsCloud(m: Model): boolean {
  return m.residency === 'cloud' || m.residency === 'hybrid'
}

export function modelMatchesFilter(m: Model, filter: ModelFilterId): boolean {
  switch (filter) {
    case 'all':
      return true
    case 'on-device':
      return modelIsOnDevice(m)
    case 'cloud':
      return modelIsCloud(m)
    case 'vision':
      return m.vision === true
    case 'computer':
      return m.computerUse === true
  }
}

export function modelMatchesSearch(m: Model, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return m.name.toLowerCase().includes(q) || m.providerLabel.toLowerCase().includes(q)
}

// Suitability against the current estimate (§13.8 Unsuitable model). A task that needs
// Computer use rules out a model without it; the option stays selectable but dims to 60%
// and shows the reason on its second line.
export interface ModelSuitability {
  suitable: boolean
  reason?: string
}
export function modelSuitability(m: Model, estimate: Estimate | null | undefined): ModelSuitability {
  if (estimate && estimate.usesComputer && m.computerUse !== true) {
    return { suitable: false, reason: 'Needs Computer use for this task' }
  }
  return { suitable: true }
}

// Speed bar: six ticks, filled by throughput (§13.8 Model option, tick bar §13.20).
export const SPEED_TICK_COUNT = 6
const SPEED_THRESHOLDS = [8, 20, 40, 70, 110, 160]
export function speedTickCount(tokensPerSecond: number): number {
  let n = 0
  for (const t of SPEED_THRESHOLDS) if (tokensPerSecond >= t) n += 1
  return n
}

// Context window shown in mono ("128K", "1M"). Mock data uses decimal-round windows.
export function contextWindowLabel(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  if (tokens >= 1000) {
    return `${Math.round(tokens / 1000)}K`
  }
  return String(tokens)
}

// The trigger/option status dot shows only when the model is not connected (§13.8).
export function modelStatusDotState(status: ModelStatus): AgentState | null {
  switch (status) {
    case 'connected':
      return null
    case 'available':
      return 'ready'
    case 'connecting':
      return 'thinking'
    case 'unloaded':
      return 'idle'
    case 'offline':
      return 'offline'
    case 'error':
      return 'error'
  }
}

export function residencyWord(residency: Residency): string {
  switch (residency) {
    case 'local':
      return 'on-device'
    case 'cloud':
      return 'cloud'
    case 'hybrid':
      return 'hybrid'
    case 'offline':
      return 'offline'
    case 'permission':
      return 'needs permission'
  }
}
export function placementWord(placement: ModelPlacement): string {
  return placement === 'gpu' ? 'GPU' : 'CPU'
}

// Listbox option aria text (§13.8 Accessibility): "Qwen 7B, on-device, GPU, 38 tokens
// per second", with the current marker and any unsuitability reason appended.
export function modelOptionAriaLabel(
  m: Model,
  opts: { current?: boolean; suitability?: ModelSuitability } = {},
): string {
  const parts = [m.name, residencyWord(m.residency)]
  if (m.placement) parts.push(placementWord(m.placement))
  parts.push(`${Math.round(m.tokensPerSecond)} tokens per second`)
  const base = parts.join(', ')
  const extra: string[] = []
  if (opts.current) extra.push('current model')
  if (opts.suitability && !opts.suitability.suitable && opts.suitability.reason) {
    extra.push(opts.suitability.reason)
  }
  return extra.length ? `${base}. ${extra.join('. ')}` : base
}

// Recommended for this task: up to two suitable, online models, fastest first (§13.8).
export function recommendedModels(
  models: Model[],
  estimate: Estimate | null | undefined,
  limit = 2,
): Model[] {
  if (!estimate) return []
  return models
    .filter((m) => modelSuitability(m, estimate).suitable && m.status !== 'offline')
    .slice()
    .sort((a, b) => b.tokensPerSecond - a.tokensPerSecond)
    .slice(0, limit)
}

// Grouped option list (§13.8 Popover contents): Recommended, Workspace default,
// On-device, one group per cloud provider (first-seen order), then Endpoints. Each model
// appears once — a model already shown in an earlier group is not repeated below.
export interface ModelGroup {
  id: string
  title: string
  models: Model[]
}
export function groupModels(
  models: Model[],
  opts: { estimate?: Estimate | null; workspaceDefaultId?: string } = {},
): ModelGroup[] {
  const groups: ModelGroup[] = []
  const used = new Set<string>()
  const take = (id: string, title: string, list: Model[]): void => {
    const fresh = list.filter((m) => !used.has(m.id))
    if (fresh.length === 0) return
    fresh.forEach((m) => used.add(m.id))
    groups.push({ id, title, models: fresh })
  }

  take('recommended', 'Recommended for this task', recommendedModels(models, opts.estimate))
  if (opts.workspaceDefaultId) {
    const def = models.find((m) => m.id === opts.workspaceDefaultId)
    if (def) take('workspace-default', 'Workspace default', [def])
  }
  take('on-device', 'On-device', models.filter((m) => m.provider === 'local'))

  const cloudProviders: ModelProvider[] = []
  for (const m of models) {
    if (m.provider !== 'local' && m.provider !== 'custom' && !cloudProviders.includes(m.provider)) {
      cloudProviders.push(m.provider)
    }
  }
  for (const p of cloudProviders) {
    const list = models.filter((m) => m.provider === p)
    take(`provider-${p}`, list[0]?.providerLabel ?? p, list)
  }
  take('endpoints', 'Endpoints', models.filter((m) => m.provider === 'custom'))
  return groups
}

// An unloaded local model fills a 12-tick bar in the chip while it loads (§13.8, 14.2).
export const MODEL_LOAD_TICK_COUNT = 12
