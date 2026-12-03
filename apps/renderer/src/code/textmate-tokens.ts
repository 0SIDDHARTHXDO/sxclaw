/**
 * TextMate token mapping (Milestone 40) — pure, so the node test suite can exercise it
 * against the REAL engine without Monaco.
 *
 * `vscode-textmate` produces one token per span with the full scope stack
 * (`['source.sample', 'keyword.control.sample']`). Monaco's `TokensProvider` wants a
 * single token-type string per span; that type is what a theme rule matches. The mapping
 * below is an approximation of VS Code's `standardTokenType` (documented as such in the
 * capability matrix): the most specific scope decides first.
 */

export interface RawToken {
  readonly startIndex: number
  readonly scopes: readonly string[]
}

export interface MappedToken {
  readonly startIndex: number
  /** Monaco token type — '' means "no rule matches, use the editor foreground". */
  readonly scopes: string
}

interface ScopeRule {
  readonly pattern: RegExp
  readonly token: string
}

const SCOPE_RULES: readonly ScopeRule[] = [
  { pattern: /^invalid/u, token: 'invalid' },
  { pattern: /^comment/u, token: 'comment' },
  { pattern: /^string/u, token: 'string' },
  { pattern: /^constant\.(numeric|integer|float)/u, token: 'number' },
  { pattern: /^constant/u, token: 'constant' },
  { pattern: /^(keyword|storage\.modifier)/u, token: 'keyword' },
  { pattern: /^(storage\.type|entity\.name\.(type|class|namespace)|support\.(type|class))/u, token: 'type' },
  { pattern: /^(entity\.name\.function|support\.function|meta\.function)/u, token: 'function' },
  { pattern: /^(entity\.name\.tag|meta\.tag)/u, token: 'tag' },
  { pattern: /^entity\.other\.attribute-value/u, token: 'attribute.value' },
  { pattern: /^entity\.other\.attribute-name/u, token: 'attribute.name' },
  { pattern: /^(variable|entity\.name\.variable)/u, token: 'variable' },
  { pattern: /^(punctuation|operator|meta\.brace)/u, token: 'delimiter' },
  { pattern: /^entity\.name/u, token: 'identifier' }
]

/** The Monaco token type for one span, chosen from its most specific scope. */
export const tokenTypeForScopes = (scopes: readonly string[]): string => {
  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index] ?? ''
    for (const rule of SCOPE_RULES) {
      if (rule.pattern.test(scope)) return rule.token
    }
  }
  return ''
}

/** Map a whole line; a leading empty span is dropped so Monaco starts at token 0. */
export const mapTokens = (tokens: readonly RawToken[]): MappedToken[] => {
  const mapped: MappedToken[] = []
  for (const token of tokens) {
    const type = tokenTypeForScopes(token.scopes)
    const previous = mapped[mapped.length - 1]
    // Merging adjacent spans of the same type keeps the provider's output small.
    if (previous !== undefined && previous.scopes === type) continue
    if (mapped.length === 0 && token.startIndex > 0) mapped.push({ startIndex: 0, scopes: '' })
    mapped.push({ startIndex: token.startIndex, scopes: type })
  }
  if (mapped.length === 0) mapped.push({ startIndex: 0, scopes: '' })
  return mapped
}

export interface TokenizeStep<TState> {
  readonly tokens: readonly RawToken[]
  readonly state: TState
}

/**
 * Per-line memoization over a stateful tokenizer.
 *
 * States are immutable stacks, so identity is a sound cache key; the map is bounded so a
 * long editing session cannot grow it without limit.
 */
export function createTokenCache<TState>(
  tokenizeLine: (line: string, state: TState) => TokenizeStep<TState>,
  limit = 4_000
): (line: string, state: TState) => { tokens: MappedToken[]; state: TState } {
  const stateKey = new Map<TState, number>()
  const cache = new Map<string, { tokens: MappedToken[]; state: TState }>()
  let nextKey = 1
  return (line, state) => {
    let key = stateKey.get(state)
    if (key === undefined) {
      key = nextKey
      nextKey += 1
      stateKey.set(state, key)
    }
    const cacheKey = `${key}\u0000${line}`
    const hit = cache.get(cacheKey)
    if (hit !== undefined) return hit
    const step = tokenizeLine(line, state)
    const entry = { tokens: mapTokens(step.tokens), state: step.state }
    if (cache.size >= limit) {
      cache.clear()
      stateKey.clear()
    }
    cache.set(cacheKey, entry)
    return entry
  }
}
