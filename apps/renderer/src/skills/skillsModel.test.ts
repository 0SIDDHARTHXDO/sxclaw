import { describe, it, expect } from 'vitest'
import {
  CAPABILITY_CLASS_ORDER, CAPABILITY_CLASS_LABEL, SKILL_TABS, SKILL_PERMISSION_ORDER,
  SKILL_SOURCE_ORDER, skillResidencyGlyph, powerRailTicks, powerRailLitCount, skillControlKind,
  toggleAccessibleName, skillRowAccessibleName, skillVersionLabel, usageLabel, slashCommandLabel,
  permissionMarks, permissionReviewItems, EMPTY_SKILL_FILTERS, hasActiveFilters, matchesSkillQuery,
  skillInTab, filterSkills, recentlyUsedSkills, groupSkillsByClass, classIndexEntries, updatesCount,
  updatePermissionNote, INSTALL_PHASES, INSTALL_PHASE_LABEL, installProgress, skillsEmptyCopy,
  SKILLS_EMPTY_UPDATES, SKILLS_EMPTY_NO_MATCH, SKILLS_EMPTY_CUSTOM, SKILL_INSPECTOR_TABS,
  newSkillDraft, canSaveSkill, skillWritesFiles, defaultTestMode, newParameterDraft, PARAM_TYPES,
  enabledOfInstalledLabel, matchSkillsShortcut, flatSkillOrder, moveSkillSelection, jumpToClass,
  skillRangeIds, type Skill, type SkillFilters,
} from './skillsModel'

function mk(id: string, over: Partial<Skill> = {}): Skill {
  return {
    id, name: id, version: '1.0.0', className: 'files', description: `${id} does things`,
    slashCommand: id, permissions: ['read-files'], residency: 'on-device', source: 'built-in',
    publisher: 'SXCLAW', verified: true, installed: true, enabledHere: true, runsLast30Days: 3,
    ...over,
  }
}

describe('capability classes', () => {
  it('has 12 fixed classes each with a label', () => {
    expect(CAPABILITY_CLASS_ORDER).toHaveLength(12)
    for (const c of CAPABILITY_CLASS_ORDER) expect(CAPABILITY_CLASS_LABEL[c]).toBeTruthy()
    expect(CAPABILITY_CLASS_LABEL.email).toBe('Email and messaging')
    expect(CAPABILITY_CLASS_LABEL.code).toBe('Code and terminal')
  })
  it('lists three toolbar tabs and five permissions and four sources', () => {
    expect([...SKILL_TABS]).toEqual(['installed', 'available', 'updates'])
    expect(SKILL_PERMISSION_ORDER).toHaveLength(5)
    expect(SKILL_SOURCE_ORDER).toHaveLength(4)
    expect(SKILL_INSPECTOR_TABS).toHaveLength(4)
  })
})

describe('residency + version + usage + command formatting', () => {
  it('maps residency to glyph kind', () => {
    expect(skillResidencyGlyph('on-device')).toBe('local')
    expect(skillResidencyGlyph('cloud')).toBe('cloud')
  })
  it('formats version, usage, and slash command', () => {
    expect(skillVersionLabel('1.4.2')).toBe('v1.4.2')
    expect(usageLabel(42)).toBe('42 runs in 30 days')
    expect(usageLabel(1)).toBe('1 run in 30 days')
    expect(slashCommandLabel('clean')).toBe('/clean')
    expect(slashCommandLabel('/clean')).toBe('/clean')
  })
})

describe('power rail', () => {
  it('lights all three when enabled in workspace', () => {
    expect(powerRailTicks(mk('a', { enabledHere: true }))).toEqual(['ready', 'ready', 'ready'])
    expect(powerRailLitCount(mk('a', { enabledHere: true }))).toBe(3)
  })
  it('lights one dim tick when installed but disabled', () => {
    expect(powerRailTicks(mk('a', { enabledHere: false }))).toEqual(['dim', 'off', 'off'])
    expect(powerRailLitCount(mk('a', { enabledHere: false }))).toBe(1)
  })
  it('lights none when not installed', () => {
    expect(powerRailTicks(mk('a', { installed: false, enabledHere: false }))).toEqual(['off', 'off', 'off'])
    expect(powerRailLitCount(mk('a', { installed: false, enabledHere: false }))).toBe(0)
  })
  it('shows a red failed tick on load failure regardless of enable state', () => {
    expect(powerRailTicks(mk('a', { failedToLoad: true }))).toEqual(['failed', 'off', 'off'])
    expect(powerRailLitCount(mk('a', { failedToLoad: true }))).toBe(1)
  })
})

