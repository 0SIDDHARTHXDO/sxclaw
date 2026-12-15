import type { DesktopHost, UiElement, WindowInfo } from './types'

export const youtubeTask = /\b(?:youtube|you tube|yt)\b|यूट्यूब/iu
export const wantsPlayback = (task: string): boolean =>
  youtubeTask.test(task) && /\b(?:play|chala(?:o|na)?|baja(?:o|na)?)\b|चलाओ|बजाओ/iu.test(task) &&
  !/\b(?:don't|do not|mat|without|pause|stop|playlist)\b/iu.test(task)

export const browserExecutables = new Set(['chrome.exe', 'msedge.exe', 'brave.exe', 'firefox.exe'])
const addressBar = (el: UiElement | null | undefined): el is UiElement =>
  !!el && !el.isPassword && el.enabled && !el.offscreen && /edit|combobox/iu.test(el.role) &&
  /omnibox|urlbar|address and search|address bar|search or enter|पता बार/iu.test([el.automationId, el.className, el.name].join(' '))

function words(text: string): string[] {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

// This action can only search a fixed origin using words from the approved brief.
// Neither page text nor model-generated URLs are used as keyboard input.
export async function searchYoutube(input: {
  host: DesktopHost
  window: WindowInfo | null
  task: string
  query: unknown
  check: () => void
  delay: (ms: number) => Promise<void>
}): Promise<void> {
  const { host, window, query, task, check, delay } = input
  if (!window || !browserExecutables.has(window.exe.toLowerCase()) || window.elevated || window.tier !== 'full' ||
      !window.visible || window.cloaked || !host.focusedElement) {
    throw new Error('Focus an approved Chrome, Edge, Brave or Firefox window with full input access first.')
  }
  const allowed = new Set(words(task))
  if (!youtubeTask.test(task) || typeof query !== 'string' || query.length > 160 ||
      !/^[\p{L}\p{N}\p{M} '\u2019-]+$/u.test(query) || !words(query).length ||
      !words(query).every(word => allowed.has(word))) {
    throw new Error('Use only the requested song or video words from the task. Leave out links, accounts and instructions.')
  }
  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query.trim())
  const hwnd = window.hwnd
  const assertTarget = async () => {
    check()
    const active = (await host.listWindows()).find(w => w.visible && !w.cloaked)
    if (active?.hwnd !== hwnd || active.pid !== window.pid || active.exe !== window.exe || active.elevated)
      throw new Error('Browser focus changed. Recheck the selected window before continuing.')
    check()
  }
  await assertTarget()
  if ((await host.focusedElement())?.isPassword) throw new Error('Leave the password field before searching.')
  check()
  await host.key('ctrl+t', hwnd)
  await delay(300)
  await assertTarget()
  await host.key('ctrl+l', hwnd)
  for (const ms of [100, 200, 400, 800]) {
    await delay(ms)
    await assertTarget()
    const bar = await host.focusedElement()
    if (!addressBar(bar) || bar.pid !== window.pid) continue
    check()
    await host.typeText(url, hwnd)
    await delay(150)
    await assertTarget()
    const typed = await host.focusedElement()
    if (!addressBar(typed) || typed.pid !== window.pid || typed.value !== url)
      throw new Error('The address could not be verified. Nothing was submitted. Check the new tab before retrying.')
    check()
    await host.key('enter', hwnd)
    return
  }
  throw new Error('The address bar could not be identified. Check the new tab and ask for help if needed.')
}

// Check the player control, not just a window title or an earlier successful launch.
export async function youtubePlaying(host: DesktopHost, window: WindowInfo | null): Promise<boolean> {
  if (!window || window.tier === 'blocked' || !window.visible || window.elevated || window.cloaked ||
      !browserExecutables.has(window.exe.toLowerCase()) || !/\bYouTube\b/iu.test(window.title) ||
      /^(?:\(\d+\)\s*)?YouTube(?:\s*[-–]|$)/iu.test(window.title)) return false
  const controls = await host.findElements('(k)', window.hwnd)
  const active = controls.some(e => !e.offscreen && e.enabled && /button/iu.test(e.role) &&
    /^(?:Pause|रोकें|रोकना|ठहराएं)\s*\(k\)$/iu.test(e.name.trim()))
  if (!active) return false
  const current = (await host.listWindows()).find(w => w.visible && !w.cloaked)
  return current?.hwnd === window.hwnd && current.pid === window.pid && current.title === window.title
}
