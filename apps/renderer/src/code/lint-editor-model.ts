import { useLintStore, type LintEntry } from './lint-store'

/** Results belong to one document revision and workspace, including the cancel await. */
export async function lintEditorModel(options: {
  path: string
  model: { getValue(): string; getVersionId(): number; isDisposed(): boolean }
  isCurrent: () => boolean
  cancel: () => Promise<unknown>
  lint: (content: string) => Promise<
    { ok: true; data: Pick<LintEntry, 'status' | 'diagnostics'> } |
    { ok: false; error: { code: string; message: string } }
  >
}): Promise<{ applied: boolean; error: string | null }> {
  const { path, model } = options
  const version = model.getVersionId()
  const content = model.getValue()
  const store = useLintStore.getState()
  const seq = store.begin(path)
  const current = () => store.isCurrent(path, seq) && options.isCurrent() &&
    !model.isDisposed() && model.getVersionId() === version
  const discard = () => {
    if (store.isCurrent(path, seq)) store.clear(path)
    return { applied: false, error: null }
  }
  try {
    await options.cancel().catch(() => undefined)
    if (!current()) return discard()
    const result = await options.lint(content)
    if (!current()) return discard()
    const entry: LintEntry = result.ok
      ? { status: result.data.status, diagnostics: result.data.diagnostics, error: null }
      : { status: 'error', diagnostics: [], error: result.error }
    store.finish(path, seq, entry)
    return { applied: true, error: entry.error?.message ?? null }
  } catch (error) {
    if (!current()) return discard()
    const message = error instanceof Error ? error.message : String(error)
    store.finish(path, seq, { status: 'error', diagnostics: [], error: { code: 'E-LINT-FAILED', message } })
    return { applied: true, error: message }
  }
}
