import { describe, expect, it, vi } from 'vitest'
import type { en } from '../locales/en'
import {
  buildCodeCommands,
  filterCommands,
  fuzzyMatch,
  type CodeCommand,
  type CommandContext
} from './command-registry'

/**
 * The registry is pure, so it is tested directly — no DOM, no stores. Locale
 * lookups are stubbed with a Proxy that echoes the key, which is enough to
 * verify gating and wiring without dragging in all 600+ real strings.
 */
const text = new Proxy({}, { get: (_target, key) => String(key) }) as Record<keyof typeof en, string>

const noop = (): void => undefined
const baseContext = (over: Partial<CommandContext>): CommandContext => ({
  hasWorkspace: true,
  hasActiveTab: true,
  showExplorer: noop, showSearch: noop, showSourceControl: noop, showDebug: noop,
  toggleSidebar: noop, toggleBottom: noop, toggleAIDock: noop,
  showTerminal: noop, showProblems: noop, showTasks: noop,
  openFolder: noop, closeFolder: noop, saveActiveFile: noop,
  closeActiveTab: noop, openSettings: noop, reviewChanges: noop,
  startOrContinueDebug: noop, stopDebug: noop,
  stepOver: noop, stepInto: noop, stepOut: noop,
  toggleBreakpoint: noop, clearBreakpoints: noop,
  ...over
})

const cmd = (id: string, category: string, title: string): CodeCommand => ({ id, category, title, run: noop })

describe('fuzzyMatch', () => {
  it('matches a subsequence case-insensitively and reports positions', () => {
    const result = fuzzyMatch('sf', 'Save File')
    expect(result).not.toBeNull()
    expect(result?.positions).toEqual([0, 5]) // 'S' at 0, 'F' at 5
  })

  it('returns null when the query is not a subsequence', () => {
    expect(fuzzyMatch('xyz', 'Save File')).toBeNull()
  })

  it('treats an empty query as a neutral match', () => {
    expect(fuzzyMatch('', 'anything')).toEqual({ score: 0, positions: [] })
  })

  it('ranks a word-boundary/consecutive hit above a scattered one', () => {
    const boundary = fuzzyMatch('sea', 'Show Search')   // "Sea"rch — consecutive
    const scattered = fuzzyMatch('sea', 'Some Extra Area') // s..e..a spread out
    expect(boundary).not.toBeNull()
    expect(scattered).not.toBeNull()
    expect((boundary?.score ?? 0)).toBeGreaterThan(scattered?.score ?? 0)
  })
})

describe('filterCommands', () => {
  const commands = [
    cmd('a', 'View', 'Show Explorer'),
    cmd('b', 'View', 'Show Search'),
    cmd('c', 'File', 'Save File')
  ]

  it('returns every command in order for an empty query', () => {
    expect(filterCommands(commands, '   ').map((match) => match.command.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps only matches and ranks the best first', () => {
    const ids = filterCommands(commands, 'save').map((match) => match.command.id)
    expect(ids).toEqual(['c'])
  })

  it('matches across the "category title" haystack', () => {
    // "view sea" should find the Search command via category + title.
    const ids = filterCommands(commands, 'view sea').map((match) => match.command.id)
    expect(ids[0]).toBe('b')
  })
})

describe('buildCodeCommands', () => {
  it('offers only folder-independent commands when no workspace is open', () => {
    const commands = buildCodeCommands(text, baseContext({ hasWorkspace: false, hasActiveTab: false }))
    expect(commands.map((command) => command.id)).toEqual(['file.openFolder', 'prefs.openSettings'])
  })

  it('omits tab-scoped commands when no tab is active', () => {
    const ids = buildCodeCommands(text, baseContext({ hasActiveTab: false })).map((command) => command.id)
    expect(ids).toContain('view.explorer')
    expect(ids).not.toContain('file.save')
    expect(ids).not.toContain('file.closeTab')
  })

  it('includes save + close-tab when a tab is active, wired to the context', () => {
    const saveActiveFile = vi.fn()
    const commands = buildCodeCommands(text, baseContext({ saveActiveFile }))
    const save = commands.find((command) => command.id === 'file.save')
    expect(save).toBeDefined()
    save?.run()
    expect(saveActiveFile).toHaveBeenCalledTimes(1)
  })
})
