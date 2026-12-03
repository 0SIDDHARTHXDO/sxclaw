/** Window-local access to live editor text without copying every keystroke into React state. */
type Reader = (root: string, path: string) => string | undefined
let reader: Reader | null = null

export function registerEditorBufferReader(next: Reader): () => void {
  reader = next
  return () => { if (reader === next) reader = null }
}

export function readEditorBuffer(root: string, path: string): string | undefined {
  return reader?.(root, path)
}

export function fileContextText(input: {
  root: string; path: string; dirty: boolean; saved: string; secretGuarded: boolean
}): string {
  if (input.secretGuarded) throw new Error('Sensitive files cannot be attached as AI context.')
  const live = readEditorBuffer(input.root, input.path)
  if (live !== undefined) return live
  if (input.dirty) throw new Error('The unsaved editor buffer is unavailable. Reopen the file before attaching it.')
  return input.saved
}
