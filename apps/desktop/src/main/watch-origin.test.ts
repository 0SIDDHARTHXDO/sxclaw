import { describe, expect, it } from 'vitest'
import {
  classifyBurst, gradleGeneratedOnly,
  markSelfWrites,
  normaliseWatchPath,
  pruneExpired,
  type SelfWriteMarker
} from './watch-origin'

/**
 * FR-CODE-073 external-change classification. Real assertions on the pure echo
 * suppressor: a burst is `self` only when every changed path is an unexpired
 * marker, and any unattributed path makes it `external` so a genuine outside
 * change is never hidden. The clock is an explicit argument — no timers.
 */
describe('watch-origin', () => {
  it('normalises separators and strips ./ and empty segments', () => {
    expect(normaliseWatchPath('foo\\bar.ts')).toBe('foo/bar.ts')
    expect(normaliseWatchPath('./foo//bar.ts')).toBe('foo/bar.ts')
    expect(normaliseWatchPath('bar.ts')).toBe('bar.ts')
    expect(normaliseWatchPath('.')).toBe('')
  })

  it('prunes only expired markers', () => {
    const markers: SelfWriteMarker[] = [
      { path: 'a.ts', expiresAt: 100 },
      { path: 'b.ts', expiresAt: 300 }
    ]
    expect(pruneExpired(markers, 200)).toEqual([{ path: 'b.ts', expiresAt: 300 }])
    expect(pruneExpired(markers, 50)).toHaveLength(2)
    expect(pruneExpired(markers, 400)).toHaveLength(0)
  })

  it('marks self-writes with a TTL, normalising and dropping empty paths', () => {
    const next = markSelfWrites([], ['src\\index.ts', './', 'src/util.ts'], 1_000, 2_000)
    expect(next).toEqual([
      { path: 'src/index.ts', expiresAt: 3_000 },
      { path: 'src/util.ts', expiresAt: 3_000 }
    ])
  })

  it('marking also evicts already-expired markers', () => {
    const stale: SelfWriteMarker[] = [{ path: 'old.ts', expiresAt: 500 }]
    const next = markSelfWrites(stale, ['new.ts'], 1_000, 2_000)
    expect(next).toEqual([{ path: 'new.ts', expiresAt: 3_000 }])
  })

  it('classifies a burst as self only when every path is an unexpired marker', () => {
    const markers = markSelfWrites([], ['a.ts', 'b.ts'], 1_000, 2_000)
    const { origin, remaining } = classifyBurst(markers, ['a.ts', 'b.ts'], 1_500)
    expect(origin).toBe('self')
    expect(remaining).toHaveLength(0) // both echoes consumed
  })

  it('any unattributed path makes the whole burst external', () => {
    const markers = markSelfWrites([], ['a.ts'], 1_000, 2_000)
    const { origin, remaining } = classifyBurst(markers, ['a.ts', 'outside.ts'], 1_500)
    expect(origin).toBe('external')
    // the matched marker is still consumed so it cannot mask a later change
    expect(remaining).toHaveLength(0)
  })

  it('an expired marker no longer suppresses its echo', () => {
    const markers = markSelfWrites([], ['a.ts'], 1_000, 2_000) // expires at 3_000
    expect(classifyBurst(markers, ['a.ts'], 3_500).origin).toBe('external')
  })

  it('an empty burst is external and only prunes expired markers', () => {
    const markers: SelfWriteMarker[] = [
      { path: 'a.ts', expiresAt: 900 },
      { path: 'b.ts', expiresAt: 5_000 }
    ]
    const { origin, remaining } = classifyBurst(markers, [], 1_000)
    expect(origin).toBe('external')
    expect(remaining).toEqual([{ path: 'b.ts', expiresAt: 5_000 }])
  })

  it('consumes exactly one marker per observed echo when a path was written twice', () => {
    let markers = markSelfWrites([], ['a.ts'], 1_000, 2_000)
    markers = markSelfWrites(markers, ['a.ts'], 1_050, 2_000) // two markers for a.ts
    const first = classifyBurst(markers, ['a.ts'], 1_100)
    expect(first.origin).toBe('self')
    expect(first.remaining).toHaveLength(1) // one echo left
    const second = classifyBurst(first.remaining, ['a.ts'], 1_150)
    expect(second.origin).toBe('self')
    expect(second.remaining).toHaveLength(0)
  })

  it('does not mutate the caller\'s marker array', () => {
    const markers = markSelfWrites([], ['a.ts'], 1_000, 2_000)
    const snapshot = [...markers]
    classifyBurst(markers, ['a.ts'], 1_500)
    expect(markers).toEqual(snapshot)
  })
})

it('distinguishes first-build directory creation from a source edit in the same burst', () => {
  expect(gradleGeneratedOnly(['.gradle', '.kotlin', 'app/build'])).toBe(true)
  expect(gradleGeneratedOnly(['project/.kotlin/sessions', 'project/.kotlin/sessions/compiler-1.salive'])).toBe(true)
  expect(gradleGeneratedOnly(['project/.kotlin/errors', 'project/.kotlin/errors/errors-1798021574924.log'])).toBe(true)
  expect(gradleGeneratedOnly(['.kotlin/errors/errors-123.log', '.kotlin/errors/config.log'])).toBe(false)
  expect(gradleGeneratedOnly(['app/build/intermediates/values/res.xml','.gradle/8.9/fileHashes/fileHashes.bin'])).toBe(true)
  expect(gradleGeneratedOnly(['app/build/classes.dex','app/src/main/res/values.xml'])).toBe(false)
  expect(gradleGeneratedOnly([])).toBe(false)
  for (const path of ['src/Main.kt', 'build.gradle.kts', '.kotlin/compiler.xml', '.kotlin/sessions/data.txt', 'rebuild']) {
    expect(gradleGeneratedOnly(['app/build', path])).toBe(false)
  }
})
