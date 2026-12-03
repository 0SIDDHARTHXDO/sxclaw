// Pure-logic tests for the Models screen model (§11.6). Node env, no DOM. Mirrors the deterministic
// contract every component relies on: residency/egress, capability overflow, formatting, auto
// placement, endpoint URL analysis, the test-connection sequence, and role-default fallback edits.
import { describe, it, expect } from 'vitest'
import {
  modelResidencyGlyph, residencyIsEgress, providerInTab, visibleCapabilities,
  contextWindowLabel, formatBytes, speedLabel, speedAccessibleLabel, firstTokenLabel,
  speedTickFraction, fractionToTicks, pricePerMTokLabel, priceRowLabel, placementBadgeLabel,
  placementMemoryLabel, loadStateAction, downloadFraction, autoPlacement, placementDecisionLine,
  contextLengthOptions, localComputeReadout, parseEndpointUrl, residencyFromUrl, secureCheckResult,
  keychainLabel, newEndpointDraft, canTestEndpoint, endpointNeedsKey, canSaveEndpoint,
  testCheckStates, testRunComplete, testRunSucceeded, preselectedDiscovered, canAddFallback,
  addFallback, removeFallback, reorderFallback, setPrimary, fallbackChainLabel, buildSections,
  flatModelOrder, moveSelection, modelMenuItems, matchShortcut, isCompactWidth, inspectorDefaultsOpen,
  MAX_FALLBACKS, TEST_CHECK_ORDER,
  type ModelEntry, type ProviderEntry, type RoleDefault, type ModelPlacement, type LocalCompute,
} from './modelsModel'

const local = (over: Partial<ModelEntry>): ModelEntry => ({
  id: 'm', providerId: 'p', name: 'Model', residency: 'on-device', capabilities: [],
  contextTokens: 8192, ...over,
})
const provider = (over: Partial<ProviderEntry>): ProviderEntry => ({
  id: 'p', name: 'P', kind: 'on-device', connection: 'connected', residency: 'on-device', ...over,
})
describe('residency', () => {
  it('maps local-network to the cloud glyph and counts it as egress', () => {
    expect(modelResidencyGlyph('on-device')).toBe('local')
    expect(modelResidencyGlyph('local-network')).toBe('cloud')
    expect(modelResidencyGlyph('cloud')).toBe('cloud')
    expect(residencyIsEgress('on-device')).toBe(false)
    expect(residencyIsEgress('local-network')).toBe(true)
    expect(residencyIsEgress('cloud')).toBe(true)
  })
})

describe('providerInTab', () => {
  it('routes providers to the right toolbar tab', () => {
    const onDev = provider({ residency: 'on-device', kind: 'on-device' })
    const cloud = provider({ residency: 'cloud', kind: 'cloud' })
    const endp = provider({ residency: 'local-network', kind: 'endpoint' })
    expect(providerInTab(onDev, 'all')).toBe(true)
    expect(providerInTab(onDev, 'on-device')).toBe(true)
    expect(providerInTab(cloud, 'cloud')).toBe(true)
    expect(providerInTab(cloud, 'endpoints')).toBe(false)
    expect(providerInTab(endp, 'endpoints')).toBe(true)
    expect(providerInTab(endp, 'cloud')).toBe(false) // endpoints don't double as cloud
  })
})

describe('visibleCapabilities', () => {
  it('preserves canonical order and never overflows at or below the cap', () => {
    expect(visibleCapabilities(['vision', 'tools'])).toEqual({ shown: ['tools', 'vision'], overflow: 0 })
  })
  it('shows the first four then a +N', () => {
    const r = visibleCapabilities(['tools', 'vision', 'computer-use', 'reasoning', 'long-context'])
    expect(r.shown).toHaveLength(4)
    expect(r.overflow).toBe(1)
    expect(r.shown[0]).toBe('tools')
  })
})

