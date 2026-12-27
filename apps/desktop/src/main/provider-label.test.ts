import { describe, expect, it } from 'vitest'
import { normalizeProviderLabels, uniqueProviderLabel } from '@openassist/shared-contracts'

describe('provider labels', () => {
  it.each(['Custom endpoint','OpenAI','Anthropic','Google Gemini','OpenRouter','Groq','Mistral','DeepSeek','Local API','Ollama','कस्टम एंडपॉइंट','लोकल API'])('numbers %s independently from 1', label => {
    expect(uniqueProviderLabel(label, [])).toBe(label + ' 1')
    expect(uniqueProviderLabel(label, [{ id: 'a', label: label + ' 1' }])).toBe(label + ' 2')
  })

  it('preserves custom names and stable numbers when editing, including gaps', () => {
    const list = [{ id: 'a', label: 'Team · West' }, { id: 'b', label: 'Team · West 3' }]
    expect(uniqueProviderLabel('Team · West 3', list, 'b')).toBe('Team · West 3')
    expect(uniqueProviderLabel('Team · West', list, 'a')).toBe('Team · West')
    expect(uniqueProviderLabel('Team ·  WEST', list)).toBe('Team ·  WEST 1')
    expect(uniqueProviderLabel('Production', list)).toBe('Production')
  })

  it('repairs old labels once without stealing pre-existing numbered names', () => {
    const list = ['Custom endpoint', 'Custom endpoint 1', 'Custom endpoint', 'Team', 'team', 'Team 1']
      .map((label, i) => ({ label, id: String(i) }))
    const repairs = normalizeProviderLabels(list)
    expect(repairs.map(p => p.label)).toEqual(['Custom endpoint 2', 'Custom endpoint 3', 'team 2'])
    expect(normalizeProviderLabels(list.map(p => repairs.find(r => r.id === p.id) ?? p))).toEqual([])
  })

  it('leaves room for a suffix without splitting a Unicode character', () => {
    const label = 'x'.repeat(77) + '🟢x'
    expect(uniqueProviderLabel(label, [{ id: 'x', label }])).toBe('x'.repeat(77) + ' 1')
  })
})
