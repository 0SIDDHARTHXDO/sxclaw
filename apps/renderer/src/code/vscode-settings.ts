/**
 * Bounded `.vscode/settings.json` compatibility (Session L).
 *
 * This is deliberately a SETTINGS reader, not a VS Code configuration engine:
 * JSONC comments/trailing commas are accepted, only editor settings this build
 * can actually apply are returned, and every other key is named as unsupported.
 * Unknown keys are never rewritten — SXCLAW does not own this file.
 */

export interface VscodeEditorOverrides {
  readonly tabSize?: number
  readonly insertSpaces?: boolean
  readonly wordWrap?: boolean
  readonly fontSize?: number
  readonly fontFamily?: string
  readonly minimap?: boolean
  readonly lineNumbers?: boolean
  readonly autoSave?: 'off' | 'afterDelay' | 'onFocusChange'
}

export interface VscodeSettingsResult {
  readonly overrides: VscodeEditorOverrides
  readonly applied: readonly string[]
  readonly unsupported: readonly string[]
  /** Set only when the document is not valid JSONC/object. */
  readonly error: string | null
}

const MAX_SETTINGS_CHARS = 512 * 1024

/** Strip JSONC comments and trailing commas without touching string contents. */
export const stripJsonc = (value: string): string => {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index] ?? ''
    const next = value[index + 1] ?? ''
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
    if (char === '/' && next === '/') {
      while (index < value.length && value[index] !== '\n') index += 1
      out += '\n'
      continue
    }
    if (char === '/' && next === '*') {
      index += 2
      while (index < value.length && !(value[index] === '*' && value[index + 1] === '/')) index += 1
      index += 1
      out += ' '
      continue
    }
    out += char
  }
  // Remove trailing commas without touching `,"}` inside a string value.
  let cleaned = ''
  let string = false
  let escape = false
  for (let index = 0; index < out.length; index += 1) {
    const char = out[index] ?? ''
    if (string) {
      cleaned += char
      if (escape) escape = false
      else if (char === '\\') escape = true
      else if (char === '"') string = false
      continue
    }
    if (char === '"') {
      string = true
      cleaned += char
      continue
    }
    if (char === ',') {
      let lookahead = index + 1
      while (lookahead < out.length && /\s/u.test(out[lookahead] ?? '')) lookahead += 1
      if (out[lookahead] === '}' || out[lookahead] === ']') continue
    }
    cleaned += char
  }
  return cleaned
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const applyKey = (
  key: string,
  value: unknown,
  overrides: VscodeEditorOverrides,
  applied: string[],
  unsupported: string[]
): VscodeEditorOverrides => {
  const set = (next: VscodeEditorOverrides): VscodeEditorOverrides => {
    applied.push(key)
    return next
  }
  switch (key) {
    case 'editor.tabSize':
      if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 16) {
        return set({ ...overrides, tabSize: value })
      }
      break
    case 'editor.insertSpaces':
      if (typeof value === 'boolean') return set({ ...overrides, insertSpaces: value })
      break
    case 'editor.wordWrap':
      if (value === 'on' || value === 'off') return set({ ...overrides, wordWrap: value === 'on' })
      break
    case 'editor.fontSize':
      if (typeof value === 'number' && Number.isFinite(value) && value >= 8 && value <= 40) {
        return set({ ...overrides, fontSize: value })
      }
      break
    case 'editor.fontFamily':
      if (typeof value === 'string' && value.trim().length > 0 && value.length <= 240) {
        return set({ ...overrides, fontFamily: value })
      }
      break
    case 'editor.minimap.enabled':
      if (typeof value === 'boolean') return set({ ...overrides, minimap: value })
      break
    case 'editor.lineNumbers':
      if (value === 'on' || value === 'off') return set({ ...overrides, lineNumbers: value === 'on' })
      break
    case 'files.autoSave':
      if (value === 'off' || value === 'afterDelay' || value === 'onFocusChange') {
        return set({ ...overrides, autoSave: value })
      }
      break
    default:
      unsupported.push(key)
      return overrides
  }
  unsupported.push(key)
  return overrides
}

export const parseVscodeSettings = (text: string | null): VscodeSettingsResult => {
  if (text === null || text.trim().length === 0) {
    return { overrides: {}, applied: [], unsupported: [], error: null }
  }
  if (text.length > MAX_SETTINGS_CHARS) {
    return { overrides: {}, applied: [], unsupported: [], error: 'The workspace settings file is too large.' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(stripJsonc(text))
  } catch {
    return { overrides: {}, applied: [], unsupported: [], error: 'The workspace settings file is not valid JSONC.' }
  }
  if (!isRecord(parsed)) {
    return { overrides: {}, applied: [], unsupported: [], error: 'The workspace settings file must contain an object.' }
  }
  const applied: string[] = []
  const unsupported: string[] = []
  let overrides: VscodeEditorOverrides = {}
  for (const [key, value] of Object.entries(parsed)) {
    overrides = applyKey(key, value, overrides, applied, unsupported)
  }
  return { overrides, applied, unsupported, error: null }
}
