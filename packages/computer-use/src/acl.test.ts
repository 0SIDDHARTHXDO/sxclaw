import { describe, it, expect } from 'vitest'
import {
  normalizeExe,
  defaultTierForExe,
  isUacWindow,
  AppAccessControl,
  INPUT_ACTIONS,
  TYPING_ACTIONS,
  type AppGrant,
} from './acl'
import type { WindowInfo } from './types'

function win(overrides: Partial<WindowInfo> = {}): WindowInfo {
  return {
    hwnd: 1,
    title: 'Untitled',
    className: 'Chrome_WidgetWin_1',
    pid: 1000,
    exe: 'notepad.exe',
    rect: { x: 0, y: 0, width: 800, height: 600 },
    visible: true,
    cloaked: false,
    elevated: false,
    tier: 'blocked',
    ...overrides,
  }
}

describe('normalizeExe', () => {
  it('reduces a Windows path to a lowercased basename', () => {
    expect(normalizeExe('C:\\Program Files\\Google\\Chrome\\chrome.exe')).toBe('chrome.exe')
  })

  it('reduces a forward-slash path to a lowercased basename', () => {
    expect(normalizeExe('/usr/local/bin/Firefox')).toBe('firefox')
  })

  it('lowercases a bare executable name', () => {
    expect(normalizeExe('CODE.EXE')).toBe('code.exe')
  })

  it('trims surrounding whitespace before taking the basename', () => {
    expect(normalizeExe('  Cursor.exe  ')).toBe('cursor.exe')
  })

  it('takes the final segment across mixed separators', () => {
    expect(normalizeExe('D:\\tools/nested\\wt.exe')).toBe('wt.exe')
  })
})

describe('action sets (the taxonomy the ACL gates on)', () => {
  it('treats clicks, moves, and typing alike as INPUT_ACTIONS', () => {
    for (const a of ['left_click', 'right_click', 'move', 'drag', 'scroll', 'type', 'key', 'element_click', 'clipboard_write']) {
      expect(INPUT_ACTIONS.has(a)).toBe(true)
    }
  })

  it('scopes TYPING_ACTIONS to typing/shortcut/right-click/drag but not plain clicks or moves', () => {
    for (const a of ['type', 'key', 'clipboard_write', 'drag', 'right_click']) expect(TYPING_ACTIONS.has(a)).toBe(true)
    for (const a of ['left_click', 'move', 'scroll', 'element_click', 'middle_click']) expect(TYPING_ACTIONS.has(a)).toBe(false)
  })
})

describe('defaultTierForExe', () => {
  it('blocks the assistant itself (self exes and any name containing "openassist")', () => {
    expect(defaultTierForExe('openassist.exe')).toBe('blocked')
    expect(defaultTierForExe('electron.exe')).toBe('blocked')
    expect(defaultTierForExe('C:\\apps\\OpenAssist-helper.exe')).toBe('blocked')
  })

  it('blocks password managers', () => {
    expect(defaultTierForExe('1password.exe')).toBe('blocked')
    expect(defaultTierForExe('KeePassXC.exe')).toBe('blocked')
  })

  it('blocks UAC/credential brokers (consent and credentialuibroker)', () => {
    expect(defaultTierForExe('consent.exe')).toBe('blocked')
    expect(defaultTierForExe('credentialuibroker.exe')).toBe('blocked')
    expect(defaultTierForExe('uac-consent-host.exe')).toBe('blocked')
  })

  it('gives browsers read tier', () => {
    expect(defaultTierForExe('chrome.exe')).toBe('read')
    expect(defaultTierForExe('msedge.exe')).toBe('read')
    expect(defaultTierForExe('C:\\Program Files\\Mozilla Firefox\\firefox.exe')).toBe('read')
  })

  it('gives terminals and IDEs click tier', () => {
    expect(defaultTierForExe('code.exe')).toBe('click')
    expect(defaultTierForExe('powershell.exe')).toBe('click')
    expect(defaultTierForExe('idea64.exe')).toBe('click')
  })

  it('prompts for anything unrecognised', () => {
    expect(defaultTierForExe('notepad.exe')).toBe('prompt')
    expect(defaultTierForExe('excel.exe')).toBe('prompt')
  })
})

