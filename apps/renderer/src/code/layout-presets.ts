/**
 * Practical named layouts for the code workspace.
 *
 * A preset is only a saved combination of EXISTING real panels/widths — no hidden
 * feature is implied. Applying one persists through the normal workspace UI state;
 * any manual resize/toggle clears the preset label (see code-store).
 */

import type { CodeLayoutPreset } from '@openassist/shared-contracts'
import type { ActivityTab, BottomTab, WorkspaceProfile } from './workspace-profile'

export interface LayoutPresetValues {
  readonly sidebarTab: ActivityTab
  readonly sidebarSide: 'left' | 'right'
  readonly sidebarWidth: number
  readonly sidebarCollapsed: boolean
  readonly bottomCollapsed: boolean
  readonly bottomHeight: number
  readonly bottomTab: BottomTab
  readonly aiDockCollapsed: boolean
  readonly aiDockWidth: number
}

export const LAYOUT_PRESETS: Readonly<Record<CodeLayoutPreset, LayoutPresetValues>> = {
  default: {
    sidebarSide: 'left', sidebarTab: 'explorer', sidebarWidth: 272, sidebarCollapsed: false,
    bottomCollapsed: true, bottomHeight: 260, bottomTab: 'terminal',
    aiDockCollapsed: true, aiDockWidth: 400
  },
  coding: {
    sidebarSide: 'left', sidebarTab: 'explorer', sidebarWidth: 224, sidebarCollapsed: false,
    bottomCollapsed: true, bottomHeight: 260, bottomTab: 'terminal',
    aiDockCollapsed: false, aiDockWidth: 320
  },
  desktop: {
    sidebarSide: 'left', sidebarTab: 'explorer', sidebarWidth: 224, sidebarCollapsed: false,
    bottomCollapsed: true, bottomHeight: 220, bottomTab: 'build',
    aiDockCollapsed: false, aiDockWidth: 320
  },
  review: {
    sidebarSide: 'left', sidebarTab: 'git', sidebarWidth: 300, sidebarCollapsed: false,
    bottomCollapsed: false, bottomHeight: 240, bottomTab: 'problems',
    aiDockCollapsed: true, aiDockWidth: 380
  },
  android: {
    sidebarSide: 'left', sidebarTab: 'android', sidebarWidth: 320, sidebarCollapsed: false,
    bottomCollapsed: false, bottomHeight: 280, bottomTab: 'build',
    aiDockCollapsed: true, aiDockWidth: 380
  },
  flutter: {
    sidebarSide: 'left', sidebarTab: 'debug', sidebarWidth: 320, sidebarCollapsed: false,
    bottomCollapsed: false, bottomHeight: 260, bottomTab: 'build',
    aiDockCollapsed: true, aiDockWidth: 380
  },
  focus: {
    sidebarSide: 'left', sidebarTab: 'explorer', sidebarWidth: 272, sidebarCollapsed: true,
    bottomCollapsed: true, bottomHeight: 260, bottomTab: 'terminal',
    aiDockCollapsed: true, aiDockWidth: 400
  }
}

export const LAYOUT_PRESET_IDS: readonly CodeLayoutPreset[] = ['default', 'coding', 'desktop', 'review', 'android', 'flutter', 'focus']

export function layoutPresetValues(preset: CodeLayoutPreset): LayoutPresetValues {
  return LAYOUT_PRESETS[preset]
}

/** First-open defaults only. Never replace a user's saved workspace layout. */
export function initialWorkspaceLayout(profile: WorkspaceProfile): LayoutPresetValues {
  if (profile.kinds.length === 1 && profile.hasAndroid) return { ...LAYOUT_PRESETS.android, aiDockCollapsed: false }
  if (profile.kinds.length === 1 && profile.hasFlutter) return { ...LAYOUT_PRESETS.flutter, aiDockCollapsed: false }
  if (profile.hasNative || profile.hasDotnet) return LAYOUT_PRESETS.desktop
  return LAYOUT_PRESETS.coding
}
