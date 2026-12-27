import type { ModelAdapter } from '@openassist/providers'

/** Each enabled period owns a signal. Re-enabling never revives an old adapter. */
export class ProviderAccess {
  readonly #sessions = new Map<string, AbortController>()

  revoke(id: string): void {
    this.#sessions.get(id)?.abort(new Error('This model provider has been turned off.'))
    this.#sessions.delete(id)
  }

  bind(id: string, adapter: ModelAdapter, isEnabled: () => boolean): ModelAdapter {
    if (!isEnabled()) throw new Error('Turn this provider on in Settings to use its models.')
    const session = this.#sessions.get(id) ?? new AbortController()
    this.#sessions.set(id, session)
    const signalFor = (caller?: AbortSignal): AbortSignal => {
      session.signal.throwIfAborted()
      if (!isEnabled()) throw new Error('This model provider is turned off.')
      return caller ? AbortSignal.any([caller, session.signal]) : session.signal
    }
    return {
      id: adapter.id, label: adapter.label, baseUrl: adapter.baseUrl,
      listModels: async signal => {
        const bound = signalFor(signal)
        const models = await adapter.listModels(bound)
        bound.throwIfAborted()
        if (!isEnabled()) throw new Error('The provider settings changed. Refresh the model list.')
        return models
      },
      async *streamChat(request) {
        const signal = signalFor(request.signal)
        for await (const event of adapter.streamChat({ ...request, signal })) {
          signal.throwIfAborted()
          yield event
        }
      }
    }
  }
}
