import { describe, it, expect } from 'vitest'
import {
  CapabilityProbeCache,
  CostLedger,
  PROBE_SUITE,
  repairStructuredOutput,
  routeOperatorModel,
  routeWithFallbackChain,
  runProbeSuite,
  type CostLedgerEntry,
  type ModelCapabilities,
  type ProbeExecutor,
  type ProbeId
} from './model-router'

// TEST-ONLY: fences model-router.ts — the PUREST computer-use module (ZERO
// imports; no node/DOM/native). Covers model routing / capability probing /
// cost accounting / structured-output repair: CapabilityProbeCache (VISION_HINT
// + advertised inference, memoized), CostLedger (running token totals),
// routeOperatorModel (vision-required gate — refuse rather than guess),
// runProbeSuite (injected executor, P1/P2/P5 required), routeWithFallbackChain
// (walk the chain, first vision-capable wins, empty ids skipped), and
// repairStructuredOutput (direct → fenced → brace-slice → trailing-comma
// strip). No source change.

function caps(overrides: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return { modelId: 'm1', vision: true, tools: true, structuredOutput: true, probedAt: 1, versionHash: 'h1', ...overrides }
}

type EntryInput = Omit<CostLedgerEntry, 'at'> & { at?: number }
function entry(overrides: Partial<EntryInput> = {}): EntryInput {
  return { modelId: 'm1', inputTokens: 10, outputTokens: 5, usdEstimate: 0.01, ...overrides }
}
describe('CapabilityProbeCache — key/get/put', () => {
  it('builds the cache key from modelId and versionHash', () => {
    expect(new CapabilityProbeCache().key('gpt-4o', 'v1')).toBe('gpt-4o:v1')
  })

  it('returns undefined for an unknown model', () => {
    expect(new CapabilityProbeCache().get('nope', 'v1')).toBeUndefined()
  })

  it('stores and retrieves a capability record under its key', () => {
    const cache = new CapabilityProbeCache()
    const record = caps({ modelId: 'stored', versionHash: 'vX' })
    cache.put(record)
    expect(cache.get('stored', 'vX')).toBe(record)
    expect(cache.get('stored', 'other')).toBeUndefined()
  })
})

describe('CapabilityProbeCache.infer — vision inference', () => {
  it('flags vision from a VISION_HINT model id', () => {
    expect(new CapabilityProbeCache().infer('gpt-4o').vision).toBe(true)
    expect(new CapabilityProbeCache().infer('claude-sonnet').vision).toBe(true)
    expect(new CapabilityProbeCache().infer('acme-vision').vision).toBe(true)
  })

  it('leaves vision false for a non-hint model with no advertised vision', () => {
    expect(new CapabilityProbeCache().infer('plain-model').vision).toBe(false)
  })

  it('flags vision from advertised capabilities even when the id has no hint', () => {
    expect(new CapabilityProbeCache().infer('random-model', ['vision']).vision).toBe(true)
    expect(new CapabilityProbeCache().infer('random-model', ['supports-image']).vision).toBe(true)
  })

  it('always advertises tools + structuredOutput and a numeric probedAt', () => {
    const c = new CapabilityProbeCache().infer('plain-model')
    expect(c.tools).toBe(true)
    expect(c.structuredOutput).toBe(true)
    expect(typeof c.probedAt).toBe('number')
    expect(c.versionHash).toBe('advertised')
  })

  it('memoizes — a second infer returns the identical cached record', () => {
    const cache = new CapabilityProbeCache()
    const first = cache.infer('claude')
    expect(cache.infer('claude')).toBe(first)
  })

  it('keys the cache by the supplied versionHash', () => {
    const cache = new CapabilityProbeCache()
    cache.infer('gpt-4o', [], 'v2')
    expect(cache.get('gpt-4o', 'v2')).toBeDefined()
    expect(cache.get('gpt-4o', 'advertised')).toBeUndefined()
  })
})
describe('CostLedger — running token accounting', () => {
  it('starts empty with a zero token total', () => {
    const ledger = new CostLedger()
    expect(ledger.entries).toEqual([])
    expect(ledger.totalTokens).toBe(0)
  })

  it('auto-fills `at` with a numeric timestamp when omitted', () => {
    const full = new CostLedger().record(entry())
    expect(typeof full.at).toBe('number')
    expect(full.at).toBeGreaterThan(0)
  })

  it('keeps an explicitly supplied `at`', () => {
    expect(new CostLedger().record(entry({ at: 777 })).at).toBe(777)
  })

  it('returns the full recorded entry unchanged in its numeric fields', () => {
    const full = new CostLedger().record(entry({ modelId: 'x', inputTokens: 3, outputTokens: 4, usdEstimate: 0.5 }))
    expect(full.modelId).toBe('x')
    expect(full.inputTokens).toBe(3)
    expect(full.outputTokens).toBe(4)
    expect(full.usdEstimate).toBe(0.5)
  })

  it('appends in insertion order and sums input + output across entries', () => {
    const ledger = new CostLedger()
    ledger.record(entry({ inputTokens: 10, outputTokens: 5 }))
    ledger.record(entry({ inputTokens: 3, outputTokens: 2 }))
    expect(ledger.entries).toHaveLength(2)
    expect(ledger.totalTokens).toBe(20)
  })
})

