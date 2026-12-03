// Settings feature barrel (PRD §11.9). Re-exports the screen, its subcomponents, and the entire
// pure model so the palette + shell can pull SETTINGS_SCHEMA / settingsPaletteEntries from one place.
export { SettingsScreen } from './SettingsScreen'
export type { SettingsScreenProps } from './SettingsScreen'
export { SettingRow } from './SettingRow'
export type { SettingRowProps } from './SettingRow'
export { KeyboardPanel } from './KeyboardPanel'
export type { KeyboardPanelProps } from './KeyboardPanel'
export { Segmented } from './Segmented'
export type { SegmentedProps, SegmentedOption } from './Segmented'
export { ShortcutRecorder } from './ShortcutRecorder'
export type { ShortcutRecorderProps } from './ShortcutRecorder'
export * from './settingsModel'
export { sectionFromParam, settingsPathForSection } from './settingsSectionRoute'
