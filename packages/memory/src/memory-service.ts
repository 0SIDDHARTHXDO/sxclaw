import type {
  MemoryAppendDailyInput,
  MemoryDailyNote,
  MemoryFile,
  MemoryItem,
  MemorySearchHit,
  MemorySearchQuery,
  MemoryStatus,
  MemoryUndoInput,
  MemoryWriteInput,
  RedactionRules
} from '@openassist/shared-contracts'
import { HashingEmbedder, MemoryIndex, type Embedder, type MemoryDocument } from './memory-index'
import { MemoryError, MemoryStore } from './memory-store'
import { RedactionList } from './redaction'

export const MAX_SYSTEM_CONTEXT_CHARACTERS = 6_000

export interface MemoryServiceOptions {
  readonly rootDirectory: string
  readonly embedder?: Embedder
  readonly now?: () => number
  readonly redactionPatterns?: readonly string[]
  readonly contextEnabled?: () => boolean
  readonly getContextItems?: () => readonly MemoryItem[]
}

/** Lowest priority last: trimmed first when the context budget is tight. */
const CONTEXT_ORDER = ['IDENTITY', 'SOUL', 'USER', 'MEMORY'] as const

/**
 * Facade used by the Electron main process. Memory never leaves the machine except through
 * `buildSystemContext`, and that path is always redacted and size bounded.
 */
export class MemoryService {
  readonly #store: MemoryStore
  readonly #index: MemoryIndex
  readonly #now: () => number
  #redaction: RedactionList
  readonly #contextEnabled: () => boolean
  readonly #getContextItems: () => readonly MemoryItem[]

  constructor(options: MemoryServiceOptions) {
    this.#contextEnabled = options.contextEnabled ?? (() => true)
    this.#getContextItems = options.getContextItems ?? (() => [])
    this.#store = new MemoryStore(options.rootDirectory, {
      ...(options.now === undefined ? {} : { now: options.now })
    })
    this.#index = new MemoryIndex(options.embedder ?? new HashingEmbedder())
    this.#now = options.now ?? (() => Date.now())
    this.#redaction = new RedactionList(options.redactionPatterns ?? [])
  }

  async initialize(): Promise<void> {
    await this.#store.initialize()
    await this.#reindex()
  }

  listFiles(): Promise<readonly MemoryFile[]> {
    return this.#store.list()
  }

  async writeFile(input: MemoryWriteInput): Promise<MemoryFile> {
    const file = await this.#store.write(input.kind, input.content)
    await this.#reindex()
    return file
  }

  async undoFile(input: MemoryUndoInput): Promise<MemoryFile> {
    const file = await this.#store.undo(input.kind)
    await this.#reindex()
    return file
  }

  today(): Promise<MemoryDailyNote> {
    return this.#store.today()
  }

  async appendDaily(input: MemoryAppendDailyInput): Promise<MemoryDailyNote> {
    const note = await this.#store.appendDaily(input.text)
    await this.#reindex()
    return note
  }

  search(query: MemorySearchQuery): Promise<readonly MemorySearchHit[]> {
    return this.#index.search(query.query, query.limit ?? 8)
  }

  async status(): Promise<MemoryStatus> {
    return {
      embedderLabel: this.#index.embedder.label,
      semanticSearchAvailable: this.#index.embedder.semantic,
      indexedChunks: this.#index.size,
      lastIndexedAt: this.#index.lastIndexedAt,
      redactionPatternCount: this.#redaction.patterns.length
    }
  }

  getRedactions(): RedactionRules {
    return { patterns: [...this.#redaction.patterns] }
  }

  setRedactions(rules: RedactionRules): RedactionRules {
    this.#redaction = new RedactionList(rules.patterns)
    return this.getRedactions()
  }

  redact(text: string): string {
    return this.#redaction.redact(text)
  }

  /**
   * Builds the redacted memory block folded into the system prompt. Untouched seed templates are
   * skipped so boilerplate never reaches a provider, and sections are dropped lowest priority
   * first when the budget is exceeded.
   */
  async buildSystemContext(options: { maxCharacters?: number } = {}): Promise<string> {
    const budget = options.maxCharacters ?? MAX_SYSTEM_CONTEXT_CHARACTERS
    if (budget <= 0 || !this.#contextEnabled()) return ''

    const files = await this.#store.list()
    const sections: { heading: string; body: string }[] = []

    for (const kind of CONTEXT_ORDER) {
      const file = files.find((candidate) => candidate.kind === kind)
      if (file === undefined) continue
      if (this.#store.isTemplate(kind, file.content)) continue
      const body = this.#redaction.redact(file.content).trim()
      if (body.length === 0) continue
      sections.push({ heading: kind, body })
    }

    const today = await this.#store.today()
    const dailyBody = this.#redaction.redact(today.content).trim()
    if (dailyBody.length > 0) {
      sections.push({ heading: `DAILY NOTE ${today.date}`, body: dailyBody })
    }

    // Read item enable/delete state AFTER the async file/daily reads, so cached
    // search results and an earlier snapshot cannot resurrect disabled memory.
    if (!this.#contextEnabled()) return ''
    const items = this.#getContextItems().filter((item) => item.enabled).map((item) => ({
      heading: `USER MEMORY ${item.scope} ${item.id}`,
      body: this.#redaction.redact(item.text).trim()
    })).filter((item) => item.body.length > 0)
    sections.unshift(...items)
    if (sections.length === 0) return ''

    const render = (chosen: readonly { heading: string; body: string }[]): string =>
      chosen.map((section) => `## ${section.heading}\n${section.body}`).join('\n\n')

    const chosen = [...sections]
    // Large explicit-note collections must not repeatedly concatenate megabytes
    // while dropping low-priority sections. Account for the exact render cost.
    let length = chosen.reduce((total, section) => total + 4 + section.heading.length + section.body.length, 0) + Math.max(0, chosen.length - 1) * 2
    while (chosen.length > 0 && length > budget) {
      const removed = chosen.pop()!
      length -= 4 + removed.heading.length + removed.body.length + (chosen.length > 0 ? 2 : 0)
    }
    if (chosen.length === 0) {
      const first = sections[0]
      if (first === undefined) return ''
      return `## ${first.heading}\n${first.body}`.slice(0, budget)
    }
    return render(chosen)
  }

  async #reindex(): Promise<void> {
    const documents: MemoryDocument[] = []
    for (const file of await this.#store.list()) {
      if (this.#store.isTemplate(file.kind, file.content)) continue
      documents.push({
        source: file.fileName,
        title: file.kind,
        content: this.#redaction.redact(file.content),
        updatedAt: file.updatedAt
      })
    }

    for (const note of await this.#store.listDailyNotes(14)) {
      if (note.content.trim().length === 0) continue
      documents.push({
        source: `daily/${note.date}.md`,
        title: `Daily note ${note.date}`,
        content: this.#redaction.redact(note.content),
        updatedAt: note.updatedAt
      })
    }

    await this.#index.reindex(documents, this.#now())
  }
}

export { MemoryError }
