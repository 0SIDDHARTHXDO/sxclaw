import type {
  Language,
  PrimarySection,
  PromptOrigin,
  RightTab,
  RunsStatusFilter,
  RunsEventFilter,
  ShellPreferencesPatch,
  Theme
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { clampPanelSize } from './panel-size'

let pendingPatch: ShellPreferencesPatch | undefined
let persistenceTimer: number | undefined

function persistShellPreferences(patch: ShellPreferencesPatch): void {
  pendingPatch = { ...pendingPatch, ...patch }
  window.clearTimeout(persistenceTimer)
  const flush = (): void => {
    const update = pendingPatch
    pendingPatch = undefined
    if (update) void window.desktopApi.preferences.updateShell(update).catch(() => undefined)
  }
  // A section switch can be followed immediately by reload. Only debounce layout edits.
  if (patch.primarySection) flush()
  else persistenceTimer = window.setTimeout(flush, 150)
}

export type ComputerTab = 'home' | 'skills' | 'schedules' | 'adapters' | 'channels' | 'cloud'

export interface PendingPrompt {
  readonly text: string
  readonly origin: PromptOrigin
}

interface ShellState {
  pendingPrompt: PendingPrompt | null
  insertPrompt: (prompt: PendingPrompt) => void
  clearPendingPrompt: () => void
  primarySection: PrimarySection
  computerTab: ComputerTab
  setComputerTab: (tab: ComputerTab) => void
  openPanel: (tab: Exclude<RightTab, 'code' | 'debug'>) => void
  rightTab: RightTab
  rightPanelWidth: number
  rightPanelCollapsed: boolean
  previewRequest: { origin: string; expires: number } | null
  operatorSettingsCollapsed: boolean
  navigatorCollapsed: boolean
  runsStatusFilter: RunsStatusFilter
  runsEventFilter: RunsEventFilter
  runsTaskFilter: string | null
  shortcutSheetOpen: boolean
  scheduleComposeIntent: boolean
  skillInstallIntent: boolean
  /**
   * True while the shared model-setup dialog is open. Every "Set up a model"
   * affordance in the shell (Agent composer, status card, CODE dock and agent)
   * raises THIS flag, so the connect-provider flow is one real surface with one
   * registration path instead of a dead label or four divergent panels.
   */
  modelSetupOpen: boolean
  /** Resolved theme actually painted (dark/light). */
  theme: 'dark' | 'light'
  /** Persisted dark/light/system preference. */
  themePreference: Theme
  language: Language
  hydrated: boolean
  hydrate: () => Promise<void>
  setPrimarySection: (section: PrimarySection) => void
  setRightTab: (tab: RightTab) => void
  setRightPanelWidth: (width: number) => void
  toggleRightPanel: () => void
  toggleNavigator: () => void
  setRunsStatusFilter: (filter: RunsStatusFilter) => void
  setRunsEventFilter: (filter: RunsEventFilter) => void
  setRunsTaskFilter: (taskId: string | null) => void
  setShortcutSheet: (open: boolean) => void
  setScheduleComposeIntent: (open: boolean) => void
  setSkillInstallIntent: (open: boolean) => void
  openModelSetup: () => void
  closeModelSetup: () => void
  setThemePreference: (theme: Theme) => void
  setResolvedTheme: (theme: 'dark' | 'light') => void
  toggleTheme: () => void
  toggleLanguage: () => void
}

export const useShellStore = create<ShellState>((set) => ({
  pendingPrompt: null,
  /** Task and tutorial cards only fill the composer; the user still presses send. */
  insertPrompt: (pendingPrompt) => set({ pendingPrompt, primarySection: 'agent' }),
  clearPendingPrompt: () => set({ pendingPrompt: null }),
  primarySection: 'agent',
  computerTab: 'home',
  setComputerTab: (computerTab) => set({ computerTab }),
  openPanel: (tab) => {
    if (tab === 'home' || tab === 'skills' || tab === 'schedules' || tab === 'adapters' || tab === 'channels') {
      set({ primarySection: 'computer', computerTab: tab })
      persistShellPreferences({ primarySection: 'computer' })
      return
    }
    const destination = { primarySection: 'agent' as const, rightTab: tab, rightPanelCollapsed: false }
    set(destination)
    persistShellPreferences(destination)
  },
  rightTab: 'home',
  rightPanelWidth: 380,
  rightPanelCollapsed: false,
  previewRequest: null,
  operatorSettingsCollapsed: false,
  navigatorCollapsed: false,
  runsStatusFilter: 'all',
  runsEventFilter: 'all',
  runsTaskFilter: null,
  // Transient UI: the keyboard shortcut sheet (§49.1 #7). Not persisted or hydrated.
  shortcutSheetOpen: false,
  // Transient intent: the Command Line's "New scheduled task" row (§397 superset
  // law) sets this so SchedulesPanel opens its create dialog the moment it mounts.
  // The panel lazy-mounts with the Schedules tab, so a plain event would be missed —
  // this flag survives the tab switch and the panel clears it on read. Not persisted.
  scheduleComposeIntent: false,
  // Transient intent: the Command Line's "Install skill" row (§397) opens the Skills
  // tab and raises this so the lazy-mounted SkillsPanel opens its install dialog on
  // mount, then clears it (same one-shot discipline as the others). Not persisted.
  skillInstallIntent: false,
  // Not persisted: a dialog is a momentary surface, never a restored one.
  modelSetupOpen: false,
  theme: 'dark',
  themePreference: 'dark',
  language: 'en',
  hydrated: false,
  hydrate: async () => {
    const result = await window.desktopApi.preferences.getShell()
    // navigatorCollapsed is an optional (migration-safe) preference; normalize a
    // missing value to false so the store field stays a concrete boolean.
    if (result.ok) set({
      ...result.data,
      // A width persisted by an older build (or an odd drag) can exceed the usable
      // range — the panel then outran the window and the Settings panel got cut at
      // the screen edge. Clamp on load, not just on drag.
      rightPanelWidth: clampPanelSize(result.data.rightPanelWidth, 320, 680),
      theme: result.data.theme === 'system'
        ? (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
        : result.data.theme,
      themePreference: result.data.theme,
      navigatorCollapsed: result.data.navigatorCollapsed ?? false,
      runsStatusFilter: result.data.runsStatusFilter ?? 'all',
      runsEventFilter: result.data.runsEventFilter ?? 'all',
      runsTaskFilter: result.data.runsTaskFilter ?? null,
      hydrated: true
    })
    else set({ hydrated: true })
  },
  setPrimarySection: (primarySection) => {
    set({ primarySection, ...(primarySection !== 'operator' && {previewRequest:null}) })
    persistShellPreferences({ primarySection })
  },
  setRightTab: (rightTab) => {
    set({ rightTab })
    persistShellPreferences({ rightTab })
  },
  setRightPanelWidth: (requestedWidth) => {
    const rightPanelWidth = clampPanelSize(requestedWidth, 320, 680)
    set({ rightPanelWidth })
    persistShellPreferences({ rightPanelWidth })
  },
  toggleRightPanel: () => set((state) => {
    const rightPanelCollapsed = !state.rightPanelCollapsed
    persistShellPreferences({ rightPanelCollapsed })
    return { rightPanelCollapsed }
  }),
  toggleNavigator: () => set((state) => {
    if (state.primarySection === 'operator') return { operatorSettingsCollapsed: !state.operatorSettingsCollapsed }
    const navigatorCollapsed = !state.navigatorCollapsed
    persistShellPreferences({ navigatorCollapsed })
    return { navigatorCollapsed }
  }),
  setRunsStatusFilter: (runsStatusFilter) => set(() => {
    persistShellPreferences({ runsStatusFilter })
    return { runsStatusFilter }
  }),
  setRunsEventFilter: (runsEventFilter) => set(() => {
    persistShellPreferences({ runsEventFilter })
    return { runsEventFilter }
  }),
  setRunsTaskFilter: (runsTaskFilter) => set(() => {
    persistShellPreferences({ runsTaskFilter })
    return { runsTaskFilter }
  }),
  setShortcutSheet: (shortcutSheetOpen) => set({ shortcutSheetOpen }),
  setScheduleComposeIntent: (scheduleComposeIntent) => set({ scheduleComposeIntent }),
  setSkillInstallIntent: (skillInstallIntent) => set({ skillInstallIntent }),
  openModelSetup: () => set({ modelSetupOpen: true }),
  closeModelSetup: () => set({ modelSetupOpen: false }),
  setThemePreference: (themePreference) => set((state) => {
    persistShellPreferences({ theme: themePreference })
    const resolved = themePreference === 'system'
      ? (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : themePreference
    return { themePreference, theme: resolved }
  }),
  setResolvedTheme: (theme) => set({ theme }),
  toggleTheme: () => set((state) => {
    const theme = state.theme === 'dark' ? 'light' : 'dark'
    persistShellPreferences({ theme })
    return { theme, themePreference: theme }
  }),
  toggleLanguage: () => set((state) => {
    const language = state.language === 'en' ? 'hi' : 'en'
    persistShellPreferences({ language })
    return { language }
  })
}))

export type { PrimarySection, RightTab }
