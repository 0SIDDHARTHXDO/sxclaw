// Command Palette feature barrel (PRD §12). Re-exports the presentational shell + its subcomponents
// and the entire pure engine (registry, search, nav) so the shell and Settings→Keyboard pull from
// one place. Additive; not mounted into App.tsx yet.
export { Palette } from './Palette'
export type { PaletteProps } from './Palette'
export { PaletteInput } from './PaletteInput'
export type { PaletteInputProps } from './PaletteInput'
export { PaletteResultRow } from './PaletteResultRow'
export type { PaletteResultRowProps } from './PaletteResultRow'
export { PaletteFooter } from './PaletteFooter'
export type { PaletteFooterProps } from './PaletteFooter'
export { PalettePreview } from './PalettePreview'
export type { PalettePreviewProps, PalettePreviewData } from './PalettePreview'
export { ShortcutSheet } from './ShortcutSheet'
export type { ShortcutSheetProps } from './ShortcutSheet'
export * from './commandRegistry'
export * from './paletteSearch'
export * from './paletteNav'
