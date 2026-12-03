export type HeldInput =
  | Readonly<{ type: 'key'; value: string }>
  | Readonly<{ type: 'button'; value: string | number }>

export interface InputReleaseFailure {
  readonly input: HeldInput
  readonly error: unknown
}

export type InputReleaseCallback = (
  input: HeldInput
) => void | Promise<void>

const inputId = (input: HeldInput): string =>
  `${input.type}:${typeof input.value}:${String(input.value)}`

/** Tracks pressed inputs and guarantees best-effort release of a cleanup snapshot. */
export class HeldInputRegistry {
  readonly #held = new Map<string, HeldInput>()
  readonly #releaseInput: InputReleaseCallback

  constructor(releaseInput: InputReleaseCallback) {
    this.#releaseInput = releaseInput
  }

  get size(): number {
    return this.#held.size
  }

  get heldInputs(): readonly HeldInput[] {
    return [...this.#held.values()]
  }

  keyDown(key: string): void {
    this.#hold({ type: 'key', value: key })
  }

  keyUp(key: string): void {
    this.#held.delete(inputId({ type: 'key', value: key }))
  }

  buttonDown(button: string | number): void {
    this.#hold({ type: 'button', value: button })
  }

  buttonUp(button: string | number): void {
    this.#held.delete(inputId({ type: 'button', value: button }))
  }

  async cleanup(): Promise<readonly InputReleaseFailure[]> {
    const inputs = [...this.#held.values()].reverse()
    this.#held.clear()
    const failures: InputReleaseFailure[] = []

    for (const input of inputs) {
      try {
        await this.#releaseInput(input)
      } catch (error) {
        failures.push({ input, error })
      }
    }

    return failures
  }

  #hold(input: HeldInput): void {
    const id = inputId(input)
    if (!this.#held.has(id)) {
      this.#held.set(id, Object.freeze(input))
    }
  }
}
