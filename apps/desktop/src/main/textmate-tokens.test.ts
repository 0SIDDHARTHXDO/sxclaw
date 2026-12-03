/**
 * TextMate token pipeline against the REAL engine (Milestone 40).
 *
 * Lives in the node-typed project because it reads the oniguruma WASM from node_modules
 * and exercises the renderer's pure mapping module directly: a small grammar is tokenized
 * and the resulting scopes are mapped to Monaco token types. No Monaco, no browser, no
 * stubs — this is the same engine the renderer lazy-loads at runtime.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadWASM, OnigScanner, OnigString } from 'vscode-oniguruma'
import { INITIAL, Registry, parseRawGrammar, type IGrammar, type StateStack } from 'vscode-textmate'
import { createTokenCache, mapTokens, tokenTypeForScopes } from '../../../renderer/src/code/textmate-tokens'

const GRAMMAR = {
  scopeName: 'source.sample',
  patterns: [
    { match: '\\b(hola|adios)\\b', name: 'keyword.control.sample' },
    { begin: '"', end: '"', name: 'string.quoted.double.sample' },
    { match: '//.*$', name: 'comment.line.double-slash.sample' },
    { match: '\\b\\d+\\b', name: 'constant.numeric.sample' },
    {
      match: '\\b([a-z]+)(?=\\()',
      name: 'entity.name.function.sample',
      captures: { 1: { name: 'entity.name.function.sample' } }
    }
  ]
}

let grammar: IGrammar

beforeAll(async () => {
  const wasmPath = join(process.cwd(), 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm')
  const bytes = readFileSync(wasmPath)
  await loadWASM(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  const registry = new Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new OnigScanner(patterns),
      createOnigString: (value) => new OnigString(value)
    }),
    loadGrammar: async (scopeName) =>
      scopeName === GRAMMAR.scopeName ? parseRawGrammar(JSON.stringify(GRAMMAR), 'sample.tmLanguage.json') : null
  })
  const loaded = await registry.loadGrammar(GRAMMAR.scopeName)
  if (loaded === null) throw new Error('The fixture grammar did not load.')
  grammar = loaded
})

describe('TextMate token types', () => {
  it('maps the most specific scope for each span', () => {
    expect(tokenTypeForScopes(['source.sample', 'keyword.control.sample'])).toBe('keyword')
    expect(tokenTypeForScopes(['source.sample', 'string.quoted.double.sample'])).toBe('string')
    expect(tokenTypeForScopes(['source.sample', 'comment.line.double-slash.sample'])).toBe('comment')
    expect(tokenTypeForScopes(['source.sample', 'constant.numeric.sample'])).toBe('number')
    expect(tokenTypeForScopes(['source.sample', 'entity.name.function.sample'])).toBe('function')
    expect(tokenTypeForScopes(['source.sample', 'entity.name.type.sample'])).toBe('type')
    expect(tokenTypeForScopes(['source.sample', 'punctuation.definition.string.sample'])).toBe('delimiter')
    // An unknown scope keeps the editor foreground.
    expect(tokenTypeForScopes(['source.sample', 'meta.unknown.sample'])).toBe('')
    expect(tokenTypeForScopes([])).toBe('')
  })

  it('tokenizes a real line with the real engine and labels every construct', () => {
    const line = 'hola "world" 42 // note'
    const mapped = mapTokens(grammar.tokenizeLine(line, INITIAL).tokens)
    // The token CONTAINING an index decides its color; spans are not one char wide.
    const typeAt = (index: number): string | undefined => {
      let match: string | undefined
      for (const token of mapped) {
        if (token.startIndex <= index) match = token.scopes
        else break
      }
      return match
    }
    expect(typeAt(0)).toBe('keyword')
    expect(typeAt(line.indexOf('"'))).toBe('string')
    expect(typeAt(line.indexOf('world'))).toBe('string')
    expect(typeAt(line.indexOf('42'))).toBe('number')
    expect(typeAt(line.indexOf('//'))).toBe('comment')
    expect(typeAt(line.indexOf('note'))).toBe('comment')
  })

  it('labels functions through a capture group', () => {
    const line = 'deploy() now'
    const mapped = mapTokens(grammar.tokenizeLine(line, INITIAL).tokens)
    expect(mapped[0]?.scopes).toBe('function')
    expect(mapped[mapped.length - 1]?.scopes).toBe('')
  })

  it('always starts at index 0 so Monaco can paint the whole line', () => {
    const mapped = mapTokens(grammar.tokenizeLine('  42', INITIAL).tokens)
    expect(mapped[0]).toEqual({ startIndex: 0, scopes: '' })
    expect(mapped.find((token) => token.startIndex === 2)?.scopes).toBe('number')
    expect(mapTokens([])).toEqual([{ startIndex: 0, scopes: '' }])
  })

  it('caches by state identity and line, and re-tokenizes a different line', () => {
    const tokensFor = createTokenCache<StateStack>((line, state) => {
      const next = grammar.tokenizeLine(line, state)
      return { tokens: next.tokens, state: next.ruleStack }
    })
    const first = tokensFor('hola', INITIAL)
    expect(tokensFor('hola', INITIAL)).toBe(first)
    const other = tokensFor('adios', INITIAL)
    expect(other).not.toBe(first)
    expect(other.tokens[0]?.scopes).toBe('keyword')
  })
})
