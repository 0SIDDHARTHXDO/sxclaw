import { describe, expect, it } from 'vitest'

import {
  CHUNK_OVERLAP,
  CHUNK_SIZE,
  EMBEDDING_DIMENSIONS,
  HashingEmbedder,
  MemoryIndex,
  chunkMarkdown,
  type MemoryDocument
} from './memory-index'

const magnitudeOf = (vector: Float32Array): number => {
  let total = 0
  for (const value of vector) total += value * value
  return Math.sqrt(total)
}

const makeDoc = (overrides: Partial<MemoryDocument> = {}): MemoryDocument => ({
  source: 'MEMORY.md',
  title: 'Memory',
  content: 'alpha beta gamma',
  updatedAt: 1_000,
  ...overrides
})

describe('memory-index constants', () => {
  it('pins chunking and embedding sizes', () => {
    expect(CHUNK_SIZE).toBe(800)
    expect(CHUNK_OVERLAP).toBe(120)
    expect(EMBEDDING_DIMENSIONS).toBe(256)
  })
})

describe('chunkMarkdown', () => {
  it('returns no chunks for empty content', () => {
    expect(chunkMarkdown(makeDoc({ content: '' }))).toEqual([])
  })

  it('returns no chunks for whitespace-only content', () => {
    expect(chunkMarkdown(makeDoc({ content: '   \n\n\t  ' }))).toEqual([])
  })
  it('emits one chunk for a short document and carries the source metadata', () => {
    const chunks = chunkMarkdown(makeDoc({ content: 'alpha beta gamma' }))
    expect(chunks).toHaveLength(1)
    const [chunk] = chunks
    expect(chunk?.id).toBe('MEMORY.md#0')
    expect(chunk?.source).toBe('MEMORY.md')
    expect(chunk?.title).toBe('Memory')
    expect(chunk?.content).toBe('alpha beta gamma')
    expect(chunk?.updatedAt).toBe(1_000)
  })

  it('normalizes CRLF newlines before chunking', () => {
    const chunks = chunkMarkdown(makeDoc({ content: 'line one\r\n\r\nline two' }))
    expect(chunks).toHaveLength(1)
    const [chunk] = chunks
    expect(chunk?.content).toBe('line one\n\nline two')
  })

  it('derives the chunk title from a markdown heading', () => {
    const chunks = chunkMarkdown(makeDoc({ content: '# Guide\n\nbody text here' }))
    expect(chunks).toHaveLength(1)
    const [chunk] = chunks
    expect(chunk?.title).toBe('Memory · Guide')
  })

  it('splits oversized content and carries the overlap tail forward', () => {
    const head = 'x'.repeat(700)
    const rest = 'y'.repeat(200)
    const chunks = chunkMarkdown(makeDoc({ source: 'doc.md', content: `${head}\n\n${rest}` }))
    expect(chunks.map((chunk) => chunk.id)).toEqual(['doc.md#0', 'doc.md#1'])
    const [first, second] = chunks
    expect(first?.content).toBe(head)
    expect(second?.content.startsWith('x'.repeat(CHUNK_OVERLAP))).toBe(true)
    expect(second?.content.endsWith(rest)).toBe(true)
  })
})

describe('HashingEmbedder', () => {
  it('reports its label and default dimensions', () => {
    const embedder = new HashingEmbedder()
    expect(embedder.label).toBe('Local hashing index')
    expect(embedder.dimensions).toBe(EMBEDDING_DIMENSIONS)
  })

  it('honours a custom dimension count', async () => {
    const embedder = new HashingEmbedder(16)
    expect(embedder.dimensions).toBe(16)
    const [vector] = await embedder.embed(['token here'])
    expect(vector?.length).toBe(16)
  })
  it('L2-normalizes vectors for text that has tokens', async () => {
    const [vector] = await new HashingEmbedder().embed(['hello world memory'])
    expect(vector).toBeDefined()
    expect(magnitudeOf(vector ?? new Float32Array())).toBeCloseTo(1, 5)
  })

  it('returns an all-zero vector for token-less text', async () => {
    const [vector] = await new HashingEmbedder().embed([''])
    expect(vector).toBeDefined()
    expect(Array.from(vector ?? new Float32Array([1])).every((value) => value === 0)).toBe(true)
  })

  it('is deterministic for identical text', async () => {
    const embedder = new HashingEmbedder()
    const [first] = await embedder.embed(['repeatable memory text'])
    const [second] = await embedder.embed(['repeatable memory text'])
    expect(Array.from(first ?? new Float32Array())).toEqual(Array.from(second ?? new Float32Array()))
  })
})

describe('MemoryIndex', () => {
  it('starts empty and exposes the injected embedder', () => {
    const embedder = new HashingEmbedder()
    const index = new MemoryIndex(embedder)
    expect(index.size).toBe(0)
    expect(index.lastIndexedAt).toBeNull()
    expect(index.embedder).toBe(embedder)
  })

  it('records the chunk count and the supplied clock on reindex', async () => {
    const index = new MemoryIndex()
    await index.reindex([makeDoc({ content: '# A\n\nalpha beta gamma' })], 4_242)
    expect(index.size).toBe(1)
    expect(index.lastIndexedAt).toBe(4_242)
  })

  it('defaults the index timestamp to a real clock reading', async () => {
    const index = new MemoryIndex()
    await index.reindex([makeDoc()])
    expect(typeof index.lastIndexedAt).toBe('number')
    expect(index.lastIndexedAt ?? 0).toBeGreaterThan(0)
  })
  it('returns no hits when the index has never been built', async () => {
    const index = new MemoryIndex()
    expect(await index.search('anything at all')).toEqual([])
  })

  it('replaces prior chunks on each reindex', async () => {
    const index = new MemoryIndex()
    await index.reindex([makeDoc({ source: 'one.md', content: 'alpha topic one' })])
    await index.reindex([
      makeDoc({ source: 'one.md', content: 'alpha topic one' }),
      makeDoc({ source: 'two.md', content: 'alpha topic two' })
    ])
    expect(index.size).toBe(2)
  })

  it('truncates the result set to the requested limit', async () => {
    const index = new MemoryIndex()
    await index.reindex(
      ['one', 'two', 'three', 'four'].map((name, order) =>
        makeDoc({ source: `${name}.md`, content: `alpha topic ${name}`, updatedAt: order })
      )
    )
    expect((await index.search('alpha', 2)).length).toBe(2)
    expect((await index.search('alpha', 10)).length).toBe(4)
  })

  it('brackets the snippet with ellipses when the match is deep in the content', async () => {
    const filler = 'word '.repeat(200)
    const tail = 'padding '.repeat(60)
    const index = new MemoryIndex()
    await index.reindex([makeDoc({ source: 'long.md', content: `${filler}needlekeyword ${tail}` })])
    const [hit] = await index.search('needlekeyword')
    expect(hit?.snippet.startsWith('…')).toBe(true)
    expect(hit?.snippet.endsWith('…')).toBe(true)
  })
})
