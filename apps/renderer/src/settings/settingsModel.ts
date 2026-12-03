// Pure model for the Settings screen (PRD §11.9). Every preference is one typed schema entry
// (key, section, label, description, control kind, default, requiresRelaunch) so the same source
// drives the form rows AND the palette results (point 18 — they can never drift apart). No React,
// no DOM, and no Date.now / Math.random, so every function here is deterministic and unit-tested.
// Consumed by SettingRow, Segmented, ShortcutRecorder, KeyboardPanel, and SettingsScreen.

// ---- Sections (route /settings/:section; §11.9) ----
export type SettingsSection =
  | 'general' | 'appearance' | 'keyboard' | 'notifications' | 'privacy' | 'computer'
  | 'performance' | 'models' | 'storage' | 'updates' | 'advanced' | 'about'

export const SETTINGS_SECTION_ORDER: readonly SettingsSection[] = [
  'general', 'appearance', 'keyboard', 'notifications', 'privacy', 'computer',
  'performance', 'models', 'storage', 'updates', 'advanced', 'about',
] as const

export const SETTINGS_SECTION_LABEL: Record<SettingsSection, string> = {
  general: 'General', appearance: 'Appearance', keyboard: 'Keyboard',
  notifications: 'Notifications & sound', privacy: 'Privacy & data', computer: 'Computer',
  performance: 'Performance', models: 'Models', storage: 'Storage', updates: 'Updates',
  advanced: 'Advanced', about: 'About',
}

// ---- Control kinds (§11.9 point 5) ----
export type SettingControlKind =
  | 'toggle' | 'select' | 'segmented' | 'slider' | 'shortcut'
  | 'action' | 'link' | 'path' | 'gpu-report' | 'disk-usage' | 'info'

export type SettingValue = boolean | string | number

export interface SettingOption { value: string; label: string }

// ---- Segmented control keyboard (§11.9 point 7). The Segmented control is a role="radiogroup"
// with roving tabindex; this resolves its arrow/Home/End navigation to a target index (wrapping at
// both ends), so Segmented.tsx stays a thin router that owns only the focus/onChange side effect.
/** Target index for a Segmented keydown, or null for any key it does not handle (count is the option
 *  count). ArrowRight/Down advance and ArrowLeft/Up retreat, both wrapping; Home → first, End → last. */
export function segmentedKeyIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': return (index + 1 + count) % count
    case 'ArrowLeft': case 'ArrowUp': return (index - 1 + count) % count
    case 'Home': return 0
    case 'End': return count - 1
    default: return null
  }
}


// ---- One setting descriptor. Optional fields are present only for the kinds that use them. ----
export interface SettingDef {
  key: string
  section: SettingsSection
  group?: string
  label: string
  description: string
  kind: SettingControlKind
  default?: SettingValue
  options?: readonly SettingOption[]
  min?: number
  max?: number
  step?: number
  unit?: string
  requiresRelaunch?: boolean
  sound?: boolean
  action?: string
  danger?: boolean
  confirm?: boolean
  confirmWord?: string
  keywords?: readonly string[]
}
// ---- Reusable option lists ----
const OPEN_TO_OPTIONS: readonly SettingOption[] = [
  { value: 'command-center', label: 'Command Center' }, { value: 'last-screen', label: 'Last screen' },
]
const CLOSE_OPTIONS: readonly SettingOption[] = [
  { value: 'tray', label: 'Keep running in the tray' }, { value: 'quit', label: 'Quit' },
]
const LANGUAGE_OPTIONS: readonly SettingOption[] = [
  { value: 'en', label: 'English' }, { value: 'es', label: 'Español' }, { value: 'de', label: 'Deutsch' },
  { value: 'fr', label: 'Français' }, { value: 'ja', label: '日本語' },
]
const DATETIME_OPTIONS: readonly SettingOption[] = [
  { value: 'system', label: 'System default' }, { value: 'iso', label: '2026-09-28, 20:25' },
  { value: 'us', label: '09/28/2026, 8:25 PM' }, { value: 'eu', label: '28/09/2026, 20:25' },
]

