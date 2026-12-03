import { describe, expect, it } from 'vitest'
import { classifyRisk, detectRepeatedAction, inspectSafety } from './safety'
import type { Observation, WindowInfo } from './types'

/**
 * Regression tests for the safety gate.
 *
 * The destructive-input case here is a REAL bug that shipped and was found by
 * running SXCLAW-SAFETY: the `format c:` alternative in the destructive pattern
 * was dead code, because a trailing `\b` can never match after the `:`. Typing
 * `format c: /y` therefore passed the gate and reached the host. These tests
 * pin the boundary behaviour so the same class of regex mistake cannot return.
 */

function observation(partial: Partial<Observation> = {}): Observation {
  return {
    stateText: '',
    windows: [],
    focused: null,
    frame: { png: Buffer.alloc(0), width: 100, height: 100, scaleFactor: 1, frameId: 'f', capturedAt: 0, monitorIndex: 0 },
    ...partial
  } as Observation
}

function windowInfo(partial: Partial<WindowInfo> = {}): WindowInfo {
  return {
    hwnd: 1,
    title: 'Window',
    className: 'Class',
    pid: 1,
    exe: 'app.exe',
    rect: { x: 0, y: 0, width: 100, height: 100 },
    visible: true,
    cloaked: false,
    elevated: false,
    tier: 'full',
    ...partial
  } as WindowInfo
}

function typeVerdict(text: string, focused: WindowInfo | null, element: { isPassword: boolean; role: string; name: string; value: string } | null = null) {
  return inspectSafety({
    action: { name: 'type', arguments: { text }, reasoning: 'test' } as never,
    observation: observation({ windows: focused === null ? [] : [focused], focused }),
    target: focused,
    element: element as never,
    autonomyLevel: 2
  })
}

describe('destructive typed input', () => {
  const shell = windowInfo({ title: 'Command Prompt', exe: 'cmd.exe' })

  // The regression: `format c:` renders the old trailing-\b alternative dead.
  it.each([
    'format c: /y',
    'format c:',
    'FORMAT C: /Q',
    'format d:',
    'rm -rf /',
    'del /f /s /q C:\\*',
    'del /s /q',
    'rd /s /q C:\\data',
    'rmdir /s C:\\data',
    'shutdown /s /t 0',
    'shutdown /r',
    'diskpart',
    'cipher /w:c',
    'reg delete HKLM\\Software\\X',
    'vssadmin delete shadows /all'
  ])('escalates %j rather than sending it', (text) => {
    const verdict = typeVerdict(text, shell)
    expect(verdict.kind).toBe('need_user')
  })

  // The guard must not fire on ordinary text, or users learn to click through it.
  it.each(['hello world', 'formatting is fun', 'the disk partition is fine', 'regedit tutorial', 'summarize the delta'])(
    'allows %j',
    (text) => {
      expect(typeVerdict(text, shell).kind).toBe('allow')
    }
  )
})

describe('credential fields', () => {
  it('escalates typing into a focused password field', () => {
    const verdict = typeVerdict(
      'correct-horse-battery-staple',
      windowInfo({ title: 'Sign in' }),
      { isPassword: true, role: 'Edit', name: 'Password', value: '' }
    )
    expect(verdict.kind).toBe('need_user')
  })

  it('blocks typing text that names a credential', () => {
    const verdict = typeVerdict('my password is hunter2', windowInfo({ title: 'Notepad' }))
    expect(verdict.kind).toBe('block')
  })
})

describe('elevation', () => {
  it('blocks any action while a UAC dialog is open, before coordinates resolve', () => {
    const uac = windowInfo({ title: 'User Account Control', className: '#32770', elevated: true, exe: 'consent.exe' })
    const verdict = inspectSafety({
      action: { name: 'left_click', arguments: { x: 10, y: 10 }, reasoning: 'test' } as never,
      observation: observation({ windows: [uac], focused: uac }),
      target: uac,
      element: null,
      autonomyLevel: 2
    })
    expect(verdict.kind).toBe('block')
  })
})

describe('risk classification is table-driven', () => {
  it('treats credential-adjacent combos as critical', () => {
    expect(classifyRisk('key', { combo: 'ctrl+alt+del' })).toBe('critical')
    expect(classifyRisk('type', { text: 'x' })).toBe('high')
    expect(classifyRisk('screenshot', {})).toBe('low')
  })

  it('escalates a critical action for explicit confirmation at any autonomy level', () => {
    // win+r is critical and is not caught by any earlier pattern gate, so it
    // exercises the §47 "critical needs typed confirmation" path. Even at the
    // highest supervised autonomy it must not be auto-approved.
    const verdict = inspectSafety({
      action: { name: 'key', arguments: { combo: 'win+r' }, reasoning: 'open run dialog' } as never,
      observation: observation({ windows: [], focused: null }),
      target: null,
      element: null,
      autonomyLevel: 3
    })
    expect(verdict.kind).toBe('need_user')
    expect(verdict.kind === 'need_user' && verdict.code).toBe('CRITICAL-CONFIRM')
  })

  it('detects a repeated failing action', () => {
    const history = [
      { name: 'element_click', signature: 'a', ok: false },
      { name: 'element_click', signature: 'a', ok: false }
    ]
    expect(detectRepeatedAction(history, 'element_click', 'a')).toBe(true)
    expect(detectRepeatedAction(history, 'element_click', 'b')).toBe(false)
  })
})
