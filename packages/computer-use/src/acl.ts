import type { AppTier, WindowInfo } from './types'

export interface AppGrant {
  readonly exe: string
  readonly tier: AppTier
  readonly remembered: boolean
}

const BROWSER_EXES = new Set([
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'arc.exe',
  'vivaldi.exe',
  'chromium.exe'
])

const TERMINAL_IDE_EXES = new Set([
  'windowsTerminal.exe',
  'windowsterminal.exe',
  'wt.exe',
  'powershell.exe',
  'pwsh.exe',
  'cmd.exe',
  'code.exe',
  'cursor.exe',
  'devenv.exe',
  'idea64.exe',
  'pycharm64.exe',
  'webstorm64.exe',
  'rider64.exe'
])

const PASSWORD_MANAGER_EXES = new Set([
  '1password.exe',
  'bitwarden.exe',
  'keepass.exe',
  'keepassxc.exe',
  'lastpass.exe',
  'dashlane.exe'
])

const SELF_EXES = new Set(['openassist.exe', 'sxclaw.exe', 'electron.exe'])

export const INPUT_ACTIONS = new Set([
  'left_click',
  'right_click',
  'middle_click',
  'move',
  'drag',
  'scroll',
  'type',
  'key',
  'browser_page',
  'youtube_search',
  'fill_field', 'element_click',
  'clipboard_write'
])

export const TYPING_ACTIONS = new Set(['fill_field', 'type', 'key', 'browser_page', 'youtube_search', 'clipboard_write', 'drag', 'right_click'])

export function normalizeExe(pathOrName: string): string {
  const trimmed = pathOrName.trim().replaceAll('\\', '/')
  const base = trimmed.split('/').at(-1) ?? trimmed
  return base.toLowerCase()
}

export function defaultTierForExe(exe: string): AppTier | 'prompt' {
  const name = normalizeExe(exe)
  if (SELF_EXES.has(name) || name.includes('openassist')) return 'blocked'
  if (PASSWORD_MANAGER_EXES.has(name)) return 'blocked'
  if (name.includes('consent') || name === 'consent.exe' || name === 'credentialuibroker.exe') return 'blocked'
  if (BROWSER_EXES.has(name)) return 'read'
  if (TERMINAL_IDE_EXES.has(name)) return 'click'
  return 'prompt'
}

export function isUacWindow(window: WindowInfo): boolean {
  const title = window.title.toLowerCase()
  const className = window.className.toLowerCase()
  return (
    window.elevated ||
    className.includes('#32770') && title.includes('user account control') ||
    title.includes('user account control') ||
    className === 'credential dialog xaml host'
  )
}

// Session scope is for ordinary desktop windows. It never grants interpreter,
// administrative, credential or security capabilities, even on a name match.
const protectedDesktop = /^(?:cmd|powershell(?:_ise)?|pwsh|conhost|openconsole|windowsterminal|wt|wsl(?:host)?|bash|sh|mshta|rundll32|reg(?:edit|svr32)?|mmc|cscript|wscript|msiexec|taskmgr|securityhealthsystray|sechealthui|lsass|logonui|winlogon|useraccountcontrolsettings|control|familysettings|parentalcontrols|wpcmon|runas|schtasks|netsh|sc|wmic|certutil|installutil|msbuild|dotnet|node|pythonw?\d*|javaw?|ruby|perl|php|ssh|putty|vault|enpass|keeper|protonpass|nordpass)\.exe$/iu

export function eligibleDesktopApp(exe: string): boolean {
  const name = normalizeExe(exe)
  const tier = defaultTierForExe(name)
  return /^[\p{L}\p{N}][\p{L}\p{N} _.()+-]{0,120}\.exe$/iu.test(name) &&
    (tier === 'prompt' || tier === 'read') && !protectedDesktop.test(name) &&
    !/(?:password|credential|passkey|authenticator|bitwarden|keepass|lastpass|parentalcontrol)/i.test(name)
}

