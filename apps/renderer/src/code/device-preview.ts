import type { AndroidViewTree } from '@openassist/shared-contracts'
export interface DeviceFrame { layout?: AndroidViewTree | undefined; base64: string; bytes: number; capturedAt: number }
export interface DevicePreviewState {
  serial: string | null
  live: boolean
  busy: boolean
  visible: boolean
  frame: DeviceFrame | null
  error: string | null
}

/** One capture at a time; device changes and hidden views invalidate late frames. */
export function createDevicePreview(capture: (serial: string) => Promise<DeviceFrame>, publish: (state: DevicePreviewState) => void, intervalMs = 2_000) {
  let state: DevicePreviewState = { serial: null, live: false, busy: false, visible: true, frame: null, error: null }
  let generation = 0
  let disposed = false
  let pending = false
  let inFlight = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const emit = (): void => { if (!disposed) publish({ ...state }) }
  const cancelTimer = (): void => { clearTimeout(timer); timer = undefined }
  const invalidate = (): void => { generation++; pending = false; cancelTimer() }
  const refresh = async (): Promise<void> => {
    if (disposed || state.serial === null) return
    if (!state.visible) { pending = true; return }
    if (inFlight) { pending = true; return }
    cancelTimer()
    inFlight = true
    const epoch = generation
    const serial = state.serial
    state = { ...state, busy: true, error: null }; emit()
    try {
      const frame = await capture(serial)
      if (!disposed && epoch === generation) { state = { ...state, frame }; emit() }
    } catch (cause) {
      if (!disposed && epoch === generation) {
        state = { ...state, live: false, error: cause instanceof Error ? cause.message : 'Device capture failed.' }; emit()
      }
    } finally {
      inFlight = false
      if (!disposed) {
        state = { ...state, busy: false }; emit()
        if (pending) { pending = false; void refresh() }
        else if (state.live && state.visible && state.serial !== null) timer = setTimeout(() => void refresh(), intervalMs)
      }
    }
  }
  return {
    select(serial: string | null): void {
      if (disposed || serial === state.serial) return
      invalidate()
      state = { ...state, serial, live: false, frame: null, error: null }; emit()
    },
    present(serial: string, frame: DeviceFrame) {
      if (disposed || !state.visible || state.serial !== serial) return
      invalidate()
      state = { ...state, frame, live: false, error: null }
      emit()
    },
    refresh,
    setLive(live: boolean): void {
      if (disposed || state.serial === null) return
      invalidate()
      state = { ...state, live, error: null }; emit()
      if (live) void refresh()
    },
    setVisible(visible: boolean): void {
      if (disposed || visible === state.visible) return
      const requested = pending
      invalidate()
      if (!visible) pending = requested
      state = { ...state, visible }; emit()
      if (visible && (state.live || requested)) void refresh()
    },
    clear(): void {
      invalidate(); state = { ...state, live: false, frame: null, error: null }; emit()
    },
    dispose(): void { disposed = true; invalidate() }
  }
}
