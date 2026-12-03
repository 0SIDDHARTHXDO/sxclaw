// Tests for the Agents screen pure model (PRD §11.7). Node vitest env — pure logic only.
import { describe, it, expect } from 'vitest'
import {
  BUILTIN_PROFILES, DEFAULT_PROFILE_ID, AGENT_SKILL_CATALOG, DEFAULT_MAX_STEPS,
  skillsInClass, populatedClasses, allSkillIdsForClasses, dedupeInCatalogOrder,
  classTriState, toggleClass, toggleSkill, capabilityClassGlyphs,
  markFromName, normaliseMark, tokenCount, tokenCountLabel, modeChipLabel, modelChipState,
  computerScopeLabel, profileFieldErrors, hasFieldErrors, canSaveProfile,
  duplicateName, duplicateProfile, newAgentProfile, sortProfiles, agentRowAccessibleLabel,
  isCustomEmpty, spendCapLabel, maxRunLabel, saveStateLabel, testPanelDocks,
  agentTestStepStates, agentTestComplete, AGENT_TEST_STEPS, matchAgentShortcut, moveAgentSelection,
  canDeleteProfile, planProfileDeletion, usageCountsByKind, PROFILE_USAGE_ORDER,
  type AgentProfile, type ProfileUsage,
} from './agentsModel'

const models = [{ id: 'm1', name: 'Llama 3.1 8B' }, { id: 'm2', name: 'GPT-4o' }]
const general = (): AgentProfile => ({ ...BUILTIN_PROFILES[0]! })

describe('built-ins + catalog', () => {
  it('has four read-only built-ins, General first and default', () => {
    expect(BUILTIN_PROFILES).toHaveLength(4)
    expect(BUILTIN_PROFILES.every((p) => p.builtIn)).toBe(true)
    expect(BUILTIN_PROFILES[0]!.id).toBe(DEFAULT_PROFILE_ID)
    expect(BUILTIN_PROFILES.map((p) => p.name)).toEqual(['General', 'Researcher', 'Operator', 'Builder'])
  })
  it('Researcher has no computer control; Operator has full control', () => {
    expect(BUILTIN_PROFILES[1]!.computerScope).toBe('none')
    expect(BUILTIN_PROFILES[2]!.computerScope).toBe('control')
  })
  it('skillsInClass and populatedClasses reflect the catalog', () => {
    expect(skillsInClass('files').map((s) => s.id)).toContain('files.read')
    expect(populatedClasses()).toContain('code')
    expect(populatedClasses()).toContain('calendar') // calendar has skills → populated
    expect(populatedClasses()).not.toContain('custom') // custom has no catalog skills → excluded
  })
  it('allSkillIdsForClasses gathers ids across classes', () => {
    const ids = allSkillIdsForClasses(['files'])
    expect(ids).toEqual(AGENT_SKILL_CATALOG.filter((s) => s.className === 'files').map((s) => s.id))
  })
})

describe('capability tri-state', () => {
  it('is on when all class skills allowed, off when none, mixed otherwise', () => {
    const p = general()
    // General allows files, documents, browser, data fully
    expect(classTriState(p, 'files')).toBe('on')
    expect(classTriState(p, 'code')).toBe('off')
    const partial: AgentProfile = { ...p, allowedSkillIds: ['files.read'] }
    expect(classTriState(partial, 'files')).toBe('mixed')
  })
  it('toggleClass clears a full class and fills an empty one', () => {
    const p = general()
    const off = toggleClass(p, 'files')
    expect(classTriState(off, 'files')).toBe('off')
    const on = toggleClass(off, 'files')
    expect(classTriState(on, 'files')).toBe('on')
  })
  it('toggleSkill flips a single skill and keeps catalog order', () => {
    const p: AgentProfile = { ...general(), allowedSkillIds: [] }
    const added = toggleSkill(toggleSkill(p, 'files.write'), 'files.read')
    expect(added.allowedSkillIds).toEqual(['files.read', 'files.write']) // catalog order, not insertion
    const removed = toggleSkill(added, 'files.read')
    expect(removed.allowedSkillIds).toEqual(['files.write'])
  })
  it('dedupeInCatalogOrder removes duplicates and orders by catalog', () => {
    expect(dedupeInCatalogOrder(['files.write', 'files.read', 'files.write']))
      .toEqual(['files.read', 'files.write'])
  })
  it('capabilityClassGlyphs caps at 6 and lists only non-off classes', () => {
    const p = general()
    const glyphs = capabilityClassGlyphs(p)
    expect(glyphs.length).toBeLessThanOrEqual(6)
    expect(glyphs).toContain('files')
    expect(glyphs).not.toContain('code')
  })
})

