// Pure model for the Models screen (PRD §11.6): connect providers, run local models, set role
// defaults and fallbacks, and show exactly where compute happens — GPU or CPU, on-device or cloud.
// No React, no DOM, and no Date.now / Math.random (the screen passes nowMs / hardware readouts in
// over IPC), so every function here is deterministic and unit-testable. Consumed by ModelRow,
// ProviderSection, RoleDefaults, LocalComputeLine, PlacementPopover, AddEndpointModal,
// ModelInspector, and ModelsScreen. The UI NEVER labels a model GPU when it runs on the CPU (§11.6).

// ---- Residency (§11.6): a 2 px stripe + glyph; local-network leaves the device so it reads cloud ----
export type ModelResidency = 'on-device' | 'local-network' | 'cloud'
export const MODEL_RESIDENCY_LABEL: Record<ModelResidency, string> = {
  'on-device': 'On-device', 'local-network': 'Local network', cloud: 'Cloud',
}
/** Map residency to the aperture ResidencyGlyph kind (§3.7): local-network uses the cloud glyph. */
export function modelResidencyGlyph(r: ModelResidency): 'local' | 'cloud' {
  return r === 'on-device' ? 'local' : 'cloud'
}
/** Local-network and cloud both leave this device and count as egress (§11.6, §3.6). */
export function residencyIsEgress(r: ModelResidency): boolean {
  return r !== 'on-device'
}

// ---- Toolbar tabs (§11.6): All / On-device / Cloud / Endpoints ----
export type ModelsTab = 'all' | 'on-device' | 'cloud' | 'endpoints'
export const MODELS_TABS: readonly ModelsTab[] = ['all', 'on-device', 'cloud', 'endpoints'] as const
export const MODELS_TAB_LABEL: Record<ModelsTab, string> = {
  all: 'All', 'on-device': 'On-device', cloud: 'Cloud', endpoints: 'Endpoints',
}

// ---- Provider connection state (§11.6 header: dot + word) ----
export type ProviderConnection = 'connected' | 'connecting' | 'unreachable'
export const PROVIDER_CONNECTION_LABEL: Record<ProviderConnection, string> = {
  connected: 'Connected', connecting: 'Connecting', unreachable: 'Unreachable',
}

// ---- Provider kind: a built-in cloud provider, an on-device runtime, or a user endpoint ----
export type ProviderKind = 'cloud' | 'on-device' | 'endpoint'

// ---- Role defaults (§11.6): three Model Selector chips; Reasoning carries a fallback chain ----
export type RoleKind = 'reasoning' | 'vision' | 'embeddings'
export const ROLE_ORDER: readonly RoleKind[] = ['reasoning', 'vision', 'embeddings'] as const
export const ROLE_LABEL: Record<RoleKind, string> = {
  reasoning: 'Reasoning', vision: 'Vision', embeddings: 'Embeddings',
}
export const ROLE_HINT: Record<RoleKind, string> = {
  reasoning: 'Planning and replies', vision: 'Screen understanding', embeddings: 'File search',
}
export const MAX_FALLBACKS = 2 // Reasoning: up to 2 more chips after the primary (§11.6)
// ---- Capability chips (§11.6): 20 px, up to 4 shown then a "+N" (order is display order) ----
export type ModelCapability = 'tools' | 'vision' | 'computer-use' | 'reasoning' | 'long-context'
export const CAPABILITY_ORDER: readonly ModelCapability[] =
  ['tools', 'vision', 'computer-use', 'reasoning', 'long-context'] as const
export const CAPABILITY_LABEL: Record<ModelCapability, string> = {
  tools: 'Tools', vision: 'Vision', 'computer-use': 'Computer use',
  reasoning: 'Reasoning', 'long-context': 'Long context',
}
export const MAX_CAPABILITY_CHIPS = 4 // then a single "+N" overflow chip (§11.6)

// ---- Load state (local only, §11.6): the row's second line reflects exactly one of these ----
export type LoadState =
  | 'not-downloaded' | 'downloading' | 'verifying' | 'on-disk'
  | 'loading' | 'loaded' | 'generating' | 'unloading'