const GENERAL_SETTINGS: readonly SettingDef[] = [
  { key: 'general.launchAtLogin', section: 'general', label: 'Launch at login', kind: 'toggle', default: false,
    description: 'Start SXCLAW automatically when you sign in.' },
  { key: 'general.openTo', section: 'general', label: 'Open to', kind: 'segmented', default: 'command-center',
    options: OPEN_TO_OPTIONS, description: 'Where SXCLAW opens each time you launch it.' },
  { key: 'general.globalHotkey', section: 'general', label: 'Global hotkey', kind: 'shortcut', default: 'Ctrl+Space',
    description: 'The shortcut that summons SXCLAW from anywhere.', keywords: ['hotkey', 'summon'] },
  { key: 'general.closeButton', section: 'general', label: 'Close button', kind: 'segmented', default: 'tray',
    options: CLOSE_OPTIONS, description: 'What the window’s close button does.' },
  { key: 'general.language', section: 'general', label: 'Language', kind: 'select', default: 'en',
    options: LANGUAGE_OPTIONS, requiresRelaunch: true, description: 'The language SXCLAW’s interface uses.' },
  { key: 'general.dateTimeFormat', section: 'general', label: 'Date & time format', kind: 'select', default: 'system',
    options: DATETIME_OPTIONS, description: 'How dates and times appear across SXCLAW.' },
]
const DENSITY_OPTIONS: readonly SettingOption[] = [
  { value: 'compact', label: 'Compact' }, { value: 'default', label: 'Default' }, { value: 'comfortable', label: 'Comfortable' },
]
const MOTION_OPTIONS: readonly SettingOption[] = [
  { value: 'system', label: 'System' }, { value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' },
]
const CORE_CHROME_OPTIONS: readonly SettingOption[] = [
  { value: 'always', label: 'Always' }, { value: 'active', label: 'Only while active' },
]
const RAIL_OPTIONS: readonly SettingOption[] = [
  { value: 'expanded', label: 'Expanded' }, { value: 'collapsed', label: 'Collapsed' },
]

const APPEARANCE_SETTINGS: readonly SettingDef[] = [
  { key: 'appearance.density', section: 'appearance', label: 'Density', kind: 'segmented', default: 'default',
    options: DENSITY_OPTIONS, description: 'Row heights and spacing across SXCLAW.' },
  { key: 'appearance.uiZoom', section: 'appearance', label: 'UI zoom', kind: 'slider', default: 100,
    min: 90, max: 125, step: 5, unit: '%', description: 'Scale the entire interface.' },
  { key: 'appearance.motion', section: 'appearance', label: 'Motion', kind: 'segmented', default: 'system',
    options: MOTION_OPTIONS, description: 'How much SXCLAW animates. Reduced follows the reduced-motion rules.' },
  { key: 'appearance.coreInChrome', section: 'appearance', label: 'Core in top chrome', kind: 'segmented',
    default: 'always', options: CORE_CHROME_OPTIONS, description: 'Show the Core always, or only while a task is active.' },
  { key: 'appearance.railDefault', section: 'appearance', label: 'Rail default', kind: 'segmented', default: 'expanded',
    options: RAIL_OPTIONS, description: 'Whether the navigation rail starts expanded or collapsed.' },
  { key: 'appearance.showKeyHints', section: 'appearance', label: 'Show key hints', kind: 'toggle', default: true,
    description: 'Show keyboard hints on buttons and menus.' },
]
// ---- Sound cues (§14.6): each renders a toggle + a preview button in the Sound group. ----
export interface SoundCue { id: string; label: string; description: string; defaultOn: boolean }
export const SOUND_CUES: readonly SoundCue[] = [
  { id: 'ready', label: 'Ready', description: 'A soft tone when a model is loaded and ready.', defaultOn: true },
  { id: 'approval', label: 'Approval needed', description: 'A gentle chime when a task needs you.', defaultOn: true },
  { id: 'completed', label: 'Completed', description: 'A quiet click when a run completes.', defaultOn: true },
  { id: 'failed', label: 'Failed', description: 'A low tone when a run fails.', defaultOn: true },
  { id: 'strike', label: 'Strike', description: 'A sharper accent for blocked actions. Off until chosen.', defaultOn: false },
]
export function soundCueKey(id: string): string { return `sound.cue.${id}` }

const SOUND_CUE_SETTINGS: readonly SettingDef[] = SOUND_CUES.map((cue): SettingDef => ({
  key: soundCueKey(cue.id), section: 'notifications', group: 'Sound', label: cue.label,
  description: cue.description, kind: 'toggle', default: cue.defaultOn, sound: true,
  keywords: ['sound', 'cue', 'audio'],
}))

const NOTIFICATION_SETTINGS: readonly SettingDef[] = [
  { key: 'notifications.approval', section: 'notifications', group: 'Notifications', label: 'Approval needed',
    kind: 'toggle', default: true, description: 'Notify when a task needs your approval.' },
  { key: 'notifications.completedBackground', section: 'notifications', group: 'Notifications',
    label: 'Run completed in the background', kind: 'toggle', default: true,
    description: 'Notify when a run completes while SXCLAW is in the background.' },
  { key: 'notifications.failed', section: 'notifications', group: 'Notifications', label: 'Run failed',
    kind: 'toggle', default: true, description: 'Notify when a run fails.' },
  { key: 'notifications.automationFailed', section: 'notifications', group: 'Notifications', label: 'Automation failed',
    kind: 'toggle', default: true, description: 'Notify when an automation fails.' },
  { key: 'notifications.followDnd', section: 'notifications', group: 'Notifications', label: 'Follow Do Not Disturb',
    kind: 'toggle', default: true, description: 'Respect the operating system’s Do Not Disturb.' },
  { key: 'sound.master', section: 'notifications', group: 'Sound', label: 'Sound', kind: 'toggle', default: false,
    description: 'Play sound cues. Off by default.', keywords: ['sound', 'audio', 'mute'] },
  { key: 'sound.volume', section: 'notifications', group: 'Sound', label: 'Volume', kind: 'slider', default: 60,
    min: 0, max: 100, step: 5, unit: '%', description: 'How loud sound cues play.', keywords: ['sound', 'audio'] },
]
const RETENTION_DAYS_OPTIONS: readonly SettingOption[] = [
  { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' },
]

const PRIVACY_SETTINGS: readonly SettingDef[] = [
  { key: 'privacy.onDevice', section: 'privacy', group: 'On device', label: 'Keep everything on-device',
    kind: 'toggle', default: true, description: 'Cloud models receive nothing unless you allow it below.' },
  { key: 'privacy.cloudScreenshots', section: 'privacy', group: 'What cloud models may receive', label: 'Screenshots',
    kind: 'toggle', default: false, description: 'Allow cloud models to receive screenshots.' },
  { key: 'privacy.cloudFileContents', section: 'privacy', group: 'What cloud models may receive', label: 'File contents',
    kind: 'toggle', default: false, description: 'Allow cloud models to receive file contents.' },
  { key: 'privacy.cloudContextItems', section: 'privacy', group: 'What cloud models may receive', label: 'Context items',
    kind: 'toggle', default: false, description: 'Allow cloud models to receive context items.' },
  { key: 'privacy.egressRetention', section: 'privacy', group: 'Data', label: 'Egress log retention', kind: 'select',
    default: '30', options: RETENTION_DAYS_OPTIONS, description: 'How long to keep the record of what left this device.' },
  { key: 'privacy.crashReports', section: 'privacy', group: 'Data', label: 'Crash reports', kind: 'toggle',
    default: false, description: 'Send crash reports. Asks again after the first crash.' },
  { key: 'privacy.usageAnalytics', section: 'privacy', group: 'Data', label: 'Usage analytics', kind: 'toggle',
    default: false, description: 'Share anonymous usage analytics.' },
  { key: 'privacy.exportAll', section: 'privacy', group: 'Data', label: 'Export all data', kind: 'action',
    action: 'Export…', description: 'Save everything SXCLAW knows as a portable archive.' },
  { key: 'privacy.clearHistory', section: 'privacy', group: 'Data', label: 'Clear all history', kind: 'action',
    action: 'Clear all history', danger: true, confirm: true, description: 'Remove all task history. This can’t be undone.' },
]
const COMPUTER_SETTINGS: readonly SettingDef[] = [
  { key: 'computer.approveClicks', section: 'computer', group: 'Safety', label: 'Ask before acting', kind: 'toggle',
    default: true, description: 'Ask before clicking or typing on your behalf.' },
  { key: 'computer.pauseOnUnexpected', section: 'computer', group: 'Safety', label: 'Pause on surprises',
    kind: 'toggle', default: true, description: 'Pause if the screen changes unexpectedly during a run.' },
  { key: 'computer.redactSensitive', section: 'computer', group: 'Safety', label: 'Redact sensitive fields',
    kind: 'toggle', default: true, description: 'Blur passwords and sensitive fields in screenshots.' },
  { key: 'computer.confirmPurchases', section: 'computer', group: 'Safety', label: 'Confirm purchases & messages',
    kind: 'toggle', default: true, description: 'Always confirm before purchases or sending messages.' },
  { key: 'computer.open', section: 'computer', group: 'Safety', label: 'Computer screen', kind: 'link',
    action: 'Open Computer', description: 'Open the Computer screen for live controls and history.' },
]

const MODELS_SETTINGS: readonly SettingDef[] = [
  { key: 'models.roleDefaults', section: 'models', label: 'Role defaults', kind: 'link', action: 'Open Models',
    description: 'Choose which model fills each role. Managed on the Models screen.' },
]
// ---- GPU report (§11.9 Performance: read-only, with Copy) ----
export interface GpuReport {
  renderer: string; compositing: string; webgl2: boolean; tier: 'A' | 'B' | 'C'; reason: string
}
export const SAMPLE_GPU_REPORT: GpuReport = {
  renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics, D3D11)',
  compositing: 'Hardware accelerated', webgl2: true, tier: 'A',
  reason: 'WebGL2 with float textures detected; full Aperture effects enabled.',
}
export function gpuTierLabel(tier: GpuReport['tier']): string {
  return tier === 'A' ? 'Tier A — full effects' : tier === 'B' ? 'Tier B — reduced effects' : 'Tier C — minimal effects'
}
export function formatGpuReport(r: GpuReport): string {
  return [
    `Renderer: ${r.renderer}`, `Compositing: ${r.compositing}`,
    `WebGL2: ${r.webgl2 ? 'available' : 'unavailable'}`,
    `Tier: ${r.tier}`, `Reason: ${r.reason}`,
  ].join('\n')
}

const RENDERING_OPTIONS: readonly SettingOption[] = [
  { value: 'auto', label: 'Auto' }, { value: 'maximum', label: 'Maximum' },
  { value: 'balanced', label: 'Balanced' }, { value: 'efficient', label: 'Efficient' },
]
const PLACEMENT_OPTIONS: readonly SettingOption[] = [
  { value: 'auto', label: 'Auto' }, { value: 'gpu', label: 'GPU' }, { value: 'cpu', label: 'CPU' },
]

const PERFORMANCE_SETTINGS: readonly SettingDef[] = [
  { key: 'performance.renderingMode', section: 'performance', label: 'Rendering mode', kind: 'select',
    default: 'auto', options: RENDERING_OPTIONS, description: 'How much visual effort SXCLAW spends.' },
  { key: 'performance.balancedOnBattery', section: 'performance', label: 'Balanced on battery', kind: 'toggle',
    default: true, description: 'Use Balanced rendering while on battery.' },
  { key: 'performance.preferHighPerfGpu', section: 'performance', label: 'Prefer high-performance GPU',
    kind: 'toggle', default: false, requiresRelaunch: true, description: 'On laptops with two GPUs, use the faster one.' },
  { key: 'performance.localPlacement', section: 'performance', label: 'Default local model placement',
    kind: 'segmented', default: 'auto', options: PLACEMENT_OPTIONS, description: 'Where local models run by default.' },
  { key: 'performance.yieldGpu', section: 'performance', label: 'Yield the GPU to local models', kind: 'toggle',
    default: true, description: 'Give the GPU to local models while they run.' },
  { key: 'performance.gpuReport', section: 'performance', group: 'Graphics', label: 'GPU report', kind: 'gpu-report',
    description: 'A read-only report of your graphics stack.' },
]
// ---- Disk usage (§11.9 Storage: 48-tick bars, sizes, travelling segment while computing) ----
export interface DiskCategory { id: string; label: string; bytes: number }
export const SAMPLE_DISK_USAGE: readonly DiskCategory[] = [
  { id: 'models', label: 'Models', bytes: 18_400_000_000 },
  { id: 'screenshots', label: 'Screenshots & replays', bytes: 3_200_000_000 },
  { id: 'index', label: 'Index', bytes: 640_000_000 },
  { id: 'logs', label: 'Logs', bytes: 120_000_000 },
]
export const DISK_BAR_TICKS = 48
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB'] as const
  let v = bytes / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u += 1 }
  const unit = units[u] ?? 'KB'
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${unit}`
}
export function diskUsageTotal(cats: readonly DiskCategory[]): number {
  return cats.reduce((sum, c) => sum + Math.max(0, c.bytes), 0)
}
export function diskFillTicks(bytes: number, maxBytes: number, ticks = DISK_BAR_TICKS): number {
  if (maxBytes <= 0 || bytes <= 0) return 0
  return Math.max(1, Math.min(ticks, Math.round((bytes / maxBytes) * ticks)))
}

const STORAGE_RETENTION_OPTIONS: readonly SettingOption[] = [
  { value: '7', label: '7 days' }, { value: '30', label: '30 days' },
  { value: '90', label: '90 days' }, { value: 'forever', label: 'Forever' },
]

const STORAGE_SETTINGS: readonly SettingDef[] = [
  { key: 'storage.cacheLocation', section: 'storage', label: 'Model cache location', kind: 'path',
    default: 'C:\\Users\\you\\AppData\\Roaming\\SXCLAW\\models', description: 'Where downloaded models are stored.' },
  { key: 'storage.diskUsage', section: 'storage', group: 'Disk usage', label: 'Disk usage by category',
    kind: 'disk-usage', description: 'How SXCLAW is using disk space right now.' },
  { key: 'storage.retention', section: 'storage', group: 'Retention', label: 'Screenshot & replay retention',
    kind: 'select', default: '30', options: STORAGE_RETENTION_OPTIONS, description: 'How long to keep screenshots and replays.' },
  { key: 'storage.clearCache', section: 'storage', group: 'Retention', label: 'Clear cache', kind: 'action',
    action: 'Clear cache', confirm: true, description: 'Delete cached files. Models re-download when needed.' },
]
const CHANNEL_OPTIONS: readonly SettingOption[] = [
  { value: 'stable', label: 'Stable' }, { value: 'beta', label: 'Beta' },
]
const LOG_LEVEL_OPTIONS: readonly SettingOption[] = [
  { value: 'error', label: 'Error' }, { value: 'warn', label: 'Warn' },
  { value: 'info', label: 'Info' }, { value: 'debug', label: 'Debug' },
]
export const APP_VERSION = 'SXCLAW 0.9.0 (build 2026.09.28)'

const UPDATES_SETTINGS: readonly SettingDef[] = [
  { key: 'updates.channel', section: 'updates', label: 'Channel', kind: 'segmented', default: 'stable',
    options: CHANNEL_OPTIONS, requiresRelaunch: true, description: 'Which update channel to follow.' },
  { key: 'updates.autoDownload', section: 'updates', label: 'Download updates automatically', kind: 'toggle',
    default: true, description: 'Fetch updates in the background as they ship.' },
  { key: 'updates.releaseNotes', section: 'updates', label: 'Release notes', kind: 'link', action: 'View release notes',
    description: 'See what changed in recent versions.' },
]

const ADVANCED_SETTINGS: readonly SettingDef[] = [
  { key: 'advanced.developerMode', section: 'advanced', label: 'Developer mode', kind: 'toggle', default: false,
    description: 'Add a Raw events tab to the Inspector.' },
  { key: 'advanced.logLevel', section: 'advanced', label: 'Log level', kind: 'select', default: 'info',
    options: LOG_LEVEL_OPTIONS, description: 'How much detail SXCLAW writes to its logs.' },
  { key: 'advanced.openLogs', section: 'advanced', label: 'Logs folder', kind: 'link', action: 'Open logs folder',
    description: 'Open the folder where logs are written.' },
  { key: 'advanced.reset', section: 'advanced', label: 'Reset SXCLAW', kind: 'action', action: 'Reset SXCLAW',
    danger: true, confirmWord: 'reset', description: 'Restore every setting to its default. This can’t be undone.' },
]

const ABOUT_SETTINGS: readonly SettingDef[] = [
  { key: 'about.version', section: 'about', label: 'Version', kind: 'info', default: APP_VERSION,
    description: 'The version of SXCLAW you’re running.' },
  { key: 'about.licences', section: 'about', label: 'Licences', kind: 'link', action: 'View licences',
    description: 'The open-source licences SXCLAW is built on.' },
  { key: 'about.modelLicences', section: 'about', label: 'Local model licences', kind: 'link',
    action: 'View model licences', description: 'Licences for the local models you’ve installed.' },
]
// ---- The full schema: the single source for rows AND palette results (point 18). ----
export const SETTINGS_SCHEMA: readonly SettingDef[] = [
  ...GENERAL_SETTINGS, ...APPEARANCE_SETTINGS, ...NOTIFICATION_SETTINGS, ...SOUND_CUE_SETTINGS,
  ...PRIVACY_SETTINGS, ...COMPUTER_SETTINGS, ...MODELS_SETTINGS, ...PERFORMANCE_SETTINGS,
  ...STORAGE_SETTINGS, ...UPDATES_SETTINGS, ...ADVANCED_SETTINGS, ...ABOUT_SETTINGS,
]

// ---- Keyboard (§11.9 Keyboard: every shortcut, grouped, each with a recorder). ----
export interface ShortcutBinding { id: string; label: string; chord: string }
export interface ShortcutGroup { id: string; label: string; bindings: readonly ShortcutBinding[] }
export const KEYBOARD_GROUPS: readonly ShortcutGroup[] = [
  { id: 'global', label: 'Global', bindings: [
    { id: 'palette', label: 'Command palette', chord: 'Ctrl+K' },
    { id: 'search', label: 'Universal search', chord: 'Ctrl+P' },
    { id: 'settings', label: 'Settings', chord: 'Ctrl+,' },
    { id: 'summon', label: 'Summon SXCLAW', chord: 'Ctrl+Space' },
  ] },
  { id: 'navigation', label: 'Navigation', bindings: [
    { id: 'command-center', label: 'Command Center', chord: 'Ctrl+1' },
    { id: 'tasks', label: 'Tasks', chord: 'Ctrl+2' },
    { id: 'computer', label: 'Computer access', chord: 'Ctrl+3' },
    { id: 'files', label: 'Files', chord: 'Ctrl+4' },
    { id: 'automations', label: 'Automations', chord: 'Ctrl+6' },
  ] },
  { id: 'task', label: 'Task', bindings: [
    { id: 'run', label: 'Run now', chord: 'Ctrl+Enter' },
    { id: 'stop', label: 'Stop', chord: 'Ctrl+.' },
    { id: 'approve', label: 'Approve step', chord: 'Ctrl+Shift+Enter' },
  ] },
  { id: 'editing', label: 'Editing', bindings: [
    { id: 'duplicate', label: 'Duplicate', chord: 'Ctrl+D' },
    { id: 'delete', label: 'Delete', chord: 'Del' },
    { id: 'rename', label: 'Rename', chord: 'F2' },
  ] },
]
export function flattenBindings(groups: readonly ShortcutGroup[]): ShortcutBinding[] {
  return groups.flatMap((g) => g.bindings.map((b) => ({ ...b })))
}

export interface ShortcutConflict { groupId: string; bindingId: string; label: string }
/** The other binding already using `chord`, if any (§11.9: conflicts detected while recording). */
export function findShortcutConflict(
  groups: readonly ShortcutGroup[], chord: string, excludeId: string,
): ShortcutConflict | null {
  const norm = chord.trim().toLowerCase()
  if (!norm) return null
  for (const g of groups) {
    for (const b of g.bindings) {
      if (b.id === excludeId) continue
      if (b.chord.trim().toLowerCase() === norm) return { groupId: g.id, bindingId: b.id, label: b.label }
    }
  }
  return null
}
export function formatShortcutConflict(chord: string, ownerLabel: string): string {
  return `${chord} is used by ${ownerLabel}. Replace it?`
}

/** Rebind one shortcut, returning a fresh groups array (screens hold the working copy). */
export function setBinding(
  groups: readonly ShortcutGroup[], bindingId: string, chord: string,
): ShortcutGroup[] {
  return groups.map((g) => ({
    ...g, bindings: g.bindings.map((b) => (b.id === bindingId ? { ...b, chord } : { ...b })),
  }))
}
export function resetKeyboard(): ShortcutGroup[] {
  return KEYBOARD_GROUPS.map((g) => ({ ...g, bindings: g.bindings.map((b) => ({ ...b })) }))
}
export function exportKeyboard(groups: readonly ShortcutGroup[]): string {
  const flat: Record<string, string> = {}
  for (const b of flattenBindings(groups)) flat[b.id] = b.chord
  return JSON.stringify(flat, null, 2)
}
// ---- Recording a chord from a keydown (§11.9 point 9: "Press keys"; Esc cancels in the UI). ----
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'OS'])
export interface KeyEventLike { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }

function normalizeChordKey(key: string): string | null {
  if (!key) return null
  const map: Record<string, string> = {
    ' ': 'Space', Spacebar: 'Space', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', Delete: 'Del',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  }
  const mapped = map[key]
  if (mapped) return mapped
  if (key.length === 1) return key.toUpperCase()
  return key
}
/** Build a chord like "Ctrl+Shift+K" from a keydown, or null for a lone modifier. */
export function eventToChord(e: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null
  const main = normalizeChordKey(e.key)
  if (!main) return null
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  parts.push(main)
  return parts.join('+')
}
// ---- Values: a flat key→value map layered over the schema defaults. ----
export type SettingsValues = Record<string, SettingValue>
const VALUE_KINDS: ReadonlySet<SettingControlKind> = new Set(['toggle', 'select', 'segmented', 'slider', 'shortcut'])
export function isValueSetting(def: SettingDef): boolean { return VALUE_KINDS.has(def.kind) }

export function defaultSettings(schema: readonly SettingDef[] = SETTINGS_SCHEMA): SettingsValues {
  const out: SettingsValues = {}
  for (const d of schema) if (isValueSetting(d) && d.default !== undefined) out[d.key] = d.default
  return out
}
export function getSettingValue(values: SettingsValues, def: SettingDef): SettingValue | undefined {
  const v = values[def.key]
  return v !== undefined ? v : def.default
}
export function getBool(values: SettingsValues, def: SettingDef): boolean {
  const v = getSettingValue(values, def); return typeof v === 'boolean' ? v : false
}
export function getString(values: SettingsValues, def: SettingDef): string {
  const v = getSettingValue(values, def); return typeof v === 'string' ? v : ''
}
export function getNumber(values: SettingsValues, def: SettingDef): number {
  const v = getSettingValue(values, def); return typeof v === 'number' ? v : 0
}
export function setSetting(values: SettingsValues, key: string, value: SettingValue): SettingsValues {
  return { ...values, [key]: value }
}
export function resetSetting(values: SettingsValues, key: string): SettingsValues {
  if (!(key in values)) return values
  const next = { ...values }
  delete next[key]
  return next
}
export function isNonDefault(def: SettingDef, values: SettingsValues): boolean {
  if (!isValueSetting(def) || def.default === undefined) return false
  const v = values[def.key]
  return v !== undefined && v !== def.default
}
// ---- Relaunch banner (§11.9 Saving) ----
export function changedRelaunchSettings(
  schema: readonly SettingDef[], values: SettingsValues,
): SettingDef[] {
  return schema.filter((d) => d.requiresRelaunch === true && isNonDefault(d, values))
}
export function relaunchBannerLabel(count: number): string {
  if (count <= 0) return ''
  return `${count} ${count === 1 ? 'change applies' : 'changes apply'} after relaunch.`
}

// ---- Section content (§11.9 Setting row + Groups) ----
export function settingsInSection(
  schema: readonly SettingDef[], section: SettingsSection,
): SettingDef[] {
  return schema.filter((d) => d.section === section)
}
export interface SettingGroup { group: string | null; items: SettingDef[] }
/** Split a run of settings into consecutive groups, keeping schema order (§11.9 group headers). */
export function groupSettings(items: readonly SettingDef[]): SettingGroup[] {
  const out: SettingGroup[] = []
  for (const it of items) {
    const g = it.group ?? null
    const last = out[out.length - 1]
    if (last && last.group === g) last.items.push(it)
    else out.push({ group: g, items: [it] })
  }
  return out
}
// ---- Search (§11.9 point 6/7/11: live filter across all sections) ----
export function settingsSearchActive(query: string): boolean { return query.trim().length > 0 }
export function filterSettings(schema: readonly SettingDef[], query: string): SettingDef[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const terms = q.split(/\s+/).filter(Boolean)
  return schema.filter((d) => {
    const hay = `${d.label} ${d.description} ${SETTINGS_SECTION_LABEL[d.section]} ${(d.keywords ?? []).join(' ')}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}
