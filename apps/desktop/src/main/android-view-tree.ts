import type { AndroidViewTree } from '@openassist/shared-contracts'
import { AndroidToolError } from './android-process'

function invalid(): never {
  throw new AndroidToolError('E-ANDROID-HIERARCHY', 'Android returned an incomplete or unsupported layout. Wait for the screen to settle and inspect again.')
}

function decode(value: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
  return value.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/gu, (_, key: string) => {
    if (key[0] !== '#') return entities[key]!
    const n = key.startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
  }).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, ' ').trim()
}

export function inspectDisplay(display: string, pkg: string) {
  const focus = display.match(/mCurrentFocus=Window\{[^\n]*?\s([a-zA-Z0-9_.]+)\/[^\n}]+\}/u)
  const size = display.match(/\bcur=(\d{1,5})x(\d{1,5})\b/u)
  if (!focus || focus[1] !== pkg || !size)
    throw new AndroidToolError('E-ANDROID-FOCUS', 'Bring the selected debug app to the front and close any system dialog before inspecting.')
  return { focus: focus[0], width: Number(size[1]), height: Number(size[2]) }
}

// Accept the small UI Automator dump grammar only. Never load arbitrary XML,
// resolve external entities, save a device file or send raw attributes over IPC.
export function parseViewTree(raw: string, pkg: string, width: number, height: number, dpi: string): AndroidViewTree {
  if (!raw || raw.length >= 512 * 1024 || width < 1 || width > 16384 || height < 1 || height > 16384) invalid()
  const header = /^\s*(?:<\?xml [^<>]*\?>\s*)?<hierarchy rotation="[0-3]">/u.exec(raw)
  if (!header) invalid()
  const density = Number(/Override density:\s*(\d+)/u.exec(dpi)?.[1] ?? /Physical density:\s*(\d+)/u.exec(dpi)?.[1])
  const nodes: AndroidViewTree['nodes'] = []
  const parents: number[] = []
  const tag = /\s*(<\/node>|<node\s+([^<>]*?)(\/?)>|<\/hierarchy>)/uy
  const attr = /\s*([\w-]+)="([^"<>]*)"/uy
  tag.lastIndex = header[0].length
  for (;;) {
    const token = tag.exec(raw)
    if (!token) invalid()
    if (token[1] === '</hierarchy>') break
    if (token[1] === '</node>') {
      if (!parents.length) invalid()
      parents.pop()
      continue
    }
    if (parents.length > 64 || nodes.length >= 1000 || (!parents.length && nodes.length)) invalid()
    const a: Record<string, string> = Object.create(null)
    const source = token[2]!.trimEnd()
    attr.lastIndex = 0
    while (attr.lastIndex < source.length) {
      const field = attr.exec(source)
      if (!field || field[1]! in a) invalid()
      a[field[1]!] = field[2]!
    }
    if (a.package !== pkg) throw new AndroidToolError('E-ANDROID-FOCUS', 'Another app or system window is visible. Return to the debug app and inspect again.')
    const box = /^\[(\d{1,5}),(\d{1,5})\]\[(\d{1,5}),(\d{1,5})\]$/u.exec(a.bounds ?? '')
    if (!box || !a.class) invalid()
    const left = Number(box[1]), top = Number(box[2]), right = Number(box[3]), bottom = Number(box[4])
    if (right <= left || bottom <= top || right > width || bottom > height) invalid()
    const parent = parents.at(-1) ?? -1
    const clickable = a.clickable === 'true'
    const enabled = a.enabled === 'true'
    const hidden = a.password !== 'false' || /EditText|TextInput/u.test(a.class)
    const label = hidden ? '' : (decode(a['content-desc'] ?? '') || decode(a.text ?? '')).slice(0,180)
    const index = nodes.push({
      parent, depth: parents.length, left, top, right, bottom,
      id: decode(a['resource-id'] ?? '').slice(0,256), role: decode(a.class).slice(0,160),
      label, clickable, enabled, unlabelled: clickable && enabled && !label && !hidden
    }) - 1
    if (label) for (const ancestor of parents) nodes[ancestor]!.unlabelled = false
    if (token[3] !== '/') parents.push(index)
  }
  if (parents.length || !nodes.length || !/^\s*(?:UI hier(?:chary|archy) dumped to: \/dev\/tty)?\s*$/u.test(raw.slice(tag.lastIndex))) invalid()
  return { packageName: pkg, width, height, density: density >= 72 && density <= 2000 ? density : null, nodes }
}
