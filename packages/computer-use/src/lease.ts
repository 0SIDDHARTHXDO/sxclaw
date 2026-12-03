/**
 * Actuation lease: only the current Computer Use session may inject input.
 * Enforced in-process before every host call, not by convention in the model prompt.
 */
export class ActuationLease {
  #owner: string | null = null
  #generation = 0
  #stopped = false

  get owner(): string | null {
    return this.#owner
  }

  get generation(): number {
    return this.#generation
  }

  get stopped(): boolean {
    return this.#stopped
  }

  acquire(owner: string): boolean {
    if (owner.length === 0 || this.#owner !== null) return false
    this.#owner = owner
    this.#generation += 1
    this.#stopped = false
    return true
  }

  assert(owner: string): void {
    if (this.#stopped) throw new Error('Actuation lease was emergency-stopped.')
    if (this.#owner !== owner) throw new Error('Actuation lease is not held by this session.')
  }

  emergencyStop(): void {
    this.#stopped = true
    this.#owner = null
    this.#generation += 1
  }

  release(owner: string): boolean {
    if (this.#owner !== owner) return false
    this.#owner = null
    this.#stopped = false
    return true
  }
}
