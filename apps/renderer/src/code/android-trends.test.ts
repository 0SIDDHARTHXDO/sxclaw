import { expect, it } from 'vitest'
import type { AndroidProfile } from '@openassist/shared-contracts'
import { appendSample, summarizeWindow } from './android-trends'
const point = (i: number): AndroidProfile => ({
  serial: 'emulator-5584',
  packageName: 'com.sxclaw.lab',
  pid: 19,
  capturedAt: 10000 + i * 2200,
  pss: 12000 + i * 2048,
  cpu: 5 + i * 10,
  javaHeap: 5000 + i * 2048,
  nativeHeap: 4500,
  graphics: null,
  frames: 100 + 10 * i,
  janky: 80 + i,
  rss: null,
  p95: null,
  battery: {
    uid: 10150,
    epoch: 100,
    dischargeMs: 5000,
    usedMah: 0.001,
    level: 95,
    plugged: false,
    cpuMs: 90,
    foregroundMs: 100
  }
})
it('compares only frames rendered in the interval and distinguishes heap growth', () => {
  const result = summarizeWindow({ points: [0, 1, 2, 3].map(point) })
  expect(result).toMatchObject({
    pss: 6144,
    java: 6144,
    native: 0,
    graphics: null,
    cpu: 30,
    frameStats: { rendered: 30, late: 3, percent: 10 }
  })
  expect(result?.alerts).toHaveLength(3)
  expect(result?.alerts[0]).toContain('Java heap')
})
it('rejects missing measurements, resets and impossible counter deltas', () => {
  for (const overrides of [
    { frames: 0 },
    { janky: null },
    { frames: null },
    { janky: 99 },
    { janky: 70 },
    { frames: 100 }
  ]) {
    const result = summarizeWindow({ points: [point(0), { ...point(1), ...overrides }, point(2)] })
    expect(result?.frameStats).toBeNull()
  }
  const empty = { ...point(0), frames: 0, janky: null }
  expect(summarizeWindow({ points: [empty, { ...point(1), janky: 0 }] })?.frameStats?.late).toBe(0)
  expect(
    summarizeWindow({ points: [point(0), point(1), point(2), { ...point(3), pss: null, cpu: null }] })?.pss
  ).toBeNull()
})
it('resets on identity changes and backwards time and retains at most 24 samples', () => {
  let window = appendSample(undefined, point(0))
  for (let i = 1; i <= 27; i++) window = appendSample(window, point(i))
  expect(window.points).toHaveLength(24)
  expect(window.points[0]).toEqual(point(4))
  for (const patch of [
    { pid: 33 },
    { serial: 'emulator-5586' },
    { packageName: 'com.other.demo' },
    { capturedAt: 100 },
    { battery: { ...point(28).battery, uid: 123 } }
  ]) {
    const reset = appendSample(window, { ...point(28), ...patch })
    expect(reset.reset).toBeTruthy()
    expect(summarizeWindow(reset)).toBeNull()
  }
})

it('does not attribute a large PSS change to a tiny change in a heap', () => {
  const result = summarizeWindow({ points: [point(0), { ...point(1), pss: 23000, javaHeap: 5000, nativeHeap: 4600 }] })
  expect(result?.alerts[0]).toContain('PSS increased')
  expect(result?.alerts[0]).not.toContain('heap growth')
})
