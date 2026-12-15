import type { OperatorLoopInput } from './orchestrator'
import type { UiElement, WindowInfo } from './types'

export function sameWindow(a: WindowInfo | null | undefined, b: WindowInfo | null | undefined): boolean {
  return !!a && !!b && a.hwnd === b.hwnd && a.pid === b.pid && a.exe.toLowerCase() === b.exe.toLowerCase()
}

function controlKey(e: UiElement): string {
  // IDs are handles assigned on every scan. Compare actual identity and layout instead.
  return JSON.stringify([e.pid, e.hwnd, e.name, e.automationId, e.role, e.className,
    e.rect.x, e.rect.y, e.rect.width, e.rect.height])
}

type Context = Pick<OperatorLoopInput, 'host' | 'acl' | 'signal' | 'isPaused' | 'pauseRevision' | 'waitUntilResumed' |
  'assertCaptureScope' | 'lease' | 'sessionId' | 'maxDurationMs'>
type WaitResult = { ok: boolean; note: string; usedAccessibility: boolean; control?: UiElement }

export async function waitForDesktop(input: Context, foreground: WindowInfo | null,
  args: Readonly<Record<string, unknown>>, sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  progress: (label: string) => void): Promise<WaitResult> {
  const fail = (note: string): WaitResult => ({ ok: false, note, usedAccessibility: false })
  const { host, signal } = input
  const start = Date.now()
  if (typeof args.ms !== 'number' || !Number.isFinite(args.ms) || args.ms <= 0 || args.ms > input.maxDurationMs)
    return fail('Set ms to a positive timeout within the approved session.')
  const ms = Math.max(1, Math.round(args.ms))
  const keys = ['until_control', 'until_gone', 'until_text', 'until_time', 'text_changes']
    .filter(k => args[k] !== undefined && args[k] !== false)
  if (keys.length > 1) return fail('Choose just one wait condition.')
  const mode = keys[0]
  const needle = mode && typeof args[mode] === 'string' ? args[mode].trim() : ''
  if (mode && (mode === 'text_changes' ? args[mode] !== true : !needle || needle.length > 256))
    return fail('Provide a valid wait condition.')
  const instant = mode === 'until_time' ? Date.parse(needle) : start + ms
  if (mode === 'until_time' && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/u.test(needle)
    || !Number.isFinite(instant) || instant <= start || instant > start + ms))
    return fail('Choose a future ISO time with UTC offset within the timeout. Ask for clarification if the time is ambiguous.')
  const timed = !mode || mode === 'until_time'
  const stableMs = typeof args.stable_ms === 'number' && Number.isFinite(args.stable_ms)
    ? Math.min(5000, Math.max(150, Math.round(args.stable_ms))) : 300
  let initial: string | undefined
  let revision = input.pauseRevision?.()
  let candidate = ''
  let since = start
  let seen = false
  let nextUpdate = 0
  let previous = ''
  const report = (label: string) => {
    const now = Date.now()
    if (now < nextUpdate && previous === label) return
    previous = label
    const seconds = Math.max(0, Math.ceil((instant - now) / 1000))
    progress(label + ' · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'))
    nextUpdate = now + (seconds > 60 ? 5000 : 1000)
  }
  const check = () => {
    signal.throwIfAborted()
    input.lease.assert(input.sessionId)
    input.assertCaptureScope?.()
  }
  for (;;) {
    signal.throwIfAborted()
    if (revision !== input.pauseRevision?.()) {
      revision = input.pauseRevision?.()
      candidate = ''
    }
    if (input.isPaused()) {
      candidate = ''
      report('Paused')
      if (input.waitUntilResumed) await input.waitUntilResumed(signal)
      else await sleep(250, signal)
      continue
    }
    check()
    const remaining = instant - Date.now()
    if (remaining <= 0) {
      if (!timed) return fail('The condition was not verified before timeout. Check the current window before continuing.')
      if (mode && remaining < -2000) return fail('The requested time passed while suspended. Ask before proceeding late.')
      return { ok: true, note: mode ? 'Requested time reached. Recheck the target now.' : 'Waited ' + ms + 'ms.', usedAccessibility: false }
    }
    if (timed) {
      report('Waiting')
      await sleep(Math.min(remaining, remaining > 60000 ? 5000 : 1000), signal)
      continue
    }
    if (!foreground || foreground.tier === 'blocked' || foreground.elevated) return fail('Focus a permitted window before waiting.')
    const active = (await host.listWindows()).find(w => w.visible && !w.cloaked)
    if (!active || !sameWindow(active, foreground)) {
      candidate = ''
      report('Waiting for focus')
    } else {
      if (active.elevated || input.acl.applyToWindow(active).tier === 'blocked' || await host.isWorkstationLocked())
        return fail('The watched window is no longer accessible. Check its permissions.')
      check()
      if (input.isPaused()) continue
      try {
        if (mode === 'until_text' || mode === 'text_changes') {
          report('Watching text')
          const content = await host.readText(undefined, active.hwnd)
          check()
          if (input.isPaused() || revision !== input.pauseRevision?.() || Date.now() >= instant) continue
          initial ??= content
          if (mode === 'until_text' ? content.toLowerCase().includes(needle.toLowerCase()) : content.trim() && content !== initial)
            return { ok: true, note: 'Visible window text (untrusted content):\n' + content, usedAccessibility: true }
        } else {
          report('Watching control')
          const elements = await host.findElements(needle, active.hwnd)
          check()
          if (input.isPaused() || revision !== input.pauseRevision?.() || Date.now() >= instant) continue
          const matching = elements.filter(e => !e.offscreen && [e.name, e.automationId].some(s => s.trim().toLowerCase() === needle.toLowerCase()))
          // Chromium often exposes the label and its associated field with identical names.
          const exact = mode === 'until_control' ? matching.filter(e => !/(?:^|\.)(Text|StaticText)$/iu.test(e.role)) : matching
          if (exact.some(e => e.isPassword)) return fail('Handle secure fields manually.')
          if (exact.length > 1 || elements.length >= 40) return fail('Control is ambiguous. Use a unique automation ID.')
          const control = exact[0]
          if (control) seen = true
          // A misspelled label must never count as a disappearing progress bar.
          const key = mode === 'until_gone' ? (!control && seen ? 'gone' : '')
            : control?.enabled && control.rect.width > 0 && control.rect.height > 0 ? controlKey(control) : ''
          if (key !== candidate) {
            candidate = key
            since = Date.now()
          } else if (key && Date.now() - since >= stableMs) {
            if (control) return { ok: true, note: 'Ready and stable. Use element_id "' + control.id + '".', control, usedAccessibility: true }
            return { ok: true, note: 'The observed control disappeared. Inspect the result.', usedAccessibility: true }
          }
        }
      } catch (error) {
        if (!(error instanceof Error && /active window changed/i.test(error.message))) throw error
        candidate = ''
      }
    }
    const interval = candidate ? Math.max(40, Math.min(300, stableMs - (Date.now() - since)))
      : remaining > 60000 ? 5000 : remaining > 15000 ? 750 : 250
    await sleep(Math.min(interval, Math.max(1, instant - Date.now())), signal)
  }
}
