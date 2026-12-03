/**
 * Command palette open-state store (FR-CODE-062).
 *
 * A one-purpose Zustand store mirroring the patch/settings-store idiom, so any
 * surface (a keyboard shortcut, a top-bar button) can open the palette without
 * prop-drilling. It holds ONLY the open flag — the command list is derived
 * fresh from the live stores each render by the palette component.
 */

import { create } from 'zustand'

interface CommandPaletteState {
  readonly open: boolean
  readonly openPalette: () => void
  readonly closePalette: () => void
  readonly toggle: () => void
}

export const useCommandPalette = create<CommandPaletteState>((set) => ({
  open: false,
  openPalette: () => set({ open: true }),
  closePalette: () => set({ open: false }),
  toggle: () => set((state) => ({ open: !state.open }))
}))
