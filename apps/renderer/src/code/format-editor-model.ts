interface FormatModel {
  getValue(): string
  getVersionId(): number
  isDisposed(): boolean
}

/** A formatter result belongs to one captured buffer revision, never later typing. */
export async function formatEditorModel(options: {
  model: FormatModel
  isCurrent: () => boolean
  format: (content: string) => Promise<{ ok: true; data: { changed: boolean; text: string } } | { ok: false; error: { message: string } }>
  apply: (text: string) => void
}): Promise<string | null> {
  const version = options.model.getVersionId()
  const content = options.model.getValue()
  const current = () => options.isCurrent() && !options.model.isDisposed()
  try {
    const result = await options.format(content)
    if (!current()) return null
    if (options.model.getVersionId() !== version) return 'Formatting cancelled because the document changed. Run Format again on your latest edits.'
    if (!result.ok) return result.error.message
    if (result.data.changed) options.apply(result.data.text)
    return null
  } catch (error) {
    return current() ? error instanceof Error ? error.message : 'Formatting failed.' : null
  }
}
