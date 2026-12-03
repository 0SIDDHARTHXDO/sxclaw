/**
 * Session I — visual designer renderer state.
 *
 * The store holds only main-process truth: detected capabilities, the current
 * source document with its revision, selection, viewport and transient UI mode.
 * Every source edit is a main-process model operation with a base revision.
 */

import { create } from 'zustand'
import type { DesignerCapabilities, DesignerDocument, DesignerOperation } from '@openassist/shared-contracts'
import { useCodeStore } from './code-store'

export type DesignerMode = 'design' | 'split' | 'source'
export type DesignerViewport = 'responsive' | 'wide' | 'desktop' | 'tablet' | 'mobile'

export const VIEWPORT_WIDTHS: Readonly<Record<Exclude<DesignerViewport, 'responsive'>, number>> = {
  wide: 1_440,
  desktop: 1_200,
  tablet: 820,
  mobile: 390
}

interface DesignerState {
  open: boolean
  capabilities: DesignerCapabilities | null
  capabilitiesLoading: boolean
  document: DesignerDocument | null
  selectedId: string | null
  mode: DesignerMode
  viewport: DesignerViewport
  zoom: number
  busy: boolean
  error: string | null
  notice: string | null
  loadCapabilities: () => Promise<void>
  openPath: (path: string) => Promise<void>
  openOverlay: () => void
  closeOverlay: () => void
  closeDocument: () => Promise<void>
  discardDocument: () => Promise<void>
  select: (id: string | null) => void
  setMode: (mode: DesignerMode) => void
  setViewport: (viewport: DesignerViewport) => void
  setZoom: (zoom: number) => void
  edit: (operation: DesignerOperation) => Promise<void>
  undo: () => Promise<void>
  redo: () => Promise<void>
  save: () => Promise<void>
  clearNotice: () => void
  resetForWorkspace: () => void
}

const messageOf = (error: { code: string; message: string }): string => `${error.code}: ${error.message}`
let workspaceEpoch = 0
let operationSequence = 0
let capabilitySequence = 0
let overlaySequence = 0
const scope = (channel: 'document' | 'capabilities'): (() => boolean) => {
  const epoch = workspaceEpoch
  const path = useCodeStore.getState().workspace?.path ?? null
  const ticket = channel === 'document' ? ++operationSequence : ++capabilitySequence
  return () => epoch === workspaceEpoch && path === (useCodeStore.getState().workspace?.path ?? null) &&
    ticket === (channel === 'document' ? operationSequence : capabilitySequence)
}
const caughtMessage = (caught: unknown): string => caught instanceof Error ? caught.message : String(caught)

const closeCurrent = async (discard: boolean): Promise<void> => {
  const state = useDesignerStore.getState()
  if (state.busy) return
  if (!discard && state.document?.dirty === true) {
    useDesignerStore.setState({ error: 'Save or discard the designer changes before closing the document.' })
    return
  }
  const current = scope('document')
  useDesignerStore.setState({ busy: true, error: null })
  try {
    if (state.document !== null) {
      const result = await window.desktopApi.designer.close({ documentId: state.document.id })
      if (!current()) return
      if (!result.ok) { useDesignerStore.setState({ error: messageOf(result.error) }); return }
    }
    if (current()) useDesignerStore.setState({ document: null, open: false, selectedId: null, error: null, notice: null })
  } catch (caught) {
    if (current()) useDesignerStore.setState({ error: caughtMessage(caught) })
  } finally {
    if (current()) useDesignerStore.setState({ busy: false })
  }
}

