import { SecretRedactor } from '@openassist/sentinel'
import { fenceUntrusted } from './injection'

/** Owned by one operator run. IDs stay stable across tab switches and model turns. */
export class ResearchSources {
  readonly #sources: { title: string; text: string; truncated: boolean }[] = []
  readonly #redactor = new SecretRedactor()

  capture(title: string, content: string): number {
    const clean = this.#redactor.redactText(content.trim())
    if (!clean) throw new Error('No readable text was available. Inspect the page or enable its transcript.')
    const source = { title: this.#redactor.redactText(title).slice(0, 240), text: clean.slice(0, 24000), truncated: clean.length > 24000 }
    const existing = this.#sources.findIndex(item => item.title === source.title && item.text === source.text && item.truncated === source.truncated)
    if (existing >= 0) return existing + 1
    if (this.#sources.length >= 128) throw new Error('The session has 128 sources. Review the collected material before starting another collection.')
    return this.#sources.push(source)
  }

  /** Cursor offsets use JavaScript string indices, matching review(). */
  find(query: unknown, cursor: unknown = 0): string {
    if (typeof query !== 'string' || !query.trim() || query.length > 160) throw new Error('Enter a search phrase of 1–160 characters.')
    if (!Number.isSafeInteger(cursor) || typeof cursor !== 'number' || cursor < 0) throw new Error('Invalid source search cursor.')
    const literal = Array.from(query.trim(), character => '\\u{' + character.codePointAt(0)!.toString(16) + '}').join('')
    const pattern = new RegExp(literal, 'giu')
    const page: {source_id:number; offset:number; excerpt:string}[] = []
    let matches = 0
    for (const [index, source] of this.#sources.entries()) {
      for (const match of source.text.matchAll(pattern)) {
        if (matches++ < cursor) continue
        if (page.length === 16) return fenceUntrusted(JSON.stringify({matches:page,next:matches-1}), 'source matches')
        const offset = match.index
        page.push({source_id:index+1,offset,excerpt:source.text.slice(Math.max(0,offset-48),offset+match[0].length+72)})
      }
    }
    return fenceUntrusted(JSON.stringify({matches:page,next:null}), 'source matches')
  }

  review(id?: unknown, offset: unknown = 0): string {
    if (id === undefined) {
      if (!this.#sources.length) return 'No sources collected in this session.'
      return fenceUntrusted(this.#sources.map((source, index) => '[' + (index + 1) + '] ' + source.title).join('\n'), 'source index')
    }
    const source = typeof id === 'number' && Number.isSafeInteger(id) ? this.#sources[id - 1] : undefined
    if (!source) throw new Error('Unknown source ID. Use research_review without an ID to list sources.')
    if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset >= source.text.length) throw new Error('Offset is outside this source.')
    const end = Math.min(source.text.length, offset + 3200)
    const status = end < source.text.length ? 'Next offset ' + end : source.truncated ? 'Capture limit reached. Inspect the next section separately.' : 'End of source.'
    return 'Source [' + id + '] · ' + status + '\n' + fenceUntrusted(source.title + '\n' + source.text.slice(offset, end), 'collected source')
  }

  report(): string {
    if (!this.#sources.length) return ''
    return ['Collected sources (' + this.#sources.length + ')', ...this.#sources.map((source, i) =>
      '[' + (i + 1) + '] ' + source.title + '\n' + source.text.slice(0, 1200) +
      (source.text.length > 1200 || source.truncated ? '\n[Excerpt]' : '')
    )].join('\n\n')
  }
}
