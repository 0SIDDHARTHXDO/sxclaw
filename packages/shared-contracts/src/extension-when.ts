/**
 * Restricted `when` clauses and keybinding chords for contributed menus and views.
 *
 * This is deliberately NOT the VS Code when-clause language. It supports the small,
 * auditable subset a contributed tree view actually needs:
 *
 *   - comparisons: `view == 'some.view'`, `viewItem != 'folder'`,
 *     `resourceExtname == '.ts'`, `workspaceFolderCount > 0`
 *   - booleans: `&&`, `||`, `!`, parentheses
 *   - truthiness: a bare context key
 *
 * There is no regex operator, no function call and no implicit host data. Unknown
 * keys evaluate to `undefined` (falsy), and an unparseable clause evaluates to
 * false — a broken contribution hides its UI instead of exposing it. Context values
 * are supplied explicitly by the caller.
 */

export type WhenValue = string | number | boolean | null | undefined

const KEY = /^[A-Za-z][A-Za-z0-9._-]*$/u
const STRING = /^'(?:[^'\\]|\\.)*'$|^"(?:[^"\\]|\\.)*"$/u

interface Token {
  readonly type: 'value' | 'key' | 'op' | 'lparen' | 'rparen'
  readonly value: string
}

const tokenize = (source: string): Token[] | null => {
  const tokens: Token[] = []
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (char === undefined) break
    if (/\s/u.test(char)) {
      index += 1
      continue
    }
    if (char === '(') {
      tokens.push({ type: 'lparen', value: '(' })
      index += 1
      continue
    }
    if (char === ')') {
      tokens.push({ type: 'rparen', value: ')' })
      index += 1
      continue
    }
    if (char === '&' || char === '|') {
      const next = source[index + 1]
      if (next !== char) return null
      tokens.push({ type: 'op', value: char === '&' ? '&&' : '||' })
      index += 2
      continue
    }
    if (char === '!' || char === '=' || char === '<' || char === '>') {
      const next = source[index + 1]
      if (char === '!' && next === '=') {
        tokens.push({ type: 'op', value: '!=' })
        index += 2
        continue
      }
      if (char === '=' && next === '=') {
        tokens.push({ type: 'op', value: '==' })
        index += 2
        continue
      }
      if (char === '<' && next === '=') {
        tokens.push({ type: 'op', value: '<=' })
        index += 2
        continue
      }
      if (char === '>' && next === '=') {
        tokens.push({ type: 'op', value: '>=' })
        index += 2
        continue
      }
      if (char === '!') {
        tokens.push({ type: 'op', value: '!' })
        index += 1
        continue
      }
      if (char === '<' || char === '>') {
        tokens.push({ type: 'op', value: char })
        index += 1
        continue
      }
      return null
    }
    if (char === "'" || char === '"') {
      const quote = char
      let end = index + 1
      let value = ''
      while (end < source.length) {
        const inner = source[end]
        if (inner === '\\') {
          const escaped = source[end + 1]
          if (escaped === undefined) return null
          value += escaped
          end += 2
          continue
        }
        if (inner === quote) break
        value += inner
        end += 1
      }
      if (source[end] !== quote) return null
      tokens.push({ type: 'value', value: value.slice(0, 200) })
      index = end + 1
      continue
    }
    let end = index
    while (end < source.length && /[A-Za-z0-9._-]/u.test(source[end] ?? '')) end += 1
    if (end === index) return null
    const word = source.slice(index, end)
    if (word === 'true') tokens.push({ type: 'value', value: 'true' })
    else if (word === 'false') tokens.push({ type: 'value', value: 'false' })
    else if (/^-?\d+(?:\.\d+)?$/u.test(word)) tokens.push({ type: 'value', value: word })
    else if (KEY.test(word)) tokens.push({ type: 'key', value: word })
    else return null
    index = end
    if (tokens.length > 200) return null
  }
  return tokens
}

