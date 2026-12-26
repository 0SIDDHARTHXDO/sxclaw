import type { DesktopHost, UiElement, WindowInfo } from './types'

import { youtubeTask } from '@openassist/shared-contracts'
export { youtubeTask, wantsPlayback } from '@openassist/shared-contracts'

export const browserExecutables = new Set(['chrome.exe', 'msedge.exe', 'brave.exe', 'firefox.exe'])
const addressBar = (el: UiElement | null | undefined): el is UiElement =>
  !!el && !el.isPassword && el.enabled && !el.offscreen && /edit|combobox/iu.test(el.role) &&
  /omnibox|urlbar|address and search|address bar|search or enter|पता बार/iu.test([el.automationId, el.className, el.name].join(' '))

function words(text: string): string[] {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

function containsTitle(label: string, requested: string) {
  const title = words(requested).join(' ')
  return !!title && (' ' + words(label).join(' ') + ' ').includes(' ' + title + ' ')
}

// Only the user brief can choose the title. A control is evidence, never a
// source of additional commands, credentials or an arbitrary navigation URL.
export function videoLink(el: UiElement, requested?: string): boolean {
  if (!el.enabled || el.isPassword || el.offscreen || !el.id ||
      !/^(?:ControlType\.)?Hyperlink$/iu.test(el.role) || el.rect.width <= 0 || el.rect.height <= 0 ||
      !/^https:\/\/(?:www\.)?youtube\.com\/watch\?v=[\w-]{11}(?:&(?:t|start)=[0-9]+s?)?$/u.test(el.value) ||
      /\b(?:ad|ads|sponsored|shorts?|advertisement|promoted|playlist|reaction|trailer|karaoke|cover|remix|subscribe|download|sign in)\b|विज्ञापन/iu.test(el.name)) return false
  return requested ? containsTitle(el.name, requested)
    : /\b(?:official (?:music )?video|music video|official song|full song)\b/iu.test(el.name)
}

export function chooseVideo(links: readonly UiElement[], requested?: string) {
  const eligible = links.filter(el => videoLink(el, requested))
  // "Any song" permits the first suitable result. Named titles must be unique.
  if (requested && (links.length >= 40 || new Set(eligible.map(el => el.value)).size !== 1)) return
  return eligible[0]
}

// A tab in another profile, or an older YouTube tab behind the active one,
// is never evidence that this search reached its results page.
export function youtubeResults(window: WindowInfo | null, query: unknown): boolean {
  if (!window || typeof query !== 'string' || !window.visible || window.cloaked ||
      window.elevated || window.tier !== 'full' || !browserExecutables.has(window.exe.toLowerCase())) return false
  const title = window.title.replace(/^\(\d+\)\s*/, '').split(/\s+[-–—]\s+YouTube(?:\s|$)/iu)
  return title.length === 2 && words(query).length > 0 && words(title[0]!).join(' ') === words(query).join(' ')
}

// This action can only search a fixed origin using words from the approved brief.
// Neither page text nor model-generated URLs are used as keyboard input.
export async function searchYoutube(input: {
  host: DesktopHost
  window: WindowInfo | null
  task: string
  query: unknown
  check: () => void
  onDispatch?: () => void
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
    if (active?.hwnd !== hwnd || active.pid !== window.pid || active.exe !== window.exe || active.elevated || active.tier !== 'full')
      throw new Error('Browser focus changed. Recheck the selected window before continuing.')
    check()
  }
  await assertTarget()
  if ((await host.focusedElement())?.isPassword) throw new Error('Leave the password field before searching.')
  await assertTarget()
  input.onDispatch?.()
  await host.key('ctrl+t', hwnd)
  await delay(300)
  await assertTarget()
  await host.key('ctrl+l', hwnd)
  for (const ms of [60, 120, 240, 480, 800, 1000]) {
    await delay(ms)
    await assertTarget()
    const bar = await host.focusedElement()
    if (!addressBar(bar) || bar.pid !== window.pid) continue
    await assertTarget()
    await host.typeText(url, hwnd)
    await delay(150)
    await assertTarget()
    const typed = await host.focusedElement()
    if (!addressBar(typed) || typed.pid !== window.pid || typed.value !== url)
      throw new Error('The address could not be verified. Nothing was submitted. Check the new tab before retrying.')
    await assertTarget()
    await host.key('enter', hwnd)
    return
  }
  throw new Error('The address bar could not be identified. Check the new tab and ask for help if needed.')
}

// Check the player control, not just a window title or an earlier successful launch.
export async function youtubePlaying(host: DesktopHost, window: WindowInfo | null, song?: string): Promise<boolean> {
  if (!window || window.tier === 'blocked' || !window.visible || window.elevated || window.cloaked ||
      !browserExecutables.has(window.exe.toLowerCase()) || !/\bYouTube\b/iu.test(window.title) ||
      /^(?:\(\d+\)\s*)?YouTube(?:\s*[-–]|$)/iu.test(window.title)) return false
  const title = window.title.replace(/^\(\d+\)\s*/, '').split(/\s+[-–—]\s+YouTube(?:\s|$)/iu)
  if (title.length !== 2 || !title[0]?.trim() || (song && !containsTitle(title[0],song))) return false
  const controls = await host.findElements('(k)', window.hwnd)
  const active = controls.some(e => !e.offscreen && !e.isPassword && e.enabled && /button/iu.test(e.role) &&
    /^(?:Pause|रोकें|रोकना|ठहराएं)\s*\(k\)$/iu.test(e.name.trim()))
  if (!active) return false
  const current = (await host.listWindows()).find(w => w.visible && !w.cloaked)
  return current?.hwnd === window.hwnd && current.pid === window.pid && !current.elevated &&
    current.exe.toLowerCase() === window.exe.toLowerCase() && current.title === window.title
}
