/**
 * A conservative JSONC reader for extension manifests and contributed files.
 *
 * VS Code accepts comments in `language-configuration.json` and many snippet files.
 * We strip `//` and `/* *\/` comments OUTSIDE strings only (a regex would corrupt
 * URLs and snippet text), and refuse anything still unparseable. Trailing commas are
 * intentionally not invented: the caller reports the file as skipped instead of
 * guessing what the author meant.
 */
export function stripJsonComments(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  let index = 0
  while (index < text.length) {
    const char = text[index]!
    const next = text[index + 1]
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      index += 1
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === '/' && next === '/') {
      while (index < text.length && text[index] !== '\n') index += 1
      continue
    }
    if (char === '/' && next === '*') {
      index += 2
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1
      index += 2
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Parse JSON that may contain comments; returns null when it is not valid JSON. */
export function parseJsonc(text: string): unknown | null {
  const cleaned = stripJsonComments(text.replace(/^\uFEFF/u, '')).trim()
  if (cleaned.length === 0) return null
  try {
    return JSON.parse(cleaned) as unknown
  } catch {
    return null
  }
}

/** Strip trailing commas outside strings (workspace files commonly use them). */
function stripTrailingCommas(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? ''
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      continue
    }
    if (char === ',') {
      let lookahead = index + 1
      while (lookahead < text.length && /\s/u.test(text[lookahead] ?? '')) lookahead += 1
      if (text[lookahead] === '}' || text[lookahead] === ']') continue
    }
    out += char
  }
  return out
}

/** Lenient JSONC for `.vscode` files: comments AND trailing commas. */
export function parseJsoncLoose(text: string): unknown | null {
  const cleaned = stripTrailingCommas(stripJsonComments(text.replace(/^\uFEFF/u, ''))).trim()
  if (cleaned.length === 0) return null
  try {
    return JSON.parse(cleaned) as unknown
  } catch {
    return null
  }
}