type Node =
  | { readonly kind: 'literal'; readonly value: WhenValue }
  | { readonly kind: 'context'; readonly key: string }
  | { readonly kind: 'not'; readonly child: Node }
  | { readonly kind: 'binary'; readonly op: '&&' | '||'; readonly left: Node; readonly right: Node }
  | { readonly kind: 'compare'; readonly op: '==' | '!=' | '<' | '>' | '<=' | '>='; readonly left: Node; readonly right: Node }

class Parser {
  readonly #tokens: Token[]
  #index = 0

  constructor(tokens: Token[]) {
    this.#tokens = tokens
  }

  parse(): Node | null {
    const node = this.#or()
    return node !== null && this.#index === this.#tokens.length ? node : null
  }

  #peek(): Token | undefined {
    return this.#tokens[this.#index]
  }

  #take(): Token | undefined {
    const token = this.#tokens[this.#index]
    this.#index += 1
    return token
  }

  #or(): Node | null {
    let left = this.#and()
    if (left === null) return null
    while (this.#peek()?.type === 'op' && this.#peek()?.value === '||') {
      this.#take()
      const right = this.#and()
      if (right === null) return null
      left = { kind: 'binary', op: '||', left, right }
    }
    return left
  }

  #and(): Node | null {
    let left = this.#unary()
    if (left === null) return null
    while (this.#peek()?.type === 'op' && this.#peek()?.value === '&&') {
      this.#take()
      const right = this.#unary()
      if (right === null) return null
      left = { kind: 'binary', op: '&&', left, right }
    }
    return left
  }

  #unary(): Node | null {
    const token = this.#peek()
    if (token?.type === 'op' && token.value === '!') {
      this.#take()
      const child = this.#unary()
      return child === null ? null : { kind: 'not', child }
    }
    return this.#comparison()
  }

  #comparison(): Node | null {
    const left = this.#primary()
    if (left === null) return null
    const token = this.#peek()
    if (token?.type === 'op' && ['==', '!=', '<', '>', '<=', '>='].includes(token.value)) {
      this.#take()
      const right = this.#comparisonValue()
      if (right === null) return null
      return {
        kind: 'compare',
        op: token.value as '==' | '!=' | '<' | '>' | '<=' | '>=',
        left,
        right
      }
    }
    return left
  }

  /** The right side of a comparison: a bare identifier is a STRING value, as in VS Code's `view == myView`. */
  #comparisonValue(): Node | null {
    const token = this.#peek()
    if (token?.type === 'key') {
      this.#take()
      return { kind: 'literal', value: token.value }
    }
    return this.#primary()
  }

  #primary(): Node | null {
    const token = this.#take()
    if (token === undefined) return null
    if (token.type === 'lparen') {
      const inner = this.#or()
      if (inner === null) return null
      const close = this.#take()
      return close?.type === 'rparen' ? inner : null
    }
    if (token.type === 'value') {
      if (token.value === 'true') return { kind: 'literal', value: true }
      if (token.value === 'false') return { kind: 'literal', value: false }
      if (/^-?\d+(?:\.\d+)?$/u.test(token.value)) return { kind: 'literal', value: Number(token.value) }
      return { kind: 'literal', value: token.value }
    }
    if (token.type === 'key') return { kind: 'context', key: token.value }
    return null
  }
}

const parse = (source: string): Node | null => {
  const tokens = tokenize(source)
  return tokens === null || tokens.length === 0 ? null : new Parser(tokens).parse()
}

const evaluate = (node: Node, context: Readonly<Record<string, WhenValue>>): WhenValue => {
  switch (node.kind) {
    case 'literal':
      return node.value
    case 'context':
      return context[node.key]
    case 'not':
      return !evaluate(node.child, context)
    case 'binary': {
      const left = evaluate(node.left, context)
      if (node.op === '&&') return Boolean(left) && Boolean(evaluate(node.right, context))
      return Boolean(left) || Boolean(evaluate(node.right, context))
    }
    case 'compare': {
      const left = evaluate(node.left, context)
      const right = evaluate(node.right, context)
      switch (node.op) {
        case '==':
          return String(left ?? '') === String(right ?? '')
        case '!=':
          return String(left ?? '') !== String(right ?? '')
        default: {
          const a = typeof left === 'number' ? left : Number(left)
          const b = typeof right === 'number' ? right : Number(right)
          if (!Number.isFinite(a) || !Number.isFinite(b)) return false
          if (node.op === '<') return a < b
          if (node.op === '>') return a > b
          if (node.op === '<=') return a <= b
          return a >= b
        }
      }
    }
  }
}

