export type AdapterKind = 'vscode' | 'chromium' | 'photoshop' | 'office' | 'blender' | 'gimp' | 'resolve' | 'generic'

export interface AdapterCapability {
  readonly kind: AdapterKind
  readonly name: string
  readonly available: boolean
}

export interface AdapterResult {
  readonly ok: boolean
  readonly usedAdapter: boolean
  readonly fallback: boolean
  readonly note: string
}

/**
 * Adapters are optional. If force-disabled, the generic Computer Use path must still run.
 */
export class AdapterRegistry {
  readonly #enabled = new Map<AdapterKind, boolean>()

  setEnabled(kind: AdapterKind, enabled: boolean): void {
    this.#enabled.set(kind, enabled)
  }

  isEnabled(kind: AdapterKind): boolean {
    return this.#enabled.get(kind) !== false
  }

  capabilities(forceDisabled = false): readonly AdapterCapability[] {
    const kinds: AdapterKind[] = ['vscode', 'chromium', 'photoshop', 'office', 'blender', 'gimp', 'resolve', 'generic']
    return kinds.map((kind) => ({
      kind,
      name: kind,
      available: !forceDisabled && this.isEnabled(kind)
    }))
  }

  run(kind: AdapterKind, executeGeneric: () => Promise<AdapterResult>, executeAdapter?: () => Promise<AdapterResult>): Promise<AdapterResult> {
    if (!this.isEnabled(kind) || executeAdapter === undefined) {
      return executeGeneric().then((result) => ({ ...result, usedAdapter: false, fallback: true }))
    }
    return executeAdapter()
  }
}