describe('formatting', () => {
  it('formats context windows compactly', () => {
    expect(contextWindowLabel(8192)).toBe('8.2K')
    expect(contextWindowLabel(128000)).toBe('128K')
    expect(contextWindowLabel(1_000_000)).toBe('1M')
    expect(contextWindowLabel(200)).toBe('200')
  })
  it('formats bytes in base 1024', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(2_400_000_000)).toBe('2.2 GB')
  })
})
describe('speed', () => {
  it('reads "Not measured" until a run exists', () => {
    expect(speedLabel(undefined)).toBe('Not measured')
    expect(speedLabel({})).toBe('Not measured')
    expect(speedLabel({ tokensPerSec: 37.6 })).toBe('38 tok/s')
    expect(firstTokenLabel({ firstTokenMs: 310 })).toBe('310 ms')
    expect(firstTokenLabel({})).toBeNull()
  })
  it('gives an accessible label and flags the fastest', () => {
    expect(speedAccessibleLabel({ tokensPerSec: 38 }, false)).toBe('38 tokens per second')
    expect(speedAccessibleLabel({ tokensPerSec: 38 }, true)).toBe('38 tokens per second, fastest on this machine')
    expect(speedAccessibleLabel(undefined, false)).toBe('Speed not measured yet')
  })
  it('scales the tick bar to the fastest measured', () => {
    expect(speedTickFraction(38, 76)).toBeCloseTo(0.5)
    expect(speedTickFraction(80, 76)).toBe(1)
    expect(speedTickFraction(undefined, 76)).toBe(0)
    expect(fractionToTicks(0.5)).toBe(6)
    expect(fractionToTicks(0.01)).toBe(1) // any positive value lights ≥1 tick
    expect(fractionToTicks(0)).toBe(0)
  })
})

describe('price', () => {
  it('formats per-million-token prices', () => {
    expect(pricePerMTokLabel(0)).toBe('Free')
    expect(pricePerMTokLabel(3)).toBe('$3.00/M')
    expect(pricePerMTokLabel(0.25)).toBe('$0.25/M')
    expect(priceRowLabel({ inputPerMTok: 3, outputPerMTok: 15 })).toBe('$3.00/M in · $15.00/M out')
    expect(priceRowLabel(undefined)).toBeNull()
  })
})

describe('placement badge', () => {
  const p = (over: Partial<ModelPlacement> = {}): ModelPlacement => ({
    onGpu: true, backend: 'cuda', gpuLayers: 32, totalLayers: 32, vramGb: 5.2, ramGb: 0.8, ...over,
  })
  it('never says GPU when the model runs on the CPU', () => {
    expect(placementBadgeLabel(p({ onGpu: false, gpuLayers: 0, backend: 'cpu-avx2' }))).toBe('CPU, CPU AVX2')
    expect(placementBadgeLabel(p({ gpuLayers: 0 }))).toBe('CPU, CUDA')
  })
  it('reads full GPU and split correctly', () => {
    expect(placementBadgeLabel(p())).toBe('GPU, CUDA')
    expect(placementBadgeLabel(p({ gpuLayers: 24 }))).toBe('Split: 24 of 32 layers on GPU')
  })
  it('formats the memory line, omitting a zero half', () => {
    expect(placementMemoryLabel(p())).toBe('VRAM 5.2 GB, RAM 0.8 GB')
    expect(placementMemoryLabel(p({ vramGb: 0, ramGb: 4 }))).toBe('RAM 4.0 GB')
    expect(placementMemoryLabel(p({ vramGb: 0, ramGb: 0 }))).toBe('RAM 0.0 GB')
  })
})
describe('autoPlacement', () => {
  it('puts everything on the GPU when it fits under the headroom', () => {
    const a = autoPlacement(4, 1, 32, 8, true) // needs 5, budget 8-1=7
    expect(a).toEqual({ onGpu: true, gpuLayers: 32, totalLayers: 32 })
  })
  it('splits when it does not fit and puts the rest on the CPU', () => {
    const a = autoPlacement(8, 2, 32, 8, true) // needs 10, budget 7 → 70% of layers
    expect(a.onGpu).toBe(true)
    expect(a.gpuLayers).toBeGreaterThan(0)
    expect(a.gpuLayers).toBeLessThan(32)
  })
  it('falls to pure CPU with no GPU', () => {
    expect(autoPlacement(4, 1, 32, 0, false)).toEqual({ onGpu: false, gpuLayers: 0, totalLayers: 32 })
  })
  it('decision line reflects the split', () => {
    expect(placementDecisionLine({ onGpu: true, gpuLayers: 32, totalLayers: 32 }, 8, 38))
      .toBe('Fits in 8 GB of free VRAM: all 32 layers on the GPU. About 38 tokens per second.')
    expect(placementDecisionLine({ onGpu: false, gpuLayers: 0, totalLayers: 32 }, 0))
      .toBe('No GPU headroom — all 32 layers run on the CPU.')
  })
})

