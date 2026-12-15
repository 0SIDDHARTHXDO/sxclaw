import type { DesktopHost } from '@openassist/computer-use'
import { demoSteps, type DemoSteps } from './operator-progress'

type Keys = Pick<typeof import('electron').globalShortcut, 'register' | 'unregister'>
export const markKey = 'Control+Shift+F8'
export const finishKey = 'Control+Shift+F9'

/** Read a single focused, named UIA control on explicit request. No global event stream. */
export async function markedControl(host: DesktopHost, allowed: readonly string[]) {
  if (await host.isWorkstationLocked()) return
  const el = await host.focusedElement?.()
  if (!el || el.isPassword || !el.enabled || el.offscreen || el.pid <= 0) return
  const exe = el.exe.toLowerCase()
  if (!allowed.includes(exe) || /\b(?:password|payment|passcode|otp|secret|token|pin|cvv)\b|\d{5}/iu.test(el.name)) return
  const role = el.role.toLowerCase().replace(/^controltype\./, '')
  const parsed = demoSteps.safeParse([{exe, role, name:el.name}])
  if (!parsed.success) return
  const windows = await host.listWindows()
  const owner = windows.find(w => w.pid === el.pid && w.exe.toLowerCase() === exe && w.visible && !w.cloaked)
  if (!owner || owner.elevated) return
  const check = await host.focusedElement?.()
  if (check && check.pid === el.pid && check.hwnd === el.hwnd && check.name === el.name &&
      check.role === el.role && !check.isPassword && !check.offscreen && check.enabled) return parsed.data[0]
}

export function demonstrate(input: {
  host: DesktopHost, allowed: readonly string[], keys: Keys, signal: AbortSignal, duration: number,
  paused: () => boolean, progress: (label: string, count: number) => void, limit: number
}): Promise<DemoSteps> {
  const {signal, keys} = input
  const steps: DemoSteps = []
  return new Promise((resolve, reject) => {
    const registered: string[] = []
    let hint = ''
    let busy = false, done = false, finishRequested = false
    const finish = (error?: Error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      for (const key of registered) keys.unregister(key)
      if (error || !steps.length) reject(error ?? Error('No controls were marked. Nothing was saved.'))
      else resolve(steps)
    }
    const abort = () => finish(Error('Teaching stopped.'))
    const timer = setTimeout(() => finish(Error('Teaching time expired. Nothing was saved.')), input.duration)
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, {once:true})
    const mark = async () => {
      if (busy || done || input.paused()) return
      busy = true
      try {
        const step = await markedControl(input.host, input.allowed)
        if (!done && !input.paused()) {
          if (step) steps.push(step)
          input.progress(step ? hint : 'Focus a button, then retry', steps.length)
        }
        if (finishRequested || steps.length >= Math.min(input.limit, 20)) finish()
      } catch { finish(Error('Could not read the focused control.')) }
      finally { busy = false }
    }
    try {
      const bind = (key: string, fn: () => void) => {
        if (!keys.register(key, fn)) return false
        registered.push(key)
        return true
      }
      for (const [markShortcut,endShortcut] of [[markKey,finishKey],['Control+Shift+F6','Control+Shift+F7'],['Control+Shift+F2','Control+Shift+F3']] as const) {
        if (!bind(markShortcut, () => { void mark() })) continue
        if (!bind(endShortcut, () => { if (busy) finishRequested = true; else finish() })) {
          keys.unregister(registered.pop()!)
          continue
        }
        hint = 'Ctrl+Shift · ' + markShortcut.split('+').pop() + ' mark · ' + endShortcut.split('+').pop() + ' end'
        input.progress(hint, 0)
        return
      }
      finish(Error('Shortcuts in use. Close other shortcut tools and retry.'))
    } catch (error) { finish(error instanceof Error ? error : Error('Shortcuts unavailable.')) }
  })
}
