/**
 * Smart IDE entry decisions (Ultimate Adaptive IDE, Phase C).
 *
 * Pure mapping from a user's GOAL + framework choice to the REAL existing actions:
 * project templates that exist, or open/continue/AI/advanced. Nothing here creates
 * a project or claims a toolchain; the landing component calls the production flows.
 */

import type { CodeProjectTemplate } from '@openassist/shared-contracts'

export type EntryGoal =
  | 'quick'
  | 'create'
  | 'open'
  | 'continue'
  | 'desktop'
  | 'android'
  | 'flutter'
  | 'web'
  | 'ai'
  | 'advanced'

export const ENTRY_GOALS: readonly EntryGoal[] = [
  'quick', 'create', 'open', 'continue', 'desktop', 'android', 'flutter', 'web', 'ai', 'advanced'
]

const TEMPLATE_ORDER: readonly CodeProjectTemplate[] = [
  'node-ts', 'python', 'web-static', 'web-fullstack', 'web-fair', 'web-records', 'csharp-console', 'csharp-framework', 'cpp-cmake',
  'java-maven', 'android-kotlin', 'flutter-app', 'go-mod', 'rust-cargo', 'php-composer',
  'ruby-bundler', 'empty'
]

/** Templates relevant to a goal; empty for goals that do not create a project. */
export function templatesForGoal(goal: EntryGoal): readonly CodeProjectTemplate[] {
  switch (goal) {
    case 'quick': return ['python', 'node-ts', 'web-static', 'empty']
    case 'create': return TEMPLATE_ORDER
    case 'desktop': return ['csharp-console', 'csharp-framework', 'cpp-cmake']
    case 'android': return ['android-kotlin']
    case 'flutter': return ['flutter-app']
    case 'web': return ['web-static', 'web-fullstack', 'web-fair', 'web-records']
    case 'open':
    case 'continue':
    case 'ai':
    case 'advanced':
      return []
  }
}

export function defaultTemplateForGoal(goal: EntryGoal): CodeProjectTemplate | null {
  return templatesForGoal(goal)[0] ?? null
}

export function goalCreatesProject(goal: EntryGoal): boolean {
  return templatesForGoal(goal).length > 0
}

/** A sensible editable default name; the dialog still validates and the user can change it. */
export function suggestedProjectName(goal: EntryGoal, template: CodeProjectTemplate | null): string {
  if (goal === 'quick') return template === 'node-ts' ? 'quick-ts' : template === 'web-static' ? 'quick-web' : template === 'empty' ? 'quick-notes' : 'quick-python'
  if (goal === 'desktop') return template === 'cpp-cmake' ? 'desktop-cpp' : template === 'csharp-framework' ? 'desktop-framework' : 'desktop-dotnet'
  if (goal === 'android') return 'android-app'
  if (goal === 'flutter') return 'flutter-app'
  if (goal === 'web') return 'website'
  return 'new-project'
}

/** Short goal-to-template validation used by the tests and the landing guard. */
export function isValidEntryChoice(goal: EntryGoal, template: CodeProjectTemplate | null): boolean {
  if (!goalCreatesProject(goal)) return template === null
  return template !== null && templatesForGoal(goal).includes(template)
}
