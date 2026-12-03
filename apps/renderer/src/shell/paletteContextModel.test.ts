// §12.3 palette live-context derivation tests. Pure/node: asserts derivePaletteContext picks the single
// context searchPalette boosts by, by urgency (custody > live run > screen), and returns null where the shell
// has no honest signal — so an unremarkable screen leaves ranking untouched. No DOM, no clock.
import { describe, expect, it } from 'vitest'
import { derivePaletteContext, type PaletteContextInput } from './paletteContextModel'
import type { ScreenId } from './routerModel'

const input = (over: Partial<PaletteContextInput> = {}): PaletteContextInput => ({
  screen: over.screen ?? 'command',
  runningCount: over.runningCount ?? 0,
  custodyEngaged: over.custodyEngaged ?? false,
})

describe('derivePaletteContext — run states win by urgency', () => {
  it('a live custody session → run-custody, even over a running task on a list screen', () => {
    expect(derivePaletteContext(input({ custodyEngaged: true, runningCount: 3, screen: 'tasks' }))).toBe('run-custody')
  })
  it('a running task (no custody) → run-live, even on the Command screen', () => {
    expect(derivePaletteContext(input({ runningCount: 1, screen: 'command' }))).toBe('run-live')
  })
})

describe('derivePaletteContext — screen decides only when nothing is running', () => {
  it('the Command screen → composer-focused (its primary surface is the Composer)', () => {
    expect(derivePaletteContext(input({ screen: 'command' }))).toBe('composer-focused')
  })
  it('each collection screen → list-focused', () => {
    const lists: ScreenId[] = ['tasks', 'files', 'context', 'automations', 'skills', 'agents', 'models', 'workspaces']
    for (const screen of lists) expect(derivePaletteContext(input({ screen }))).toBe('list-focused')
  })
})

describe('derivePaletteContext — null (no honest boost)', () => {
  it('screens that are neither the composer nor a list, with no run/custody, → null', () => {
    const none: ScreenId[] = ['computer', 'settings', 'run', 'task', 'model', 'skill', 'agent', 'automation']
    for (const screen of none) expect(derivePaletteContext(input({ screen }))).toBeNull()
  })
  it('a detail screen stays null even though a plural sibling is a list', () => {
    expect(derivePaletteContext(input({ screen: 'model' }))).toBeNull()
    expect(derivePaletteContext(input({ screen: 'agent' }))).toBeNull()
  })
})