export function searchHasNoMatch(schema: readonly SettingDef[], query: string): boolean {
  return settingsSearchActive(query) && filterSettings(schema, query).length === 0
}
export interface MatchedSection { section: SettingsSection; label: string; items: SettingDef[] }
export function matchesBySection(matches: readonly SettingDef[]): MatchedSection[] {
  return SETTINGS_SECTION_ORDER
    .map((s) => ({ section: s, label: SETTINGS_SECTION_LABEL[s], items: matches.filter((m) => m.section === s) }))
    .filter((g) => g.items.length > 0)
}

export interface HighlightPart { text: string; hit: boolean }
/** Split `text` into highlighted/plain runs where any query term matches (§11.9 point 2). */
export function splitHighlight(text: string, query: string): HighlightPart[] {
  const q = query.trim().toLowerCase()
  if (!q) return [{ text, hit: false }]
  const terms = Array.from(new Set(q.split(/\s+/).filter(Boolean)))
  const lower = text.toLowerCase()
  const marks = new Array<boolean>(text.length).fill(false)
  for (const term of terms) {
    let from = 0
    for (;;) {
      const idx = lower.indexOf(term, from)
      if (idx < 0) break
      for (let i = idx; i < idx + term.length; i += 1) marks[i] = true
      from = idx + term.length
    }
  }
  const parts: HighlightPart[] = []
  let i = 0
  while (i < text.length) {
    const hit = marks[i] === true
    let j = i
    while (j < text.length && (marks[j] === true) === hit) j += 1
    parts.push({ text: text.slice(i, j), hit })
    i = j
  }
  return parts.length > 0 ? parts : [{ text, hit: false }]
}
// ---- Palette (§11.9 point 3; §12.2 Setting result) ----
export interface SettingsPaletteEntry { key: string; title: string; section: SettingsSection; sectionLabel: string }
export function settingsPaletteEntries(schema: readonly SettingDef[] = SETTINGS_SCHEMA): SettingsPaletteEntry[] {
  return schema
    .filter((d) => d.kind !== 'info')
    .map((d) => ({ key: d.key, title: d.label, section: d.section, sectionLabel: SETTINGS_SECTION_LABEL[d.section] }))
}

