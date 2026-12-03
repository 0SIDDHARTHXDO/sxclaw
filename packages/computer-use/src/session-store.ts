import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ScreenFrame } from './types'

export interface RecordedStep {
  readonly step: number
  readonly action: string
  readonly reasoning: string
  readonly note: string
  readonly at: number
}

export class SessionRecorder {
  readonly root: string
  readonly #steps: RecordedStep[] = []

  constructor(root: string) {
    this.root = root
  }

  async init(): Promise<void> {
    await mkdir(this.root, { recursive: true })
  }

  async saveFrame(step: number, kind: 'pre' | 'post', frame: ScreenFrame): Promise<void> {
    await mkdir(this.root, { recursive: true })
    await writeFile(join(this.root, `${String(step).padStart(3, '0')}-${kind}.png`), frame.png)
  }

  async append(step: RecordedStep): Promise<void> {
    this.#steps.push(step)
    await writeFile(join(this.root, 'timeline.json'), JSON.stringify(this.#steps, null, 2), 'utf8')
  }
}
