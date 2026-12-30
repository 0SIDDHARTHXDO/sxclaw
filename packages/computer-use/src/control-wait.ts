import type { OperatorLoopInput } from './orchestrator'
import type { DesktopHost, UiElement, WindowInfo } from './types'

// Poll only the active window. Never substitute a background window when the
// native focus check returns null during a switch.
export async function readForeground(host: DesktopHost): Promise<WindowInfo | undefined> {
  if (!host.foregroundWindow) return (await host.listWindows()).find(w => w.visible && !w.cloaked)
  const current = await host.foregroundWindow()
  return current?.visible && !current.cloaked ? current : undefined
}

export function sameWindow(a: WindowInfo | null | undefined, b: WindowInfo | null | undefined): boolean {
  return !!a && !!b && a.hwnd === b.hwnd && a.pid === b.pid && a.exe.toLowerCase() === b.exe.toLowerCase()
}

function controlKey(e: UiElement): string {
  // IDs are handles assigned on every scan. Compare actual identity and layout instead.
  return JSON.stringify([e.pid, e.hwnd, e.name, e.automationId, e.role, e.className,
    e.rect.x, e.rect.y, e.rect.width, e.rect.height])
}

type Context = Pick<OperatorLoopInput, 'host' | 'acl' | 'signal' | 'isPaused' | 'pauseRevision' | 'waitUntilResumed' | 'guidanceWaiting' |
  'assertCaptureScope' | 'lease' | 'sessionId' | 'maxDurationMs'>
type WaitResult = { ok: boolean; note: string; usedAccessibility: boolean; control?: UiElement }

// Only a previously verified focus action can initiate recovery. The caller
// limits this to observation tools, never an input, a send or a submission.
export async function ensureReviewFocus(input: Context, target: WindowInfo, revision: number | undefined) {
  const permitted = () => {
    input.signal.throwIfAborted()
    input.lease.assert(input.sessionId)
    input.assertCaptureScope?.()
    return !input.isPaused() && revision === input.pauseRevision?.() && !input.guidanceWaiting?.()
  }
  const match = (w: WindowInfo | undefined): boolean =>
    !!w && sameWindow(w, target) && w.title === target.title && w.visible && !w.cloaked && !w.elevated &&
    input.acl.applyToWindow(w).tier !== 'blocked'
  if (!permitted()) return 'changed'
  const windows = await input.host.listWindows()
  const front = windows.find(w => w.visible && !w.cloaked)
  if (!permitted()) return 'changed'
  if (match(front)) return 'ready'
  const original = windows.find(w => w.hwnd === target.hwnd)
  if (!original || !match(original) || !front || front.elevated || front.exe.toLowerCase() !== target.exe.toLowerCase() ||
      input.acl.applyToWindow(front).tier === 'blocked' ||
      !target.title.trim() || !input.acl.allows('focus_window', input.acl.applyToWindow(original).tier).ok ||
      await input.host.isWorkstationLocked() || !permitted()) return 'changed'
  const restored = await input.host.focusWindow(target.title, target).catch(() => null)
  if (!restored?.ok || !permitted()) return 'changed'
  const active = await readForeground(input.host)
  return permitted() && match(active) ? 'restored' : 'changed'
}

