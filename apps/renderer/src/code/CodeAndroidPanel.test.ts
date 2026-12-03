import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../locales/en'
import { opError } from '../errors/opError'
import { AndroidVirtualStatusNotice } from './CodeAndroidPanel'

// This presentation component has no workspace-store dependency. Keep the store's
// desktop-only transitive dependencies out of the node rendering regression test.
vi.mock('./code-store', () => ({ useCodeStore: vi.fn() }))

const blocked = opError('virtual', { code: 'E-ANDROID-UNTRUSTED', message: 'Trust this workspace before checking emulator readiness.' })
const render = (checked: boolean, loading: boolean, error: typeof blocked | null = null): string => renderToStaticMarkup(createElement(AndroidVirtualStatusNotice, {
  checked, loading, error, text: en, onRefresh: vi.fn()
}))

describe('Android virtual status presentation', () => {
  it('shows checking only before the first completion or during a real refresh', () => {
    const initial = render(false, true)
    expect(initial).toContain(en.androidLoading)
    expect(initial).not.toContain('readiness is blocked')
    expect(initial).not.toContain('Refresh host/emulator status')
  })

  it('renders a settled untrusted failure as blocked with the actual cause and retry', () => {
    const settled = render(true, false, blocked)
    expect(settled).toContain('Host and emulator readiness is blocked.')
    expect(settled).toContain('Trust this workspace before checking emulator readiness.')
    expect(settled).toContain('Refresh host/emulator status')
    expect(settled).not.toContain(en.androidLoading)
    expect(settled).not.toContain('disabled=""')
  })

  it('keeps the status failure visible while retrying and disables repeated retry clicks', () => {
    const retry = render(true, true, blocked)
    expect(retry).toContain(en.androidLoading)
    expect(retry).toContain('Trust this workspace before checking emulator readiness.')
    expect(retry).toContain('Refresh host/emulator status')
    expect(retry).toContain('disabled=""')
  })

  it('does not infer checking from a null result after a settled attempt', () => {
    const unavailable = render(true, false)
    expect(unavailable).toContain('Host and emulator readiness is blocked.')
    expect(unavailable).toContain('Refresh host/emulator status')
    expect(unavailable).not.toContain(en.androidLoading)
  })
})
