/**
 * Native-window state for the CODE project library (Session H).
 *
 * This is display/focus state only. Every security-sensitive operation still
 * resolves the caller from the IPC sender in main; the store never sends its
 * own window id as authority.
 */

import { create } from 'zustand'
import type { WindowInfo } from '@openassist/shared-contracts'
import { useCodeStore } from './code-store'

interface WindowStore {
  windows: readonly WindowInfo[]
  currentWindowId: string | null
  loading: boolean
  error: string | null
  load: () => Promise<void>
  start: () => () => void
  openNew: (path: string) => Promise<{ opened: boolean; focusedExisting: boolean; error: string | null }>
  focus: (windowId: string) => Promise<void>
  reveal: (path: string) => Promise<string | null>
}

export const useWindowStore = create<WindowStore>((set, get) => {
  let unsubscribe: (() => void) | null = null
  return {
    windows: [],
    currentWindowId: null,
    loading: false,
    error: null,

    load: async () => {
      set({ loading: true })
      try {
        const result = await window.desktopApi.window.getState()
        if (result.ok) {
          set({
            windows: result.data.windows,
            currentWindowId: result.data.currentWindowId,
            loading: false,
            error: null
          })
        } else {
          set({ loading: false, error: result.error.message })
        }
      } catch (caught) {
        set({ loading: false, error: caught instanceof Error ? caught.message : String(caught) })
      }
    },

    start: () => {
      if (unsubscribe !== null) return unsubscribe
      void get().load()
      unsubscribe = window.desktopApi.window.onEvent((event) => {
        set({ windows: event.windows })
        // Another window may have opened/closed a project. Refresh the shared
        // recents WITHOUT changing this window's working folder.
        void window.desktopApi.codefs.getState().then((result) => {
          if (result.ok) useCodeStore.getState().applyState(result.data)
        }).catch(() => undefined)
        // A window that just opened may not be in this renderer's first read.
        if (get().currentWindowId === null) void get().load()
      })
      return () => {
        unsubscribe?.()
        unsubscribe = null
      }
    },

    openNew: async (path) => {
      try {
        const result = await window.desktopApi.window.openNew({ path })
        if (!result.ok) return { opened: false, focusedExisting: false, error: result.error.message }
        await get().load()
        return {
          opened: result.data.opened,
          focusedExisting: result.data.focusedExisting,
          error: null
        }
      } catch (caught) {
        return {
          opened: false,
          focusedExisting: false,
          error: caught instanceof Error ? caught.message : String(caught)
        }
      }
    },

    focus: async (windowId) => {
      const result = await window.desktopApi.window.focus({ windowId }).catch(() => null)
      if (result !== null && !result.ok) set({ error: result.error.message })
      await get().load()
    },

    reveal: async (path) => {
      const result = await window.desktopApi.window.reveal({ path }).catch(() => null)
      if (result === null) return 'The project folder could not be revealed.'
      if (!result.ok) return result.error.message
      return null
    }
  }
})