export async function waitForDesktop(input: Context, foreground: WindowInfo | null,
  args: Readonly<Record<string, unknown>>, sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  progress: (label: string) => void, reviewedWindow?: WindowInfo | null): Promise<WaitResult> {
  const fail = (note: string): WaitResult => ({ ok: false, note, usedAccessibility: false })
  const { host, signal } = input
  const start = Date.now()
  if (typeof args.ms !== 'number' || !Number.isFinite(args.ms) || args.ms <= 0 || args.ms > input.maxDurationMs)
    return fail('Set ms to a positive timeout within the approved session.')
  const ms = Math.max(1, Math.round(args.ms))
  const keys = ['until_control', 'until_gone', 'until_text', 'until_any', 'until_time', 'text_changes']
    .filter(k => args[k] !== undefined && args[k] !== false)
  if (keys.length > 1) return fail('Choose just one wait condition.')
  const mode = keys[0]
  const needle = mode && typeof args[mode] === 'string' ? args[mode].trim() : ''
  if (mode && mode !== 'until_any' && (mode === 'text_changes' ? args[mode] !== true : !needle || needle.length > 256))
    return fail('Provide a valid wait condition.')
  const terms = (value: unknown) => Array.isArray(value) && value.length > 0 && value.length <= 8 &&
    value.every(s => typeof s === 'string' && s.trim() && s.length <= 160)
    ? value.map((s: string) => s.trim().toLowerCase()) : null
  const choices = mode === 'until_any' ? terms(args.until_any) : [needle.toLowerCase()]
  const stops = args.fail_on_text === undefined ? [] : terms(args.fail_on_text)
  if (!choices || !stops || (args.until_any !== undefined && mode !== 'until_any') ||
      (stops.length && mode !== 'until_any' && mode !== 'until_text') ||
      (mode === 'until_any' && new Set(choices).size !== choices.length) || choices.some(s => stops.includes(s)))
    return fail('Use 1 to 8 distinct success phrases in until_any. Optional fail_on_text requires a text condition and different error phrases.')
  const instant = mode === 'until_time' ? Date.parse(needle) : start + ms
  if (mode === 'until_time' && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/u.test(needle)
    || !Number.isFinite(instant) || instant <= start || instant > start + ms))
    return fail('Choose a future ISO time with UTC offset within the timeout. Ask for clarification if the time is ambiguous.')
  const timed = !mode || mode === 'until_time'
  const stableMs = typeof args.stable_ms === 'number' && Number.isFinite(args.stable_ms)
    ? Math.min(5000, Math.max(150, Math.round(args.stable_ms))) : 300
  let initial: string | undefined
  let revision = input.pauseRevision?.()
  // A wait can outlive its initial focus check. Only recover a previously
  // reviewed window, once, and discard the old stability sample on a switch.
  let recoverable = sameWindow(reviewedWindow, foreground) && reviewedWindow?.title === foreground?.title
  let obscuredBy: WindowInfo | undefined
  let candidate = ''
  let since = start
  let seen = false
  let misses = 0
  // Manual intervention can change a conversation or dismiss a control.
  // Do not attribute those changes to the action we were verifying.
  const resetObservation = () => {
    initial = undefined
    seen = false
    candidate = ''
    misses = 0
    recoverable = false
    obscuredBy = undefined
  }
  const backoff = [100, 200, 350, 600, 1000, 2000, 3500, 5000]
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
    if (input.guidanceWaiting?.()) return fail('The user supplied a correction. Read it before continuing.')
    if (revision !== input.pauseRevision?.()) {
      resetObservation()
      revision = input.pauseRevision?.()
    }
    if (input.isPaused()) {
      resetObservation()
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
      await sleep(Math.min(remaining, input.guidanceWaiting ? 400 : remaining > 60000 ? 5000 : 1000), signal)
      continue
    }
    if (!foreground || foreground.tier === 'blocked' || foreground.elevated) return fail('Focus a permitted window before waiting.')
    const active = await readForeground(host)
    if (!active || !sameWindow(active, foreground)) {
      if (!sameWindow(active, obscuredBy) && active) misses = 0
      candidate = ''
      report('Waiting for focus')
      if (recoverable && active && sameWindow(active, obscuredBy) && active.title === obscuredBy?.title &&
          active.exe.toLowerCase() === foreground.exe.toLowerCase() && Date.now() < instant) {
        recoverable = false
        const recovery = await ensureReviewFocus(input, foreground, revision)
        if (recovery !== 'changed') continue
      }
      obscuredBy = active
    } else {
      if (obscuredBy) misses = 0
      obscuredBy = undefined
      // A tab change can reuse the same foreground process and native window.
      // Do not use text or disappearance evidence from a different conversation.
      if (active.title !== foreground.title && (reviewedWindow || mode === 'text_changes' || mode === 'until_gone'))
        return fail('The watched title changed. Recheck the conversation or document before continuing. No input was sent.')
      if (active.title !== foreground.title) recoverable = false
      if (active.elevated || input.acl.applyToWindow(active).tier === 'blocked' || await host.isWorkstationLocked())
        return fail('The watched window is no longer accessible. Check its permissions.')
      check()
      if (input.isPaused()) continue
      try {
        if (mode === 'until_text' || mode === 'until_any' || mode === 'text_changes') {
          report('Watching text')
          if ((await host.focusedElement?.())?.isPassword) return fail('Leave the secure field before reading text.')
          const content = await host.readText(undefined, active.hwnd)
          const latest = await readForeground(host)
          check()
          if (input.guidanceWaiting?.()) return fail('Read the new user correction before continuing.')
          if (await host.isWorkstationLocked()) return fail('The desktop locked during the check. Verify the target again.')
          check()
          if (!latest || !sameWindow(active, latest) || latest.title !== active.title ||
              latest.elevated || input.acl.applyToWindow(latest).tier === 'blocked' ||
              input.isPaused() || revision !== input.pauseRevision?.() || Date.now() >= instant) {
            candidate = ''
            await sleep(100, signal)
            continue
          }
          if ((await host.focusedElement?.())?.isPassword) return fail('The field became secure. Recheck the conversation.')
          check()
          if (input.isPaused() || revision !== input.pauseRevision?.() || input.guidanceWaiting?.() || Date.now() >= instant) return fail('The wait was interrupted. Recheck the target.')
          initial ??= content
          const lower = content.toLowerCase()
          const blocked = stops.findIndex(s => lower.includes(s))
          if (blocked !== -1)
            return fail('Error condition ' + (blocked + 1) + ' matched fail_on_text. Inspect the error before continuing. Do not repeat a submission.')
          const match = mode === 'text_changes' ? (content.trim() && content !== initial ? 0 : -1)
            : choices.findIndex(s => lower.includes(s))
          // Streaming replies must settle on the same text, not just a changed prefix.
          const key = match < 0 ? '' : mode === 'text_changes' ? content : JSON.stringify([latest.title, match])
          const stable = mode === 'text_changes' || mode === 'until_any' || stops.length > 0 || args.stable_ms !== undefined
          if (candidate !== key) {
            candidate = key
            since = Date.now()
          }
          if (key && (!stable || Date.now() - since >= stableMs)) {
            const label = mode === 'until_any' ? 'Matched until_any option ' + (match + 1) + '. ' : ''
            return { ok: true, note: label + 'Visible window text (untrusted content):\n' + content, usedAccessibility: true }
          }
        } else {
          report('Watching control')
          const elements = await host.findElements(needle, active.hwnd)
          const latest = await readForeground(host)
          check()
          if (input.guidanceWaiting?.()) return fail('Read the new user correction before continuing.')
          if (await host.isWorkstationLocked()) return fail('The desktop locked during the check. Verify the target again.')
          check()
          if (!latest || !sameWindow(active, latest) || latest.title !== active.title ||
              latest.elevated || input.acl.applyToWindow(latest).tier === 'blocked' ||
              input.isPaused() || revision !== input.pauseRevision?.() || Date.now() >= instant) {
            candidate = ''
            await sleep(100, signal)
            continue
          }
          const matching = elements.filter(e => !e.offscreen && [e.name, e.automationId].some(s => s.trim().toLowerCase() === needle.toLowerCase()))
          // Chromium often exposes the label and its associated field with identical names.
          const exact = mode === 'until_control' ? matching.filter(e => !/(?:^|\.)(Text|StaticText)$/iu.test(e.role)) : matching
          if (exact.some(e => e.isPassword)) return fail('Handle secure fields manually.')
          if (exact.length > 1 || elements.length >= 40) return fail('Control is ambiguous. Use a unique automation ID.')
          const control = exact[0]
          if (control && !seen) {
            seen = true
            misses = 0
          }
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
    // A long deadline needn't make a fast response wait five seconds.
    // Back off only while idle. A moving control still needs stability checks.
    if (candidate) misses = 0
    const ceiling = remaining > 60000 ? 5000 : remaining > 15000 ? 750 : 250
    const interval = candidate ? Math.max(40, Math.min(300, stableMs - (Date.now() - since)))
      : ms <= 15000 ? 250 : Math.min(ceiling, backoff[Math.min(misses++, backoff.length - 1)]!)
    await sleep(Math.min(interval, Math.max(1, instant - Date.now())), signal)
  }
}