/** True when the clause is absent/empty or evaluates truthy. Invalid clauses are false. */
export function evaluateWhenClause(
  clause: string | null | undefined,
  context: Readonly<Record<string, WhenValue>>
): boolean {
  if (clause === null || clause === undefined) return true
  const trimmed = clause.trim()
  if (trimmed.length === 0) return true
  const node = parse(trimmed)
  if (node === null) return false
  try {
    return Boolean(evaluate(node, context))
  } catch {
    return false
  }
}

/** Exposed for the manifest audit: an invalid clause is reported, not silently accepted. */
export function isValidWhenClause(clause: string): boolean {
  const trimmed = clause.trim()
  return trimmed.length > 0 && parse(trimmed) !== null
}

export interface KeybindingChord {
  readonly ctrl: boolean
  readonly meta: boolean
  readonly alt: boolean
  readonly shift: boolean
  readonly key: string
}

const MODIFIERS = new Set(['ctrl', 'shift', 'alt', 'meta'])

/** Parse and normalize a declared chord (`control`→ctrl, `cmd`→meta, `option`→alt). */
export function parseKeybindingChord(raw: string): KeybindingChord | null {
  const parts = raw.trim().toLowerCase().split('+').map((part) => part.trim()).filter((part) => part.length > 0)
  if (parts.length < 2 || parts.length > 5) return null
  const key = parts[parts.length - 1]?.replace(/^key\./u, '')
  if (key === undefined || key.length === 0 || key.length > 20) return null
  const modifiers = new Set(parts.slice(0, -1).map((part) => {
    if (part === 'control') return 'ctrl'
    if (part === 'cmd' || part === 'command') return 'meta'
    if (part === 'option') return 'alt'
    return part
  }))
  if ([...modifiers].some((modifier) => !MODIFIERS.has(modifier))) return null
  if (modifiers.size !== parts.length - 1) return null
  const alias: Readonly<Record<string, string>> = {
    esc: 'escape',
    spacebar: ' ',
    space: ' ',
    del: 'delete',
    return: 'enter',
    plus: '+'
  }
  return {
    ctrl: modifiers.has('ctrl'),
    meta: modifiers.has('meta'),
    alt: modifiers.has('alt'),
    shift: modifiers.has('shift'),
    key: alias[key] ?? key
  }
}

export interface KeyEventLike {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

/** Exact modifier match; typing an unmodified `r` never triggers `ctrl+alt+r`. */
export function matchesKeybindingChord(chord: KeybindingChord, event: KeyEventLike): boolean {
  if (event.ctrlKey !== chord.ctrl) return false
  if (event.metaKey !== chord.meta) return false
  if (event.altKey !== chord.alt) return false
  if (event.shiftKey !== chord.shift) return false
  return event.key.toLowerCase() === chord.key.toLowerCase()
}

/** Normalize a chord for display (`Ctrl+Alt+R`, `⌘⇧P` handled by the renderer). */
export function formatKeybinding(chord: KeybindingChord): string {
  const parts: string[] = []
  if (chord.ctrl) parts.push('Ctrl')
  if (chord.meta) parts.push('Meta')
  if (chord.alt) parts.push('Alt')
  if (chord.shift) parts.push('Shift')
  const key = chord.key === ' ' ? 'Space' : chord.key.length === 1 ? chord.key.toUpperCase() : `${chord.key[0]?.toUpperCase() ?? ''}${chord.key.slice(1)}`
  parts.push(key)
  return parts.join('+')
}

/** The chord this platform should use. */
export function platformKeybinding(key: string, mac: string | null, isMac: boolean): string {
  return isMac && mac !== null ? mac : key
}
