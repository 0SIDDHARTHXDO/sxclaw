export type CancellationParent = AbortSignal | CancellationScope

const getSignal = (parent: CancellationParent): AbortSignal =>
  parent instanceof CancellationScope ? parent.signal : parent

/** An AbortController scope with one-way parent-to-child cancellation. */
export class CancellationScope {
  readonly #controller = new AbortController()
  #detachParent: (() => void) | undefined

  constructor(parent?: CancellationParent) {
    if (parent === undefined) {
      return
    }

    const parentSignal = getSignal(parent)
    if (parentSignal.aborted) {
      this.#controller.abort(parentSignal.reason)
      return
    }

    const abortFromParent = (): void => {
      this.#controller.abort(parentSignal.reason)
      this.#detachParent?.()
      this.#detachParent = undefined
    }

    parentSignal.addEventListener('abort', abortFromParent, { once: true })
    this.#detachParent = () =>
      parentSignal.removeEventListener('abort', abortFromParent)
  }

  get signal(): AbortSignal {
    return this.#controller.signal
  }

  get aborted(): boolean {
    return this.signal.aborted
  }

  get reason(): unknown {
    return this.signal.reason
  }

  createChild(): CancellationScope {
    return new CancellationScope(this)
  }

  abort(reason?: unknown): void {
    if (this.signal.aborted) {
      return
    }

    this.#controller.abort(reason)
    this.#detachParent?.()
    this.#detachParent = undefined
  }

  throwIfAborted(): void {
    this.signal.throwIfAborted()
  }

  /** Detaches this live scope from its parent without aborting it. */
  dispose(): void {
    this.#detachParent?.()
    this.#detachParent = undefined
  }
}
