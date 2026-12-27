import { describe, expect, it } from 'vitest'
import {
  ENTRY_GOALS,
  defaultTemplateForGoal,
  goalCreatesProject,
  isValidEntryChoice,
  suggestedProjectName,
  templatesForGoal
} from './entry-goals'

describe('smart entry goals', () => {
  it('maps each workflow to templates that actually exist', () => {
    expect(ENTRY_GOALS).toHaveLength(10)
    expect(templatesForGoal('android')).toEqual(['android-kotlin'])
    expect(templatesForGoal('flutter')).toEqual(['flutter-app'])
    expect(templatesForGoal('web')).toEqual(['web-static','web-fullstack', 'web-fair', 'web-records'])
    expect(templatesForGoal('desktop')).toEqual(['csharp-console', 'csharp-framework', 'cpp-cmake'])
    expect(templatesForGoal('quick')).toEqual(['python', 'node-ts', 'web-static', 'empty'])
    expect(templatesForGoal('open')).toEqual([])
    expect(templatesForGoal('continue')).toEqual([])
    expect(templatesForGoal('ai')).toEqual([])
    expect(templatesForGoal('advanced')).toEqual([])
    expect(templatesForGoal('create').length).toBeGreaterThan(10)
  })

  it('distinguishes project creation from open/continue/AI/advanced actions', () => {
    expect(goalCreatesProject('quick')).toBe(true)
    expect(goalCreatesProject('flutter')).toBe(true)
    expect(goalCreatesProject('open')).toBe(false)
    expect(goalCreatesProject('advanced')).toBe(false)
    expect(defaultTemplateForGoal('flutter')).toBe('flutter-app')
    expect(defaultTemplateForGoal('open')).toBeNull()
    expect(isValidEntryChoice('android', 'android-kotlin')).toBe(true)
    expect(isValidEntryChoice('android', 'flutter-app')).toBe(false)
    expect(isValidEntryChoice('open', null)).toBe(true)
    expect(isValidEntryChoice('open', 'empty')).toBe(false)
  })

  it('suggests an editable, non-empty project name for every creating goal', () => {
    for (const goal of ENTRY_GOALS) {
      if (!goalCreatesProject(goal)) continue
      const name = suggestedProjectName(goal, defaultTemplateForGoal(goal))
      expect(name.length).toBeGreaterThan(0)
      expect(name).toMatch(/^[a-z0-9][a-z0-9-]*$/u)
    }
    expect(suggestedProjectName('quick', 'python')).toBe('quick-python')
    expect(suggestedProjectName('quick', 'node-ts')).toBe('quick-ts')
    expect(suggestedProjectName('desktop', 'cpp-cmake')).toBe('desktop-cpp')
    expect(suggestedProjectName('flutter', 'flutter-app')).toBe('flutter-app')
  })
})
