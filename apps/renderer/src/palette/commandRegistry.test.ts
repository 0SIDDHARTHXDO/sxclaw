// Pure-logic tests for the command + keyboard registry (PRD §12). Node vitest env, deterministic —
// no DOM, no timers. Covers scope parsing (§12.4), chord formatting per platform (§12.7), the
// shortcut map + command registry integrity, and the grouping/lookup helpers the palette + sheet use.
import { describe, it, expect } from 'vitest'
import {
  RESULT_GROUP_ORDER, GROUP_LABEL, GROUP_PAGE_SIZE, ASK_MIN_CHARS,
  SCOPE_PREFIXES, parseScope, scopeLabel, scopeAllows,
  formatChord, displayChord, SHORTCUT_MAP, SHORTCUT_CATEGORY_ORDER, SHORTCUT_CATEGORY_LABEL,
  shortcutById, shortcutsByCategory, filterShortcuts,
  SCREEN_SHORTCUT_CATEGORIES, shortcutsForScreen,
  COMMAND_REGISTRY, COMMAND_SECTION_ORDER, COMMAND_SECTION_LABEL,
  commandChord, commandById, commandsBySection, commandsBoostedBy,
  type ShortcutDef, type PaletteScreen,
} from './commandRegistry'

describe('result groups (§12.3)', () => {
  it('opens with the top hit and ends with Ask SXCLAW', () => {
    expect(RESULT_GROUP_ORDER[0]).toBe('top')
    expect(RESULT_GROUP_ORDER[RESULT_GROUP_ORDER.length - 1]).toBe('ask')
  })
  it('labels every group and pages at five with an ask threshold', () => {
    for (const g of RESULT_GROUP_ORDER) expect(GROUP_LABEL[g]).toBeTruthy()
    expect(GROUP_PAGE_SIZE).toBe(5)
    expect(ASK_MIN_CHARS).toBe(3)
  })
})

describe('parseScope (§12.4)', () => {
  it('splits a leading prefix and strips following whitespace', () => {
    for (const p of SCOPE_PREFIXES) {
      const parsed = parseScope(`${p.prefix}  hello`)
      expect(parsed.scope).toBe(p.scope)
      expect(parsed.prefix).toBe(p.prefix)
      expect(parsed.term).toBe('hello')
    }
  })
  it('passes an unprefixed query through untouched', () => {
    const parsed = parseScope('deploy the app')
    expect(parsed.scope).toBeNull()
    expect(parsed.prefix).toBeNull()
    expect(parsed.term).toBe('deploy the app')
  })
})
describe('scope semantics (§12.4)', () => {
  it('labels every scope', () => {
    expect(scopeLabel('go')).toBe('Go to')
    expect(scopeLabel('action')).toBe('Actions')
    expect(scopeLabel('shortcut')).toBe('Shortcuts')
  })
  it('constrains which result types a scope admits', () => {
    expect(scopeAllows('go', 'task')).toBe(true)
    expect(scopeAllows('go', 'file')).toBe(true)
    expect(scopeAllows('go', 'skill')).toBe(false)
    expect(scopeAllows('file', 'context')).toBe(true)
    expect(scopeAllows('file', 'file')).toBe(true)
    expect(scopeAllows('shortcut', 'action')).toBe(false)
    expect(scopeAllows('action', 'action')).toBe(true)
    expect(scopeAllows('action', 'task')).toBe(false)
  })
})

