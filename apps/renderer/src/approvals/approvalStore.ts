/**
 * The ONE owner of consent requests in the renderer.
 *
 * Previously the approval queues lived in useChat and the dialogs in ChatPane —
 * both mounted only in the Agent section. Leaving Agent while a prompt was pending
 * made the request unanswerable (the main process kept waiting), and the new
 * Environment → Available install action can raise a consent from Settings, where
 * ChatPane is not mounted at all. This store subscribes once at the app shell and
 * is the single place a response can be produced from.
 */

import type {
  BatchConfirmationRequest,
  ConfirmationRequest,
  PermissionGrantScope
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { toSxError, type SxError } from '@openassist/shared-contracts'

interface ApprovalStore {
  approvalQueue: readonly ConfirmationRequest[]
  batchQueue: readonly BatchConfirmationRequest[]
  error: SxError | null
  /** Called once by the shell; returns the unsubscribe pair. */
  subscribe: () => () => void
  respondToApproval: (approved: boolean, grantScope?: PermissionGrantScope | null) => Promise<void>
  respondToBatch: (approvedItemIds: readonly string[], grantScope?: PermissionGrantScope | null) => Promise<void>
  dismissError: () => void
}

export const useApprovalStore = create<ApprovalStore>()((set, get) => ({
  approvalQueue: [],
  batchQueue: [],
  error: null,

  subscribe: () => {
    const offSingle = window.desktopApi.approvals.onRequest((request) => {
      set((state) => ({ approvalQueue: [...state.approvalQueue, request] }))
    })
    const offBatch = window.desktopApi.approvals.onBatchRequest((request) => {
      set((state) => ({ batchQueue: [...state.batchQueue, request] }))
    })
    return () => {
      offSingle()
      offBatch()
    }
  },

  respondToApproval: async (approved, grantScope = null) => {
    const request = get().approvalQueue[0]
    if (request === undefined) return
    set((state) => ({ approvalQueue: state.approvalQueue.slice(1) }))
    const result = await window.desktopApi.approvals.respond({
      requestId: request.id,
      response: approved ? 'approve' : 'deny',
      // Only an approval can carry a remembered scope; a denial never does.
      ...(approved && grantScope !== null ? { grantScope } : {})
    })
    if (!result.ok) set({ error: toSxError(result.error) })
  },

  respondToBatch: async (approvedItemIds, grantScope = null) => {
    const request = get().batchQueue[0]
    if (request === undefined) return
    set((state) => ({ batchQueue: state.batchQueue.slice(1) }))
    // An empty checked set is a denial — never send an approve that approves nothing.
    const result = approvedItemIds.length === 0
      ? await window.desktopApi.approvals.respondBatch({ kind: 'batch', requestId: request.id, response: 'deny' })
      : await window.desktopApi.approvals.respondBatch({
          kind: 'batch',
          requestId: request.id,
          response: 'approve',
          approvedItemIds: [...approvedItemIds],
          ...(grantScope !== null ? { grantScope } : {})
        })
    if (!result.ok) set({ error: toSxError(result.error) })
  },

  dismissError: () => set({ error: null })
}))
