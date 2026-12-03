/**
 * Session J — pending extension user prompts.
 *
 * A host waits for a real renderer answer through typed IPC. Requests are queued
 * per window; a cancelled dialog answers null, never a fabricated selection.
 */

import type { ExtensionUiRequest, ExtensionUiResponseInput } from '@openassist/shared-contracts'
import { create } from 'zustand'

interface PromptStore {
  requests: readonly ExtensionUiRequest[]
  active: () => ExtensionUiRequest | null
  respond: (input: ExtensionUiResponseInput) => Promise<boolean>
  validate: (requestId: string, value: string) => Promise<string | null>
  start: () => () => void
  reset: () => void
}

let unsubscribe: (() => void) | null = null

export const useExtensionPromptStore = create<PromptStore>((set, get) => ({
  requests: [],

  active: () => get().requests[0] ?? null,

  respond: async (input) => {
    const result = await window.desktopApi.extensions.respondUi(input)
    if (!result.ok) return false
    set((state) => ({ requests: state.requests.filter((request) => request.requestId !== input.requestId) }))
    return true
  },

  validate: async (requestId, value) => {
    const result = await window.desktopApi.extensions.validateUiInput({ requestId, value })
    return result.ok ? result.data.message : `Validation failed: ${result.error.message}`
  },

  start: () => {
    if (unsubscribe !== null) return unsubscribe
    const stop = window.desktopApi.extensions.onUiRequest((request) => {
      set((state) => state.requests.some((entry) => entry.requestId === request.requestId)
        ? state
        : { requests: [...state.requests.slice(0, 8), request] })
    })
    const stopCancel = window.desktopApi.extensions.onUiCancel((requestId) => {
      set((state) => ({ requests: state.requests.filter((entry) => entry.requestId !== requestId) }))
    })
    unsubscribe = () => {
      stop()
      stopCancel()
      unsubscribe = null
    }
    return unsubscribe
  },

  reset: () => set({ requests: [] })
}))