describe('load state + download', () => {
  it('offers the right action per state', () => {
    expect(loadStateAction('not-downloaded', 2_400_000_000)).toBe('Download (2.2 GB)')
    expect(loadStateAction('on-disk')).toBe('Load')
    expect(loadStateAction('loaded')).toBe('Unload')
    expect(loadStateAction('downloading')).toBe('Pause')
    expect(loadStateAction('verifying')).toBeNull()
  })
  it('computes download progress', () => {
    expect(downloadFraction({ downloadedBytes: 600, sizeBytes: 1200 })).toBe(0.5)
    expect(downloadFraction({ sizeBytes: 1200 })).toBe(0)
  })
})

describe('contextLengthOptions', () => {
  it('lists steps up to the max with memory estimates and always includes the max', () => {
    const opts = contextLengthOptions(32768, 0.5) // 0.5 GB per 1K tokens
    expect(opts[0]).toEqual({ tokens: 4096, label: '4.1K', estGb: (4096 / 1000) * 0.5 })
    expect(opts[opts.length - 1]!.tokens).toBe(32768)
  })
  it('appends a non-standard max', () => {
    const opts = contextLengthOptions(100000, 0.25)
    expect(opts[opts.length - 1]!.tokens).toBe(100000)
  })
})

describe('localComputeReadout', () => {
  const base: LocalCompute = {
    hasGpu: true, gpuName: 'RTX 4070', vramUsedGb: 4, vramTotalGb: 8,
    ramUsedGb: 12, ramTotalGb: 32, backend: 'cuda', status: 'idle',
  }
  it('formats the instrument line', () => {
    const r = localComputeReadout(base)
    expect(r.gpuName).toBe('RTX 4070')
    expect(r.vram).toBe('4.0 / 8.0 GB')
    expect(r.vramFraction).toBe(0.5)
    expect(r.backend).toBe('CUDA')
    expect(r.status).toBe('Idle')
  })
  it('reads CPU-only with no GPU', () => {
    expect(localComputeReadout({ ...base, hasGpu: false }).gpuName).toBe('CPU only')
  })
})
describe('endpoint URL analysis', () => {
  it('parses scheme, host, and port (incl. scheme-less and IPv6)', () => {
    expect(parseEndpointUrl('http://localhost:11434')).toEqual({ scheme: 'http', host: 'localhost', port: '11434' })
    expect(parseEndpointUrl('localhost:1234/v1')).toEqual({ scheme: '', host: 'localhost', port: '1234' })
    expect(parseEndpointUrl('https://API.OpenAI.com/v1')).toEqual({ scheme: 'https', host: 'api.openai.com', port: '' })
    expect(parseEndpointUrl('http://[::1]:8080')).toEqual({ scheme: 'http', host: '::1', port: '8080' })
  })
  it('detects residency from the host', () => {
    expect(residencyFromUrl('http://localhost:11434')).toBe('on-device')
    expect(residencyFromUrl('http://127.0.0.1:8080')).toBe('on-device')
    expect(residencyFromUrl('http://192.168.1.50:1234')).toBe('local-network')
    expect(residencyFromUrl('http://10.0.0.4')).toBe('local-network')
    expect(residencyFromUrl('http://nas.local:11434')).toBe('local-network')
    expect(residencyFromUrl('https://api.openai.com/v1')).toBe('cloud')
    expect(residencyFromUrl('')).toBe('cloud')
  })
  it('secure check: https passes, loopback http passes, off-device http warns "Not encrypted"', () => {
    expect(secureCheckResult('https://api.openai.com')).toEqual({ state: 'pass' })
    expect(secureCheckResult('http://localhost:11434')).toEqual({ state: 'pass', note: 'Loopback' })
    expect(secureCheckResult('http://192.168.1.5:1234')).toEqual({ state: 'warn', note: 'Not encrypted' })
  })
})

