/**
 * `.editorconfig` indentation (Master PRD EDT-002; pairs with the file every template
 * now writes). Deliberately a documented SUBSET, not a full EditorConfig library:
 *
 *  - sections `[*]`, `[*.ext]`, `[*.{a,b}]`, `[name.ext]`, `[dir/**]`
 *  - keys `indent_style`, `indent_size`, `tab_width`
 *  - later matching sections override earlier ones; a file is matched by its basename
 *    when the pattern has no `/`, otherwise by its workspace-relative path
 *
 * Files inherit matching sections from ancestor directories inside the workspace.
 * A root declaration stops inheritance from preceding directories.
 */

export interface EditorConfigIndent {
  readonly tabSize: number
  readonly insertSpaces: boolean
}

interface Section {
  readonly patterns: readonly RegExp[]
  readonly hasWidthPattern: boolean
  readonly indentStyle: 'space' | 'tab' | null
  readonly indentSize: number | null
  readonly tabWidth: number | null
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

const globToRegExp = (glob: string): RegExp => {
  let source = '^'
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? ''
    if (char === '*') {
      if (glob[index + 1] === '*') {
        source += '.*'
        index += 1
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else if (char === '{') {
      const end = glob.indexOf('}', index)
      if (end > index) {
        const alternatives = glob.slice(index + 1, end).split(',').map(escapeRegExp)
        source += `(?:${alternatives.join('|')})`
        index = end
      } else {
        source += '\\{'
      }
    } else {
      source += escapeRegExp(char)
    }
  }
  return new RegExp(`${source}$`, 'u')
}

/**
 * Split a section header on commas that are NOT inside `{...}`. `[*.{c,cc,cpp}]` is ONE
 * pattern whose braces contain commas; splitting naively would invent four broken globs.
 */
const splitTopLevel = (value: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '{') depth += 1
    else if (char === '}') depth = Math.max(0, depth - 1)
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, index))
      start = index + 1
    }
  }
  parts.push(value.slice(start))
  return parts.map((part) => part.trim()).filter((part) => part.length > 0)
}

const parseNumber = (value: string | undefined): number | null => {
  if (value === undefined) return null
  const parsed = /^\d+$/u.test(value.trim()) ? Number(value.trim()) : NaN
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 16 ? parsed : null
}

/** Parse the INI subset. Unknown keys are ignored; malformed sections are skipped. */
export const parseEditorConfig = (text: string): Section[] => {
  const sections: Section[] = []
  let current: { patterns: string[]; values: Map<string, string> } | null = null
  const flush = (): void => {
    if (current === null) return
    const indentStyleValue = current.values.get('indent_style')?.trim().toLowerCase()
    const indentStyle = indentStyleValue === 'space' || indentStyleValue === 'tab' ? indentStyleValue : null
    sections.push({
      patterns: current.patterns.map(globToRegExp),
      hasWidthPattern: current.patterns.some((pattern) => pattern.includes('/')),
      indentStyle,
      indentSize: parseNumber(current.values.get('indent_size')),
      tabWidth: parseNumber(current.values.get('tab_width'))
    })
    current = null
  }
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#') || line.startsWith(';')) continue
    if (line.startsWith('[') && line.endsWith(']')) {
      flush()
      const inner = line.slice(1, -1).trim()
      if (inner.length === 0) continue
      current = { patterns: splitTopLevel(inner), values: new Map() }
      continue
    }
    const separator = line.indexOf('=')
    if (separator <= 0 || current === null) continue
    current.values.set(line.slice(0, separator).trim().toLowerCase(), line.slice(separator + 1))
  }
  flush()
  return sections
}

/**
 * The indentation this file should use, or null when the config says nothing about it.
 * `relativePath` is workspace-relative and uses `/`.
 */
export const resolveEditorConfig = (text: string, relativePath: string): EditorConfigIndent | null => {
  return resolveIndentation(relativePath, new Map([['', text]]))
}

export function configDirectories(path: string): string[] {
  const result = ['']
  for (let slash = path.indexOf('/'); slash >= 0; slash = path.indexOf('/', slash + 1)) result.push(path.slice(0, slash))
  return result
}

export function resolveIndentation(
  path: string, configs: ReadonlyMap<string, string>, defaults: EditorConfigIndent = {tabSize:4, insertSpaces:true}
): EditorConfigIndent | null {
  const basename = path.slice(path.lastIndexOf('/') + 1)
  let indentStyle: 'space' | 'tab' | null = null
  let indentSize: number | null = null
  let tabWidth: number | null = null
  for (const directory of configDirectories(path)) {
    const text = configs.get(directory)
    if (!text) continue
    const preamble = text.split(/^\s*\[/mu, 1)[0] ?? ''
    if (/^\s*root\s*=\s*true\s*$/imu.test(preamble)) {
      indentStyle = null
      indentSize = null
      tabWidth = null
    }
    const localPath = directory ? path.slice(directory.length + 1) : path
    for (const section of parseEditorConfig(text)) {
      const target = section.hasWidthPattern ? localPath : basename
      if (!section.patterns.some(pattern => pattern.test(target))) continue
      if (section.indentStyle !== null) indentStyle = section.indentStyle
      if (section.indentSize !== null) indentSize = section.indentSize
      if (section.tabWidth !== null) tabWidth = section.tabWidth
    }
  }
  if (indentStyle === null && indentSize === null && tabWidth === null) return null
  const insertSpaces = indentStyle === null ? defaults.insertSpaces : indentStyle === 'space'
  const width = insertSpaces ? indentSize ?? tabWidth : tabWidth ?? indentSize
  return {insertSpaces, tabSize: width ?? defaults.tabSize}
}
