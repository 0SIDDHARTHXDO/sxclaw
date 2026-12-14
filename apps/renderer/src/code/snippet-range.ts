// Monaco's word boundary excludes punctuation used by triggers such as !bcdn,
// @media, log.debug and v-for. Extend only over text in the declared prefix.
export function snippetStartColumn(beforeCursor: string, wordStart: number, prefixes: readonly string[]): number {
  const end = beforeCursor.length
  const wordLength = end + 1 - wordStart
  let longest = wordLength
  for (const prefix of prefixes) {
    if (prefix.length <= longest) continue
    // Only compound triggers can extend the normal identifier replacement.
    if (!/[^a-zA-Z0-9_]/.test(prefix)) continue
    for (let length = Math.min(prefix.length, end); length > longest; length--) {
      const start = end - length
      if (beforeCursor[start] !== prefix[0] && beforeCursor[start]?.toLowerCase() !== prefix[0]?.toLowerCase()) continue
      if (start && /[\p{L}\p{N}_]/u.test(prefix[0]!) && /[\p{L}\p{N}_]/u.test(beforeCursor[start - 1]!)) continue
      if (beforeCursor.slice(start).toLowerCase() !== prefix.slice(0, length).toLowerCase()) continue
      longest = length
      break
    }
  }
  return end + 1 - longest
}