describe('keychain + endpoint draft', () => {
  it('names the OS vault per platform', () => {
    expect(keychainLabel('win32')).toBe('Stored in Windows Credential Manager')
    expect(keychainLabel('darwin')).toBe('Stored in the macOS Keychain')
    expect(keychainLabel('linux')).toBe('Stored in the system Secret Service')
  })
  it('validates test + save gating', () => {
    const d = newEndpointDraft()
    expect(canTestEndpoint(d)).toBe(false)
    const cloud = { ...d, name: 'GPT', baseUrl: 'https://api.openai.com/v1' }
    expect(canTestEndpoint(cloud)).toBe(true)
    expect(endpointNeedsKey(cloud)).toBe(true)
    expect(canSaveEndpoint(cloud, true)).toBe(false) // needs a key
    expect(canSaveEndpoint({ ...cloud, apiKey: 'sk-x' }, true)).toBe(true)
    expect(canSaveEndpoint({ ...cloud, apiKey: 'sk-x' }, false)).toBe(false) // needs a passing test
  })
  it('local endpoints and Ollama need no key', () => {
    const ollama = { ...newEndpointDraft(), name: 'Local', apiStyle: 'ollama' as const, baseUrl: 'http://localhost:11434' }
    expect(endpointNeedsKey(ollama)).toBe(false)
    expect(canSaveEndpoint(ollama, true)).toBe(true)
  })
})

describe('test-connection sequence', () => {
  it('shows outcomes behind the cursor, running at it, pending ahead', () => {
    const s = testCheckStates(['pass', 'pass'], 2)
    expect(s).toEqual(['pass', 'pass', 'running', 'pending', 'pending'])
  })
  it('halts the sequence at the first failure', () => {
    const s = testCheckStates(['pass', 'fail'], 5)
    expect(s).toEqual(['pass', 'fail', 'pending', 'pending', 'pending'])
    expect(testRunComplete(['pass', 'fail'], 5)).toBe(true)
  })
  it('warn does not halt the run and success needs every check', () => {
    expect(testRunSucceeded(['pass', 'warn', 'pass', 'pass', 'pass'])).toBe(true)
    expect(testRunSucceeded(['pass', 'fail', 'pass', 'pass', 'pass'])).toBe(false)
    expect(testRunSucceeded(['pass', 'pass'])).toBe(false)
    expect(TEST_CHECK_ORDER).toHaveLength(5)
  })
  it('preselects the first discovered model', () => {
    expect([...preselectedDiscovered(['a', 'b', 'c'])]).toEqual(['a'])
    expect(preselectedDiscovered([]).size).toBe(0)
  })
})
describe('role defaults + fallback chain', () => {
  const rd = (over: Partial<RoleDefault>): RoleDefault => ({
    role: 'reasoning', primaryModelId: 'a', fallbackModelIds: [], ...over,
  })
  it('only Reasoning takes fallbacks, up to the cap', () => {
    expect(canAddFallback(rd({ role: 'vision' }))).toBe(false)
    let r = rd({})
    r = addFallback(r, 'b')
    r = addFallback(r, 'c')
    expect(r.fallbackModelIds).toEqual(['b', 'c'])
    expect(r.fallbackModelIds.length).toBe(MAX_FALLBACKS)
    expect(canAddFallback(r)).toBe(false)
    r = addFallback(r, 'd') // ignored past the cap
    expect(r.fallbackModelIds).toEqual(['b', 'c'])
  })
  it('does not add the primary or a duplicate as a fallback', () => {
    expect(addFallback(rd({}), 'a').fallbackModelIds).toEqual([])
    expect(addFallback(rd({ fallbackModelIds: ['b'] }), 'b').fallbackModelIds).toEqual(['b'])
  })
  it('removes, reorders, and promotes primary', () => {
    expect(removeFallback(rd({ fallbackModelIds: ['b', 'c'] }), 'b').fallbackModelIds).toEqual(['c'])
    expect(reorderFallback(rd({ fallbackModelIds: ['b', 'c'] }), 0, 1).fallbackModelIds).toEqual(['c', 'b'])
    expect(reorderFallback(rd({ fallbackModelIds: ['b', 'c'] }), 0, -1).fallbackModelIds).toEqual(['b', 'c']) // no-op at edge
    const promoted = setPrimary(rd({ fallbackModelIds: ['b', 'c'] }), 'c')
    expect(promoted.primaryModelId).toBe('c')
    expect(promoted.fallbackModelIds).toEqual(['b'])
  })
  it('builds an accessible chain label', () => {
    const name = (id: string) => id.toUpperCase()
    expect(fallbackChainLabel(rd({ fallbackModelIds: ['b', 'c'] }), name)).toBe('Reasoning: A, then B, then C')
    expect(fallbackChainLabel(rd({ role: 'vision', fallbackModelIds: [] }), name)).toBe('Vision: A')
  })
})