describe('routeOperatorModel — vision-required gate', () => {
  it('errors when no model is configured (null or empty)', () => {
    const probe = new CapabilityProbeCache()
    const forNull = routeOperatorModel({ configuredModel: null, probe })
    const forEmpty = routeOperatorModel({ configuredModel: '', probe })
    expect('error' in forNull && forNull.error).toContain('No vision-capable model is configured')
    expect('error' in forEmpty).toBe(true)
  })

  it('refuses a text-only model rather than guessing from screenshots', () => {
    const result = routeOperatorModel({ configuredModel: 'plain-model', probe: new CapabilityProbeCache() })
    expect('error' in result).toBe(true)
    if ('error' in result) expect(result.error).toContain('has no vision (probe P5)')
  })

  it('routes a vision model as the operator role', () => {
    const result = routeOperatorModel({ configuredModel: 'claude-opus', probe: new CapabilityProbeCache() })
    expect('error' in result).toBe(false)
    if (!('error' in result)) {
      expect(result.modelId).toBe('claude-opus')
      expect(result.role).toBe('operator')
      expect(result.vision).toBe(true)
      expect(result.fallbackFrom).toBeNull()
    }
  })

  it('accepts a non-hint model when advertised capabilities declare vision', () => {
    const result = routeOperatorModel({
      configuredModel: 'random-model',
      advertisedCapabilities: ['vision'],
      probe: new CapabilityProbeCache()
    })
    expect('error' in result).toBe(false)
  })
})
describe('PROBE_SUITE — the P1–P10 table', () => {
  it('defines exactly ten probes in P1..P10 order', () => {
    expect(PROBE_SUITE).toHaveLength(10)
    expect(PROBE_SUITE.map((p) => p.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'])
  })
})

const passAll: ProbeExecutor = async () => ({ ok: true, note: 'ok' })
const failAll: ProbeExecutor = async () => ({ ok: false, note: 'no' })
const passOnly = (ids: readonly ProbeId[]): ProbeExecutor => async (probe) => ({ ok: ids.includes(probe.id), note: probe.id })

describe('runProbeSuite — injected executor decides pass/fail', () => {
  it('marks every probe passed and no required failures when all pass', async () => {
    const probe = new CapabilityProbeCache()
    const res = await runProbeSuite({ modelId: 'claude', probe, executor: passAll })
    expect(res.outcomes).toHaveLength(10)
    expect(res.outcomes.every((o) => o.passed)).toBe(true)
    expect(res.failedRequired).toEqual([])
    expect(res.capabilities.vision).toBe(true)
    expect(res.capabilities.tools).toBe(true)
    expect(res.capabilities.structuredOutput).toBe(true)
  })

  it('reports P1/P2/P5 as the failed-required set when all fail', async () => {
    const res = await runProbeSuite({ modelId: 'm', probe: new CapabilityProbeCache(), executor: failAll })
    expect(res.failedRequired).toEqual(['P1', 'P2', 'P5'])
    expect(res.capabilities.vision).toBe(false)
    expect(res.capabilities.tools).toBe(false)
    expect(res.capabilities.structuredOutput).toBe(false)
  })

  it('passes only when the required probes pass, ignoring optional failures', async () => {
    const res = await runProbeSuite({ modelId: 'm', probe: new CapabilityProbeCache(), executor: passOnly(['P1', 'P2', 'P5']) })
    expect(res.failedRequired).toEqual([])
    expect(res.capabilities.vision).toBe(true)
    expect(res.capabilities.tools).toBe(true)
  })

  it('records a thrown Error message as the probe note and a non-Error as a fallback', async () => {
    const boom = await runProbeSuite({ modelId: 'm', probe: new CapabilityProbeCache(), executor: async () => { throw new Error('boom') } })
    expect(boom.outcomes[0]?.note).toBe('boom')
    expect(boom.outcomes[0]?.passed).toBe(false)
    const raw = await runProbeSuite({ modelId: 'm', probe: new CapabilityProbeCache(), executor: async () => { throw 'nope' } })
    expect(raw.outcomes[0]?.note).toBe('Probe threw.')
  })

  it('caches the probed capabilities under the version hash (default "probed")', async () => {
    const probe = new CapabilityProbeCache()
    await runProbeSuite({ modelId: 'claude', probe, executor: passAll })
    expect(probe.get('claude', 'probed')).toBeDefined()
    const tagged = new CapabilityProbeCache()
    await runProbeSuite({ modelId: 'claude', versionHash: 'v9', probe: tagged, executor: passAll })
    expect(tagged.get('claude', 'v9')).toBeDefined()
    expect(tagged.get('claude', 'probed')).toBeUndefined()
  })
})
describe('routeWithFallbackChain — walk the chain, first vision-capable wins', () => {
  it('errors on an empty chain, naming the role', () => {
    const res = routeWithFallbackChain({ role: 'operator', chain: [], probe: new CapabilityProbeCache(), visionRequired: true })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toBe('No models bound to role "operator".')
  })

  it('takes the primary when it already meets the vision requirement', () => {
    const res = routeWithFallbackChain({
      role: 'operator',
      chain: [{ modelId: 'claude-opus' }],
      probe: new CapabilityProbeCache(),
      visionRequired: true
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.decision.modelId).toBe('claude-opus')
      expect(res.decision.fallbackFrom).toBeNull()
      expect(res.decision.reason).toBe('Primary operator model passed the capability probe.')
      expect(res.auditNote).toBe('route operator → claude-opus')
    }
  })

  it('falls back past a text-only primary and records the demotion', () => {
    const res = routeWithFallbackChain({
      role: 'operator',
      chain: [{ modelId: 'plain-model' }, { modelId: 'claude-opus' }],
      probe: new CapabilityProbeCache(),
      visionRequired: true
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.decision.modelId).toBe('claude-opus')
      expect(res.decision.fallbackFrom).toBe('plain-model')
      expect(res.decision.reason).toBe('Fell back from plain-model (probe failed).')
      expect(res.auditNote).toBe('route operator → claude-opus (fallback from plain-model)')
    }
  })

  it('refuses when no model in the chain has vision', () => {
    const res = routeWithFallbackChain({
      role: 'grounder',
      chain: [{ modelId: 'plain-model' }, { modelId: 'other-model' }],
      probe: new CapabilityProbeCache(),
      visionRequired: true
    })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('No model in the grounder chain has vision (probe P5)')
  })

  it('takes the primary as-is when vision is not required', () => {
    const res = routeWithFallbackChain({
      role: 'planner',
      chain: [{ modelId: 'plain-model' }],
      probe: new CapabilityProbeCache(),
      visionRequired: false
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.decision.modelId).toBe('plain-model')
      expect(res.decision.vision).toBe(false)
      expect(res.decision.fallbackFrom).toBeNull()
    }
  })

  it('skips a blank model id without counting it as a fallback', () => {
    const res = routeWithFallbackChain({
      role: 'operator',
      chain: [{ modelId: '   ' }, { modelId: 'claude-opus' }],
      probe: new CapabilityProbeCache(),
      visionRequired: true
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.decision.fallbackFrom).toBeNull()
      expect(res.auditNote).toBe('route operator → claude-opus')
    }
  })
})
describe('repairStructuredOutput — one deterministic salvage pass', () => {
  it('accepts clean JSON as-is (not repaired)', () => {
    const r = repairStructuredOutput('{"ok":true}')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.repaired).toBe(false)
      expect(r.value).toEqual({ ok: true })
    }
  })

  it('accepts a clean JSON array unrepaired', () => {
    const r = repairStructuredOutput('[1,2,3]')
    expect(r.ok && r.repaired).toBe(false)
    if (r.ok) expect(r.value).toEqual([1, 2, 3])
  })

  it('extracts an object embedded in prose', () => {
    const r = repairStructuredOutput('Here you go: {"a":1} thanks')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.repaired).toBe(true)
      expect(r.value).toEqual({ a: 1 })
    }
  })

  it('extracts an array embedded in prose', () => {
    const r = repairStructuredOutput('prefix [1,2] suffix')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual([1, 2])
  })

  it('unwraps a ```json fenced block', () => {
    const r = repairStructuredOutput('```json\n{"x":1}\n```')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.repaired).toBe(true)
      expect(r.value).toEqual({ x: 1 })
    }
  })

  it('unwraps an untagged fenced block', () => {
    const r = repairStructuredOutput('```\n{"y":2}\n```')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual({ y: 2 })
  })

  it('strips a trailing comma before closing', () => {
    const r = repairStructuredOutput('{"a":1,}')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.repaired).toBe(true)
      expect(r.value).toEqual({ a: 1 })
    }
  })

  it('fails on non-JSON prose', () => {
    const r = repairStructuredOutput('not json at all')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toBe('Structured output could not be repaired into valid JSON.')
  })

  it('rejects a bare number (only objects and arrays count)', () => {
    expect(repairStructuredOutput('42').ok).toBe(false)
  })

  it('rejects a bare boolean literal', () => {
    expect(repairStructuredOutput('true').ok).toBe(false)
  })
})

