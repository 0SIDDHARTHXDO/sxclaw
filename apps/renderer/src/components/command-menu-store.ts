/**
 * command-menu-store — open-state for the GLOBAL command menu (⌘K / Ctrl+K).
 *
 * This is deliberately separate from the CODE palette's `command-palette-store`
 * (Ctrl+Shift+P, scoped to the editor): the shell menu covers section
 * navigation, view toggles and the details-panel tabs, and only mounts outside
 * the CODE section. Both, however, share the one pure fuzzy matcher in
 * `code/command-registry.ts` — there is no second matching implementation.
 */

import { create } from 'zustand'

interface CommandMenuState {
  readonly open: boolean
  openMenu: () => void
  closeMenu: () => void
  toggleMenu: () => void
}

export const useCommandMenu = create<CommandMenuState>((set) => ({
  open: false,
  openMenu: () => set({ open: true }),
  closeMenu: () => set({ open: false }),
  toggleMenu: () => set((state) => ({ open: !state.open }))
}))