describe('sections + navigation', () => {
  const providers: ProviderEntry[] = [
    provider({ id: 'ondev', residency: 'on-device', kind: 'on-device' }),
    provider({ id: 'cloud', residency: 'cloud', kind: 'cloud' }),
  ]
  const models: ModelEntry[] = [
    local({ id: 'm1', providerId: 'ondev', name: 'Llama' }),
    local({ id: 'm2', providerId: 'ondev', name: 'Qwen', quant: 'Q4_K_M' }),
    local({ id: 'm3', providerId: 'cloud', name: 'GPT', residency: 'cloud' }),
  ]
  it('groups by provider within a tab and filters by query', () => {
    const all = buildSections(providers, models, 'all', '')
    expect(all).toHaveLength(2)
    expect(all[0]!.models.map((m) => m.id)).toEqual(['m1', 'm2'])
    const onDev = buildSections(providers, models, 'on-device', '')
    expect(onDev).toHaveLength(1)
    const q = buildSections(providers, models, 'all', 'qwen')
    expect(q[0]!.models.map((m) => m.id)).toEqual(['m2'])
    expect(q[1]!.models).toHaveLength(0) // header kept, rows filtered out
  })
  it('flattens for J/K and moves selection with clamping and wrap-in', () => {
    const order = flatModelOrder(buildSections(providers, models, 'all', ''))
    expect(order).toEqual(['m1', 'm2', 'm3'])
    expect(moveSelection(order, null, 1)).toBe('m1')
    expect(moveSelection(order, 'm1', 1)).toBe('m2')
    expect(moveSelection(order, 'm3', 1)).toBe('m3') // clamps at the end
    expect(moveSelection([], 'x', 1)).toBeNull()
  })
})

describe('menu + shortcuts + responsive', () => {
  it('shows Unload only for a loaded local model and Remove is destructive', () => {
    const idle = modelMenuItems(local({ loadState: 'on-disk' }))
    expect(idle.map((i) => i.id)).toEqual(['default', 'benchmark', 'remove'])
    const loaded = modelMenuItems(local({ loadState: 'loaded' }))
    expect(loaded.map((i) => i.id)).toContain('unload')
    expect(loaded.find((i) => i.id === 'remove')!.destructive).toBe(true)
  })
  it('matches keyboard chords', () => {
    expect(matchShortcut('9', true)).toBe('open')
    expect(matchShortcut('J', false)).toBe('down')
    expect(matchShortcut('d', false)).toBe('set-default')
    expect(matchShortcut('f', true)).toBe('filter')
    expect(matchShortcut('f', false)).toBeNull() // needs Ctrl
  })
  it('applies responsive breakpoints', () => {
    expect(isCompactWidth(1200)).toBe(true)
    expect(isCompactWidth(1440)).toBe(false)
    expect(inspectorDefaultsOpen(1920)).toBe(true)
    expect(inspectorDefaultsOpen(1600)).toBe(false)
  })
})

