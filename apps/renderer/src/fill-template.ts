/**
 * Interpolate `{name}` placeholders in a template with values from a lookup.
 *
 * Extracted verbatim from the ten renderer files (useVoice, useChat,
 * PanelContent, Onboarding, MemoryPanel, ProviderSettings,
 * ProfilePanel, SkillsPanel, SearchProviderSettings) that each carried an
 * identical private copy — one source of truth for locale-string interpolation.
 *
 * Contract, preserved exactly from those copies:
 *  - A token is `{` + one or more ASCII word chars (`[A-Za-z0-9_]`) + `}`.
 *    `{}` and `{a-b}` are NOT tokens and pass through untouched.
 *  - A token whose key is present in `values` is replaced with that value —
 *    including an empty string, because the lookup uses `?? match` (nullish),
 *    not a truthiness check.
 *  - A token whose key is absent is left in place literally: the `?? match`
 *    fallback returns the whole `{key}` match.
 *  - Substitution is a single left-to-right pass; inserted text is never
 *    re-scanned, so a value that itself contains `{other}` is emitted as-is.
 *  - The callback form of `String.prototype.replace` is used, so `$`-sequences
 *    in a value (`$&`, `$1`) are inserted literally, not treated as patterns.
 */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match: string, key: string) => values[key] ?? match)
}
