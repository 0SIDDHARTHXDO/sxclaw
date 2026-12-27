export type GatewayProtocol = 'chat/completions' | 'responses' | 'messages'
const suffix = /\/(responses|messages|chat\/completions|models)\/?$/u

export function gatewayProtocol(raw: string): GatewayProtocol | null {
  try {
    const end = suffix.exec(new URL(raw.trim()).pathname)?.[1]
    return end === 'messages' || end === 'responses' || end === 'chat/completions' ? end : null
  } catch { return null }
}

// Store the exact URL so saved connections and unsaved previews use identical
// adapters. Keep an API root for Chat Completions to support /v1 discovery.
export function gatewayUrl(raw: string, protocol: GatewayProtocol): string {
  const url = raw.trim()
  if (!url || gatewayProtocol(url) === protocol) return url
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) return url
    const root = parsed.pathname.replace(suffix, '').replace(/\/+$/u, '')
    if (protocol === 'chat/completions' && !gatewayProtocol(url)) return url
    return parsed.origin + (root || '/v1') + '/' + protocol
  } catch { return url }
}