export const LOAD_STATE_LABEL: Record<LoadState, string> = {
  'not-downloaded': 'Not downloaded', downloading: 'Downloading', verifying: 'Verifying',
  'on-disk': 'On disk', loading: 'Loading', loaded: 'Loaded',
  generating: 'Generating', unloading: 'Unloading',
}
/** The state maps to the aperture agent-state token so the dot colour matches the rest of the app. */
export const LOAD_STATE_TOKEN: Record<LoadState, string> = {
  'not-downloaded': 'var(--state-idle)', downloading: 'var(--state-executing)',
  verifying: 'var(--state-thinking)', 'on-disk': 'var(--state-idle)',
  loading: 'var(--state-thinking)', loaded: 'var(--state-ready)',
  generating: 'var(--state-executing)', unloading: 'var(--state-paused)',
}
/** Whether a load state is a settled resting point (no spinner/progress animation on the row). */
export function loadStateIsResting(s: LoadState): boolean {
  return s === 'not-downloaded' || s === 'on-disk' || s === 'loaded'
}

// ---- Placement (§11.6): where a local model's layers actually run ----
export type PlacementMode = 'auto' | 'gpu' | 'cpu'
export const PLACEMENT_MODE_ORDER: readonly PlacementMode[] = ['auto', 'gpu', 'cpu'] as const
export const PLACEMENT_MODE_LABEL: Record<PlacementMode, string> = {
  auto: 'Auto', gpu: 'GPU', cpu: 'CPU',
}
// ---- Compute backend (§11.6 local compute line + placement badge) ----
export type Backend = 'cuda' | 'metal' | 'vulkan' | 'cpu-avx2' | 'cpu-avx512'
export const BACKEND_LABEL: Record<Backend, string> = {
  cuda: 'CUDA', metal: 'Metal', vulkan: 'Vulkan', 'cpu-avx2': 'CPU AVX2', 'cpu-avx512': 'CPU AVX-512',
}
export function backendIsGpu(b: Backend): boolean {
  return b === 'cuda' || b === 'metal' || b === 'vulkan'
}

// ---- Keep-loaded policy (Placement popover → Advanced, §11.6) ----
export type KeepLoaded = '5min' | '30min' | 'always' | 'per-run'
export const KEEP_LOADED_ORDER: readonly KeepLoaded[] = ['5min', '30min', 'always', 'per-run'] as const
export const KEEP_LOADED_LABEL: Record<KeepLoaded, string> = {
  '5min': '5 minutes', '30min': '30 minutes', always: 'Always', 'per-run': 'Unload after each run',
}

// ---- Add-endpoint API styles (§11.6 modal) ----
export type ApiStyle = 'openai' | 'anthropic' | 'ollama' | 'llamacpp' | 'lmstudio' | 'vllm'
export const API_STYLE_ORDER: readonly ApiStyle[] =
  ['openai', 'anthropic', 'ollama', 'llamacpp', 'lmstudio', 'vllm'] as const
export const API_STYLE_LABEL: Record<ApiStyle, string> = {
  openai: 'OpenAI-compatible', anthropic: 'Anthropic Messages', ollama: 'Ollama',
  llamacpp: 'llama.cpp server', lmstudio: 'LM Studio', vllm: 'vLLM',
}

// ---- Test-connection checks (§11.6 modal): five sequential 28 px rows ----
export type TestCheck = 'resolve' | 'secure' | 'auth' | 'list' | 'sample'
export const TEST_CHECK_ORDER: readonly TestCheck[] = ['resolve', 'secure', 'auth', 'list', 'sample'] as const
export const TEST_CHECK_LABEL: Record<TestCheck, string> = {
  resolve: 'Resolve host', secure: 'Secure connection', auth: 'Authenticate',
  list: 'List models', sample: 'Sample reply',
}
export type TestCheckState = 'pending' | 'running' | 'pass' | 'warn' | 'fail'
export const TEST_CHECK_MIN_RUNNING_MS = 100 // each row shows the travelling segment ≥100 ms (§11.6)

// ---- Inspector tabs (§11.6) ----
export type ModelInspectorTab = 'details' | 'capabilities' | 'usage'
export const MODEL_INSPECTOR_TABS: readonly ModelInspectorTab[] = ['details', 'capabilities', 'usage'] as const
export const MODEL_INSPECTOR_TAB_LABEL: Record<ModelInspectorTab, string> = {
  details: 'Details', capabilities: 'Capabilities', usage: 'Usage',
}
// ---- Domain shapes (supplied by the agent runtime over IPC; the UI only displays them) ----

/** Where a local model's layers actually run right now (§11.6). */
export interface ModelPlacement {
  onGpu: boolean          // false ⇒ pure CPU; the row must NOT read "GPU" (§11.6 hard rule)
  backend: Backend
  gpuLayers: number       // layers resident on the GPU
  totalLayers: number     // total transformer layers
  vramGb: number          // VRAM this model holds
  ramGb: number           // system RAM this model holds
}

