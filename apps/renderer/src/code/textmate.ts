/**
 * TextMate grammar activation for contributed languages (Milestone 40).
 *
 * The engine (`vscode-textmate` + `vscode-oniguruma`) is loaded LAZILY, only when an
 * enabled extension actually contributes a grammar for a non-built-in language. The WASM
 * binary is inlined as base64 (see `wasmBase64` in electron.vite.config.ts) because the
 * packaged renderer runs from `file://`, where fetching an emitted asset is refused.
 *
 * Built-in languages keep Monaco's own tokenizer: replacing, say, JavaScript's Monarch
 * grammar with a package's approximation would be a regression presented as a feature.
 * Grammar text is fetched one scope at a time through `extensions.readGrammar`, which
 * re-validates the extension id, the scope and the real file path in the main process.
 */

import type * as MonacoNamespace from 'monaco-editor'
import type { ExtensionGrammarContribution, InstalledExtension } from '@openassist/shared-contracts'
import type { IGrammar, RegistryOptions, StateStack } from 'vscode-textmate'
import { BUILTIN_LANGUAGE_IDS } from './editor-language'
import { createTokenCache, type MappedToken } from './textmate-tokens'

type Monaco = typeof MonacoNamespace

interface Engine {
  readonly textmate: typeof import('vscode-textmate')
  readonly onigLib: RegistryOptions['onigLib']
  readonly initial: StateStack
}

let enginePromise: Promise<Engine> | null = null

const loadEngine = (): Promise<Engine> => {
  enginePromise ??= (async () => {
    const [textmate, oniguruma, wasm] = await Promise.all([
      import('vscode-textmate'),
      import('vscode-oniguruma'),
      import('vscode-oniguruma/release/onig.wasm?base64')
    ])
    const binary = atob(wasm.default)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    await oniguruma.loadWASM(bytes.buffer)
    const onigLib: RegistryOptions['onigLib'] = Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (value) => new oniguruma.OnigString(value)
    })
    return { textmate, onigLib, initial: textmate.INITIAL }
  })()
  return enginePromise
}

class TokenState implements MonacoNamespace.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone(): TokenState {
    return new TokenState(this.stack)
  }
  equals(other: MonacoNamespace.languages.IState): boolean {
    return other instanceof TokenState && other.stack === this.stack
  }
}

const createProvider = (grammar: IGrammar, initial: StateStack): MonacoNamespace.languages.TokensProvider => {
  const tokensFor = createTokenCache<StateStack>((line, state) => {
    try {
      const result = grammar.tokenizeLine(line, state)
      return { tokens: result.tokens, state: result.ruleStack }
    } catch {
      // A pathological grammar must degrade to plain text, never break the editor.
      return { tokens: [], state }
    }
  })
  return {
    getInitialState: () => new TokenState(initial),
    tokenize(line: string, state: MonacoNamespace.languages.IState) {
      const stack = state instanceof TokenState ? state.stack : initial
      const entry: { tokens: MappedToken[]; state: StateStack } = tokensFor(line, stack)
      return { tokens: [...entry.tokens], endState: new TokenState(entry.state) }
    }
  }
}

/** Re-tokenize already-open models after a provider is registered or dropped. */
const retokenizeOpenModels = (monaco: Monaco, language: string): void => {
  for (const model of monaco.editor.getModels()) {
    if (model.getLanguageId() !== language) continue
    try {
      // setModelLanguage is a no-op for the same id, and the tokenizer is chosen when the
      // language changes — so the round trip is what actually re-colors the buffer.
      monaco.editor.setModelLanguage(model, 'plaintext')
      monaco.editor.setModelLanguage(model, language)
    } catch {
      // A model disposed mid-iteration is not an error worth reporting.
    }
  }
}

export interface AppliedGrammars {
  readonly scopeNames: string[]
  /** Languages whose models must be re-tokenized when these providers are dropped. */
  readonly languages: string[]
  readonly disposables: Array<{ dispose(): void }>
}

/**
 * Load and register every grammar whose language is not built in. Failures are per
 * grammar: one unreadable or malformed grammar never blocks the others.
 */
export async function activateTextMateGrammars(
  monaco: Monaco,
  grammars: readonly ExtensionGrammarContribution[],
  installed: readonly InstalledExtension[]
): Promise<AppliedGrammars> {
  const candidates = grammars.filter((grammar) => grammar.language === null || !BUILTIN_LANGUAGE_IDS.has(grammar.language))
  if (candidates.length === 0) return { scopeNames: [], languages: [], disposables: [] }

  // A grammar's text is fetched by (extension id, scope); the id comes from the same
  // installed list the payload came from, never from the grammar itself.
  const ownerOf = new Map<string, string>()
  for (const extension of installed) {
    for (const scopeName of extension.active.grammars) ownerOf.set(scopeName, extension.id)
  }
  const byScope = new Map(candidates.filter((grammar) => ownerOf.has(grammar.scopeName)).map((grammar) => [grammar.scopeName, grammar]))
  if (byScope.size === 0) return { scopeNames: [], languages: [], disposables: [] }

  let engine: Engine
  try {
    engine = await loadEngine()
  } catch (error) {
    // Not user-facing, but a broken engine must be diagnosable from the console.
    console.warn('[textmate] the grammar engine could not load:', error)
    return { scopeNames: [], languages: [], disposables: [] }
  }

  const registry = new engine.textmate.Registry({
    onigLib: engine.onigLib,
    loadGrammar: async (scopeName) => {
      const id = ownerOf.get(scopeName)
      if (id === undefined || !byScope.has(scopeName)) return null
      try {
        const result = await window.desktopApi.extensions.readGrammar({ id, scopeName })
        if (!result.ok) return null
        const text = result.data.content
        const filePath = text.trimStart().startsWith('{') ? `${scopeName}.json` : `${scopeName}.plist`
        return engine.textmate.parseRawGrammar(text, filePath)
      } catch (error) {
        console.warn('[textmate] grammar text unavailable:', scopeName, error)
        return null
      }
    }
  })

  const applied: AppliedGrammars = { scopeNames: [], languages: [], disposables: [] }
  for (const grammar of byScope.values()) {
    if (grammar.language === null) continue
    try {
      const loaded = await registry.loadGrammar(grammar.scopeName)
      if (loaded === null) continue
      applied.disposables.push(monaco.languages.setTokensProvider(grammar.language, createProvider(loaded, engine.initial)))
      applied.scopeNames.push(grammar.scopeName)
      applied.languages.push(grammar.language)
      retokenizeOpenModels(monaco, grammar.language)
    } catch (error) {
      // Keep going: the remaining grammars are independent.
      console.warn('[textmate] grammar activation failed:', grammar.scopeName, error)
    }
  }
  return applied
}

/** Restore Monaco's own tokenizer choice after a grammar is disabled or uninstalled. */
export function dropTextMateGrammars(
  monaco: Monaco,
  applied: AppliedGrammars,
  languages: readonly string[]
): void {
  for (const disposable of applied.disposables) {
    try {
      disposable.dispose()
    } catch {
      // Already disposed with the editor.
    }
  }
  for (const language of languages) retokenizeOpenModels(monaco, language)
}
