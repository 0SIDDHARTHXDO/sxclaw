import { describe, expect, it } from 'vitest'
import { checkEntitlement, filterToolsForEntitlement, lockedToolNames, toolRequiresByok } from './entitlements'
import { OPERATOR_TOOLS } from './operator-tools'

/**
 * The entitlement gate.
 *
 * The property that matters is structural: an unentitled tool must not be in
 * the list handed to the model at all. A model that is shown a tool can call
 * it, and a gate implemented as a check inside the dispatch path would only
 * catch the calls whose names happened to be enumerated there.
 */

const ent = (kind: Parameters<typeof checkEntitlement>[0]['providerKind'], hasApiKey: boolean) =>
  checkEntitlement({ providerKind: kind, hasApiKey })

describe('checkEntitlement', () => {
  it('unlocks for a third-party provider with a key', () => {
    expect(ent('anthropic', true)).toMatchObject({ tier: 'byok', unlocked: true })
  })

  it('treats a self-hosted provider as bring-your-own-model', () => {
    // Running the model on your own hardware is at least as much "your own
    // model" as an API key, and gating it would penalise the privacy-minded
    // setup this app exists to serve.
    expect(ent('ollama', true)).toMatchObject({ tier: 'byok', unlocked: true })
    expect(ent('local', true)).toMatchObject({ tier: 'byok', unlocked: true })
  })

  it('stays basic when no credential is configured', () => {
    const result = ent('openai', false)
    expect(result.unlocked).toBe(false)
    expect(result.reason).toMatch(/add your own model/i)
  })

  it('stays basic for a disabled provider', () => {
    const result = checkEntitlement({ providerKind: 'openai', hasApiKey: true, enabled: false })
    expect(result.unlocked).toBe(false)
  })
})

describe('toolRequiresByok', () => {
  it('classifies the heavy families as premium', () => {
    for (const name of ['sheet_write', 'deck_build', 'adobe_run_script', 'after_effects_edit', 'media_edit', 'blender_script', 'skill_recall', 'download_file']) {
      expect(toolRequiresByok(name), name).toBe(true)
    }
  })

  it('leaves the GUI primitives available to everyone', () => {
    for (const name of ['screenshot', 'left_click', 'type', 'open_application', 'code_patch', 'capability_report']) {
      expect(toolRequiresByok(name), name).toBe(false)
    }
  })

  it('treats an unclassified tool as premium rather than free', () => {
    // Unknown tools must fail closed. Passing them through would mean a tool
    // added later is silently granted to every tier until someone remembers
    // to classify it.
    expect(toolRequiresByok('some_future_tool')).toBe(true)
  })
})

describe('filterToolsForEntitlement', () => {
  it('passes the full list through when entitled', () => {
    const entitled = ent('anthropic', true)
    expect(filterToolsForEntitlement(OPERATOR_TOOLS, entitled)).toHaveLength(OPERATOR_TOOLS.length)
  })

  it('removes every premium tool when not entitled', () => {
    const basic = ent('openai', false)
    const filtered = filterToolsForEntitlement(OPERATOR_TOOLS, basic)
    expect(filtered.length).toBeLessThan(OPERATOR_TOOLS.length)
    expect(filtered.some((tool) => toolRequiresByok(tool.name))).toBe(false)
  })

  it('keeps the GUI tools usable without a model of your own', () => {
    const filtered = filterToolsForEntitlement(OPERATOR_TOOLS, ent('openai', false))
    const names = filtered.map((tool) => tool.name)
    expect(names).toContain('screenshot')
    expect(names).toContain('left_click')
    expect(names).toContain('find_element')
    expect(names).toContain('code_patch')
  })

  it('preserves the original ordering', () => {
    const filtered = filterToolsForEntitlement(OPERATOR_TOOLS, ent('openai', false))
    const originalOrder = OPERATOR_TOOLS.map((tool) => tool.name).filter((name) => !toolRequiresByok(name))
    expect(filtered.map((tool) => tool.name)).toEqual(originalOrder)
  })

  it('reports the locked names so Settings can list them honestly', () => {
    const locked = lockedToolNames(OPERATOR_TOOLS, ent('openai', false))
    expect(locked).toContain('media_edit')
    expect(locked).not.toContain('screenshot')
  })
})
