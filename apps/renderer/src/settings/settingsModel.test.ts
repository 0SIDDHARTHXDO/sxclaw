import { describe, it, expect } from 'vitest'
import {
  SETTINGS_SCHEMA, SETTINGS_SECTION_ORDER, SETTINGS_SECTION_LABEL,
  defaultSettings, getSettingValue, getBool, getString, getNumber,
  setSetting, resetSetting, isNonDefault, isValueSetting,
  changedRelaunchSettings, relaunchBannerLabel,
  settingsInSection, groupSettings,
  filterSettings, searchHasNoMatch, settingsSearchActive, matchesBySection, splitHighlight,
  settingsPaletteEntries, sectionListIsDropdown, SECTION_LIST_DROPDOWN_AT,
  matchSettingsShortcut, moveSectionSelection, segmentedKeyIndex,
  eventToChord, findShortcutConflict, setBinding, resetKeyboard, exportKeyboard,
  flattenBindings, formatShortcutConflict, KEYBOARD_GROUPS,
  formatBytes, diskFillTicks, diskUsageTotal, DISK_BAR_TICKS, SAMPLE_DISK_USAGE,
  formatGpuReport, gpuTierLabel, SAMPLE_GPU_REPORT, soundCueKey, SOUND_CUES,
  type SettingsValues,
} from './settingsModel'