describe('identity + tokens + chips', () => {
  it('markFromName takes initials or first letters', () => {
    expect(markFromName('Research Bot')).toBe('RB')
    expect(markFromName('Operator')).toBe('OP')
    expect(markFromName('')).toBe('')
  })
  it('normaliseMark keeps at most two letters', () => {
    expect(normaliseMark('r2d2')).toBe('RD')
    expect(normaliseMark('a')).toBe('A')
  })
  it('tokenCount is deterministic and labelled', () => {
    expect(tokenCount('')).toBe(0)
    expect(tokenCount('12345678')).toBe(2)
    expect(tokenCountLabel('1234')).toBe('1 token')
    expect(tokenCountLabel('12345678')).toBe('2 tokens')
  })
  it('modeChipLabel and computerScopeLabel resolve labels', () => {
    expect(modeChipLabel('act')).toBe('Act')
    expect(computerScopeLabel('control')).toBe('Full computer control')
  })
  it('modelChipState flags workspace default and removed models', () => {
    expect(modelChipState(null, models)).toEqual({ label: 'Workspace default', available: true })
    expect(modelChipState('m2', models).label).toBe('GPT-4o')
    expect(modelChipState('gone', models)).toEqual({ label: 'Model not available', available: false })
  })
})

describe('validation + save', () => {
  it('flags empty name, missing mark, and invalid limits', () => {
    const bad: AgentProfile = {
      ...newAgentProfile('x'), name: '  ', mark: '', maxSteps: 0, maxRunMinutes: -1, spendCapUsd: -5,
    }
    const e = profileFieldErrors(bad)
    expect(e.name).toBeDefined()
    expect(e.mark).toBeDefined()
    expect(e.maxSteps).toBeDefined()
    expect(e.maxRunMinutes).toBeDefined()
    expect(e.spendCap).toBeDefined()
    expect(hasFieldErrors(e)).toBe(true)
  })
  it('accepts No cap (null) and valid limits', () => {
    const ok: AgentProfile = { ...newAgentProfile('x'), name: 'Ok', mark: 'OK', spendCapUsd: null }
    expect(hasFieldErrors(profileFieldErrors(ok))).toBe(false)
    expect(canSaveProfile(ok)).toBe(true)
  })
  it('built-ins never save (read-only)', () => {
    expect(canSaveProfile(general())).toBe(false)
  })
})

describe('duplicate + new', () => {
  it('duplicateName avoids collisions', () => {
    expect(duplicateName('General', ['General'])).toBe('General copy')
    expect(duplicateName('General', ['General', 'General copy'])).toBe('General copy 2')
  })
  it('duplicateProfile yields an editable copy with a fresh id', () => {
    const dup = duplicateProfile(general(), 'p-new', BUILTIN_PROFILES.map((p) => p.name))
    expect(dup.builtIn).toBe(false)
    expect(dup.id).toBe('p-new')
    expect(dup.name).toBe('General copy')
    expect(dup.version).toBe(1)
    expect(dup.allowedSkillIds).toEqual(general().allowedSkillIds)
  })
  it('newAgentProfile is a blank editable default', () => {
    const p = newAgentProfile('n1')
    expect(p.builtIn).toBe(false)
    expect(p.maxSteps).toBe(DEFAULT_MAX_STEPS)
    expect(p.allowedSkillIds).toEqual([])
    expect(p.defaultMode).toBe('act')
  })
})

describe('list ordering + labels', () => {
  it('sortProfiles keeps built-ins first then custom alphabetically', () => {
    const custom: AgentProfile[] = [
      { ...newAgentProfile('c-z'), name: 'Zeta' },
      { ...newAgentProfile('c-a'), name: 'Alpha' },
    ]
    const sorted = sortProfiles([...custom, ...BUILTIN_PROFILES])
    expect(sorted.slice(0, 4).map((p) => p.name)).toEqual(['General', 'Researcher', 'Operator', 'Builder'])
    expect(sorted.slice(4).map((p) => p.name)).toEqual(['Alpha', 'Zeta'])
  })
  it('agentRowAccessibleLabel includes name, mode, model, read-only', () => {
    const label = agentRowAccessibleLabel(general(), models)
    expect(label).toContain('General')
    expect(label).toContain('Act mode')
    expect(label).toContain('built-in, read-only')
  })
  it('isCustomEmpty true when only built-ins', () => {
    expect(isCustomEmpty(BUILTIN_PROFILES)).toBe(true)
    expect(isCustomEmpty([...BUILTIN_PROFILES, newAgentProfile('c1')])).toBe(false)
  })
})

describe('formatting + responsive + save state', () => {
  it('spendCapLabel handles No cap and currency', () => {
    expect(spendCapLabel(null)).toBe('No cap')
    expect(spendCapLabel(1)).toBe('$1.00')
  })
  it('maxRunLabel switches to hours on whole hours', () => {
    expect(maxRunLabel(30)).toBe('30 min')
    expect(maxRunLabel(60)).toBe('1 hour')
    expect(maxRunLabel(120)).toBe('2 hours')
  })
  it('saveStateLabel maps states', () => {
    expect(saveStateLabel('pending')).toBe('Saving…')
    expect(saveStateLabel('saved')).toBe('Saved')
    expect(saveStateLabel('idle')).toBe('')
  })
  it('testPanelDocks at 1440', () => {
    expect(testPanelDocks(1440)).toBe(true)
    expect(testPanelDocks(1280)).toBe(false)
  })
})

