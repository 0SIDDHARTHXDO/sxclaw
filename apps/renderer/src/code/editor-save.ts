type Outcome = 'saved' | 'error' | 'conflict'
type Model = { getVersionId(): number; getValue(): string; isDisposed(): boolean }

// Keep the store's write lock and disk hash checks. A second save of the same
// model waits for that hash to advance, then writes only the latest requested
// revision. An old tab can never write to a new model at the same path.
export function createEditorSaver() {
  type Request = { version: number; result: Promise<Outcome> }
  const active = new WeakMap<Model, Request>()
  return function save(model: Model, current: () => boolean, persist: (text: string) => Promise<Outcome>): Promise<Outcome> {
    if (model.isDisposed() || !current()) return Promise.resolve('error')
    const version = model.getVersionId()
    const prior = active.get(model)
    if (prior?.version === version) return prior.result
    const run = async (): Promise<Outcome> => {
      if (prior) {
        const outcome = await prior.result
        if (outcome !== 'saved') return outcome
        if (!current() || model.isDisposed()) return 'error'
        // A newer save is already waiting in this chain. Let it write.
        if (active.get(model)?.version !== version) return 'saved'
        if (model.getVersionId() !== version) return 'error'
      }
      return persist(model.getValue())
    }
    const result = run().finally(() => {
      if (active.get(model)?.result === result) active.delete(model)
    })
    active.set(model, { version, result })
    return result
  }
}
