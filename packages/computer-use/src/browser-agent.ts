export type BrowserFlow = 'consent' | 'login' | 'upload' | 'download' | 'unknown'

export interface AxNode {
  readonly role: string
  readonly name: string
  readonly value?: string
  readonly children?: readonly AxNode[]
}

export interface CompressedAxSnapshot {
  readonly url: string
  readonly title: string
  readonly tokensEstimate: number
  readonly nodes: readonly AxNode[]
  readonly botWall: boolean
}

const BOT_WALL = /\b(captcha|access denied|unusual traffic|verify you are human|cloudflare)\b/iu

export function detectFlow(snapshot: CompressedAxSnapshot): BrowserFlow {
  const blob = flatten(snapshot.nodes).toLowerCase()
  if (/\bcookie|consent|accept all|privacy/iu.test(blob)) return 'consent'
  if (/\blogin|sign in|password/iu.test(blob)) return 'login'
  if (/\bupload|drop files|choose file/iu.test(blob)) return 'upload'
  if (/\bdownload/iu.test(blob)) return 'download'
  return 'unknown'
}

export function compressAx(url: string, title: string, nodes: readonly AxNode[]): CompressedAxSnapshot {
  const trimmed = trimNodes(nodes, 80)
  const text = flatten(trimmed)
  return {
    url,
    title,
    tokensEstimate: Math.ceil(text.length / 4),
    nodes: trimmed,
    botWall: BOT_WALL.test(`${title}\n${text}`)
  }
}

export function shouldStopForBotWall(snapshot: CompressedAxSnapshot): boolean {
  return snapshot.botWall
}

export async function assertHttpOk(
  url: string,
  httpGet: (url: string, signal: AbortSignal) => Promise<{ status: number; body: string }>,
  signal: AbortSignal
): Promise<{ ok: boolean; status: number; note: string }> {
  if (!/^https?:\/\//iu.test(url)) {
    return { ok: false, status: 0, note: 'Only http(s) URLs are allowed.' }
  }
  try {
    const response = await httpGet(url, signal)
    const ok = response.status >= 200 && response.status < 400
    return { ok, status: response.status, note: `HTTP ${response.status} for ${url}` }
  } catch {
    return { ok: false, status: 0, note: `HTTP request failed for ${url}` }
  }
}

function trimNodes(nodes: readonly AxNode[], budget: number): AxNode[] {
  const out: AxNode[] = []
  for (const node of nodes) {
    if (out.length >= budget) break
    const children = node.children === undefined ? undefined : trimNodes(node.children, Math.max(0, budget - out.length - 1))
    out.push(children === undefined ? { role: node.role, name: node.name, ...(node.value === undefined ? {} : { value: node.value }) } : { role: node.role, name: node.name, ...(node.value === undefined ? {} : { value: node.value }), children })
  }
  return out
}

function flatten(nodes: readonly AxNode[]): string {
  return nodes
    .map((node) => `${node.role}:${node.name}${node.value === undefined ? '' : `=${node.value}`}${node.children === undefined ? '' : ` ${flatten(node.children)}`}`)
    .join(' ')
}
