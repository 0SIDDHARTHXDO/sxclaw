import { describe, expect, it } from 'vitest'
import type { Estimate } from './estimateModel'
import {
  MODEL_FILTERS,
  contextWindowLabel,
  groupModels,
  modelMatchesFilter,
  modelMatchesSearch,
  modelOptionAriaLabel,
  modelStatusDotState,
  modelSuitability,
  recommendedModels,
  residencyWord,
  speedTickCount,
  type Model,
} from './modelSelectorModel'

const qwen: Model = {
  id: 'qwen-7b',
  name: 'Qwen 7B',
  provider: 'local',
  providerLabel: 'Local',
  residency: 'local',
  contextWindow: 32000,
  tokensPerSecond: 38,
  status: 'connected',
  placement: 'gpu',
  vision: false,
  computerUse: false,
}
const gpt: Model = {
  id: 'gpt',
  name: 'GPT-Omni',
  provider: 'openai',
  providerLabel: 'OpenAI',
  residency: 'cloud',
  contextWindow: 128000,
  tokensPerSecond: 90,
  status: 'connected',
  vision: true,
  computerUse: true,
}
const claude: Model = {
  id: 'claude',
  name: 'Claude Opus',
  provider: 'anthropic',
  providerLabel: 'Anthropic',
  residency: 'cloud',
  contextWindow: 1_000_000,
  tokensPerSecond: 120,
  status: 'available',
  vision: true,
  computerUse: true,
}

const estimateNeedsComputer: Estimate = {
  steps: 8,
  minMinutes: 5,
  maxMinutes: 15,
  usesComputer: true,
  willAsk: false,
  capabilities: ['browser'],
}

describe('filters', () => {
  it('exposes the five chips in order', () => {
    expect(MODEL_FILTERS.map((f) => f.id)).toEqual(['all', 'on-device', 'cloud', 'vision', 'computer'])
  })
  it('matches on-device, cloud, vision and computer', () => {
    expect(modelMatchesFilter(qwen, 'on-device')).toBe(true)
    expect(modelMatchesFilter(qwen, 'cloud')).toBe(false)
    expect(modelMatchesFilter(gpt, 'cloud')).toBe(true)
    expect(modelMatchesFilter(gpt, 'vision')).toBe(true)
    expect(modelMatchesFilter(qwen, 'computer')).toBe(false)
    expect(modelMatchesFilter(gpt, 'computer')).toBe(true)
    expect(modelMatchesFilter(qwen, 'all')).toBe(true)
  })
})

describe('search', () => {
  it('matches name and provider, ignores case and blank', () => {
    expect(modelMatchesSearch(qwen, 'qwen')).toBe(true)
    expect(modelMatchesSearch(gpt, 'openai')).toBe(true)
    expect(modelMatchesSearch(gpt, 'qwen')).toBe(false)
    expect(modelMatchesSearch(gpt, '  ')).toBe(true)
  })
})

describe('suitability', () => {
  it('rules out a non-computer model when the task needs Computer use', () => {
    const s = modelSuitability(qwen, estimateNeedsComputer)
    expect(s.suitable).toBe(false)
    expect(s.reason).toBe('Needs Computer use for this task')
  })
  it('is suitable when the model has computer use or no estimate', () => {
    expect(modelSuitability(gpt, estimateNeedsComputer).suitable).toBe(true)
    expect(modelSuitability(qwen, null).suitable).toBe(true)
  })
})

describe('speed bar', () => {
  it('fills 0..6 by throughput thresholds', () => {
    expect(speedTickCount(0)).toBe(0)
    expect(speedTickCount(8)).toBe(1)
    expect(speedTickCount(38)).toBe(2)
    expect(speedTickCount(90)).toBe(4)
    expect(speedTickCount(200)).toBe(6)
  })
})

describe('context window label', () => {
  it('formats K and M', () => {
    expect(contextWindowLabel(32000)).toBe('32K')
    expect(contextWindowLabel(128000)).toBe('128K')
    expect(contextWindowLabel(1_000_000)).toBe('1M')
    expect(contextWindowLabel(1_500_000)).toBe('1.5M')
    expect(contextWindowLabel(512)).toBe('512')
  })
})

describe('status dot', () => {
  it('is null only when connected', () => {
    expect(modelStatusDotState('connected')).toBeNull()
    expect(modelStatusDotState('available')).toBe('ready')
    expect(modelStatusDotState('connecting')).toBe('thinking')
    expect(modelStatusDotState('error')).toBe('error')
    expect(modelStatusDotState('offline')).toBe('offline')
  })
})

describe('aria label', () => {
  it('reads name, residency, placement, throughput', () => {
    expect(modelOptionAriaLabel(qwen)).toBe('Qwen 7B, on-device, GPU, 38 tokens per second')
    expect(residencyWord('cloud')).toBe('cloud')
  })
  it('appends current and unsuitable reason', () => {
    const label = modelOptionAriaLabel(qwen, {
      current: true,
      suitability: modelSuitability(qwen, estimateNeedsComputer),
    })
    expect(label).toContain('current model')
    expect(label).toContain('Needs Computer use for this task')
  })
})

describe('recommended', () => {
  it('returns up to two suitable models, fastest first', () => {
    const rec = recommendedModels([qwen, gpt, claude], estimateNeedsComputer)
    expect(rec.map((m) => m.id)).toEqual(['claude', 'gpt'])
  })
  it('is empty without an estimate', () => {
    expect(recommendedModels([qwen, gpt], null)).toEqual([])
  })
})

describe('groupModels', () => {
  it('leads with Recommended and lists On-device for local models', () => {
    const groups = groupModels([qwen, gpt, claude], { estimate: estimateNeedsComputer })
    const ids = groups.map((g) => g.id)
    expect(ids[0]).toBe('recommended')
    expect(ids).toContain('on-device')
    const seen = groups.flatMap((g) => g.models.map((m) => m.id))
    expect(seen.length).toBe(new Set(seen).size)
  })
  it('places a workspace default in its own group and never repeats a model', () => {
    const groups = groupModels([qwen, gpt, claude], { workspaceDefaultId: 'qwen-7b' })
    const ids = groups.map((g) => g.id)
    expect(ids).toContain('workspace-default')
    expect(ids).toContain('provider-openai')
    const seen = groups.flatMap((g) => g.models.map((m) => m.id))
    expect(seen.length).toBe(new Set(seen).size)
    expect(seen).toContain('qwen-7b')
  })
  it('drops empty groups', () => {
    const groups = groupModels([gpt], {})
    expect(groups.some((g) => g.models.length === 0)).toBe(false)
    expect(groups.some((g) => g.id === 'on-device')).toBe(false)
  })
})