/** Measured throughput. Both undefined until the model has run once ("Not measured", §11.6). */
export interface ModelSpeed {
  tokensPerSec?: number   // decode p50
  firstTokenMs?: number   // first-token latency p50
}

/** Per-million-token price for a cloud model (§11.6, cloud rows only). */
export interface ModelPrice {
  inputPerMTok: number
  outputPerMTok: number
}

export interface ModelEntry {
  id: string
  providerId: string
  name: string
  quant?: string          // e.g. "Q4_K_M" (local rows, type.mono.xs)
  residency: ModelResidency
  capabilities: readonly ModelCapability[]
  contextTokens: number
  maxContextTokens?: number
  layerCount?: number     // local models: total transformer layers (placement slider range)
  sizeBytes?: number      // local: on-disk / download size
  downloadedBytes?: number // during 'downloading'
  speed?: ModelSpeed
  placement?: ModelPlacement // local only
  loadState?: LoadState      // local only
  price?: ModelPrice         // cloud only
  isDefaultFor?: readonly RoleKind[] // roles this model is the primary default for
}

export interface ProviderEntry {
  id: string
  name: string
  kind: ProviderKind
  connection: ProviderConnection
  residency: ModelResidency
  managed?: boolean       // built-in providers can't be removed, only managed
}
/** The live local-compute readout for the 44 px instrument line (§11.6). */
export interface LocalCompute {
  hasGpu: boolean
  gpuName?: string        // e.g. "NVIDIA RTX 4070"
  vramUsedGb: number
  vramTotalGb: number
  ramUsedGb: number
  ramTotalGb: number
  backend: Backend
  status: 'idle' | 'generating'
}

/** A role default: a primary model, and (Reasoning only) an ordered fallback chain (§11.6). */
export interface RoleDefault {
  role: RoleKind
  primaryModelId: string | null
  fallbackModelIds: readonly string[] // ≤ MAX_FALLBACKS; only meaningful for 'reasoning'
}

// ---- Tab membership (§11.6 toolbar): which providers/models a tab shows ----
export function providerInTab(p: ProviderEntry, tab: ModelsTab): boolean {
  switch (tab) {
    case 'all': return true
    case 'on-device': return p.residency === 'on-device'
    case 'cloud': return p.residency !== 'on-device' && p.kind !== 'endpoint'
    case 'endpoints': return p.kind === 'endpoint'
  }
}

