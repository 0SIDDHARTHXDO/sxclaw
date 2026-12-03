/** A process-local exclusive lock keyed by a non-empty session owner ID. */
export class MachineSessionLock {
  #owner: string | undefined

  get isLocked(): boolean {
    return this.#owner !== undefined
  }

  get owner(): string | undefined {
    return this.#owner
  }

  acquire(owner: string): boolean {
    if (owner.length === 0 || this.#owner !== undefined) {
      return false
    }

    this.#owner = owner
    return true
  }

  isOwnedBy(owner: string): boolean {
    return this.#owner === owner
  }

  release(owner: string): boolean {
    if (this.#owner !== owner) {
      return false
    }

    this.#owner = undefined
    return true
  }
}