export const useDesignerStore = create<DesignerState>((set, get) => ({
  open: false,
  capabilities: null,
  capabilitiesLoading: false,
  document: null,
  selectedId: null,
  mode: 'design',
  viewport: 'responsive',
  zoom: 1,
  busy: false,
  error: null,
  notice: null,

  loadCapabilities: async () => {
    const current = scope('capabilities')
    set({ capabilitiesLoading: true, error: null })
    try {
      const result = await window.desktopApi.designer.detect()
      if (!current()) return
      set({ capabilitiesLoading: false, capabilities: result.ok ? result.data : null, error: result.ok ? null : messageOf(result.error) })
    } catch (caught) {
      if (!current()) return
      set({ capabilitiesLoading: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  },

  openPath: async (path) => {
    if (get().busy) return
    if (get().document?.dirty === true) {
      set({ error: 'Save or discard the current designer changes before opening another document.' })
      return
    }
    set({ busy: true, error: null, notice: null })
    const current = scope('document')
    const overlay = overlaySequence
    try {
      const previous = get().document
      if (previous !== null) {
        const closed = await window.desktopApi.designer.close({ documentId: previous.id })
        if (!current()) return
        if (!closed.ok) { set({ busy: false, error: messageOf(closed.error) }); return }
        set({ document: null, selectedId: null })
      }
      const result = await window.desktopApi.designer.open({ path })
      if (!current()) {
        if (result.ok) void window.desktopApi.designer.close({ documentId: result.data.id }).catch(() => undefined)
        return
      }
      if (!result.ok) {
        set({ busy: false, error: messageOf(result.error), document: null, open: false })
        return
      }
      set({
        busy: false,
        document: result.data,
        open: overlay === overlaySequence,
        selectedId: result.data.rootIds[0] ?? result.data.components[0]?.id ?? null,
        mode: 'design',
        error: null,
        notice: null
      })
    } catch (caught) {
      if (!current()) return
      set({ busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  },

  openOverlay: () => set({ open: true }),
  closeOverlay: () => { overlaySequence += 1; set({ open: false }) },

  closeDocument: () => closeCurrent(false),
  discardDocument: () => closeCurrent(true),

  select: (id) => set({ selectedId: id }),
  setMode: (mode) => set({ mode }),
  setViewport: (viewport) => set({ viewport }),
  setZoom: (zoom) => set({ zoom: Math.min(1.5, Math.max(0.5, Math.round(zoom * 100) / 100)) }),

  edit: async (operation) => {
    const document = get().document
    if (document === null || get().busy) return
    const current = scope('document')
    set({ busy: true, error: null, notice: null })
    try {
      const result = await window.desktopApi.designer.edit({
        documentId: document.id,
        baseRevision: document.revision,
        operation
      })
      if (!current()) return
      if (!result.ok) set({ busy: false, error: messageOf(result.error) })
      else {
        set({
          busy: false,
          document: result.data,
          selectedId: result.data.components.some((component) => component.id === get().selectedId)
            ? get().selectedId
            : result.data.rootIds[0] ?? null
        })
      }
    } catch (caught) {
      if (!current()) return
      set({ busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  },

  undo: async () => {
    const document = get().document
    if (document === null || get().busy || !document.canUndo) return
    const current = scope('document')
    set({ busy: true, error: null })
    try {
      const result = await window.desktopApi.designer.undo({ documentId: document.id, baseRevision: document.revision })
      if (!current()) return
      if (!result.ok) set({ busy: false, error: messageOf(result.error) })
      else set({ busy: false, document: result.data })
    } catch (caught) {
      if (!current()) return
      set({ busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  },

  redo: async () => {
    const document = get().document
    if (document === null || get().busy || !document.canRedo) return
    const current = scope('document')
    set({ busy: true, error: null })
    try {
      const result = await window.desktopApi.designer.redo({ documentId: document.id, baseRevision: document.revision })
      if (!current()) return
      if (!result.ok) set({ busy: false, error: messageOf(result.error) })
      else set({ busy: false, document: result.data })
    } catch (caught) {
      if (!current()) return
      set({ busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  },

  save: async () => {
    const document = get().document
    if (document === null || get().busy) return
    const current = scope('document')
    set({ busy: true, error: null, notice: null })
    try {
      const result = await window.desktopApi.designer.save({
        documentId: document.id,
        expectedRevision: document.revision,
        dirtyPaths: Object.keys(useCodeStore.getState().dirty)
      })
      if (!current()) return
      if (!result.ok) {
        set({ busy: false, error: messageOf(result.error) })
        return
      }
      set({ busy: false, document: result.data.document, notice: 'Designer changes saved to source.' })
      await useCodeStore.getState().reloadFile(result.data.document.path)
    } catch (caught) {
      if (!current()) return
      set({ busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  },

  clearNotice: () => set({ notice: null, error: null }),

  resetForWorkspace: () => {
    workspaceEpoch += 1
    const document = get().document
    if (document !== null) void window.desktopApi.designer.close({ documentId: document.id }).catch(() => undefined)
    set({
      open: false,
      capabilities: null,
      capabilitiesLoading: false,
      document: null,
      selectedId: null,
      mode: 'design',
      viewport: 'responsive',
      zoom: 1,
      busy: false,
      error: null,
      notice: null
    })
  }
}))

// Invalidate even when the CODE view is unmounted, including A -> B -> A.
useCodeStore.subscribe((state, previous) => {
  if ((state.workspace?.path ?? null) !== (previous.workspace?.path ?? null)) useDesignerStore.getState().resetForWorkspace()
})
