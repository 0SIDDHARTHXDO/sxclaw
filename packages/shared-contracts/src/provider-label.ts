// Number the built-in suggestions from 1, but keep a user's own unique name.
const familyLabels = new Set([
  'OpenAI', 'Anthropic', 'Google Gemini', 'OpenRouter', 'Groq', 'Mistral', 'DeepSeek',
  'Ollama', 'Local API', 'Custom endpoint', 'कस्टम एंडपॉइंट', 'लोकल API'
].map(labelKey))

function labelKey(label: string): string {
  return label.trim().replace(/\s+/gu, ' ').toLowerCase()
}

type NamedProvider = { readonly id: string; readonly label: string }

export function uniqueProviderLabel(
  requested: string, providers: readonly NamedProvider[], excludeId?: string
): string {
  const used = new Set(providers.filter(p => p.id !== excludeId).map(p => labelKey(p.label)))
  const label = requested.trim()
  if (!familyLabels.has(labelKey(label)) && !used.has(labelKey(label))) return label
  const base = label.replace(/\s+\d+$/u, '').trim() || label
  for (let i = 1; ; i++) {
    const suffix = ' ' + i
    const candidate = base.slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/u, '').trimEnd() + suffix
    if (!used.has(labelKey(candidate))) return candidate
  }
}

/** Reserve existing names before numbering legacy defaults and duplicates in creation order. */
export function normalizeProviderLabels(providers: readonly NamedProvider[]): NamedProvider[] {
  const first = new Set<string>()
  const reserved = providers.filter(({ label }) => {
    const key = labelKey(label)
    if (familyLabels.has(key) || first.has(key)) return false
    first.add(key)
    return true
  })
  const keep = new Set(reserved.map(p => p.id))
  const updates: NamedProvider[] = []
  for (const provider of providers) {
    if (keep.has(provider.id)) continue
    const update = { id: provider.id, label: uniqueProviderLabel(provider.label, reserved) }
    reserved.push(update)
    updates.push(update)
  }
  return updates
}
