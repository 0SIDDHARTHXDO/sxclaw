/**
 * Provider-avatar monogram: the tiny 1–2 letter badge shown in the little
 * rounded `.provider-avatar` square next to a configured AI provider (and next
 * to a search provider). Two call sites built it inline with the same idiom —
 * `ProviderSettings` did `provider.label.slice(0, 2).toUpperCase()` and
 * `SearchProviderSettings` did `(provider.kind ?? '?').slice(0, 2).toUpperCase()`
 * — so the shape lived in two places and could drift. Defining it once (RULE E)
 * keeps both badges reading the same.
 *
 * It also closes a latent display hazard the inline form carried: for a normal
 * label like "OpenAI" it is exactly the old expression ("OP"), but an empty or
 * all-whitespace source used to slice to `''` / `'  '` and paint an empty or
 * blank badge (a visibly broken circle), and a leading-space source ("` x`")
 * leaked that space into the badge. Trimming first, then falling back to `'?'`
 * when nothing is left, means a bad source can only ever normalize to a single
 * legible placeholder. It carries no translated string of its own — the `'?'`
 * fallback is a symbol, not prose (SS20 law 9).
 *
 * @param source the provider label or kind (may be null/undefined/blank)
 * @returns an uppercase 1–2 character monogram, or `'?'` when there is nothing
 */
export function providerMonogram(source: string | null | undefined): string {
  const trimmed = (source ?? '').trim()
  if (trimmed.length === 0) return '?'
  return trimmed.slice(0, 2).toUpperCase()
}
