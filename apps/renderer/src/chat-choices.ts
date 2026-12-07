/**
 * Pull an explicit choice block out of an assistant reply. The model is asked
 * (in the chat system prompt) to offer discrete options as a fenced ```choose
 * block, one per line, when it needs the user to pick. Requiring the fence keeps
 * this from false-firing on ordinary lists in prose — the failure the codebase
 * has learned to guard against. Returns null when there is no such block.
 */
export function parseChoices(content: string): { readonly prose: string; readonly choices: readonly string[] } | null {
  const match = /```choose\s*\n([\s\S]*?)```/.exec(content)
  if (match === null) return null
  const choices = (match[1] ?? '')
    .split('\n')
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 8)
  if (choices.length === 0) return null
  const prose = content.replace(match[0], '').trim()
  return { prose, choices }
}

