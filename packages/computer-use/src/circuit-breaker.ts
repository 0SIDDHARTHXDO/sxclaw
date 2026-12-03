export type CircuitState = 'closed' | 'open' | 'half_open'

export interface CircuitBreakerOptions {
  readonly failureThreshold: number
  readonly openMs: number
  readonly halfOpenMaxAttempts: number
}

const DEFAULTS: CircuitBreakerOptions = {
  failureThreshold: 3,
  openMs: 15_000,
  halfOpenMaxAttempts: 1
}

/**
 * Per-provider circuit breaker. After repeated failures the operator loop must
 * skip the provider instead of hammering it. Half-open allows one probe.
 */
export class CircuitBreaker {
  readonly #options: CircuitBreakerOptions
  #failures = 0
  #state: CircuitState = 'closed'
  #openedAt = 0
  #halfOpenAttempts = 0

  constructor(options: Partial<CircuitBreakerOptions> = {}) {
    this.#options = { ...DEFAULTS, ...options }
  }

  get state(): CircuitState {
    this.#maybeHalfOpen()
    return this.#state
  }

  get failures(): number {
    return this.#failures
  }

  allow(): boolean {
    this.#maybeHalfOpen()
    if (this.#state === 'closed') return true
    if (this.#state === 'open') return false
    if (this.#halfOpenAttempts >= this.#options.halfOpenMaxAttempts) return false
    this.#halfOpenAttempts += 1
    return true
  }

  success(): void {
    this.#failures = 0
    this.#halfOpenAttempts = 0
    this.#state = 'closed'
  }

  failure(at = Date.now()): void {
    this.#failures += 1
    if (this.#state === 'half_open' || this.#failures >= this.#options.failureThreshold) {
      this.#state = 'open'
      this.#openedAt = at
      this.#halfOpenAttempts = 0
    }
  }

  #maybeHalfOpen(at = Date.now()): void {
    if (this.#state === 'open' && at - this.#openedAt >= this.#options.openMs) {
      this.#state = 'half_open'
      this.#halfOpenAttempts = 0
    }
  }
}

export class ProviderCircuitMap {
  readonly #breakers = new Map<string, CircuitBreaker>()

  for(providerId: string): CircuitBreaker {
    const existing = this.#breakers.get(providerId)
    if (existing !== undefined) return existing
    const created = new CircuitBreaker()
    this.#breakers.set(providerId, created)
    return created
  }
}
