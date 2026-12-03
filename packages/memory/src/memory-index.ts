import type { MemorySearchHit } from '@openassist/shared-contracts'

export const CHUNK_SIZE = 800
export const CHUNK_OVERLAP = 120
export const EMBEDDING_DIMENSIONS = 256

export interface MemoryDocument {
  readonly source: string
  readonly title: string
  readonly content: string
  readonly updatedAt: number
}

export interface MemoryChunk {
  readonly id: string
  readonly source: string
  readonly title: string
  readonly content: string
  readonly updatedAt: number
}

export interface Embedder {
  readonly label: string
  readonly dimensions: number
  /** False when the embedder is lexical only, so the UI never claims semantic search. */
  readonly semantic: boolean
  embed(texts: readonly string[]): Promise<readonly Float32Array[]>
}

const tokenize = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((token) => token.length > 1)

const hashToken = (token: string, dimensions: number): number => {
  let hash = 2_166_136_261
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index)
    hash = Math.imul(hash, 16_777_619)
  }
  return Math.abs(hash) % dimensions
}

/**
 * Deterministic local embedding with no model download and no network. It captures lexical
 * overlap only, so `semantic` is false and callers must not advertise semantic recall.
 */
export class HashingEmbedder implements Embedder {
  readonly label = 'Local hashing index'
  readonly semantic = false
  readonly dimensions: number

  constructor(dimensions: number = EMBEDDING_DIMENSIONS) {
    this.dimensions = dimensions
  }

  async embed(texts: readonly string[]): Promise<readonly Float32Array[]> {
    return texts.map((text) => {
      const vector = new Float32Array(this.dimensions)
      for (const token of tokenize(text)) {
        const slot = hashToken(token, this.dimensions)
        vector[slot] = (vector[slot] ?? 0) + 1
      }

      let magnitude = 0
      for (const value of vector) magnitude += value * value
      magnitude = Math.sqrt(magnitude)
      if (magnitude > 0) {
        for (let index = 0; index < vector.length; index += 1) {
          const value = vector[index] ?? 0
          vector[index] = value / magnitude
        }
      }
      return vector
    })
  }
}

export function chunkMarkdown(document: MemoryDocument): MemoryChunk[] {
  const normalized = document.content.replace(/\r\n/gu, '\n').trim()
  if (normalized.length === 0) return []

  const chunks: MemoryChunk[] = []
  const paragraphs = normalized.split(/\n{2,}/u)
  let heading = document.title
  let buffer = ''

  const flush = (): void => {
    const content = buffer.trim()
    buffer = ''
    if (content.length === 0) return
    chunks.push({
      id: `${document.source}#${chunks.length}`,
      source: document.source,
      title: heading,
      content,
      updatedAt: document.updatedAt
    })
  }

  for (const paragraph of paragraphs) {
    const headingMatch = /^#{1,6}\s+(.{1,120})$/mu.exec(paragraph)
    if (headingMatch?.[1] !== undefined) heading = `${document.title} · ${headingMatch[1].trim()}`

    if (buffer.length + paragraph.length + 2 > CHUNK_SIZE && buffer.length > 0) {
      const tail = buffer.slice(Math.max(0, buffer.length - CHUNK_OVERLAP))
      flush()
      buffer = tail
    }
    buffer = buffer.length === 0 ? paragraph : `${buffer}\n\n${paragraph}`
  }
  flush()

  return chunks
}

const cosine = (left: Float32Array, right: Float32Array): number => {
  let total = 0
  const length = Math.min(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    total += (left[index] ?? 0) * (right[index] ?? 0)
  }
  return total
}

const keywordScore = (queryTokens: readonly string[], content: string): number => {
  if (queryTokens.length === 0) return 0
  const contentTokens = new Set(tokenize(content))
  let matches = 0
  for (const token of queryTokens) if (contentTokens.has(token)) matches += 1
  return matches / queryTokens.length
}

const buildSnippet = (content: string, queryTokens: readonly string[]): string => {
  const lowered = content.toLowerCase()
  let position = -1
  for (const token of queryTokens) {
    const found = lowered.indexOf(token)
    if (found !== -1 && (position === -1 || found < position)) position = found
  }

  const start = position === -1 ? 0 : Math.max(0, position - 120)
  const snippet = content.slice(start, start + 320).replace(/\s+/gu, ' ').trim()
  const prefix = start > 0 ? '…' : ''
  const suffix = start + 320 < content.length ? '…' : ''
  return `${prefix}${snippet}${suffix}`
}

/**
 * Small in-process hybrid index. The memory corpus is a handful of Markdown files, so the index
 * is rebuilt from source instead of being persisted, which removes a whole class of stale-index
 * bugs. Nothing here touches the network.
 */
export class MemoryIndex {
  readonly #embedder: Embedder
  #chunks: MemoryChunk[] = []
  #vectors: Float32Array[] = []
  #lastIndexedAt: number | null = null

  constructor(embedder: Embedder = new HashingEmbedder()) {
    this.#embedder = embedder
  }

  get embedder(): Embedder {
    return this.#embedder
  }

  get size(): number {
    return this.#chunks.length
  }

  get lastIndexedAt(): number | null {
    return this.#lastIndexedAt
  }

  async reindex(documents: readonly MemoryDocument[], now: number = Date.now()): Promise<void> {
    const chunks = documents.flatMap((document) => chunkMarkdown(document))
    this.#vectors = [...(await this.#embedder.embed(chunks.map((chunk) => chunk.content)))]
    this.#chunks = chunks
    this.#lastIndexedAt = now
  }

  async search(query: string, limit = 8): Promise<readonly MemorySearchHit[]> {
    const trimmed = query.trim()
    if (trimmed.length === 0 || this.#chunks.length === 0) return []

    const queryTokens = tokenize(trimmed)
    const [queryVector] = await this.#embedder.embed([trimmed])
    const hits: MemorySearchHit[] = []

    for (const [index, chunk] of this.#chunks.entries()) {
      const vector = this.#vectors[index]
      const similarity = queryVector === undefined || vector === undefined
        ? 0
        : cosine(queryVector, vector)
      const keywords = keywordScore(queryTokens, chunk.content)
      const score = similarity * 0.5 + keywords * 0.5
      if (score <= 0) continue

      hits.push({
        id: chunk.id,
        source: chunk.source,
        title: chunk.title,
        snippet: buildSnippet(chunk.content, queryTokens),
        score: Number(score.toFixed(6)),
        updatedAt: chunk.updatedAt
      })
    }

    return hits.sort((left, right) => right.score - left.score).slice(0, limit)
  }
}