// ---- Responsive (§11.9 point 13: under 1280 the section list becomes a dropdown) ----
export const SECTION_LIST_DROPDOWN_AT = 1280
export function sectionListIsDropdown(width: number): boolean { return width < SECTION_LIST_DROPDOWN_AT }

// ---- Keyboard (§11.9 point 14) ----
export type SettingsShortcut = 'open' | 'search'
export function matchSettingsShortcut(key: string, ctrlOrMeta: boolean): SettingsShortcut | null {
  if (ctrlOrMeta && key === ',') return 'open'
  if (ctrlOrMeta && (key === 'f' || key === 'F')) return 'search'
  return null
}
/** Move the section-list selection with Up/Down, clamping at the ends. */
export function moveSectionSelection(
  order: readonly SettingsSection[], current: SettingsSection, dir: 1 | -1,
): SettingsSection {
  const i = order.indexOf(current)
  if (i === -1) return order[0] ?? current
  const next = Math.max(0, Math.min(order.length - 1, i + dir))
  return order[next] ?? current
}

// ---- Saved confirmation + motion (§11.9 Saving, point 7) ----
export const SETTINGS_SAVED_MS = 1200
export const SETTINGS_SAVED_FADE_MS = 220
export const SETTINGS_SECTION_FADE_MS = 140
export const SETTINGS_EMPTY_SEARCH_HINT = 'No settings match. Try the command palette for actions.'
