/**
 * A25 Tier 2 — VS Code color theme → Monaco conversion.
 *
 * TextMate scopes do not map 1:1 to Monaco's tokenizer categories, so this converter
 * is explicitly a PREFIX-BASED approximation over the token categories Monaco's own
 * grammars emit (comment/string/keyword/number/type/function/tag/attribute/variable/
 * delimiter/invalid). A theme may therefore look less rich than in VS Code — that is
 * an honest limitation of this build, not a silent failure.
 */

import type { ExtensionTheme } from '@openassist/shared-contracts'

export interface MonacoThemeData {
  readonly base: 'vs' | 'vs-dark' | 'hc-black'
  readonly rules: ReadonlyArray<{ readonly token: string; readonly foreground?: string; readonly fontStyle?: string }>
  readonly colors: Readonly<Record<string, string>>
}

/** The workbench colors Monaco actually consumes; everything else is ignored. */
const MONACO_COLOR_KEYS: ReadonlySet<string> = new Set([
  'editor.background',
  'editor.foreground',
  'editorLineNumber.foreground',
  'editorLineNumber.activeForeground',
  'editor.lineHighlightBackground',
  'editor.selectionBackground',
  'editorCursor.foreground',
  'editorIndentGuide.background1',
  'editorIndentGuide.activeBackground1',
  'editorBracketMatch.background',
  'editorBracketMatch.border',
  'editorWidget.background',
  'editorWidget.border',
  'editorSuggestWidget.background',
  'editorSuggestWidget.selectedBackground',
  'editorHoverWidget.background',
  'editorGutter.background',
  'scrollbarSlider.background',
  'scrollbarSlider.hoverBackground',
  'scrollbarSlider.activeBackground',
  'editorError.foreground',
  'editorWarning.foreground',
  'editorInfo.foreground',
  'editorOverviewRuler.border'
])

const TOKEN_FOR_SCOPE: ReadonlyArray<readonly [RegExp, string]> = [
  [/^comment\b/u, 'comment'],
  [/^string\b/u, 'string'],
  [/^constant\.numeric\b/u, 'number'],
  [/^constant\.character\b/u, 'string'],
  [/^constant\.language\b/u, 'keyword'],
  [/^keyword\b/u, 'keyword'],
  [/^storage\b/u, 'keyword'],
  [/^entity\.name\.function\b/u, 'function'],
  [/^support\.function\b/u, 'function'],
  [/^meta\.function-call\b/u, 'function'],
  [/^variable\.function\b/u, 'function'],
  [/^entity\.name\.(?:type|class|struct|interface|enum)\b/u, 'type'],
  [/^support\.(?:type|class)\b/u, 'type'],
  [/^entity\.name\.tag\b/u, 'tag'],
  [/^meta\.tag\b/u, 'tag'],
  [/^entity\.other\.attribute-name\b/u, 'attribute.name'],
  [/^variable\b/u, 'variable'],
  [/^punctuation\b/u, 'delimiter'],
  [/^meta\.brace\b/u, 'delimiter'],
  [/^invalid\b/u, 'invalid']
]

/** '#abc' → 'aabbcc'; '#aabbccdd' → 'aabbcc' (Monaco rules take 6-digit RGB). */
export function normalizeHex(value: string): string | null {
  let hex = value.trim()
  if (!hex.startsWith('#')) return null
  hex = hex.slice(1)
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
  if (hex.length === 4) hex = hex.split('').map((c) => c + c).join('').slice(0, 6)
  if (hex.length === 8) hex = hex.slice(0, 6)
  return /^[0-9a-fA-F]{6}$/u.test(hex) ? hex.toLowerCase() : null
}

/** The first scope in the entry that maps to a Monaco token category wins. */
export function monacoTokenForScopes(scopes: readonly string[]): string | null {
  for (const scope of scopes) {
    for (const [pattern, token] of TOKEN_FOR_SCOPE) {
      if (pattern.test(scope)) return token
    }
  }
  return null
}

const FONT_STYLE_MAP: Readonly<Record<string, string>> = {
  '': '',
  italic: 'italic',
  bold: 'bold',
  underline: 'underline',
  'italic bold': 'italic bold',
  'bold italic': 'bold italic'
}

export function themeToMonaco(theme: ExtensionTheme): MonacoThemeData {
  const rules: Array<{ token: string; foreground?: string; fontStyle?: string }> = []
  const seen = new Set<string>()
  for (const entry of theme.tokenColors) {
    const token = monacoTokenForScopes(entry.scopes)
    if (token === null || seen.has(token)) continue
    const foreground = entry.foreground === null ? null : normalizeHex(entry.foreground)
    const fontStyle = entry.fontStyle === null ? null : FONT_STYLE_MAP[entry.fontStyle] ?? null
    if (foreground === null && (fontStyle === null || fontStyle.length === 0)) continue
    seen.add(token)
    rules.push({
      token,
      ...(foreground === null ? {} : { foreground }),
      ...(fontStyle === null || fontStyle.length === 0 ? {} : { fontStyle })
    })
  }
  const colors: Record<string, string> = {}
  for (const [key, value] of Object.entries(theme.colors)) {
    if (!MONACO_COLOR_KEYS.has(key)) continue
    const normalized = normalizeHex(value)
    if (normalized !== null) colors[key] = `#${normalized}`
  }
  return { base: theme.base, rules, colors }
}

/** Monaco theme names must be stable and simple; the full id rides in a suffix hash. */
export function monacoThemeId(extensionThemeId: string): string {
  let hash = 5381
  for (let index = 0; index < extensionThemeId.length; index += 1) {
    hash = ((hash << 5) + hash + extensionThemeId.charCodeAt(index)) | 0
  }
  const slug = extensionThemeId.toLowerCase().replace(/[^a-z0-9-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40)
  return `ext-${slug}-${(hash >>> 0).toString(36)}`
}
