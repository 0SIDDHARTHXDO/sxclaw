/**
 * Length-preserving ASCII case fold. `String.prototype.toLowerCase` can change the length of a
 * string for some Unicode code points, which would desynchronize the indices we use to splice
 * redactions and snippets back into the original text. Folding only `A-Z` keeps every index
 * aligned with the source string.
 */
export const foldAscii = (value: string): string =>
  value.replace(/[A-Z]/g, (character) => character.toLowerCase())

const TOKEN_PATTERN = /[a-z0-9]{1,64}/g

/** Deterministic bag-of-words tokenizer shared by the embedder and the keyword scorer. */
export const tokenize = (value: string): readonly string[] => {
  const matches = foldAscii(value).match(TOKEN_PATTERN)
  return matches === null ? [] : matches
}

/** Normalizes line endings so template comparisons never fail because of CRLF checkouts. */
export const normalizeNewlines = (value: string): string => value.replace(/\r\n?/g, '\n')

/** Collapses a multi-line string into a single trimmed line, used for daily-note bullets. */
export const toSingleLine = (value: string): string =>
  normalizeNewlines(value)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' ')