// ---- Capability chips: show the first MAX, collapse the rest into a "+N" (§11.6) ----
export interface CapabilityChips {
  shown: readonly ModelCapability[]
  overflow: number
}
export function visibleCapabilities(caps: readonly ModelCapability[]): CapabilityChips {
  const ordered = CAPABILITY_ORDER.filter((c) => caps.includes(c))
  if (ordered.length <= MAX_CAPABILITY_CHIPS) return { shown: ordered, overflow: 0 }
  return { shown: ordered.slice(0, MAX_CAPABILITY_CHIPS), overflow: ordered.length - MAX_CAPABILITY_CHIPS }
}
// ---- Context window (§11.6): compact "128K" / "1M" mono label from a raw token count ----
export function contextWindowLabel(tokens: number): string {
  if (tokens <= 0) return '0'
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  if (tokens >= 1000) {
    const k = tokens / 1000
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`
  }
  return String(tokens)
}

// ---- Bytes (§11.6 download sizes / memory): base-1024, one decimal above KB ----
export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  const unit = units[i] ?? 'B'
  return `${i === 0 ? Math.round(v) : v.toFixed(1)} ${unit}`
}

// ---- Speed (§11.6): tokens/sec p50 + a 12-tick bar scaled to the fastest measured on this machine ----
export function speedLabel(speed: ModelSpeed | undefined): string {
  if (!speed || speed.tokensPerSec === undefined) return 'Not measured'
  return `${Math.round(speed.tokensPerSec)} tok/s`
}
export function speedAccessibleLabel(speed: ModelSpeed | undefined, isFastest: boolean): string {
  if (!speed || speed.tokensPerSec === undefined) return 'Speed not measured yet'
  const base = `${Math.round(speed.tokensPerSec)} tokens per second`
  return isFastest ? `${base}, fastest on this machine` : base
}
export function firstTokenLabel(speed: ModelSpeed | undefined): string | null {
  if (!speed || speed.firstTokenMs === undefined) return null
  return `${Math.round(speed.firstTokenMs)} ms`
}
/** 0..1 fill for the 12-tick speed bar, scaled to the fastest measured throughput (§11.6). */
export function speedTickFraction(tps: number | undefined, fastestTps: number): number {
  if (tps === undefined || fastestTps <= 0) return 0
  return Math.max(0, Math.min(1, tps / fastestTps))
}
/** Whole ticks lit for a value in [0,1] over a 12- (or n-) tick bar; clamped, rounded, ≥1 if >0. */
export function fractionToTicks(fraction: number, count = 12): number {
  const f = Math.max(0, Math.min(1, fraction))
  if (f <= 0) return 0
  return Math.max(1, Math.min(count, Math.round(f * count)))
}

// ---- Price (§11.6, cloud only): input/output per-million-token, mono ----
export function pricePerMTokLabel(usd: number): string {
  if (usd === 0) return 'Free'
  return `$${usd.toFixed(2)}/M`
}
export function priceRowLabel(price: ModelPrice | undefined): string | null {
  if (!price) return null
  return `${pricePerMTokLabel(price.inputPerMTok)} in · ${pricePerMTokLabel(price.outputPerMTok)} out`
}

// ---- Placement badge (§11.6, local only): "GPU, CUDA" / "Split: 24 of 32 layers on GPU" / "CPU, AVX2"
// The hard rule: never say GPU when the model runs on the CPU. ----
export function placementBadgeLabel(p: ModelPlacement): string {
  if (!p.onGpu || p.gpuLayers <= 0) return `CPU, ${BACKEND_LABEL[p.backend]}`
  if (p.gpuLayers >= p.totalLayers) return `GPU, ${BACKEND_LABEL[p.backend]}`
  return `Split: ${p.gpuLayers} of ${p.totalLayers} layers on GPU`
}
/** The memory line under the badge, e.g. "VRAM 5.2 GB, RAM 0.8 GB"; omits a zero half. */
export function placementMemoryLabel(p: ModelPlacement): string {
  const parts: string[] = []
  if (p.vramGb > 0) parts.push(`VRAM ${p.vramGb.toFixed(1)} GB`)
  if (p.ramGb > 0 || parts.length === 0) parts.push(`RAM ${p.ramGb.toFixed(1)} GB`)
  return parts.join(', ')
}
/** The residency stripe / badge accent token: GPU split reads volt, pure CPU reads neutral. */
export function placementAccentToken(p: ModelPlacement): string {
  return p.onGpu && p.gpuLayers > 0 ? 'var(--volt-400)' : 'var(--state-idle)'
}
// ---- Load-state actions (§11.6, local only): the primary control the row's second line offers ----
export function loadStateAction(state: LoadState, sizeBytes?: number): string | null {
  switch (state) {
    case 'not-downloaded': return sizeBytes ? `Download (${formatBytes(sizeBytes)})` : 'Download'
    case 'downloading': return 'Pause'
    case 'on-disk': return 'Load'
    case 'loaded': return 'Unload'
    case 'generating': return 'Stop'
    case 'verifying':
    case 'loading':
    case 'unloading': return null // transient; the row shows progress, not an action
  }
}
/** Download progress as a 0..1 fraction (for the 12-tick download bar). */
export function downloadFraction(e: Pick<ModelEntry, 'downloadedBytes' | 'sizeBytes'>): number {
  if (!e.sizeBytes || e.sizeBytes <= 0 || e.downloadedBytes === undefined) return 0
  return Math.max(0, Math.min(1, e.downloadedBytes / e.sizeBytes))
}
export function downloadProgressLabel(e: Pick<ModelEntry, 'downloadedBytes' | 'sizeBytes'>): string {
  if (!e.sizeBytes || e.downloadedBytes === undefined) return ''
  return `${formatBytes(e.downloadedBytes)} of ${formatBytes(e.sizeBytes)}`
}

// ---- Auto placement (§11.6): compute the split the runtime would pick, for the decision line.
// Weights + KV cache must fit in (free VRAM − 1 GB headroom) to go fully on the GPU; otherwise put
// as many whole layers on the GPU as fit and the rest on the CPU; with no GPU, everything is CPU. ----
export const VRAM_HEADROOM_GB = 1

export interface AutoPlacement {
  onGpu: boolean
  gpuLayers: number
  totalLayers: number
}
export function autoPlacement(
  weightsGb: number, kvCacheGb: number, totalLayers: number, freeVramGb: number, hasGpu: boolean,
): AutoPlacement {
  if (!hasGpu || totalLayers <= 0) return { onGpu: false, gpuLayers: 0, totalLayers }
  const budget = freeVramGb - VRAM_HEADROOM_GB
  const needed = weightsGb + kvCacheGb
  if (needed <= budget) return { onGpu: true, gpuLayers: totalLayers, totalLayers }
  const perLayerGb = needed / totalLayers
  const fit = perLayerGb > 0 ? Math.floor(budget / perLayerGb) : 0
  const gpuLayers = Math.max(0, Math.min(totalLayers, fit))
  return { onGpu: gpuLayers > 0, gpuLayers, totalLayers }
}
/** The plain-language decision line for the Placement popover (§11.6). */
export function placementDecisionLine(
  a: AutoPlacement, freeVramGb: number, estTps?: number,
): string {
  const speed = estTps !== undefined ? ` About ${Math.round(estTps)} tokens per second.` : ''
  if (!a.onGpu) return `No GPU headroom — all ${a.totalLayers} layers run on the CPU.${speed}`
  if (a.gpuLayers >= a.totalLayers) {
    return `Fits in ${freeVramGb.toFixed(0)} GB of free VRAM: all ${a.totalLayers} layers on the GPU.${speed}`
  }
  return `Partial fit: ${a.gpuLayers} of ${a.totalLayers} layers on the GPU, the rest on the CPU.${speed}`
}

// ---- Context-length options (§11.6 Advanced): 4K…max, each with a memory estimate ----
export const CONTEXT_LENGTH_STEPS: readonly number[] = [4096, 8192, 16384, 32768, 65536, 131072] as const
export function contextLengthOptions(maxTokens: number, kvGbPerKTok: number): {
  tokens: number; label: string; estGb: number
}[] {
  const steps = CONTEXT_LENGTH_STEPS.filter((t) => t <= maxTokens)
  if (!steps.includes(maxTokens)) steps.push(maxTokens)
  return steps.map((tokens) => ({
    tokens,
    label: contextWindowLabel(tokens),
    estGb: (tokens / 1000) * kvGbPerKTok,
  }))
}

// ---- Local compute line (§11.6): GPU name, VRAM bar, backend, RAM, status; CPU fallback note ----
export const NO_GPU_NOTE = 'No supported GPU. Local models run on the CPU.'
export interface ComputeReadout {
  gpuName: string
  vram: string           // "5.2 / 8.0 GB"
  vramFraction: number   // 0..1 for the 12-tick bar
  backend: string
  ram: string
  status: string         // "Idle" | "Generating"
}
export function localComputeReadout(c: LocalCompute): ComputeReadout {
  return {
    gpuName: c.hasGpu ? (c.gpuName ?? 'GPU') : 'CPU only',
    vram: `${c.vramUsedGb.toFixed(1)} / ${c.vramTotalGb.toFixed(1)} GB`,
    vramFraction: c.vramTotalGb > 0 ? Math.max(0, Math.min(1, c.vramUsedGb / c.vramTotalGb)) : 0,
    backend: BACKEND_LABEL[c.backend],
    ram: `${c.ramUsedGb.toFixed(1)} / ${c.ramTotalGb.toFixed(1)} GB`,
    status: c.status === 'generating' ? 'Generating' : 'Idle',
  }
}
// ---- Add-endpoint URL analysis (§11.6): residency is detected from the Base URL, not chosen ----
export interface ParsedEndpointUrl {
  scheme: 'http' | 'https' | ''
  host: string          // hostname without port
  port: string
}
/** Parse a base URL without throwing; accepts scheme-less input like "localhost:11434". */
export function parseEndpointUrl(raw: string): ParsedEndpointUrl {
  const trimmed = raw.trim()
  const m = /^(https?):\/\/(.*)$/i.exec(trimmed)
  const scheme = m ? (m[1]!.toLowerCase() as 'http' | 'https') : ''
  const rest = m ? m[2]! : trimmed
  const authority = rest.split(/[/?#]/)[0] ?? ''
  // Strip credentials, then split host/port (handle bracketed IPv6).
  const hostPort = authority.includes('@') ? authority.slice(authority.indexOf('@') + 1) : authority
  if (hostPort.startsWith('[')) {
    const end = hostPort.indexOf(']')
    const host = end >= 0 ? hostPort.slice(1, end) : hostPort.slice(1)
    const port = end >= 0 && hostPort[end + 1] === ':' ? hostPort.slice(end + 2) : ''
    return { scheme, host: host.toLowerCase(), port }
  }
  const [host = '', port = ''] = hostPort.split(':')
  return { scheme, host: host.toLowerCase(), port }
}
/** Loopback ⇒ on-device; RFC-1918 / link-local / .local ⇒ local-network; anything else ⇒ cloud. */
export function residencyFromUrl(raw: string): ModelResidency {
  const { host } = parseEndpointUrl(raw)
  if (host === '') return 'cloud'
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost')) {
    return 'on-device'
  }
  const isPrivate =
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^fe80:/i.test(host) || /^fc/i.test(host) || /^fd/i.test(host) ||
    host.endsWith('.local')
  return isPrivate ? 'local-network' : 'cloud'
}
/** The Secure-connection check result for a base URL (§11.6): plain http off-device warns, never fails. */
export function secureCheckResult(raw: string): { state: 'pass' | 'warn'; note?: string } {
  const { scheme } = parseEndpointUrl(raw)
  const residency = residencyFromUrl(raw)
  if (scheme === 'https') return { state: 'pass' }
  if (residency === 'on-device') return { state: 'pass', note: 'Loopback' }
  return { state: 'warn', note: 'Not encrypted' }
}
// ---- OS keychain label (§11.6): the API key never touches SQLite; it goes to the OS vault ----
export type OsPlatform = 'win32' | 'darwin' | 'linux'
export function keychainLabel(platform: OsPlatform): string {
  switch (platform) {
    case 'win32': return 'Stored in Windows Credential Manager'
    case 'darwin': return 'Stored in the macOS Keychain'
    case 'linux': return 'Stored in the system Secret Service'
  }
}

// ---- Add-endpoint draft (§11.6 modal): the model validates; the UI renders + tests ----
export interface EndpointHeader {
  id: string
  key: string
  value: string
}
export interface EndpointDraft {
  name: string
  apiStyle: ApiStyle
  baseUrl: string
  apiKey: string
  headers: readonly EndpointHeader[]
}
export function newEndpointDraft(): EndpointDraft {
  return { name: '', apiStyle: 'openai', baseUrl: '', apiKey: '', headers: [] }
}
/** Default base-URL placeholder per API style — a real, familiar default so the field reads correctly. */
export const API_STYLE_PLACEHOLDER: Record<ApiStyle, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  ollama: 'http://localhost:11434',
  llamacpp: 'http://localhost:8080',
  lmstudio: 'http://localhost:1234/v1',
  vllm: 'http://localhost:8000/v1',
}
/** Can we attempt Test connection? Name + a parseable base URL host are the minimum. */
export function canTestEndpoint(d: EndpointDraft): boolean {
  return d.name.trim().length > 0 && parseEndpointUrl(d.baseUrl).host.length > 0
}
/** Can we save? Loopback/local endpoints need no key; off-device styles that aren't Ollama do. */
export function endpointNeedsKey(d: EndpointDraft): boolean {
  if (residencyFromUrl(d.baseUrl) === 'on-device') return false
  return d.apiStyle !== 'ollama'
}
export function canSaveEndpoint(d: EndpointDraft, testPassed: boolean): boolean {
  if (!canTestEndpoint(d)) return false
  if (endpointNeedsKey(d) && d.apiKey.trim().length === 0) return false
  return testPassed
}
// ---- Test-connection sequencing (§11.6): five checks run in order, stop at the first failure ----
export type TestOutcome = 'pass' | 'warn' | 'fail'
/**
 * Per-check display state for a run that has completed `stepIndex` checks.
 * Checks before the cursor show their outcome; the cursor check is 'running'; the rest 'pending'.
 * A 'fail' halts the sequence, so everything after a failed check stays 'pending'.
 */
export function testCheckStates(
  outcomes: readonly TestOutcome[], stepIndex: number,
): TestCheckState[] {
  const out: TestCheckState[] = []
  let halted = false
  for (let i = 0; i < TEST_CHECK_ORDER.length; i += 1) {
    if (halted) { out.push('pending'); continue }
    if (i < stepIndex) {
      const o = outcomes[i] ?? 'pass'
      out.push(o)
      if (o === 'fail') halted = true
    } else if (i === stepIndex) {
      out.push('running')
    } else {
      out.push('pending')
    }
  }
  return out
}
/** The run is finished when the cursor is past the last check, or a completed check failed. */
export function testRunComplete(outcomes: readonly TestOutcome[], stepIndex: number): boolean {
  if (stepIndex >= TEST_CHECK_ORDER.length) return true
  for (let i = 0; i < Math.min(stepIndex, outcomes.length); i += 1) {
    if (outcomes[i] === 'fail') return true
  }
  return false
}
export function testRunSucceeded(outcomes: readonly TestOutcome[]): boolean {
  return outcomes.length >= TEST_CHECK_ORDER.length && !outcomes.includes('fail')
}
export function testCheckAccessibleLabel(check: TestCheck, state: TestCheckState, note?: string): string {
  const name = TEST_CHECK_LABEL[check]
  switch (state) {
    case 'pending': return `${name}: waiting`
    case 'running': return `${name}: in progress`
    case 'pass': return `${name}: passed`
    case 'warn': return `${name}: ${note ?? 'warning'}`
    case 'fail': return `${name}: failed${note ? ` — ${note}` : ''}`
  }
}
/** On a successful run, discovered models become a checklist with the first preselected (§11.6). */
export function preselectedDiscovered(modelIds: readonly string[]): Set<string> {
  const first = modelIds[0]
  return first === undefined ? new Set<string>() : new Set<string>([first])
}
// ---- Role defaults + fallback chain (§11.6): Reasoning may keep up to MAX_FALLBACKS fallbacks ----
export function roleSupportsFallback(role: RoleKind): boolean {
  return role === 'reasoning'
}
export function canAddFallback(rd: RoleDefault): boolean {
  return roleSupportsFallback(rd.role) && rd.fallbackModelIds.length < MAX_FALLBACKS
}
export function addFallback(rd: RoleDefault, modelId: string): RoleDefault {
  if (!canAddFallback(rd)) return rd
  if (rd.primaryModelId === modelId || rd.fallbackModelIds.includes(modelId)) return rd
  return { ...rd, fallbackModelIds: [...rd.fallbackModelIds, modelId] }
}
export function removeFallback(rd: RoleDefault, modelId: string): RoleDefault {
  return { ...rd, fallbackModelIds: rd.fallbackModelIds.filter((id) => id !== modelId) }
}
/** Move a fallback chip one slot toward the primary (dir -1) or away from it (dir +1). */
export function reorderFallback(rd: RoleDefault, index: number, dir: -1 | 1): RoleDefault {
  const next = [...rd.fallbackModelIds]
  const target = index + dir
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return rd
  const a = next[index]!
  const b = next[target]!
  next[index] = b
  next[target] = a
  return { ...rd, fallbackModelIds: next }
}
export function setPrimary(rd: RoleDefault, modelId: string): RoleDefault {
  return { ...rd, primaryModelId: modelId, fallbackModelIds: rd.fallbackModelIds.filter((id) => id !== modelId) }
}
/** The whole chain, primary first, as an accessible sentence for screen readers. */
export function fallbackChainLabel(rd: RoleDefault, nameOf: (id: string) => string): string {
  const primary = rd.primaryModelId ? nameOf(rd.primaryModelId) : 'none'
  if (!roleSupportsFallback(rd.role) || rd.fallbackModelIds.length === 0) {
    return `${ROLE_LABEL[rd.role]}: ${primary}`
  }
  const chain = [primary, ...rd.fallbackModelIds.map(nameOf)].join(', then ')
  return `${ROLE_LABEL[rd.role]}: ${chain}`
}
// ---- Grouping + filtering (§11.6 provider sections + Ctrl+F filter) ----
export interface ProviderSection {
  provider: ProviderEntry
  models: readonly ModelEntry[]
}
export function modelMatchesQuery(m: ModelEntry, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (q === '') return true
  return m.name.toLowerCase().includes(q) || (m.quant ?? '').toLowerCase().includes(q)
}
/**
 * Build the ordered provider sections for a tab + filter. Providers keep their given order; a
 * provider is shown when it belongs to the tab, even if the filter empties its model list (its
 * header still renders so the user can Manage/Retry an unreachable one).
 */
export function buildSections(
  providers: readonly ProviderEntry[], models: readonly ModelEntry[], tab: ModelsTab, query: string,
): ProviderSection[] {
  return providers
    .filter((p) => providerInTab(p, tab))
    .map((provider) => ({
      provider,
      models: models.filter((m) => m.providerId === provider.id && modelMatchesQuery(m, query)),
    }))
}
/** Flat model-id order for J/K navigation across the visible sections. */
export function flatModelOrder(sections: readonly ProviderSection[]): string[] {
  return sections.flatMap((s) => s.models.map((m) => m.id))
}
export function moveSelection(order: readonly string[], current: string | null, dir: -1 | 1): string | null {
  if (order.length === 0) return null
  const i = current ? order.indexOf(current) : -1
  if (i < 0) return dir > 0 ? order[0]! : order[order.length - 1]!
  const next = Math.max(0, Math.min(order.length - 1, i + dir))
  return order[next]!
}

// ---- Provider connection → aperture state token (the header dot colour) ----
export const CONNECTION_TOKEN: Record<ProviderConnection, string> = {
  connected: 'var(--state-completed)', connecting: 'var(--state-thinking)', unreachable: 'var(--state-error)',
}
/** Unreachable providers dim their rows to 60% and offer Retry / Show details (§11.6 error state). */
export function providerRowsDimmed(p: ProviderEntry): boolean {
  return p.connection === 'unreachable'
}
// ---- Empty + error copy (§11.6) ----
export const MODELS_EMPTY_TITLE = 'No models yet'
export const MODELS_EMPTY_BODY =
  'SXCLAW needs at least one model. Download the on-device starter model or connect a provider.'
export const STARTER_MODEL_SIZE_BYTES = 2_400_000_000 // ~2.4 GB starter (label only)
export function starterModelActionLabel(): string {
  return `Download starter model (${formatBytes(STARTER_MODEL_SIZE_BYTES)})`
}
export const UNREACHABLE_HINT = 'Provider unreachable. Check the endpoint, then retry.'
export const OUT_OF_VRAM_TITLE = 'Not enough VRAM to load fully'
export const OUT_OF_VRAM_BODY = 'This model is larger than the free VRAM. Load a split across GPU and CPU, or load on the CPU.'
export const CHECKSUM_MISMATCH_BODY = 'The download failed its checksum. SXCLAW retried once and it failed again.'

// ---- Row overflow menu (§11.6 right edge) ----
export interface ModelMenuItem {
  id: 'default' | 'benchmark' | 'unload' | 'remove'
  label: string
  destructive?: boolean
}
export function modelMenuItems(m: ModelEntry): ModelMenuItem[] {
  const items: ModelMenuItem[] = [
    { id: 'default', label: 'Set as default' },
    { id: 'benchmark', label: 'Benchmark' },
  ]
  if (m.residency === 'on-device' && (m.loadState === 'loaded' || m.loadState === 'generating')) {
    items.push({ id: 'unload', label: 'Unload' })
  }
  items.push({ id: 'remove', label: 'Remove', destructive: true })
  return items
}

// ---- Layout + responsive (§11.6) ----
export const ROLE_DEFAULTS_HEIGHT = 64
export const COMPUTE_LINE_HEIGHT = 44
export const PROVIDER_HEADER_HEIGHT = 36
export const MODEL_ROW_HEIGHT = 52
export const FALLBACK_ARROW_WIDTH = 12
export const SPEED_TICKS = 12
export const VRAM_TICKS = 12
export const ADD_ENDPOINT_MODAL_WIDTH = 560
export const TEST_CHECK_ROW_HEIGHT = 28
/** <1280 px: price + capability chips wrap to a 2nd line, compute line wraps (§11.6). */
export const COMPACT_BELOW = 1280
/** ≥1920 px: the Inspector opens by default (§11.6). */
export const INSPECTOR_DEFAULT_AT = 1920
export function isCompactWidth(width: number): boolean {
  return width < COMPACT_BELOW
}
export function inspectorDefaultsOpen(width: number): boolean {
  return width >= INSPECTOR_DEFAULT_AT
}
// ---- Keyboard (§11.6): the screen-level shortcut map ----
export type ModelsShortcut =
  | 'open' | 'selector' | 'down' | 'up' | 'enter' | 'set-default' | 'filter'
export interface KeyChord {
  key: string
  ctrl?: boolean
  label: string
  hint: string
}
export const MODELS_SHORTCUTS: Record<ModelsShortcut, KeyChord> = {
  open: { key: '9', ctrl: true, label: 'Ctrl+9', hint: 'Open Models' },
  selector: { key: 'm', ctrl: true, label: 'Ctrl+M', hint: 'Model selector' },
  down: { key: 'j', label: 'J', hint: 'Next model' },
  up: { key: 'k', label: 'K', hint: 'Previous model' },
  enter: { key: 'Enter', label: 'Enter', hint: 'Open model' },
  'set-default': { key: 'd', label: 'D', hint: 'Set Reasoning default' },
  filter: { key: 'f', ctrl: true, label: 'Ctrl+F', hint: 'Filter' },
}
/** Resolve a keydown to a shortcut id (deterministic; the screen passes plain key + modifier flags). */
export function matchShortcut(key: string, ctrlOrMeta: boolean): ModelsShortcut | null {
  const k = key.length === 1 ? key.toLowerCase() : key
  for (const id of Object.keys(MODELS_SHORTCUTS) as ModelsShortcut[]) {
    const c = MODELS_SHORTCUTS[id]
    if (c.key === k && Boolean(c.ctrl) === ctrlOrMeta) return id
  }
  return null
}

