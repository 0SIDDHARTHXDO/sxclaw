interface TextModel { getValue(): string; isDisposed(): boolean }

/** Per-document debounce: changing the selected editor cannot redirect a pending update. */
export function createDocumentSync(options: {
  session: (path: string) => string | undefined
  model: (path: string) => TextModel | undefined
  send: (sessionId: string, text: string) => Promise<unknown>
}) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const cancel = (path: string): void => {
    clearTimeout(timers.get(path))
    timers.delete(path)
  }
  return {
    schedule(path: string): void {
      cancel(path)
      const model = options.model(path)
      const session = options.session(path)
      if (model === undefined || session === undefined) return
      timers.set(path, setTimeout(() => {
        timers.delete(path)
        if (model.isDisposed() || options.model(path) !== model || options.session(path) !== session) return
        void options.send(session, model.getValue()).catch(() => undefined)
      }, 250))
    },
    cancel,
    clear(): void { for (const path of timers.keys()) cancel(path) }
  }
}
