import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDevicePreview, type DeviceFrame, type DevicePreviewState } from './device-preview'

const frame = (value: string): DeviceFrame => ({ base64: value, bytes: value.length, capturedAt: 123 })
function deferred() { let resolve!: (value: DeviceFrame) => void; let reject!: (error: Error) => void; const promise = new Promise<DeviceFrame>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
afterEach(() => vi.useRealTimers())
describe('device preview ownership and scheduling', () => {
  it('serializes captures and rejects a previous device frame after switching', async () => {
    const old = deferred(); const next = deferred()
    const capture = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise)
    let state!: DevicePreviewState
    const preview = createDevicePreview(capture, value => { state = value })
    preview.select('phone-a'); const initial = preview.refresh()
    preview.select('phone-b'); void preview.refresh(); void preview.refresh()
    expect(capture).toHaveBeenCalledTimes(1)
    old.resolve(frame('old')); await initial
    expect(state.frame).toBeNull()
    expect(capture.mock.calls).toEqual([['phone-a'], ['phone-b']])
    next.resolve(frame('new')); await Promise.resolve(); await Promise.resolve()
    expect(state.frame?.base64).toBe('new')
    preview.dispose()
  })
  it('pauses hidden polling, discards an in-flight hidden frame, and resumes once visible', async () => {
    vi.useFakeTimers()
    const first = deferred()
    const capture = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(frame('visible'))
    let state!: DevicePreviewState
    const preview = createDevicePreview(capture, value => { state = value })
    preview.select('phone'); preview.setLive(true); preview.setVisible(false)
    first.resolve(frame('hidden')); await vi.advanceTimersByTimeAsync(20_000)
    expect(state.frame).toBeNull(); expect(capture).toHaveBeenCalledTimes(1)
    preview.setVisible(true); await vi.advanceTimersByTimeAsync(0)
    expect(state.frame?.base64).toBe('visible'); expect(capture).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000); expect(capture).toHaveBeenCalledTimes(3)
    preview.setLive(false); await vi.advanceTimersByTimeAsync(20_000)
    expect(capture).toHaveBeenCalledTimes(3); preview.dispose()
  })
  it('stops automatic retries on failure and supports an explicit retry', async () => {
    vi.useFakeTimers()
    let state!: DevicePreviewState
    const capture = vi.fn().mockRejectedValueOnce(new Error('Device disconnected')).mockResolvedValue(frame('retry'))
    const preview = createDevicePreview(capture, value => { state = value })
    preview.select('phone'); preview.setLive(true)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(state).toMatchObject({ live: false, busy: false, error: 'Device disconnected' })
    expect(capture).toHaveBeenCalledTimes(1)
    await preview.refresh(); expect(state).toMatchObject({ error: null, frame: frame('retry') })
    preview.dispose()
  })
  it('never publishes after unmount or retains a frame after disconnect', async () => {
    const pending = deferred(); const publish = vi.fn()
    const preview = createDevicePreview(() => pending.promise, publish)
    preview.select('phone'); const request = preview.refresh(); preview.select(null)
    expect(publish.mock.lastCall?.[0]).toMatchObject({ serial: null, frame: null, live: false })
    preview.dispose(); publish.mockClear(); pending.resolve(frame('late')); await request
    expect(publish).not.toHaveBeenCalled()
  })
  it('drops hidden interaction frames but keeps a queued refresh across hide and show', async () => {
    const first = deferred()
    const capture = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(frame('fresh'))
    let state!: DevicePreviewState
    const preview = createDevicePreview(capture, value => { state = value })
    preview.select('phone')
    const request = preview.refresh()
    void preview.refresh()
    preview.setVisible(false)
    preview.present('phone', frame('late'))
    first.resolve(frame('stale'))
    await request
    expect(state.frame).toBeNull()
    expect(capture).toHaveBeenCalledTimes(1)
    preview.setVisible(true)
    await Promise.resolve()
    expect(state.frame).toEqual(frame('fresh'))
    expect(capture).toHaveBeenCalledTimes(2)
    preview.dispose()
  })
  it('defers an explicitly requested hidden snapshot until it becomes visible', async () => {
    const capture = vi.fn().mockResolvedValue(frame('one'))
    const preview = createDevicePreview(capture, () => {})
    preview.select('phone'); preview.setVisible(false); await preview.refresh()
    expect(capture).not.toHaveBeenCalled()
    preview.setVisible(true); await Promise.resolve()
    expect(capture).toHaveBeenCalledTimes(1); preview.dispose()
  })
})