describe('row control kind', () => {
  it('is install for uninstalled skills in the Available tab', () => {
    expect(skillControlKind(mk('a', { installed: false }), 'available')).toBe('install')
  })
  it('is update for updatable skills in the Updates tab', () => {
    expect(skillControlKind(mk('a', { updateAvailable: true }), 'updates')).toBe('update')
  })
  it('is a toggle otherwise', () => {
    expect(skillControlKind(mk('a'), 'installed')).toBe('toggle')
  })
})

describe('accessible names', () => {
  it('names the toggle with skill + workspace', () => {
    expect(toggleAccessibleName(mk('a', { name: 'Spreadsheet cleaner' }), 'Finance')).toBe('Enable Spreadsheet cleaner in Finance')
  })
  it('states install/enable status in the row name', () => {
    expect(skillRowAccessibleName(mk('a', { name: 'X', enabledHere: true }))).toContain('enabled')
    expect(skillRowAccessibleName(mk('a', { name: 'X', enabledHere: false }))).toContain('disabled')
    expect(skillRowAccessibleName(mk('a', { name: 'X', installed: false, enabledHere: false }))).toContain('not installed')
    expect(skillRowAccessibleName(mk('a', { name: 'X', failedToLoad: true }))).toContain('failed to load')
  })
})

describe('permissions', () => {
  it('returns marks in canonical order', () => {
    const s = mk('a', { permissions: ['network', 'read-files', 'write-files'] })
    expect(permissionMarks(s)).toEqual(['read-files', 'write-files', 'network'])
  })
  it('builds review items with tooltips', () => {
    const items = permissionReviewItems(mk('a', { permissions: ['network'] }))
    expect(items).toHaveLength(1)
    expect(items[0]?.label).toBe('Network')
    expect(items[0]?.tooltip).toContain('internet')
  })
})

describe('filters + search + tabs', () => {
  const skills: Skill[] = [
    mk('sheets', { className: 'spreadsheets', name: 'Sheet cleaner', description: 'tidy spreadsheets', permissions: ['read-files', 'write-files'], source: 'verified', residency: 'cloud', enabledHere: true }),
    mk('mailer', { className: 'email', name: 'Mailer', description: 'send mail', permissions: ['network', 'sends-messages'], source: 'community', residency: 'cloud', enabledHere: false }),
    mk('grep', { className: 'code', name: 'Repo grep', description: 'search code', permissions: ['read-files'], source: 'built-in', residency: 'on-device', enabledHere: true }),
    mk('store', { className: 'browser', name: 'Web fetch', installed: false, enabledHere: false, source: 'community' }),
    mk('old', { className: 'files', name: 'Archiver', updateAvailable: true }),
  ]
  it('splits by tab', () => {
    expect(filterSkills(skills, 'installed', '', EMPTY_SKILL_FILTERS).map((s) => s.id)).not.toContain('store')
    expect(filterSkills(skills, 'available', '', EMPTY_SKILL_FILTERS).map((s) => s.id)).toEqual(['store'])
    expect(filterSkills(skills, 'updates', '', EMPTY_SKILL_FILTERS).map((s) => s.id)).toEqual(['old'])
  })
  it('AND-matches permissions and OR-matches sources', () => {
    const f: SkillFilters = { ...EMPTY_SKILL_FILTERS, permissions: ['read-files', 'write-files'] }
    expect(filterSkills(skills, 'installed', '', f).map((s) => s.id)).toEqual(['sheets'])
    const f2: SkillFilters = { ...EMPTY_SKILL_FILTERS, sources: ['built-in', 'verified'] }
    expect(filterSkills(skills, 'installed', '', f2).map((s) => s.id).sort()).toEqual(['grep', 'old', 'sheets'])
  })
  it('filters residency and enabled-only', () => {
    const f: SkillFilters = { ...EMPTY_SKILL_FILTERS, residency: 'on-device' }
    expect(filterSkills(skills, 'installed', '', f).map((s) => s.id)).toEqual(['grep', 'old'])
    const f2: SkillFilters = { ...EMPTY_SKILL_FILTERS, enabledOnly: true }
    expect(filterSkills(skills, 'installed', '', f2).map((s) => s.id).sort()).toEqual(['grep', 'old', 'sheets'])
  })
  it('fuzzy-searches name/description/command', () => {
    expect(matchesSkillQuery(mk('a', { name: 'Sheet cleaner', slashCommand: 'clean-sheet' }), 'clsh')).toBe(true)
    expect(matchesSkillQuery(mk('a', { name: 'Sheet cleaner' }), 'zzq')).toBe(false)
    expect(matchesSkillQuery(mk('a', { description: 'tidy up rows' }), 'tidy')).toBe(true)
  })
  it('reports active filters', () => {
    expect(hasActiveFilters(EMPTY_SKILL_FILTERS)).toBe(false)
    expect(hasActiveFilters({ ...EMPTY_SKILL_FILTERS, enabledOnly: true })).toBe(true)
  })
  it('skillInTab covers all three tabs', () => {
    expect(skillInTab(mk('a'), 'installed')).toBe(true)
    expect(skillInTab(mk('a', { installed: false }), 'available')).toBe(true)
    expect(skillInTab(mk('a', { updateAvailable: true }), 'updates')).toBe(true)
    expect(skillInTab(mk('a'), 'updates')).toBe(false)
  })
})

