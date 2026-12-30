import { describe, expect, it } from 'vitest'
import { collectProjectRules, PROJECT_RULE_PATHS } from './project-rules'

describe('project rules', () => {
  it('prioritizes the active package without looking in siblings or following traversal',async () => {
    const read = async (path:string) => ({content:path})
    const paths = (await collectProjectRules(read,'packages/shop/src/cart.ts')).files.map(f => f.path)
    expect(paths.slice(0,4)).toEqual(['packages/shop/src/SXCLAW.md','packages/shop/src/AGENTS.md','packages/shop/SXCLAW.md','packages/shop/AGENTS.md'])
    expect(paths).not.toContain('packages/other/SXCLAW.md')
    expect((await collectProjectRules(read,'../outside/file.ts')).files.map(f => f.path)).toEqual(PROJECT_RULE_PATHS)
  })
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
