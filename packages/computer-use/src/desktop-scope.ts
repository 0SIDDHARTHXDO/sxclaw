import { eligibleDesktopApp, normalizeExe, routineLaunch } from './acl'
import type { ActionRequest, UiElement, WindowInfo } from './types'

// Fixed Windows destinations, never a URI or an argument string supplied by the model.
// https://learn.microsoft.com/windows/apps/develop/launch/launch-settings
const settingsPages = new Map([
  ['settings:display', 'ms-settings:display'],
  ['settings:sound', 'ms-settings:sound'],
  ['settings:network', 'ms-settings:network-status'],
  ['settings:storage', 'ms-settings:storagesense'],
  ['settings:power', 'ms-settings:powersleep'],
  ['settings:printers', 'ms-settings:printers'],
  ['settings:bluetooth', 'ms-settings:bluetooth'],
  ['settings:accessibility', 'ms-settings:easeofaccess-display'],
  ['settings:time', 'ms-settings:dateandtime']
])
export const desktopDestinations = [...settingsPages.keys()].join(', ')

export function desktopLaunch(name: unknown) {
  if (typeof name !== 'string') return null
  const key = name.trim().toLowerCase()
  const page = settingsPages.get(key)
  if (page) return { exe: 'systemsettings.exe', target: page, ask: false }
  const exe = key.endsWith('.exe') ? key : key + '.exe'
  if (!/^[a-z0-9][a-z0-9 _.()-]{0,95}\.exe$/u.test(exe) || !eligibleDesktopApp(exe)) return null
  return { exe, target: exe, ask: !routineLaunch(exe) }
}

// A broad grant allows routine navigation. Explicitly review recognized
// consequential controls even when the operator has opted out of routine prompts.
const consequential =
  /\b(?:send|submit|publish|post now|share|upload|buy|order|pay|transfer|purchase|delete|erase|remove|uninstall|format|reset|shutdown|shut down|restart|sign out|disable|disconnect|end task|overwrite|replace all|grant access|install|empty bin|authorize|allow access|publish now|empty trash|delete permanently|confirm payment)\b|भेजें|हटाएं|मिटाएँ|भुगतान/iu
// Never carry an approval to another field, even inside the same window.
export function sameReviewedField(before: UiElement | null, after: UiElement | null): boolean {
  if (!before || !after) return before === after
  return before.hwnd === after.hwnd && before.pid === after.pid && before.exe === after.exe &&
    before.id === after.id && before.role === after.role && before.className === after.className &&
    before.automationId === after.automationId && before.name === after.name &&
    before.value === after.value && after.enabled && !after.offscreen && !after.isPassword
}

export function reviewDesktopInput(
  action: ActionRequest,
  window: WindowInfo | null,
  field: UiElement | null
) {
  const combo = String(action.arguments.combo ?? '')
    .toLowerCase()
    .replace(/\s+/gu, '')
  if (
    action.name === 'key' &&
    (/(^|\+)(?:del|delete|f4)$/u.test(combo) ||
      (/^(ctrl\+)?(enter|return)$/u.test(combo) &&
        (combo.startsWith('ctrl+') ||
          /whatsapp|outlook|telegram|teams|slack|discord|gmail|messages/i.test(
            (window?.exe ?? '') + ' ' + (window?.title ?? '')
          ))))
  )
    return true
  if (field && (action.name === 'element_click' ||
      (action.name === 'key' && /^(?:enter|return|space)$/u.test(combo)))) {
    const caption = (field.name + ' ' + field.automationId).normalize('NFKC').replace(/\p{Cf}/gu, '')
    if (consequential.test(caption)) return true
  }
  const exe = normalizeExe(window?.exe ?? '')
  if (['left_click', 'right_click', 'middle_click', 'drag', 'element_click', 'key'].includes(action.name)) {
    if (
      ['systemsettings.exe', 'applicationframehost.exe'].includes(exe) &&
      !(action.name === 'key' && ['tab', 'shift+tab', 'escape'].includes(combo))
    )
      return true
    if (consequential.test(action.reasoning)) return true
  }
  return false
}
