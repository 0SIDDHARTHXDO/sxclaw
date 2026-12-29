import { describe, expect, it } from 'vitest'
import { collectProjectRules, PROJECT_RULE_PATHS } from './project-rules'

describe('project rules', () => {
  it('loads known rule files in stable order and ignores missing files', async () => {
    const files = new Map([
      ['AGENTS.md', { content: 'Use strict TypeScript.\n' }],
      ['SXCLAW.md', { content: 'Use the existing test runner.\n' }]
    ])
    const result = await collectProjectRules(async path => {
      const file = files.get(path)
      if (file === undefined) throw new Error('missing')
      return file
    })
    expect(PROJECT_RULE_PATHS[0]).toBe('SXCLAW.md')
    expect(result.files.map(file => file.path)).toEqual(['SXCLAW.md', 'AGENTS.md'])
    expect(result.content).toContain('--- SXCLAW.md ---')
    expect(result.content).toContain('Use strict TypeScript.')
    expect(result.truncated).toBe(false)
  })

  it('does not include secret-guarded content and applies a total bound', async () => {
    const result = await collectProjectRules(async path => {
      if (path === 'SXCLAW.md') return { content: 'secret-token', secretGuarded: true }
      if (path === 'AGENTS.md') return { content: 'x'.repeat(50_000) }
      throw new Error('missing')
    })
    expect(result.content).not.toContain('secret-token')
    expect(result.content.length).toBeLessThanOrEqual(40_000 + 100)
    expect(result.truncated).toBe(true)
  })
})
