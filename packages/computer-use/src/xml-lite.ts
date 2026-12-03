/**
 * Minimal, dependency-free XML reader/writer.
 *
 * Written for the Office OpenXML pipeline, but kept general on purpose. It is
 * deliberately small — not a validating parser and it makes no such claim. It
 * handles the subset OOXML actually uses: declarations, comments, CDATA,
 * namespace prefixes (kept qualified), self-closing tags, single/double quoted
 * attributes, the five standard entities and numeric character references.
 *
 * Its reason to exist: the engine must be able to read back a package it just
 * wrote and assert on real structure. A writer reporting success is not
 * evidence; a parser finding slide 7's title is.
 */

export interface XmlNode {
  /** Qualified name as written, e.g. `c:ser`. */
  readonly name: string
  /** Name with any namespace prefix stripped, e.g. `ser`. */
  readonly localName: string
  readonly attributes: Readonly<Record<string, string>>
  readonly children: readonly XmlNode[]
  /** Raw concatenated direct text content (not trimmed). */
  readonly text: string
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
}

export function escapeXmlText(value: string): string {
  return value.replace(/[&<>]/gu, (char) => (char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'))
}

export function escapeXmlAttr(value: string): string {
  return value.replace(/[&<>"]/gu, (char) => {
    if (char === '&') return '&amp;'
    if (char === '<') return '&lt;'
    if (char === '>') return '&gt;'
    return '&quot;'
  })
}

export function decodeEntities(raw: string): string {
  if (!raw.includes('&')) return raw
  return raw.replace(/&(#[xX][0-9A-Fa-f]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/gu, (match, body: string) => {
    if (body.startsWith('#')) {
      const hex = body.charAt(1) === 'x' || body.charAt(1) === 'X'
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10)
      if (!Number.isFinite(code)) return match
      try {
        return String.fromCodePoint(code)
      } catch {
        return match
      }
    }
    return NAMED_ENTITIES[body] ?? match
  })
}

export function parseXml(source: string): XmlNode {
  const scanner = new XmlScanner(source)
  return scanner.parseDocument()
}

/** Parse, or return null instead of throwing. Callers that must not crash use this. */
export function tryParseXml(source: string): XmlNode | null {
  try {
    return parseXml(source)
  } catch {
    return null
  }
}

class XmlScanner {
  readonly #src: string
  #pos = 0

  constructor(source: string) {
    // Strip a UTF-8 BOM; some producers emit one and it would break the first tag.
    this.#src = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source
  }

  get #eof(): boolean {
    return this.#pos >= this.#src.length
  }

  #peek(offset = 0): string {
    return this.#src.charAt(this.#pos + offset)
  }

  #skipWhitespace(): void {
    while (!this.#eof) {
      const char = this.#peek()
      if (char === ' ' || char === '\t' || char === '\n' || char === '\r') this.#pos += 1
      else break
    }
  }

  /** Skip whitespace, XML declarations, comments and DOCTYPE-style declarations. */
  #skipMisc(): void {
    for (;;) {
      this.#skipWhitespace()
      if (this.#src.startsWith('<?', this.#pos)) {
        const end = this.#src.indexOf('?>', this.#pos)
        this.#pos = end < 0 ? this.#src.length : end + 2
        continue
      }
      if (this.#src.startsWith('<!--', this.#pos)) {
        const end = this.#src.indexOf('-->', this.#pos)
        this.#pos = end < 0 ? this.#src.length : end + 3
        continue
      }
      if (this.#src.startsWith('<!', this.#pos)) {
        const end = this.#src.indexOf('>', this.#pos)
        this.#pos = end < 0 ? this.#src.length : end + 1
        continue
      }
      return
    }
  }

  #readName(): string {
    const start = this.#pos
    while (!this.#eof) {
      const char = this.#peek()
      if (
        char === ' ' || char === '\t' || char === '\n' || char === '\r' ||
        char === '>' || char === '/' || char === '=' || char === '<' || char === ''
      ) {
        break
      }
      this.#pos += 1
    }
    return this.#src.slice(start, this.#pos)
  }

  parseDocument(): XmlNode {
    this.#skipMisc()
    if (this.#eof) throw new Error('XML document is empty.')
    const root = this.#parseElement()
    return root
  }

  #parseElement(): XmlNode {
    if (this.#peek() !== '<') throw new Error(`Expected an element at offset ${this.#pos}.`)
    this.#pos += 1
    const name = this.#readName()
    if (name.length === 0) throw new Error(`Element name missing at offset ${this.#pos}.`)

    const attributes: Record<string, string> = {}
    for (;;) {
      this.#skipWhitespace()
      const char = this.#peek()
      if (char === '') throw new Error(`Element <${name}> was not closed.`)
      if (char === '/') {
        if (this.#peek(1) !== '>') throw new Error(`Malformed self-closing tag <${name}>.`)
        this.#pos += 2
        return { name, localName: localNameOf(name), attributes, children: [], text: '' }
      }
      if (char === '>') {
        this.#pos += 1
        break
      }
      const attributeName = this.#readName()
      if (attributeName.length === 0) throw new Error(`Attribute name missing in <${name}>.`)
      this.#skipWhitespace()
      if (this.#peek() !== '=') throw new Error(`Attribute ${attributeName} in <${name}> is missing "=".`)
      this.#pos += 1
      this.#skipWhitespace()
      const quote = this.#peek()
      if (quote !== '"' && quote !== "'") throw new Error(`Attribute ${attributeName} in <${name}> is not quoted.`)
      this.#pos += 1
      const end = this.#src.indexOf(quote, this.#pos)
      if (end < 0) throw new Error(`Attribute ${attributeName} in <${name}> is unterminated.`)
      attributes[attributeName] = decodeEntities(this.#src.slice(this.#pos, end))
      this.#pos = end + 1
    }

    const children: XmlNode[] = []
    let text = ''
    for (;;) {
      const next = this.#src.indexOf('<', this.#pos)
      if (next < 0) throw new Error(`Element <${name}> was not closed.`)
      if (next > this.#pos) {
        text += decodeEntities(this.#src.slice(this.#pos, next))
        this.#pos = next
      }
      if (this.#src.startsWith('<!--', this.#pos)) {
        const end = this.#src.indexOf('-->', this.#pos)
        this.#pos = end < 0 ? this.#src.length : end + 3
        continue
      }
      if (this.#src.startsWith('<![CDATA[', this.#pos)) {
        const end = this.#src.indexOf(']]>', this.#pos)
        if (end < 0) throw new Error(`Unterminated CDATA in <${name}>.`)
        text += this.#src.slice(this.#pos + 9, end)
        this.#pos = end + 3
        continue
      }
      if (this.#src.startsWith('<?', this.#pos)) {
        const end = this.#src.indexOf('?>', this.#pos)
        this.#pos = end < 0 ? this.#src.length : end + 2
        continue
      }
      if (this.#src.startsWith('</', this.#pos)) {
        this.#pos += 2
        const closing = this.#readName()
        this.#skipWhitespace()
        if (this.#peek() !== '>') throw new Error(`Malformed closing tag </${closing}>.`)
        this.#pos += 1
        if (closing !== name) throw new Error(`Mismatched tags: <${name}> closed by </${closing}>.`)
        return { name, localName: localNameOf(name), attributes, children, text }
      }
      children.push(this.#parseElement())
    }
  }
}

export function localNameOf(name: string): string {
  const colon = name.indexOf(':')
  return colon < 0 ? name : name.slice(colon + 1)
}

export function attrOf(node: XmlNode, name: string): string | null {
  return node.attributes[name] ?? null
}

/** Children whose local name matches, regardless of namespace prefix. */
export function childrenNamed(node: XmlNode, localName: string): readonly XmlNode[] {
  return node.children.filter((child) => child.localName === localName)
}

export function childNamed(node: XmlNode, localName: string): XmlNode | null {
  return node.children.find((child) => child.localName === localName) ?? null
}

/** Depth-first search for the first descendant with this local name. */
export function findDescendant(node: XmlNode, localName: string): XmlNode | null {
  for (const child of node.children) {
    if (child.localName === localName) return child
    const nested = findDescendant(child, localName)
    if (nested !== null) return nested
  }
  return null
}

export function findAllDescendants(node: XmlNode, localName: string): readonly XmlNode[] {
  const found: XmlNode[] = []
  const walk = (current: XmlNode): void => {
    for (const child of current.children) {
      if (child.localName === localName) found.push(child)
      walk(child)
    }
  }
  walk(node)
  return found
}

/** Trimmed text content of a node's direct text plus its immediate text children. */
export function textOf(node: XmlNode): string {
  const own = node.text.trim()
  if (node.children.length === 0) return own
  let nested = ''
  for (const child of node.children) {
    if (child.children.length > 0) continue
    nested += child.text
  }
  return (own + nested).trim()
}

/** All text in document order, depth-first. Used to extract shape/paragraph text. */
export function collectText(node: XmlNode): string {
  const parts: string[] = []
  const walk = (current: XmlNode): void => {
    if (current.children.length === 0) {
      const value = current.text.trim()
      if (value.length > 0) parts.push(value)
      return
    }
    for (const child of current.children) walk(child)
  }
  walk(node)
  return parts.join('\n')
}
