export interface IdeSymbol {
  readonly name: string
  readonly kind: string
  readonly path: string
}

export interface IdeAdapter {
  readonly id: string
  symbols(query: string): Promise<readonly IdeSymbol[]>
  run(task: string): Promise<{ ok: boolean; note: string }>
}

/** Visual Computer Use is the fallback when an IDE plugin is missing. */
export class VisualIdeFallback implements IdeAdapter {
  readonly id = 'visual-fallback'

  async symbols(): Promise<readonly IdeSymbol[]> {
    return []
  }

  async run(task: string): Promise<{ ok: boolean; note: string }> {
    return { ok: false, note: `No IDE plugin is installed. Use Computer Use visually for: ${task}` }
  }
}
