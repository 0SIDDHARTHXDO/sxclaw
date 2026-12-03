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
