import { z } from 'zod'
import type { IdeQueryData } from '@openassist/shared-contracts'

const index = z.number().int().min(0).max(10_000_000)
const point = z.object({ line: index, character: index })
const edit = z.object({ range: z.object({ start: point, end: point }), newText: z.string().max(65536) }).strict()
const edits = z.array(edit).min(1).max(100)
const action = z.object({
  title: z.string().trim().min(1).max(240), isPreferred: z.boolean().optional(),
  disabled: z.never().optional(),
  // typescript-language-server adds a follow-up wrapper even for pure edits.
  // Accept it only with an empty operation list and discard the wrapper entirely.
  command: z.object({ command: z.literal('_typescript.applyCodeActionCommand'),
    arguments: z.tuple([z.object({ action: z.object({commands:z.array(z.never()).max(0).optional()}) })])
  }).optional(),
  edit: z.union([
    z.object({ changes: z.record(z.string(), edits) }).strict(),
    z.object({ documentChanges: z.tuple([z.object({
      textDocument: z.object({ uri: z.string(), version: index.nullable() }), edits
    }).strict()]) }).strict()
  ])
})

// Never partially apply a workspace edit, invoke a server command or edit another document.
export function localFixes(raw: unknown, same: (uri: string) => boolean, version: number) {
  const result: NonNullable<IdeQueryData['fixes']>['actions'] = []
  let budget = 256 * 1024
  if (!Array.isArray(raw)) return result
  for (const item of raw.slice(0, 64)) {
    if (result.length === 24) break
    const parsed = action.safeParse(item)
    if (!parsed.success) continue
    const change = parsed.data.edit
    let list: z.infer<typeof edits>
    if ('changes' in change) {
      const entries = Object.entries(change.changes)
      const pair = entries[0]
      if (entries.length !== 1 || !pair || !same(pair[0])) continue
      list = pair[1]
    } else {
      const { textDocument, edits } = change.documentChanges[0]
      if (!same(textDocument.uri) || (textDocument.version !== null && textDocument.version !== version)) continue
      list = edits
    }
    const size = list.reduce((n, e) => n + e.newText.length, 0)
    if (size > budget) continue
    budget -= size
    result.push({ title: parsed.data.title, preferred: parsed.data.isPreferred === true,
      edits: list.map(({range: {start, end}, newText}) => ({
        startLineNumber: start.line + 1, startColumn: start.character + 1,
        endLineNumber: end.line + 1, endColumn: end.character + 1, text: newText
      })) })
  }
  return result
}

const help = z.object({
  activeSignature: index.nullish(), activeParameter: index.nullish(),
  signatures: z.array(z.object({
    label: z.string().min(1).max(2048), activeParameter: index.nullish(),
    parameters: z.array(z.object({ label: z.union([z.string().max(2048), z.tuple([index,index])]) })).max(100).optional()
  })).min(1).max(512)
})
export function signatureHelp(raw: unknown): IdeQueryData['signatures'] {
  const parsed = help.safeParse(raw)
  if (!parsed.success) return undefined
  const data = parsed.data
  const active = data.activeSignature ?? 0
  const start = active < data.signatures.length ? Math.max(0, active - 29) : 0
  const signatures = data.signatures.slice(start, start + 30).map(s => ({
    label: s.label, parameters: (s.parameters ?? []).map(p => ({label: typeof p.label === 'string' ? p.label : s.label.slice(...p.label)}))
  }))
  return { signatures, activeSignature: active < data.signatures.length ? active - start : 0,
    activeParameter: data.signatures[active]?.activeParameter ?? data.activeParameter ?? 0 }
}
