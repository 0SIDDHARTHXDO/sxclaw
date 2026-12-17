import type { AndroidProfile } from '@openassist/shared-contracts'

export interface SampleWindow {
  points: AndroidProfile[]
  reset?: string
}

// Keep each window homogeneous. A reconnect after a failed probe starts a new
// baseline even if Android happened to reuse the process identifier.
export function appendSample(last: SampleWindow | undefined, sample: AndroidProfile): SampleWindow {
  const previous = last?.points.at(-1)
  if (!last || !previous) return { points: [sample] }
  const a = previous.battery.uid,
    b = sample.battery.uid
  if (
    previous.serial !== sample.serial ||
    previous.packageName !== sample.packageName ||
    previous.pid !== sample.pid ||
    (a !== null && b !== null && a !== b) ||
    sample.capturedAt <= previous.capturedAt
  ) {
    return { points: [sample], reset: 'Process or clock changed. A new recording has started.' }
  }
  return { points: [...last.points.slice(-23), sample] }
}

function difference(before: number | null, after: number | null) {
  return before === null || after === null ? null : after - before
}
export function summarizeWindow({ points }: SampleWindow) {
  const start = points[0],
    end = points.at(-1)
  if (!start || !end || points.length < 2) return null
  const pss = difference(start.pss, end.pss)
  const cpu = difference(start.cpu, end.cpu)
  const java = difference(start.javaHeap, end.javaHeap)
  const native = difference(start.nativeHeap, end.nativeHeap)
  const graphics = difference(start.graphics, end.graphics)
  let rendered = 0,
    late = 0,
    valid = true
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!,
      cur = points[i]!
    const frames = difference(prev.frames, cur.frames)
    const jank = difference(prev.frames === 0 ? 0 : prev.janky, cur.frames === 0 ? 0 : cur.janky)
    if (frames === null || jank === null || jank < 0 || frames < jank) {
      valid = false
      break
    }
    rendered += frames
    late += jank
  }
  const frameStats = valid && rendered > 0 ? { rendered, late, percent: (100 * late) / rendered } : null
  const alerts: string[] = []
  const recent = points.slice(-4).map((p) => p.pss)
  const growing =
    recent.length === 4 &&
    recent.every((v, i) => v !== null && (!i || v > recent[i - 1]!)) &&
    recent[3]! - recent[0]! >= 4096
  if (growing || (pss !== null && pss >= 8192)) {
    const candidates = [
      ['Java heap', java],
      ['native heap', native],
      ['graphics', graphics]
    ] as const
    // A tiny category delta is not a useful lead for a large change in PSS.
    const threshold = Math.max(1024, (pss ?? 0) * 0.25)
    const largest = candidates.filter(([, x]) => x !== null && x >= threshold).sort((a, b) => b[1]! - a[1]!)[0]
    alerts.push(
      (growing ? 'Memory grew across four samples. ' : 'PSS increased by at least 8 MiB. ') +
        (largest ? 'Check ' + largest[0] + ' growth first. ' : '') +
        'Repeat after returning to idle to check retention.'
    )
  }
  if (cpu !== null && cpu >= 25)
    alerts.push('CPU rose by at least 25 percentage points. Check background work and repeated callbacks.')
  if (frameStats && rendered >= 20 && frameStats.percent >= 10)
    alerts.push('At least 10% of new frames were janky. Inspect layout, drawing and blocking work on the UI thread.')
  return { pss, cpu, java, native, graphics, frameStats, alerts }
}