describe('isUacWindow', () => {
  it('flags any elevated window regardless of title', () => {
    expect(isUacWindow(win({ elevated: true, title: 'Whatever', className: 'Normal' }))).toBe(true)
  })

  it('flags a window whose title mentions User Account Control (any case)', () => {
    expect(isUacWindow(win({ title: 'User Account Control', className: '#32770' }))).toBe(true)
    expect(isUacWindow(win({ title: 'USER ACCOUNT CONTROL' }))).toBe(true)
  })

  it('flags the credential dialog XAML host by class name (case-insensitive)', () => {
    expect(isUacWindow(win({ className: 'Credential Dialog Xaml Host' }))).toBe(true)
  })

  it('does not flag a plain dialog (#32770) with a non-UAC title', () => {
    expect(isUacWindow(win({ className: '#32770', title: 'Open File', elevated: false }))).toBe(false)
  })

  it('does not flag an ordinary non-elevated window', () => {
    expect(isUacWindow(win({ title: 'Document - Notepad', className: 'Notepad', elevated: false }))).toBe(false)
  })
})

describe('AppAccessControl — constructor & grants()', () => {
  it('stores only remembered grants and normalizes their exe', () => {
    const remembered: readonly AppGrant[] = [{ exe: 'C:\\X\\Chrome.exe', tier: 'full', remembered: true }]
    const acl = new AppAccessControl(remembered)
    expect(acl.grants()).toEqual([{ exe: 'chrome.exe', tier: 'full', remembered: true }])
  })

  it('ignores a non-remembered grant passed to the constructor', () => {
    const acl = new AppAccessControl([{ exe: 'code.exe', tier: 'click', remembered: false }])
    expect(acl.grants()).toEqual([])
  })

  it('surfaces session grants as remembered:false alongside remembered ones', () => {
    const acl = new AppAccessControl([{ exe: 'chrome.exe', tier: 'read', remembered: true }])
    acl.grant('notepad.exe', 'full', false)
    expect(acl.grants()).toEqual([
      { exe: 'chrome.exe', tier: 'read', remembered: true },
      { exe: 'notepad.exe', tier: 'full', remembered: false },
    ])
  })
})

describe('AppAccessControl — resolve()', () => {
  it('falls back to the default tier for an unknown exe', () => {
    const acl = new AppAccessControl()
    expect(acl.resolve('chrome.exe')).toEqual({ tier: 'read', source: 'default' })
    expect(acl.resolve('notepad.exe')).toEqual({ tier: 'prompt', source: 'default' })
  })

  it('prefers a session grant over the default', () => {
    const acl = new AppAccessControl()
    acl.grant('notepad.exe', 'click', false)
    expect(acl.resolve('notepad.exe')).toEqual({ tier: 'click', source: 'session' })
  })

  it('prefers a remembered grant over both session and default', () => {
    const acl = new AppAccessControl([{ exe: 'notepad.exe', tier: 'full', remembered: true }])
    acl.grant('notepad.exe', 'click', false)
    expect(acl.resolve('notepad.exe')).toEqual({ tier: 'full', source: 'remembered' })
  })

  it('normalizes the queried exe (full path resolves like its basename)', () => {
    const acl = new AppAccessControl([{ exe: 'code.exe', tier: 'full', remembered: true }])
    expect(acl.resolve('C:\\Users\\me\\AppData\\Code.exe')).toEqual({ tier: 'full', source: 'remembered' })
  })
})

