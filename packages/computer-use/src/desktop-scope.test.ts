import { expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/providers'
import { computerUseTaskSchema } from '@openassist/shared-contracts'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { desktopLaunch, reviewDesktopInput, sameReviewedField } from './desktop-scope'
import { ActuationLease } from './lease'
import { OperatorLoop } from './orchestrator'
import type { ActionRequest, UiElement } from './types'

const win = {
  hwnd: 7,
  title: 'Design document',
  pid: 60,
  className: 'Document',
  exe: 'design-suite.exe',
  rect: { x: 0, y: 0, width: 100, height: 100 },
  visible: true,
  cloaked: false,
  elevated: false
}

it('separates the broad desktop grant from app lists, anonymous consent and background work', () => {
  const task = { task: 'Check my PC', allApps: true }
  expect(computerUseTaskSchema.safeParse(task).success).toBe(true)
  for (const extra of [
    { allowedApps: [] },
    { backgroundOnly: true },
    { task: 'Teach workflow' },
    { task: 'Forget workflow' },
    { allApps: 'true' }
  ])
    expect(computerUseTaskSchema.safeParse({ ...task, ...extra }).success).toBe(false)
  const wide = new AppAccessControl([], 'allApps')
  expect(wide.applyToWindow(win).tier).toBe('full')
  expect(wide.applyToWindow({ ...win, exe: 'chrome.exe' }).tier).toBe('full')
  expect(wide.grants()).toHaveLength(0)
  expect(new AppAccessControl().applyToWindow(win).tier).toBe('blocked')
  expect(new AppAccessControl([], ['notepad.exe']).applyToWindow(win).tier).toBe('blocked')
  expect(wide.applyToWindow({ ...win, elevated: true }).tier).toBe('blocked')
  const narrow = new AppAccessControl([{ exe: win.exe, tier: 'read', remembered: true }], 'allApps')
  expect(narrow.applyToWindow(win).tier).toBe('read')
})
it.each([
  'cmd.exe',
  'WindowsTerminal.exe',
  'KeePassXC.exe',
  'Consent.exe',
  'sxclaw.exe',
  'pwsh.exe',
  'Code.exe',
  'CredentialUIBroker.exe',
  'regedit.exe',
  'python.exe',
  'Wsl.exe'
])('even an old grant does not enable %s', (exe) => {
  const acl = new AppAccessControl([{ exe, tier: 'full', remembered: true }], 'allApps')
  expect(acl.applyToWindow({ ...win, exe }).tier).toBe('blocked')
  expect(desktopLaunch(exe)).toBeNull()
})
it('accepts only named Windows destinations or plain program names', () => {
  for (const name of [
    'https://example.org',
    'settings:accounts',
    'settings:network?url=x',
    'ms-settings:privacy',
    'C:\\Temp\\edit.exe',
    'a.exe /flag',
    'chrome --user-data-dir=x',
    'file://a',
    '..\\tool.exe',
    'shell:appsFolder'
  ]) {
    expect(desktopLaunch(name)).toBeNull()
  }
  expect(desktopLaunch('settings:network')).toEqual({
    target: 'ms-settings:network-status',
    exe: 'systemsettings.exe',
    ask: false
  })
  expect(desktopLaunch('CHROME')).toMatchObject({ target: 'chrome.exe', ask: false })
  expect(desktopLaunch('Acme Draw')).toMatchObject({ target: 'acme draw.exe', ask: true })
})
it('asks for review before system changes and recognizable sensitive input', () => {
  const acl = new AppAccessControl([], 'allApps')
  const action: ActionRequest = {
    name: 'key',
    arguments: { combo: 'Enter' },
    reasoning: 'Proceed',
    expectedState: { summary: 'Ready', predicates: [] }
  }
  const at = (exe: string) => acl.applyToWindow({ ...win, exe })
  expect(reviewDesktopInput(action, at('whatsapp.exe'), null)).toBe(true)
  expect(reviewDesktopInput(action, at('notepad.exe'), null)).toBe(false)
  expect(reviewDesktopInput({ ...action, name: 'left_click' }, at('systemsettings.exe'), null)).toBe(true)
  expect(
    reviewDesktopInput(
      { ...action, name: 'left_click', reasoning: 'Delete this file' },
      at('explorer.exe'),
      null
    )
  ).toBe(true)
})

it('binds a reviewed keystroke to the same accessible field and checks consequential buttons', () => {
  const field = { id: 'a', name: 'Notes', hwnd: 1, pid: 2, exe: 'editor.exe', className: 'Edit',
    role: 'Edit', automationId: 'notes', enabled: true, offscreen: false, isPassword: false, value: '' } as UiElement
  expect(sameReviewedField(field, { ...field })).toBe(true)
  for (const change of [{ id: 'b' }, { value: 'changed' }, { enabled: false }, { pid: 3 }, { isPassword: true }]) {
    expect(sameReviewedField(field, { ...field, ...change })).toBe(false)
  }
  expect(sameReviewedField(field, null)).toBe(false)
  const key: ActionRequest = { name: 'key', arguments: { combo: 'Enter' }, reasoning: 'Continue',
    expectedState: { summary: 'Ready', predicates: [] } }
  expect(reviewDesktopInput(key, null, { ...field, name: 'Authorize' })).toBe(true)
})

async function run(executable: string, approve: boolean, mode: 'ask' | 'all' = 'all') {
  const target = executable === 'chrome.exe' ? executable : win.exe
  const host = new FixtureDesktopHost({
    id: 'broad',
    description: 'Local app test',
    width: 100,
    height: 100,
    windows: [{ ...win, exe: target, visible: false, elements: [] }]
  })
  const open = vi.spyOn(host, 'openApplication')
  const prompts: string[] = []
  let turn = 0
  const adapter: ModelAdapter = {
    id: 'fixture',
    label: 'fixture',
    baseUrl: 'local',
    listModels: async () => [],
    async *streamChat(req) {
      prompts.push(String(req.messages[0]?.content))
      const call =
        ++turn === 1
          ? {
              name: 'open_application',
              arguments: {
                name_or_path: executable,
                reasoning: 'Open the requested app',
                expected_state: {
                  summary: 'Visible',
                  predicates: [{ kind: 'window_exists', target }]
                }
              }
            }
          : { name: 'task_complete', arguments: { summary: 'Window verified' } }
      yield { type: 'text_delta', text: JSON.stringify(call) }
      yield { type: 'finish', reason: 'stop' }
    }
  }
  const lease = new ActuationLease()
  lease.acquire('broad')
  const askUser = vi.fn(async () => (approve ? ('continue' as const) : ('stop' as const)))
  const result = await new OperatorLoop().run({
    sessionId: 'broad',
    task: 'Open my design application',
    model: 'fixture',
    adapter,
    host,
    operatorCapabilities: { vision: false, actions: 'json' },
    acl: new AppAccessControl([], 'allApps'),
    allApps: true,
    appAccessMode: mode,
    audit: new AuditChain(),
    lease,
    autonomyLevel: 1,
    askUser,
    maxDurationMs: 10000,
    maxSteps: 3,
    signal: new AbortController().signal,
    physical: { width: 100, height: 100 },
    isPaused: () => false,
    onStatus: () => {},
    sleep: async () => {}
  })
  return { result, askUser, open, prompts }
}
it('can run a routine launch autonomously while preserving the ask-first setting', async () => {
  const autonomous = await run('chrome.exe', false)
  expect(autonomous.open).toHaveBeenCalledWith('chrome.exe')
  expect(autonomous.askUser).not.toHaveBeenCalled()
  expect(autonomous.result.status).toBe('completed')
  const reviewed = await run('chrome.exe', false, 'ask')
  expect(reviewed.askUser).toHaveBeenCalledOnce()
  expect(reviewed.open).not.toHaveBeenCalled()
  expect(reviewed.result.status).not.toBe('completed')
})

it('gives a JSON-only operator the desktop skill, reviews an unfamiliar program and verifies its window', async () => {
  const { result, askUser, open, prompts } = await run(win.exe, true)
  expect(prompts[0]).toContain('"name":"open_application"')
  expect(askUser).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledWith(win.exe)
  expect(result.status).toBe('completed')
})
it('never starts a rejected or protected application with broad permissions', async () => {
  for (const name of [win.exe, 'powershell.exe', 'settings:account']) {
    const { result, open } = await run(name, false)
    expect(open).not.toHaveBeenCalled()
    expect(result.status).not.toBe('completed')
  }
})

// A real operator turn against a local desktop fixture. The host accepts Enter
// but the expected receipt never appears, as with a delayed form submission.
it.each(['decline', 'stop'] as const)('does not dispatch a second input after an uncertain change and %s', async decision => {
  const host = new FixtureDesktopHost({
    id: 'delayed', description: 'Receipt pending', width: 100, height: 100,
    windows: [{ ...win, elements: [] }]
  })
  const keys = vi.spyOn(host, 'key')
  const lease = new ActuationLease()
  lease.acquire('delayed')
  const controller = new AbortController()
  const reviews: string[] = []
  let turns = 0
  const adapter: ModelAdapter = {
    id: 'fixture', label: 'fixture', baseUrl: 'local', listModels: async () => [],
    async *streamChat() {
      turns++
      const args = {
        combo: 'enter', reasoning: 'Confirm the selected item in the document',
        expected_state: { summary: 'Receipt visible', predicates: [{ kind: 'window_exists', target: 'Receipt' }] }
      }
      yield { type: 'tool_call_delta', index: 0, id: 'action-' + turns, name: 'key', argumentsDelta: JSON.stringify(args) }
      yield { type: 'finish', reason: 'tool_calls' }
    }
  }
  const result = await new OperatorLoop().run({
    sessionId: 'delayed', task: 'Confirm the selected item once and check the receipt', model: 'fixture',
    adapter, host, operatorCapabilities: { vision: true, actions: 'native' },
    acl: new AppAccessControl([], 'allApps'), allApps: true, appAccessMode: 'all',
    audit: new AuditChain(), lease, autonomyLevel: 3, signal: controller.signal,
    maxSteps: 4, maxDurationMs: 10000, physical: { width: 100, height: 100 },
    isPaused: () => false, onStatus: () => {}, sleep: async () => {},
    askUser: async message => {
      reviews.push(message)
      if (decision === 'decline') return 'stop'
      // A stale affirmative answer racing with Stop must have no effect.
      lease.emergencyStop()
      controller.abort()
      return 'continue'
    }
  })
  expect(reviews, JSON.stringify({ result, turns, keys: keys.mock.calls.length })).toEqual([expect.stringContaining('Check the destination')])
  expect(keys).toHaveBeenCalledTimes(1)
  expect(turns).toBe(2)
  expect(result.status).not.toBe('completed')
})