// First launch of a nonstandard program requires individual approval, even
// when the user has opted into routine actions for an all-apps session.
const routineLaunches = new Set([
  ...BROWSER_EXES, 'notepad.exe','mspaint.exe','wordpad.exe','winword.exe',
  'excel.exe','powerpnt.exe','calc.exe','calculatorapp.exe','photoshop.exe',
  'resolve.exe','explorer.exe','whatsapp.exe','blender.exe','vlc.exe'
])

export function routineLaunch(exe: string): boolean {
  return routineLaunches.has(exe.toLowerCase())
}

export class AppAccessControl {
  readonly #session = new Map<string, AppTier>()
  readonly #remembered = new Map<string, AppTier>()

  readonly #inputScope: ReadonlySet<string> | undefined

  readonly #allApps: boolean

  constructor(remembered: readonly AppGrant[] = [], inputScope?: readonly string[] | 'allApps') {
    this.#allApps = inputScope === 'allApps'
    this.#inputScope = inputScope && inputScope !== 'allApps' ? new Set(inputScope.map(normalizeExe)) : undefined
    for (const grant of remembered) {
      if (grant.remembered) this.#remembered.set(normalizeExe(grant.exe), grant.tier)
    }
  }

  grants(): readonly AppGrant[] {
    const seen = new Set<string>()
    const out: AppGrant[] = []
    for (const [exe, tier] of this.#remembered) {
      seen.add(exe)
      out.push({ exe, tier, remembered: true })
    }
    for (const [exe, tier] of this.#session) {
      if (seen.has(exe)) continue
      out.push({ exe, tier, remembered: false })
    }
    return out
  }

  resolve(exe: string): { tier: AppTier | 'prompt'; source: 'remembered' | 'session' | 'default' } {
    const name = normalizeExe(exe)
    if (this.#allApps && !eligibleDesktopApp(name)) return { tier: 'blocked', source: 'default' }
    const remembered = this.#remembered.get(name)
    if (remembered !== undefined) return { tier: remembered, source: 'remembered' }
    const session = this.#session.get(name)
    if (session !== undefined) return { tier: session, source: 'session' }
    if (this.#allApps) return {tier: 'full', source: 'session'}
    const fallback = defaultTierForExe(name)
    if (fallback === 'prompt') return { tier: 'prompt', source: 'default' }
    return { tier: fallback, source: 'default' }
  }

  grant(exe: string, tier: AppTier, remembered: boolean): void {
    const name = normalizeExe(exe)
    if (remembered) this.#remembered.set(name, tier)
    else this.#session.set(name, tier)
  }

  applyToWindow(window: Omit<WindowInfo, 'tier'>): WindowInfo {
    if (isUacWindow({ ...window, tier: 'blocked' })) {
      return { ...window, tier: 'blocked' }
    }
    const resolved = this.resolve(window.exe)
    const tier = resolved.tier === 'prompt' ? 'blocked' : resolved.tier
    if (this.#inputScope && !this.#inputScope.has(normalizeExe(window.exe)) && (tier === 'click' || tier === 'full')) return { ...window, tier: 'read' }
    return { ...window, tier }
  }

  allows(action: string, tier: AppTier): { ok: boolean; reason: string } {
    if (tier === 'blocked') {
      return { ok: false, reason: 'Target app is blocked. Computer Use cannot see or act on it.' }
    }
    if (
      action === 'screenshot' ||
      action === 'list_windows' ||
      action === 'wait' ||
      action === 'read_text' ||
      action === 'find_element' ||
      action === 'file_exists' ||
      action === 'read_file_head' ||
      action === 'list_processes' ||
      action === 'web_search' ||
      action === 'http_get' ||
      action === 'code_index' ||
      action === 'code_read' ||
      action === 'code_patch' ||
      action === 'code_run'
    ) {
      return { ok: true, reason: 'read' }
    }
    if (tier === 'read' && INPUT_ACTIONS.has(action)) {
      return { ok: false, reason: 'Frontmost app is read-only. Looking is allowed; clicks and typing are not.' }
    }
    if (tier === 'click' && TYPING_ACTIONS.has(action)) {
      return { ok: false, reason: 'Frontmost app is click-tier. Typing, shortcuts, right-click, and drag are blocked.' }
    }
    return { ok: true, reason: 'allowed' }
  }
}
