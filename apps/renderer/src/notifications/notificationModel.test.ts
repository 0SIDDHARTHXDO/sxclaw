// Notification model tests (PRD §13.22 + §14.5). Pure, deterministic — a fixed NOW, no Date.now.
import { describe, it, expect } from 'vitest'
import {
  notificationLevels,
  shouldEmitSystem,
  batchCompletions,
  groupByDay,
  relativeTime,
  unreadCount,
  type NotificationItem,
} from './notificationModel'

const NOW = 1_700_000_000_000
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

function item(over: Partial<NotificationItem> & { id: string; time: number }): NotificationItem {
  return { kind: 'completed', title: over.title ?? over.id, read: false, ...over }
}

describe('notificationLevels (§14.5 routing)', () => {
  it('routes approvals to 1+3 in foreground and 1+3+4 in background', () => {
    expect(notificationLevels('approval-needed', { background: false })).toEqual([1, 3])
    expect(notificationLevels('approval-needed', { background: true })).toEqual([1, 3, 4])
  })
  it('routes run-completed to 1 (same screen), 1+2 (other screen), 1+4 (background)', () => {
    expect(notificationLevels('run-completed', { background: false })).toEqual([1])
    expect(notificationLevels('run-completed', { background: false, onOtherScreen: true })).toEqual([1, 2])
    expect(notificationLevels('run-completed', { background: true })).toEqual([1, 4])
  })
  it('routes failures to 1+2 in foreground and 1+4 in background', () => {
    expect(notificationLevels('run-failed', { background: false })).toEqual([1, 2])
    expect(notificationLevels('run-failed', { background: true })).toEqual([1, 4])
    expect(notificationLevels('automation-failed', { background: false })).toEqual([1, 2])
    expect(notificationLevels('automation-failed', { background: true })).toEqual([1, 4])
  })
  it('routes update-available to level 1 only in both states', () => {
    expect(notificationLevels('update-available', { background: false })).toEqual([1])
    expect(notificationLevels('update-available', { background: true })).toEqual([1])
  })
  it('lets the background OS channel win over the on-another-screen toast for run-completed', () => {
    // background adds 4 and short-circuits the `else if (onOtherScreen)` toast — the OS
    // notification stands in for the toast the user cannot see, so 2 must NOT also fire.
    expect(notificationLevels('run-completed', { background: true, onOtherScreen: true })).toEqual([1, 4])
  })
})

describe('shouldEmitSystem (§14.5 rate limit)', () => {
  it('always allows approvals', () => {
    expect(shouldEmitSystem('approval', NOW - 1000, NOW)).toBe(true)
  })
  it('rate-limits non-approvals to one per 10 s', () => {
    expect(shouldEmitSystem('completed', null, NOW)).toBe(true)
    expect(shouldEmitSystem('completed', NOW - 5000, NOW)).toBe(false)
    expect(shouldEmitSystem('failed', NOW - 10_000, NOW)).toBe(true)
  })
  it('honours a caller-supplied gap instead of the 10 s default', () => {
    expect(shouldEmitSystem('completed', NOW - 3000, NOW, 2000)).toBe(true)
    expect(shouldEmitSystem('completed', NOW - 3000, NOW, 5000)).toBe(false)
  })
})

describe('batchCompletions (§14.5)', () => {
  it('merges completions within 10 s into one "N tasks completed"', () => {
    const merged = batchCompletions([
      item({ id: 'a', time: NOW - 8000 }),
      item({ id: 'b', time: NOW - 4000 }),
      item({ id: 'c', time: NOW - 1000 }),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0]!.title).toBe('3 tasks completed')
    expect(merged[0]!.time).toBe(NOW - 1000)
  })
  it('keeps completions more than 10 s apart separate and passes other kinds through', () => {
    const merged = batchCompletions([
      item({ id: 'a', time: NOW - 40_000 }),
      item({ id: 'b', time: NOW - 1000 }),
      item({ id: 'f', kind: 'failed', title: 'Run failed', time: NOW - 2000 }),
    ])
    expect(merged).toHaveLength(3)
    // Newest-first ordering.
    expect(merged[0]!.id).toBe('b')
  })
  it('marks the merged batch read only when every completion in it was read, keyed off the newest', () => {
    const allRead = batchCompletions([
      item({ id: 'a', time: NOW - 6000, read: true }),
      item({ id: 'b', time: NOW - 1000, read: true }),
    ])
    expect(allRead).toHaveLength(1)
    expect(allRead[0]!.read).toBe(true)
    expect(allRead[0]!.id).toBe('batch-completed-b') // stable React key off the cluster's newest
    const oneUnread = batchCompletions([
      item({ id: 'a', time: NOW - 6000, read: true }),
      item({ id: 'b', time: NOW - 1000, read: false }),
    ])
    expect(oneUnread).toHaveLength(1)
    expect(oneUnread[0]!.read).toBe(false)
  })
  it('merges at exactly the window boundary and splits one ms past it', () => {
    const atBoundary = batchCompletions([
      item({ id: 'a', time: NOW - 10_000 }),
      item({ id: 'b', time: NOW }),
    ]) // gap === COMPLETION_BATCH_MS, so the `<=` keeps them in one cluster
    expect(atBoundary).toHaveLength(1)
    expect(atBoundary[0]!.title).toBe('2 tasks completed')
    const justPast = batchCompletions([
      item({ id: 'a', time: NOW - 10_001 }),
      item({ id: 'b', time: NOW }),
    ])
    expect(justPast).toHaveLength(2)
  })
})

describe('groupByDay (§13.22)', () => {
  it('splits into today and earlier, newest-first', () => {
    const groups = groupByDay([
      item({ id: 'now', time: NOW }),
      item({ id: 'old', time: NOW - 3 * DAY }),
    ], NOW)
    expect(groups.today.map((i) => i.id)).toEqual(['now'])
    expect(groups.earlier.map((i) => i.id)).toEqual(['old'])
  })
})

describe('relativeTime (§13.22)', () => {
  it('formats now / m / h / d / w', () => {
    expect(relativeTime(NOW - 10_000, NOW)).toBe('now')
    expect(relativeTime(NOW - 5 * MIN, NOW)).toBe('5m')
    expect(relativeTime(NOW - 3 * HOUR, NOW)).toBe('3h')
    expect(relativeTime(NOW - 2 * DAY, NOW)).toBe('2d')
    expect(relativeTime(NOW - 14 * DAY, NOW)).toBe('2w')
  })
  it('clamps a future stamp to "now" and rolls the day/week over at their first boundary', () => {
    expect(relativeTime(NOW + 5000, NOW)).toBe('now') // negative diff clamps to 0 via Math.max
    expect(relativeTime(NOW - 24 * HOUR, NOW)).toBe('1d') // 24 h is the first whole day
    expect(relativeTime(NOW - 7 * DAY, NOW)).toBe('1w') // 7 d is the first whole week
  })
})

describe('unreadCount', () => {
  it('counts unread items', () => {
    expect(unreadCount([
      item({ id: 'a', time: NOW, read: false }),
      item({ id: 'b', time: NOW, read: true }),
      item({ id: 'c', time: NOW, read: false }),
    ])).toBe(2)
  })
})
