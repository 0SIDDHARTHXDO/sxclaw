import type { CodeEvent } from '@openassist/shared-contracts'

export type DraftEvent = Extract<CodeEvent, { type: 'ai-draft' }>
type FileDraft = NonNullable<DraftEvent['file']>

/** Decode only a JSON prefix for display. The patch service validates the complete response independently. */
function readDrafts(source: string): FileDraft[] {
  const first = source.indexOf('{')
  if (first < 0) return []
  let prefix = source.slice(first)
  const closing: string[] = []
  let quoted = false
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i]
    if (quoted && ch === '\\') {
      if (i + 1 === prefix.length || (prefix[i + 1] === 'u' && i + 6 > prefix.length)) { prefix = prefix.slice(0, i); break }
      i++
    } else if (ch === '"') quoted = !quoted
    else if (!quoted && (ch === '{' || ch === '[')) closing.push(ch === '{' ? '}' : ']')
    else if (!quoted && (ch === '}' || ch === ']')) {
      if (closing.pop() !== ch) return []
      if (!closing.length) { prefix = prefix.slice(0, i + 1); break }
    }
  }
  try {
    const payload = JSON.parse(prefix + (quoted ? '"' : '') + closing.reverse().join(''))
    const entries = payload.files ?? payload.ops
    if (!Array.isArray(entries)) return []
    return entries.slice(0,64).map(fileDraft).filter((file): file is FileDraft => file !== null)
  } catch { return [] }
}

const kinds = new Map<string,FileDraft['kind']>([
  ['create','create'], ['modify','replace'], ['CREATE_FILE','create'], ['REPLACE_FILE','replace'],
  ['REPLACE_RANGE','range'], ['INSERT_TEXT','insert'], ['PATCH_FILE','diff'], ['REPLACE_SYMBOL','symbol']
])
function positionLine(position: unknown, fallback: number): number {
  if (position === undefined) return fallback
  if (typeof position !== 'object' || !position || !('line' in position)) return 0
  return typeof position.line === 'number' && Number.isSafeInteger(position.line) ? position.line : 0
}
function fileDraft(value: unknown): FileDraft | null {
  if (typeof value !== 'object' || !value) return null
  const op = value as Record<string,unknown>
  if (typeof op.path !== 'string') return null
  const path = op.path.replace(/\\/g, '/')
  if (path.length > 4096 || /[:\x00-\x1f]/u.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) return null
  const action = op.action ?? op.op
  const kind = typeof action === 'string' ? kinds.get(action) : undefined
  const text = op.content ?? op.text ?? op.diff ?? op.newText
  if (!kind || typeof text !== 'string' || text.length > 400000) return null
  const line = positionLine(op.start ?? op.at,1)
  const endLine = positionLine(op.end,line)
  if (line < 1 || endLine < line) return null
  return { path, kind, text, line, endLine }
}

export function readDraft(source: string): FileDraft | null { return readDrafts(source).at(-1) ?? null }

export class EditorDraftStream {
  private source = ''
  private last = 0
  private shown = false
  private readonly sent = new Map<number, FileDraft>()
  constructor(private readonly workspace: string, private readonly id: string, private readonly emit?: (event: DraftEvent) => void) {}
  append(delta: string): void {
    if (!delta || !this.emit || this.source.length + delta.length > 1_000_000) return
    this.source += delta
    if (Date.now() - this.last >= 100) this.flush()
  }
  flush(): void {
    this.last = Date.now()
    for (const [index,file] of readDrafts(this.source).entries()) {
      const last = this.sent.get(index)
      if (last?.text === file.text && last.path === file.path && last.line === file.line && last.endLine === file.endLine && last.kind === file.kind) continue
      this.sent.set(index,file)
      this.shown = true
      this.emit?.({ type: 'ai-draft', workspace: this.workspace, id: this.id, file })
    }
  }
  end(): void {
    if (this.source) this.flush()
    if (this.shown) this.emit?.({ type: 'ai-draft', workspace: this.workspace, id: this.id, file: null })
    this.shown = false
    this.source = ''
    this.sent.clear()
  }
}
