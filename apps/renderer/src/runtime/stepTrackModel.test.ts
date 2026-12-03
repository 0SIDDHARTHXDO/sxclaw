import { describe, expect, it } from 'vitest'
import {
  stepNodeShape, stepRowDimmed, stepExpandedByDefault, segmentTone, stepNumberLabel,
  actionCountPhrase, stepDurationMs, actionGroupKey, aggregateActions, aggregatePhrase,
  followsLive, SCROLL_GRACE_MS, restoreConfirmPhrase, AGG_THRESHOLD, type ActionRowItem,
} from './stepTrackModel'
import type { ActionState } from './runsStore'
import type { ActionKind, Target } from './events'

let seqCounter = 0
const act = (kind: ActionKind, target: Target, extra: Partial<ActionState> = {}): ActionState => ({
  actionId: `a${seqCounter}`, stepId: 's', kind, target, residency: 'local', destructive: false,
  status: 'completed', committed: false, attempt: 1, maxAttempts: 1, retrying: false, seq: seqCounter++, ...extra,
})
const reads = (folder: string, n: number): ActionState[] =>
  Array.from({ length: n }, (_, i) => act('read', { label: `f${i}`, path: `${folder}/f${i}.pdf` }))

describe('§10.3 step track model', () => {
  it('maps step states to node shapes and row treatments', () => {
    expect(stepNodeShape('pending')).toBe('ring')
    expect(stepNodeShape('active')).toBe('volt-ring')
    expect(stepNodeShape('waiting')).toBe('diamond')
    expect(stepNodeShape('done')).toBe('seal')
    expect(stepNodeShape('failed')).toBe('error')
    expect(stepNodeShape('skipped')).toBe('dashed-ring')
    expect(stepNodeShape('replanned')).toBe('iris-ring')
    expect(stepRowDimmed('pending')).toBe(true)
    expect(stepRowDimmed('active')).toBe(false)
    expect(stepExpandedByDefault('active')).toBe(true)
    expect(stepExpandedByDefault('waiting')).toBe(true)
    expect(stepExpandedByDefault('failed')).toBe(true)
    expect(stepExpandedByDefault('done')).toBe(false)
    expect(stepExpandedByDefault('pending')).toBe(false)
  })

  it('tones the connecting-line segment above settled steps only', () => {
    expect(segmentTone('done')).toBe('completed')
    expect(segmentTone('skipped')).toBe('completed')
    expect(segmentTone('active')).toBe('default')
    expect(segmentTone(undefined)).toBe('default')
  })

  it('formats step number, action count and duration', () => {
    expect(stepNumberLabel(0)).toBe('01')
    expect(stepNumberLabel(11)).toBe('12')
    expect(actionCountPhrase(1)).toBe('1 action')
    expect(actionCountPhrase(12)).toBe('12 actions')
    expect(stepDurationMs([act('read', { label: 'x' }, { durationMs: 1200 }), act('write', { label: 'y' }, { durationMs: 800 })])).toBe(2000)
  })

  it('keys actions by folder, host or app for aggregation', () => {
    expect(actionGroupKey(act('read', { label: 'r', path: '/Reports/a.pdf' }))).toBe('/Reports')
    expect(actionGroupKey(act('navigate', { label: 'n', url: 'https://acme.com/a/b' }))).toBe('acme.com')
    expect(actionGroupKey(act('click', { label: 'Submit', app: 'Chrome' }))).toBe('Chrome')
  })

  it(`aggregates ${AGG_THRESHOLD}+ consecutive same-kind actions on one folder`, () => {
    const rows = aggregateActions(reads('/Reports', 5))
    expect(rows).toHaveLength(1)
    const agg = rows[0] as Extract<ActionRowItem, { type: 'aggregate' }>
    expect(agg.type).toBe('aggregate')
    expect(agg.count).toBe(5)
    expect(agg.groupKey).toBe('/Reports')
    expect(agg.actionIds).toHaveLength(5)
    expect(aggregatePhrase(agg)).toBe('Read 5 files in /Reports')
  })

  it('leaves short or mixed runs as individual rows and preserves order', () => {
    expect(aggregateActions(reads('/Reports', 3)).every((r) => r.type === 'single')).toBe(true)
    const mixed = [...reads('/A', 4), act('write', { label: 'w', path: '/A/out.txt' }), ...reads('/A', 4)]
    const rows = aggregateActions(mixed)
    expect(rows.map((r) => r.type)).toEqual(['aggregate', 'single', 'aggregate'])
  })

  it('follows live until a manual scroll, then again after the 8s grace', () => {
    expect(SCROLL_GRACE_MS).toBe(8000)
    const now = 100_000
    expect(followsLive(undefined, now)).toBe(true)
    expect(followsLive(now - 1000, now)).toBe(false)
    expect(followsLive(now - 9000, now)).toBe(true)
  })

  it('phrases the checkpoint restore confirmation', () => {
    expect(restoreConfirmPhrase(1)).toBe('Restore reverts 1 file changed since this checkpoint.')
    expect(restoreConfirmPhrase(3)).toBe('Restore reverts 3 files changed since this checkpoint.')
  })
})
