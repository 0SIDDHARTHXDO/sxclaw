import { describe, expect, it } from 'vitest'
import { reduceToastPush } from './toast-reduce'
import type { Toast } from './toast-store'

/**
 * Bulletproof Toast builder: every field is set explicitly (no spread-of-Partial,
 * which would widen required props to `| undefined` under exactOptionalPropertyTypes).
 */
function makeToast(
  id: string,
  opts: { dedupeKey?: string; count?: number; tone?: Toast['tone']; message?: string; onAction?: () => void } = {}
): Toast {
  return {
    id,
    message: opts.message ?? `m:${id}`,
    tone: opts.tone ?? 'default',
    count: opts.count ?? 1,
    dedupeKey: opts.dedupeKey,
    onAction: opts.onAction
  }
}

describe('reduceToastPush', () => {
  it('appends a fresh toast to an empty list', () => {
    const r = reduceToastPush([], { message: 'hi' }, 'n1', 3)
    expect(r.toasts.map((t) => t.id)).toEqual(['n1'])
    expect(r.toasts[0]?.message).toBe('hi')
    expect(r.toasts[0]?.count).toBe(1)
    expect(r.armId).toBe('n1')
    expect(r.clearedIds).toEqual([])
  })

  it('defaults tone to "default" and preserves an explicit "danger"', () => {
    expect(reduceToastPush([], { message: 'm' }, 'n', 3).toasts[0]?.tone).toBe('default')
    expect(reduceToastPush([], { message: 'm', tone: 'danger' }, 'n', 3).toasts[0]?.tone).toBe('danger')
  })

  it('carries actionLabel, onAction and dedupeKey onto the new toast', () => {
    const onAction = (): void => {}
    const r = reduceToastPush([], { message: 'm', actionLabel: 'Undo', onAction, dedupeKey: 'k' }, 'n', 3)
    expect(r.toasts[0]?.actionLabel).toBe('Undo')
    expect(r.toasts[0]?.onAction).toBe(onAction)
    expect(r.toasts[0]?.dedupeKey).toBe('k')
  })

  it('appends (does not coalesce) when the input has no dedupeKey', () => {
    const current = [makeToast('a', { dedupeKey: 'k' })]
    const r = reduceToastPush(current, { message: 'b' }, 'n', 3)
    expect(r.toasts.map((t) => t.id)).toEqual(['a', 'n'])
    expect(r.armId).toBe('n')
    expect(r.clearedIds).toEqual([])
  })

  it('appends when the dedupeKey matches nothing in the list', () => {
    const r = reduceToastPush([makeToast('a', { dedupeKey: 'x' })], { message: 'b', dedupeKey: 'y' }, 'n', 3)
    expect(r.toasts.map((t) => t.id)).toEqual(['a', 'n'])
    expect(r.armId).toBe('n')
  })

  it('coalesces into the first toast sharing the dedupeKey, refreshing its fields in place', () => {
    const onAction = (): void => {}
    const current = [makeToast('a', { dedupeKey: 'k', message: 'old', tone: 'default' }), makeToast('b', { dedupeKey: 'other' })]
    const r = reduceToastPush(current, { message: 'new', tone: 'danger', actionLabel: 'Retry', onAction, dedupeKey: 'k' }, 'n', 3)
    expect(r.toasts).toHaveLength(2)
    expect(r.toasts[0]?.id).toBe('a')
    expect(r.toasts[0]?.count).toBe(2)
    expect(r.toasts[0]?.message).toBe('new')
    expect(r.toasts[0]?.tone).toBe('danger')
    expect(r.toasts[0]?.actionLabel).toBe('Retry')
    expect(r.toasts[0]?.onAction).toBe(onAction)
    expect(r.toasts[0]?.dedupeKey).toBe('k')
    expect(r.toasts[1]).toBe(current[1]) // untouched toast keeps its identity
    expect(r.armId).toBe('a')
    expect(r.clearedIds).toEqual([])
  })

  it('refreshes tone to "default" on coalesce when the incoming tone is omitted', () => {
    const r = reduceToastPush([makeToast('a', { dedupeKey: 'k', tone: 'danger' })], { message: 'm', dedupeKey: 'k' }, 'n', 3)
    expect(r.toasts[0]?.tone).toBe('default')
    expect(r.toasts[0]?.count).toBe(2)
  })

  it('coalesces into the FIRST matching key when two toasts share it', () => {
    const current = [makeToast('a', { dedupeKey: 'k' }), makeToast('b', { dedupeKey: 'k' })]
    const r = reduceToastPush(current, { message: 'm', dedupeKey: 'k' }, 'n', 3)
    expect(r.toasts[0]?.count).toBe(2)
    expect(r.toasts[1]?.count).toBe(1)
    expect(r.toasts[1]).toBe(current[1])
    expect(r.armId).toBe('a')
  })

  it('coalesce at the cap keeps the length and evicts nothing', () => {
    const current = [makeToast('a', { dedupeKey: 'k' }), makeToast('b'), makeToast('c')]
    const r = reduceToastPush(current, { message: 'm', dedupeKey: 'k' }, 'n', 3)
    expect(r.toasts).toHaveLength(3)
    expect(r.toasts[0]?.count).toBe(2)
    expect(r.clearedIds).toEqual([])
  })

  it('evicts the oldest when a fresh toast exceeds the cap', () => {
    const current = [makeToast('a'), makeToast('b'), makeToast('c')]
    const r = reduceToastPush(current, { message: 'd' }, 'n', 3)
    expect(r.toasts.map((t) => t.id)).toEqual(['b', 'c', 'n'])
    expect(r.clearedIds).toEqual(['a'])
    expect(r.armId).toBe('n')
  })

  it('evicts multiple oldest-first when already over the cap', () => {
    const current = ['a', 'b', 'c', 'd', 'e'].map((id) => makeToast(id))
    const r = reduceToastPush(current, { message: 'f' }, 'n', 3)
    expect(r.toasts.map((t) => t.id)).toEqual(['d', 'e', 'n'])
    expect(r.clearedIds).toEqual(['a', 'b', 'c'])
  })

  it('a max of 1 evicts the single existing toast on a fresh push', () => {
    const r = reduceToastPush([makeToast('a')], { message: 'b' }, 'n', 1)
    expect(r.toasts.map((t) => t.id)).toEqual(['n'])
    expect(r.clearedIds).toEqual(['a'])
    expect(r.armId).toBe('n')
  })

  it('never mutates the input list on append', () => {
    const current = [makeToast('a')]
    const r = reduceToastPush(current, { message: 'b' }, 'n', 3)
    expect(current).toHaveLength(1)
    expect(current[0]?.id).toBe('a')
    expect(r.toasts).not.toBe(current)
  })

  it('never mutates the input list on coalesce', () => {
    const current = [makeToast('a', { dedupeKey: 'k', count: 1 })]
    const r = reduceToastPush(current, { message: 'm', dedupeKey: 'k' }, 'n', 3)
    expect(current[0]?.count).toBe(1)
    expect(r.toasts).not.toBe(current)
    expect(r.toasts[0]).not.toBe(current[0])
  })

  it('append invariant: keeps the newest, evicts the oldest prefix, across sizes', () => {
    for (const max of [1, 2, 3, 5]) {
      for (const len of [0, 1, 2, 3, 4, 6]) {
        const current = Array.from({ length: len }, (_, i) => makeToast(`c${i}`))
        const r = reduceToastPush(current, { message: 'x' }, 'new', max)
        const allIds = [...current.map((t) => t.id), 'new']
        const expectedLen = Math.min(len + 1, max)
        expect(r.toasts.map((t) => t.id)).toEqual(allIds.slice(allIds.length - expectedLen))
        expect(r.clearedIds).toEqual(allIds.slice(0, allIds.length - expectedLen))
        expect(r.armId).toBe('new')
        expect(r.toasts.some((t) => t.id === 'new')).toBe(true)
      }
    }
  })
})