describe('SETTINGS_SCHEMA', () => {
  it('has unique keys', () => {
    const keys = SETTINGS_SCHEMA.map((d) => d.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
  it('covers every declared section except keyboard (rendered from KEYBOARD_GROUPS)', () => {
    const present = new Set(SETTINGS_SCHEMA.map((d) => d.section))
    for (const s of SETTINGS_SECTION_ORDER) {
      if (s === 'keyboard') { expect(present.has(s)).toBe(false); continue }
      expect(present.has(s)).toBe(true)
    }
    expect(KEYBOARD_GROUPS.length).toBeGreaterThan(0)
  })
  it('gives every setting a label and description', () => {
    for (const d of SETTINGS_SCHEMA) {
      expect(d.label.length).toBeGreaterThan(0)
      expect(d.description.length).toBeGreaterThan(0)
    }
  })
  it('gives every value-bearing setting a default', () => {
    for (const d of SETTINGS_SCHEMA) if (isValueSetting(d)) expect(d.default).toBeDefined()
  })
  it('labels every section', () => {
    for (const s of SETTINGS_SECTION_ORDER) expect(SETTINGS_SECTION_LABEL[s].length).toBeGreaterThan(0)
  })
})
describe('defaultSettings + value access', () => {
  const defs = defaultSettings()
  it('includes value-bearing keys with their defaults', () => {
    expect(defs['appearance.uiZoom']).toBe(100)
    expect(defs['general.launchAtLogin']).toBe(false)
    expect(defs['sound.master']).toBe(false)
    expect(defs['privacy.onDevice']).toBe(true)
  })
  it('excludes non-value kinds (action/link/info/path/gpu-report/disk-usage)', () => {
    expect('privacy.exportAll' in defs).toBe(false)
    expect('advanced.reset' in defs).toBe(false)
    expect('about.version' in defs).toBe(false)
    expect('storage.cacheLocation' in defs).toBe(false)
    expect('performance.gpuReport' in defs).toBe(false)
    expect('storage.diskUsage' in defs).toBe(false)
  })
  it('getSettingValue falls back to the schema default', () => {
    const zoom = SETTINGS_SCHEMA.find((d) => d.key === 'appearance.uiZoom')!
    expect(getSettingValue({}, zoom)).toBe(100)
    expect(getSettingValue({ 'appearance.uiZoom': 115 }, zoom)).toBe(115)
  })
  it('typed getters coerce by type', () => {
    const zoom = SETTINGS_SCHEMA.find((d) => d.key === 'appearance.uiZoom')!
    const launch = SETTINGS_SCHEMA.find((d) => d.key === 'general.launchAtLogin')!
    const lang = SETTINGS_SCHEMA.find((d) => d.key === 'general.language')!
    expect(getNumber({}, zoom)).toBe(100)
    expect(getBool({}, launch)).toBe(false)
    expect(getString({}, lang)).toBe('en')
  })
  it('set / reset round-trips a value', () => {
    const zoom = SETTINGS_SCHEMA.find((d) => d.key === 'appearance.uiZoom')!
    const next: SettingsValues = setSetting({}, 'appearance.uiZoom', 120)
    expect(getNumber(next, zoom)).toBe(120)
    const back = resetSetting(next, 'appearance.uiZoom')
    expect('appearance.uiZoom' in back).toBe(false)
    expect(getNumber(back, zoom)).toBe(100)
  })
  it('isNonDefault only when it differs from the default', () => {
    const zoom = SETTINGS_SCHEMA.find((d) => d.key === 'appearance.uiZoom')!
    expect(isNonDefault(zoom, {})).toBe(false)
    expect(isNonDefault(zoom, { 'appearance.uiZoom': 100 })).toBe(false)
    expect(isNonDefault(zoom, { 'appearance.uiZoom': 90 })).toBe(true)
  })
})
describe('relaunch banner', () => {
  it('collects only changed relaunch-required settings', () => {
    expect(changedRelaunchSettings(SETTINGS_SCHEMA, {})).toHaveLength(0)
    const changed = changedRelaunchSettings(SETTINGS_SCHEMA, { 'general.language': 'de' })
    expect(changed.map((d) => d.key)).toContain('general.language')
  })
  it('pluralises the label', () => {
    expect(relaunchBannerLabel(0)).toBe('')
    expect(relaunchBannerLabel(1)).toBe('1 change applies after relaunch.')
    expect(relaunchBannerLabel(2)).toBe('2 changes apply after relaunch.')
  })
})

describe('sections + groups', () => {
  it('settingsInSection filters by section', () => {
    const g = settingsInSection(SETTINGS_SCHEMA, 'general')
    expect(g.length).toBeGreaterThan(0)
    expect(g.every((d) => d.section === 'general')).toBe(true)
  })
  it('groupSettings keeps consecutive groups in schema order', () => {
    const notif = settingsInSection(SETTINGS_SCHEMA, 'notifications')
    const groups = groupSettings(notif)
    expect(groups.map((x) => x.group)).toContain('Notifications')
    expect(groups.map((x) => x.group)).toContain('Sound')
    const total = groups.reduce((n, x) => n + x.items.length, 0)
    expect(total).toBe(notif.length)
  })
})

describe('search', () => {
  it('settingsSearchActive tracks non-empty queries', () => {
    expect(settingsSearchActive('')).toBe(false)
    expect(settingsSearchActive('  ')).toBe(false)
    expect(settingsSearchActive('zoom')).toBe(true)
  })
  it('filterSettings matches label, description, section and keywords', () => {
    expect(filterSettings(SETTINGS_SCHEMA, '').length).toBe(0)
    expect(filterSettings(SETTINGS_SCHEMA, 'zoom').map((d) => d.key)).toContain('appearance.uiZoom')
    expect(filterSettings(SETTINGS_SCHEMA, 'summon').map((d) => d.key)).toContain('general.globalHotkey')
    expect(filterSettings(SETTINGS_SCHEMA, 'appearance').every((d) => d.section === 'appearance')).toBe(true)
  })
  it('all terms must match (AND semantics)', () => {
    expect(filterSettings(SETTINGS_SCHEMA, 'zoom nonsensetoken')).toHaveLength(0)
  })
  it('searchHasNoMatch reports empty results', () => {
    expect(searchHasNoMatch(SETTINGS_SCHEMA, 'zoom')).toBe(false)
    expect(searchHasNoMatch(SETTINGS_SCHEMA, 'qqzzxxnope')).toBe(true)
    expect(searchHasNoMatch(SETTINGS_SCHEMA, '')).toBe(false)
  })
  it('matchesBySection groups in canonical order', () => {
    const groups = matchesBySection(filterSettings(SETTINGS_SCHEMA, 'model'))
    const idx = groups.map((g) => SETTINGS_SECTION_ORDER.indexOf(g.section))
    expect(idx).toEqual([...idx].sort((a, b) => a - b))
  })
})
describe('splitHighlight', () => {
  it('returns one plain run when the query is empty', () => {
    expect(splitHighlight('UI zoom', '')).toEqual([{ text: 'UI zoom', hit: false }])
  })
  it('marks the matched substring case-insensitively', () => {
    const parts = splitHighlight('UI zoom', 'zoom')
    expect(parts.map((p) => p.text).join('')).toBe('UI zoom')
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['zoom'])
  })
  it('reassembles to the original text for any query', () => {
    const parts = splitHighlight('Keep everything on-device', 'on device')
    expect(parts.map((p) => p.text).join('')).toBe('Keep everything on-device')
    expect(parts.some((p) => p.hit)).toBe(true)
  })
})

describe('palette + responsive + shortcuts', () => {
  it('settingsPaletteEntries excludes info rows', () => {
    const entries = settingsPaletteEntries()
    expect(entries.some((e) => e.key === 'about.version')).toBe(false)
    expect(entries.some((e) => e.key === 'appearance.uiZoom')).toBe(true)
    const zoom = entries.find((e) => e.key === 'appearance.uiZoom')!
    expect(zoom.sectionLabel).toBe('Appearance')
  })
  it('sectionListIsDropdown flips under the breakpoint', () => {
    expect(sectionListIsDropdown(SECTION_LIST_DROPDOWN_AT - 1)).toBe(true)
    expect(sectionListIsDropdown(SECTION_LIST_DROPDOWN_AT)).toBe(false)
    expect(sectionListIsDropdown(1440)).toBe(false)
  })
  it('matchSettingsShortcut recognises open + search', () => {
    expect(matchSettingsShortcut(',', true)).toBe('open')
    expect(matchSettingsShortcut('f', true)).toBe('search')
    expect(matchSettingsShortcut('f', false)).toBeNull()
    expect(matchSettingsShortcut('x', true)).toBeNull()
  })
  it('moveSectionSelection clamps at the ends', () => {
    expect(moveSectionSelection(SETTINGS_SECTION_ORDER, 'general', -1)).toBe('general')
    expect(moveSectionSelection(SETTINGS_SECTION_ORDER, 'general', 1)).toBe('appearance')
    expect(moveSectionSelection(SETTINGS_SECTION_ORDER, 'about', 1)).toBe('about')
  })
})
describe('keyboard chords', () => {
  it('eventToChord builds a canonical chord', () => {
    expect(eventToChord({ key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('Ctrl+K')
    expect(eventToChord({ key: 'Enter', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe('Ctrl+Shift+Enter')
    expect(eventToChord({ key: ' ', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('Ctrl+Space')
    expect(eventToChord({ key: 'ArrowUp', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false })).toBe('Alt+Up')
  })
  it('treats Meta as Ctrl and ignores lone modifiers', () => {
    expect(eventToChord({ key: 'p', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false })).toBe('Ctrl+P')
    expect(eventToChord({ key: 'Control', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBeNull()
    expect(eventToChord({ key: 'Shift', ctrlKey: false, metaKey: false, altKey: false, shiftKey: true })).toBeNull()
  })
  it('findShortcutConflict finds the owner, skipping self', () => {
    const hit = findShortcutConflict(KEYBOARD_GROUPS, 'Ctrl+K', 'search')
    expect(hit?.bindingId).toBe('palette')
    expect(findShortcutConflict(KEYBOARD_GROUPS, 'Ctrl+K', 'palette')).toBeNull()
    expect(findShortcutConflict(KEYBOARD_GROUPS, 'Ctrl+Shift+Z', 'palette')).toBeNull()
  })
  it('formatShortcutConflict reads naturally', () => {
    expect(formatShortcutConflict('Ctrl+K', 'Command palette')).toBe('Ctrl+K is used by Command palette. Replace it?')
  })
  it('setBinding rebinds immutably; resetKeyboard restores defaults', () => {
    const next = setBinding(KEYBOARD_GROUPS, 'palette', 'Ctrl+Shift+P')
    expect(flattenBindings(next).find((b) => b.id === 'palette')?.chord).toBe('Ctrl+Shift+P')
    expect(flattenBindings(KEYBOARD_GROUPS).find((b) => b.id === 'palette')?.chord).toBe('Ctrl+K')
    expect(flattenBindings(resetKeyboard()).find((b) => b.id === 'palette')?.chord).toBe('Ctrl+K')
  })
  it('exportKeyboard emits a flat id→chord JSON map', () => {
    const parsed = JSON.parse(exportKeyboard(KEYBOARD_GROUPS)) as Record<string, string>
    expect(parsed['palette']).toBe('Ctrl+K')
    expect(parsed['settings']).toBe('Ctrl+,')
  })
})
describe('disk usage', () => {
  it('formatBytes scales through units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(18_400_000_000)).toBe('17.1 GB')
    expect(formatBytes(-5)).toBe('0 B')
  })
  it('diskUsageTotal sums non-negative bytes', () => {
    expect(diskUsageTotal(SAMPLE_DISK_USAGE)).toBe(22_360_000_000)
    expect(diskUsageTotal([{ id: 'a', label: 'A', bytes: -10 }, { id: 'b', label: 'B', bytes: 20 }])).toBe(20)
  })
  it('diskFillTicks maps proportionally into the tick range', () => {
    expect(diskFillTicks(0, 100)).toBe(0)
    expect(diskFillTicks(50, 100, 48)).toBe(24)
    expect(diskFillTicks(100, 100, 48)).toBe(48)
    expect(diskFillTicks(1, 1_000_000, 48)).toBe(1)
    expect(diskFillTicks(10, 0)).toBe(0)
  })
  it('exposes a 48-tick bar constant', () => {
    expect(DISK_BAR_TICKS).toBe(48)
  })
})

describe('gpu report + sound cues', () => {
  it('formatGpuReport renders every field on its own line', () => {
    const text = formatGpuReport(SAMPLE_GPU_REPORT)
    expect(text.split('\n')).toHaveLength(5)
    expect(text).toContain('WebGL2: available')
    expect(text).toContain('Tier: A')
  })
  it('gpuTierLabel names each tier', () => {
    expect(gpuTierLabel('A')).toContain('full')
    expect(gpuTierLabel('B')).toContain('reduced')
    expect(gpuTierLabel('C')).toContain('minimal')
  })
  it('soundCueKey namespaces cue ids and every cue has a schema toggle', () => {
    expect(soundCueKey('ready')).toBe('sound.cue.ready')
    const defs = defaultSettings()
    for (const cue of SOUND_CUES) expect(defs[soundCueKey(cue.id)]).toBe(cue.defaultOn)
  })
})

describe('segmentedKeyIndex (§11.9 pt7 segmented control keyboard)', () => {
  it('advances on Right/Down and retreats on Left/Up', () => {
    expect(segmentedKeyIndex('ArrowRight', 1, 4)).toBe(2)
    expect(segmentedKeyIndex('ArrowDown', 1, 4)).toBe(2)
    expect(segmentedKeyIndex('ArrowLeft', 2, 4)).toBe(1)
    expect(segmentedKeyIndex('ArrowUp', 2, 4)).toBe(1)
  })
  it('wraps around both ends', () => {
    expect(segmentedKeyIndex('ArrowRight', 3, 4)).toBe(0)
    expect(segmentedKeyIndex('ArrowLeft', 0, 4)).toBe(3)
  })
  it('Home → first and End → last', () => {
    expect(segmentedKeyIndex('Home', 2, 4)).toBe(0)
    expect(segmentedKeyIndex('End', 0, 4)).toBe(3)
  })
  it('returns null for unhandled keys and for an empty control', () => {
    expect(segmentedKeyIndex('Enter', 0, 4)).toBeNull()
    expect(segmentedKeyIndex(' ', 0, 4)).toBeNull()
    expect(segmentedKeyIndex('a', 0, 4)).toBeNull()
    expect(segmentedKeyIndex('ArrowRight', 0, 0)).toBeNull()
  })
})