describe('AppAccessControl — grant()', () => {
  it('routes remembered vs session grants to the right store', () => {
    const acl = new AppAccessControl()
    acl.grant('a.exe', 'read', true)
    acl.grant('b.exe', 'click', false)
    expect(acl.resolve('a.exe').source).toBe('remembered')
    expect(acl.resolve('b.exe').source).toBe('session')
  })

  it('does not duplicate an exe held in both stores (remembered wins)', () => {
    const acl = new AppAccessControl()
    acl.grant('dup.exe', 'full', false)
    acl.grant('dup.exe', 'read', true)
    expect(acl.grants()).toEqual([{ exe: 'dup.exe', tier: 'read', remembered: true }])
  })
})

describe('AppAccessControl — applyToWindow()', () => {
  it('forces a UAC window to blocked even when a full grant exists', () => {
    const acl = new AppAccessControl([{ exe: 'consent.exe', tier: 'full', remembered: true }])
    expect(acl.applyToWindow(win({ elevated: true, exe: 'consent.exe' })).tier).toBe('blocked')
  })

  it('collapses a prompt-tier (unknown) app to blocked', () => {
    const acl = new AppAccessControl()
    expect(acl.applyToWindow(win({ exe: 'notepad.exe', elevated: false, className: 'Notepad', title: 'x' })).tier).toBe('blocked')
  })

  it('stamps a browser window with read tier', () => {
    const acl = new AppAccessControl()
    expect(acl.applyToWindow(win({ exe: 'chrome.exe', elevated: false, title: 'Tab' })).tier).toBe('read')
  })

  it('honours a remembered full grant', () => {
    const acl = new AppAccessControl([{ exe: 'notepad.exe', tier: 'full', remembered: true }])
    expect(acl.applyToWindow(win({ exe: 'notepad.exe', elevated: false, className: 'Notepad', title: 'x' })).tier).toBe('full')
  })

  it('preserves every non-tier window field', () => {
    const acl = new AppAccessControl()
    const source = win({ exe: 'chrome.exe', hwnd: 42, pid: 9, title: 'Tab', elevated: false })
    expect(acl.applyToWindow(source)).toEqual({ ...source, tier: 'read' })
  })
})

describe('AppAccessControl — allows()', () => {
  const acl = new AppAccessControl()

  it('blocks every action on a blocked-tier app', () => {
    const r = acl.allows('left_click', 'blocked')
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('blocked')
  })

  it('always permits read-family actions on a non-blocked app', () => {
    expect(acl.allows('screenshot', 'read')).toEqual({ ok: true, reason: 'read' })
    expect(acl.allows('read_text', 'click')).toEqual({ ok: true, reason: 'read' })
    expect(acl.allows('code_run', 'read')).toEqual({ ok: true, reason: 'read' })
  })

  it('labels read-family actions "read" but generic actions "allowed"', () => {
    expect(acl.allows('code_read', 'click').reason).toBe('read')
    expect(acl.allows('left_click', 'click').reason).toBe('allowed')
  })

  it('blocks clicks and typing on a read-tier app', () => {
    expect(acl.allows('left_click', 'read').ok).toBe(false)
    expect(acl.allows('type', 'read').ok).toBe(false)
    expect(acl.allows('left_click', 'read').reason).toContain('read-only')
  })

  it('blocks typing/shortcuts/right-click/drag on a click-tier app', () => {
    expect(acl.allows('type', 'click').ok).toBe(false)
    expect(acl.allows('key', 'click').ok).toBe(false)
    expect(acl.allows('right_click', 'click').ok).toBe(false)
    expect(acl.allows('drag', 'click').reason).toContain('click-tier')
  })

  it('permits plain clicks, moves, and scrolls on a click-tier app', () => {
    expect(acl.allows('left_click', 'click')).toEqual({ ok: true, reason: 'allowed' })
    expect(acl.allows('move', 'click')).toEqual({ ok: true, reason: 'allowed' })
    expect(acl.allows('scroll', 'click')).toEqual({ ok: true, reason: 'allowed' })
  })

  it('permits typing and drag on a full-tier app', () => {
    expect(acl.allows('type', 'full')).toEqual({ ok: true, reason: 'allowed' })
    expect(acl.allows('drag', 'full')).toEqual({ ok: true, reason: 'allowed' })
  })
})