describe('test-run sequencing', () => {
  it('agentTestStepStates marks done/running/pending around the cursor', () => {
    expect(agentTestStepStates(0)[0]).toBe('running')
    const s = agentTestStepStates(2)
    expect(s[0]).toBe('done')
    expect(s[1]).toBe('done')
    expect(s[2]).toBe('running')
    expect(s[3]).toBe('pending')
  })
  it('agentTestComplete true past the last step', () => {
    expect(agentTestComplete(AGENT_TEST_STEPS.length)).toBe(true)
    expect(agentTestComplete(0)).toBe(false)
  })
})

describe('keyboard + selection', () => {
  it('matchAgentShortcut resolves the §11.7 keys', () => {
    expect(matchAgentShortcut('8', true)).toBe('open')
    expect(matchAgentShortcut('d', true)).toBe('duplicate')
    expect(matchAgentShortcut('Enter', true)).toBe('run-test')
    expect(matchAgentShortcut('j', false)).toBe('down')
    expect(matchAgentShortcut('k', false)).toBe('up')
    expect(matchAgentShortcut('Enter', false)).toBe('enter')
    expect(matchAgentShortcut('x', false)).toBeNull()
  })
  it('moveAgentSelection clamps and wraps from null', () => {
    const order = ['a', 'b', 'c']
    expect(moveAgentSelection(order, null, 1)).toBe('a')
    expect(moveAgentSelection(order, null, -1)).toBe('c')
    expect(moveAgentSelection(order, 'a', -1)).toBe('a')
    expect(moveAgentSelection(order, 'a', 1)).toBe('b')
    expect(moveAgentSelection(order, 'c', 1)).toBe('c')
    expect(moveAgentSelection([], 'a', 1)).toBeNull()
  })
})

describe('deleting a profile (§11.7 point 6)', () => {
  const general = (): AgentProfile => ({ ...BUILTIN_PROFILES[0]! })
  const custom = (id: string, name: string): AgentProfile => ({ ...newAgentProfile(id), name })
  const usage = (kind: ProfileUsage['kind'], refId: string): ProfileUsage => ({ kind, refId })

  it('never deletes a read-only built-in', () => {
    expect(canDeleteProfile(general())).toBe(false)
    expect(canDeleteProfile(custom('c1', 'Mine'))).toBe(true)
    expect(planProfileDeletion(general(), [], BUILTIN_PROFILES)).toEqual({ action: 'blocked' })
    // Blocked wins even if it is referenced.
    expect(planProfileDeletion(general(), [usage('workspace', 'w1')], BUILTIN_PROFILES).action).toBe('blocked')
  })
  it('a custom profile nothing uses gets a plain confirm', () => {
    expect(planProfileDeletion(custom('c1', 'Mine'), [], [...BUILTIN_PROFILES, custom('c1', 'Mine')]))
      .toEqual({ action: 'confirm' })
  })
  it('a profile in use asks for a replacement, defaulting to General and excluding itself', () => {
    const target = custom('c1', 'Mine')
    const other = custom('c2', 'Alt')
    const plan = planProfileDeletion(target, [usage('workspace', 'w1'), usage('automation', 'a1')],
      [...BUILTIN_PROFILES, target, other])
    expect(plan).toMatchObject({ action: 'reassign', usageCount: 2, defaultReplacementId: DEFAULT_PROFILE_ID })
    if (plan.action === 'reassign') {
      expect(plan.replacementIds).not.toContain('c1')      // never replace with itself
      expect(plan.replacementIds).toContain(DEFAULT_PROFILE_ID)
      expect(plan.replacementIds).toContain('c2')
      expect(plan.replacementIds[0]).toBe(DEFAULT_PROFILE_ID) // built-ins sort first
    }
  })
  it('falls back to the first remaining profile when General is gone', () => {
    const target = custom('c1', 'Mine')
    const other = custom('c2', 'Alt')
    const plan = planProfileDeletion(target, [usage('task', 't1')], [target, other])
    expect(plan).toMatchObject({ action: 'reassign', defaultReplacementId: 'c2' })
  })
  it('tallies usages by kind for the dialog', () => {
    expect(PROFILE_USAGE_ORDER).toEqual(['workspace', 'automation', 'task'])
    expect(usageCountsByKind([usage('workspace', 'w1'), usage('workspace', 'w2'), usage('task', 't1')]))
      .toEqual({ workspace: 2, automation: 0, task: 1 })
    expect(usageCountsByKind([])).toEqual({ workspace: 0, automation: 0, task: 0 })
  })
})