describe('formatChord / displayChord (§12.7)', () => {
  it('leaves Windows chords untouched', () => {
    expect(formatChord('Ctrl+Shift+P', 'win')).toBe('Ctrl+Shift+P')
  })
  it('maps Ctrl→Cmd and Alt→Option on macOS, across chord sequences', () => {
    expect(formatChord('Ctrl+K', 'mac')).toBe('Cmd+K')
    expect(formatChord('Alt+Left', 'mac')).toBe('Option+Left')
    expect(formatChord('Ctrl+Shift+.', 'mac')).toBe('Cmd+Shift+.')
    expect(formatChord('J K', 'mac')).toBe('J K')
  })
  it('prefers an explicit mac override over the auto-map', () => {
    const summon = shortcutById('global.summon') as ShortcutDef
    expect(displayChord(summon, 'win')).toBe('Ctrl+Space')
    expect(displayChord(summon, 'mac')).toBe('Option+Space')
    const takeOver = shortcutById('global.takeOver') as ShortcutDef
    expect(displayChord(takeOver, 'mac')).toBe('Esc Esc')
  })
  it('auto-maps a shortcut with no override', () => {
    const palette = shortcutById('nav.palette') as ShortcutDef
    expect(displayChord(palette, 'mac')).toBe('Cmd+K')
  })
})
describe('SHORTCUT_MAP integrity (§12.7)', () => {
  it('has unique ids', () => {
    const ids = SHORTCUT_MAP.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('places every shortcut in a known category', () => {
    for (const s of SHORTCUT_MAP) expect(SHORTCUT_CATEGORY_ORDER).toContain(s.category)
  })
  it('keeps the run-control shortcuts non-removable but remappable', () => {
    for (const id of ['global.pauseResume', 'global.stop', 'global.takeOver']) {
      const def = shortcutById(id) as ShortcutDef
      expect(def.removable).toBe(false)
      expect(def.remappable).toBe(true)
    }
  })
})

describe('shortcut helpers (§12.7 / §12.8)', () => {
  it('groups the map in category order, dropping empties', () => {
    const groups = shortcutsByCategory()
    expect(groups.length).toBeGreaterThan(0)
    const order = groups.map((g) => g.category)
    const expected = SHORTCUT_CATEGORY_ORDER.filter((c) => SHORTCUT_MAP.some((s) => s.category === c))
    expect(order).toEqual([...expected])
    for (const g of groups) {
      expect(g.label).toBe(SHORTCUT_CATEGORY_LABEL[g.category])
      expect(g.items.length).toBeGreaterThan(0)
    }
  })
  it('searches across action, chord, and category label', () => {
    expect(filterShortcuts('palette').some((s) => s.id === 'nav.palette')).toBe(true)
    expect(filterShortcuts('Ctrl+K').some((s) => s.id === 'nav.palette')).toBe(true)
    expect(filterShortcuts('  ').length).toBe(SHORTCUT_MAP.length)
    expect(filterShortcuts('zzzznope')).toEqual([])
  })
  it('surfaces screen-relevant shortcuts in map order (§12.8)', () => {
    const screens = Object.keys(SCREEN_SHORTCUT_CATEGORIES) as PaletteScreen[]
    for (const screen of screens) {
      const cats = SCREEN_SHORTCUT_CATEGORIES[screen]
      for (const s of shortcutsForScreen(screen)) expect(cats).toContain(s.category)
    }
    expect(shortcutsForScreen('run').some((s) => s.category === 'runs')).toBe(true)
  })
})
describe('COMMAND_REGISTRY integrity (§12.2)', () => {
  it('has unique ids and known sections', () => {
    const ids = COMMAND_REGISTRY.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of COMMAND_REGISTRY) expect(COMMAND_SECTION_ORDER).toContain(c.section)
  })
  it('cross-references only shortcut ids that exist', () => {
    for (const c of COMMAND_REGISTRY) {
      if (c.shortcutId != null) expect(shortcutById(c.shortcutId)).toBeDefined()
    }
  })
})

describe('command helpers', () => {
  it('resolves a command chord through its shortcut, per platform', () => {
    const settings = commandById('go.settings')!
    expect(commandChord(settings, 'win')).toBe('Ctrl+,')
    expect(commandChord(settings, 'mac')).toBe('Cmd+,')
  })
  it('returns null when a command has no bound shortcut', () => {
    const newWorkspace = commandById('workspace.new')!
    expect(newWorkspace.shortcutId).toBeUndefined()
    expect(commandChord(newWorkspace)).toBeNull()
  })
  it('groups the registry in section order, dropping empties', () => {
    const groups = commandsBySection()
    const order = groups.map((g) => g.section)
    const expected = COMMAND_SECTION_ORDER.filter((s) => COMMAND_REGISTRY.some((c) => c.section === s))
    expect(order).toEqual([...expected])
    for (const g of groups) expect(g.label).toBe(COMMAND_SECTION_LABEL[g.section])
  })
  it('collects commands boosted by a live context (§12.3)', () => {
    const live = commandsBoostedBy('run-live')
    expect(live.map((c) => c.id).sort()).toEqual(['run.pauseResume', 'run.stop'])
    expect(commandsBoostedBy('composer-focused').length).toBeGreaterThan(0)
    expect(commandsBoostedBy('list-focused')).toEqual([])
  })
})



