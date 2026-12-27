import { pathToFileURL } from 'node:url'

interface RendererFrame {
  readonly url: string
}

interface RendererSender {
  isDestroyed(): boolean
  readonly mainFrame: RendererFrame
}

export function rendererDocumentUrl(location: { url: string } | { file: string }): string {
  return 'url' in location ? new URL(location.url).href : pathToFileURL(location.file).href
}

export function isRendererDocument(url: string, expected: string): boolean {
  try {
    const actual = new URL(url)
    const allowed = new URL(expected)
    actual.hash = ''
    allowed.hash = ''
    return actual.href === allowed.href
  } catch {
    return false
  }
}

export function assertIpcSender(
  sender: RendererSender,
  frame: RendererFrame | null,
  managed: boolean,
  expected: string
): void {
  if (!managed || sender.isDestroyed() || frame === null || frame !== sender.mainFrame || !isRendererDocument(frame.url, expected)) {
    throw new Error('E-IPC-SENDER: Only the managed application main frame can invoke this operation.')
  }
}

export function canRequestMicrophone(
  sender: RendererSender | null,
  managed: boolean,
  expected: string,
  permission: string,
  details: { readonly isMainFrame: boolean; readonly requestingUrl?: string },
  mediaTypes: readonly string[]
): boolean {
  return permission === 'media' && managed && sender !== null && !sender.isDestroyed() &&
    details.isMainFrame && isRendererDocument(sender.mainFrame.url, expected) &&
    isRendererDocument(details.requestingUrl ?? '', expected) &&
    mediaTypes.length > 0 && mediaTypes.every(type => type === 'audio')
}

/** Links leaving the desktop app must be unambiguous browser destinations. */
export function externalBrowserLink(raw: string): string | null {
  if (raw.length > 8192 || !/^https:\/\//i.test(raw) || /[\u0000-\u0020\u007f\\]/u.test(raw)) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.href
  } catch { return null }
}

/** Apply the same origin rules to initial loads and server redirects. */
export function allowedPreviewNavigation(raw: string, frameName: string, current: string, site?: string | null): boolean {
  if (raw === 'about:blank' || raw === 'about:srcdoc') return true
  try {
    const target = new URL(raw)
    if (target.username || target.password || !['http:', 'https:'].includes(target.protocol)) return false
    const preview = site ? new URL(site) : null
    if (frameName === 'sxclaw-site-preview' || (preview && current && new URL(current).origin === preview.origin)) {
      return preview !== null && target.origin === preview.origin
    }
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)) return false
    if (!current || current === 'about:blank' || current === 'about:srcdoc') return true
    return new URL(current).origin === target.origin
  } catch { return false }
}