describe('grouping + recently used + class index', () => {
  const skills: Skill[] = [
    mk('b', { className: 'files', name: 'Bravo', lastUsedMs: 200, enabledHere: true }),
    mk('a', { className: 'files', name: 'Alpha', lastUsedMs: 300, enabledHere: false }),
    mk('c', { className: 'code', name: 'Charlie', lastUsedMs: 100, enabledHere: true }),
    mk('d', { className: 'code', name: 'Delta', installed: false, enabledHere: false }),
  ]
  it('sorts recently used by last-used desc, most recent first', () => {
    expect(recentlyUsedSkills(skills).map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })
  it('groups by class in canonical order with optional recent group first', () => {
    const g = groupSkillsByClass(skills, { includeRecent: true })
    expect(g[0]?.key).toBe('recent')
    expect(g.map((x) => x.key)).toEqual(['recent', 'files', 'code'])
    const files = g.find((x) => x.key === 'files')
    expect(files?.skills.map((s) => s.name)).toEqual(['Alpha', 'Bravo'])
  })
  it('drops empty classes and computes enabled/installed counts', () => {
    const idx = classIndexEntries(skills)
    expect(idx.map((e) => e.className)).toEqual(['files', 'code'])
    expect(idx.find((e) => e.className === 'files')?.countLabel).toBe('1/2')
    expect(idx.find((e) => e.className === 'code')?.countLabel).toBe('1/1')
    expect(enabledOfInstalledLabel(7, 9)).toBe('7/9')
  })
})

describe('updates + install flow', () => {
  it('counts and notes new-permission updates', () => {
    const skills = [mk('a', { updateAvailable: true, wantsNewPermission: 'network access to api.example.com' }), mk('b')]
    expect(updatesCount(skills)).toBe(1)
    expect(updatePermissionNote(skills[0]!)).toBe('Wants a new permission: network access to api.example.com')
    expect(updatePermissionNote(skills[1]!)).toBeNull()
  })
  it('has three install phases and clamps progress', () => {
    expect([...INSTALL_PHASES]).toEqual(['downloading', 'verifying', 'unpacking'])
    expect(INSTALL_PHASE_LABEL.verifying).toBe('Verifying signature')
    expect(installProgress(-1)).toBe(0)
    expect(installProgress(2)).toBe(2)
    expect(installProgress(9)).toBe(3)
  })
})

describe('empty copy', () => {
  it('prefers the no-match line when filters are active', () => {
    expect(skillsEmptyCopy('installed', true).description).toBe(SKILLS_EMPTY_NO_MATCH)
  })
  it('uses the up-to-date line for updates and the custom line for installed', () => {
    expect(skillsEmptyCopy('updates', false).description).toBe(SKILLS_EMPTY_UPDATES)
    const inst = skillsEmptyCopy('installed', false)
    expect(inst.description).toBe(SKILLS_EMPTY_CUSTOM)
    expect(inst.showNewSkill).toBe(true)
  })
})

describe('authoring draft', () => {
  it('starts empty in the Custom class and cannot save until required fields are set', () => {
    const d = newSkillDraft()
    expect(d.className).toBe('custom')
    expect(canSaveSkill(d)).toBe(false)
    d.name = 'Cleaner'; d.slashCommand = 'clean'; d.instructions = 'Tidy the sheet.'
    expect(canSaveSkill(d)).toBe(true)
  })
  it('chooses sandbox test mode when the skill writes files', () => {
    const d = newSkillDraft()
    expect(defaultTestMode(d)).toBe('ask')
    d.permissions = ['write-files']
    expect(skillWritesFiles(d)).toBe(true)
    expect(defaultTestMode(d)).toBe('sandbox')
  })
  it('builds parameter drafts with defaults and offers four param types', () => {
    const p = newParameterDraft('p1')
    expect(p).toEqual({ id: 'p1', name: '', type: 'string', required: false, defaultValue: '' })
    expect(PARAM_TYPES).toHaveLength(4)
  })
})

describe('keyboard + selection (§11.5 pt6/pt9/pt14)', () => {
  // files: Alpha, Bravo · browser: Echo · code: Charlie, Delta → canonical flat order a,b,e,c,d
  const skills: Skill[] = [
    mk('b', { className: 'files', name: 'Bravo' }),
    mk('a', { className: 'files', name: 'Alpha' }),
    mk('d', { className: 'code', name: 'Delta' }),
    mk('c', { className: 'code', name: 'Charlie' }),
    mk('e', { className: 'browser', name: 'Echo' }),
  ]
  const order = flatSkillOrder(skills)

  it('resolves the §11.5 pt14 shortcuts and ignores the rest', () => {
    expect(matchSkillsShortcut('7', true)).toBe('open')
    expect(matchSkillsShortcut('j', false)).toBe('down')
    expect(matchSkillsShortcut('J', false)).toBe('down')
    expect(matchSkillsShortcut('ArrowDown', false)).toBe('down')
    expect(matchSkillsShortcut('k', false)).toBe('up')
    expect(matchSkillsShortcut('ArrowUp', false)).toBe('up')
    expect(matchSkillsShortcut('Enter', false)).toBe('open-detail')
    expect(matchSkillsShortcut('Enter', true)).toBe('insert-command')
    expect(matchSkillsShortcut(' ', false)).toBe('toggle')
    expect(matchSkillsShortcut('f', true)).toBe('filter')
    expect(matchSkillsShortcut('ArrowUp', false, true)).toBe('jump-class-up')
    expect(matchSkillsShortcut('ArrowDown', false, true)).toBe('jump-class-down')
    expect(matchSkillsShortcut('ArrowDown', true, true)).toBeNull() // ctrl wins, no mapping
    expect(matchSkillsShortcut('x', false)).toBeNull()
  })

  it('flattens the grouped list into canonical class order', () => {
    expect(order).toEqual(['a', 'b', 'e', 'c', 'd'])
  })

  it('moves J/K clamped, wrapping from null to the first or last row', () => {
    expect(moveSkillSelection(order, null, 1)).toBe('a')
    expect(moveSkillSelection(order, null, -1)).toBe('d')
    expect(moveSkillSelection(order, 'a', 1)).toBe('b')
    expect(moveSkillSelection(order, 'a', -1)).toBe('a')
    expect(moveSkillSelection(order, 'd', 1)).toBe('d')
    expect(moveSkillSelection(order, 'e', 1)).toBe('c')
    expect(moveSkillSelection(order, 'zzz', 1)).toBe('a')
    expect(moveSkillSelection([], 'a', 1)).toBeNull()
  })

  it('jumps Alt+Up/Down to the first skill of the adjacent class, clamped at the ends', () => {
    expect(jumpToClass(skills, 'a', 1)).toBe('e')  // files → browser
    expect(jumpToClass(skills, 'b', 1)).toBe('e')  // any files row → browser
    expect(jumpToClass(skills, 'e', 1)).toBe('c')  // browser → code (first = Charlie)
    expect(jumpToClass(skills, 'a', -1)).toBeNull() // no class before files
    expect(jumpToClass(skills, 'c', 1)).toBeNull()  // code is the last populated class
    expect(jumpToClass(skills, 'e', -1)).toBe('a')  // browser → files (first = Alpha)
    expect(jumpToClass(skills, null, 1)).toBe('a')  // first class, first skill
    expect(jumpToClass(skills, null, -1)).toBe('c') // last class, first skill
    expect(jumpToClass([], 'a', 1)).toBeNull()
  })

  it('builds the Shift+click inclusive range in visual order', () => {
    expect(skillRangeIds(order, 'a', 'e')).toEqual(['a', 'b', 'e'])
    expect(skillRangeIds(order, 'e', 'a')).toEqual(['a', 'b', 'e']) // direction-independent
    expect(skillRangeIds(order, 'b', 'b')).toEqual(['b'])
    expect(skillRangeIds(order, 'zzz', 'c')).toEqual(['c']) // unknown anchor → just the click
    expect(skillRangeIds(order, 'a', 'zzz')).toEqual([])     // unknown click → nothing
  })
})
