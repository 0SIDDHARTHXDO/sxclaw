/**
 * Session G — the professional editor AI action catalogue.
 *
 * These are not decorative labels: each action maps to a real context bundle and
 * either a real answer call or a structured proposal that must be reviewed in the
 * Changes surface. Nothing is auto-applied.
 */

import type { en } from '../locales/en'

export type EditorAIAction =
  | 'explain'
  | 'fix'
  | 'refactor'
  | 'tests'
  | 'optimize'
  | 'document'
  | 'explain-error'
  | 'fix-build'
  | 'ask'

export interface EditorAIActionDefinition {
  readonly id: EditorAIAction
  readonly labelKey: keyof typeof en
  /** answer = show the model's text; proposal = must produce reviewable files; seed = open chat composer. */
  readonly kind: 'answer' | 'proposal' | 'seed'
  readonly prompt: string
  readonly includeDiagnostics: boolean
  readonly includeBuild: boolean
  readonly includeTests: boolean
  readonly includeProject: boolean
  readonly needsSelection: boolean
}

export const EDITOR_AI_ACTIONS: readonly EditorAIActionDefinition[] = [
  {
    id: 'explain',
    labelKey: 'codeAIExplainSelection',
    kind: 'answer',
    prompt: 'Explain what the selected code does, step by step, and cite file:line references.',
    includeDiagnostics: false,
    includeBuild: false,
    includeTests: false,
    includeProject: true,
    needsSelection: true
  },
  {
    id: 'fix',
    labelKey: 'codeAIFixCode',
    kind: 'proposal',
    prompt: 'Find and fix the bug in the selected code without changing unrelated behaviour.',
    includeDiagnostics: true,
    includeBuild: false,
    includeTests: false,
    includeProject: true,
    needsSelection: true
  },
  {
    id: 'refactor',
    labelKey: 'codeAIRefactorCode',
    kind: 'proposal',
    prompt: 'Refactor the selected code for clarity and structure while preserving observable behaviour.',
    includeDiagnostics: false,
    includeBuild: false,
    includeTests: false,
    includeProject: true,
    needsSelection: true
  },
  {
    id: 'tests',
    labelKey: 'codeAIGenerateTests',
    kind: 'proposal',
    prompt: 'Write focused tests for the selected code using the project\'s existing test framework and conventions. Create a test file when needed.',
    includeDiagnostics: false,
    includeBuild: false,
    includeTests: false,
    includeProject: true,
    needsSelection: true
  },
  {
    id: 'optimize',
    labelKey: 'codeAIOptimizeCode',
    kind: 'proposal',
    prompt: 'Optimize the selected code for performance without changing observable behaviour.',
    includeDiagnostics: false,
    includeBuild: false,
    includeTests: false,
    includeProject: true,
    needsSelection: true
  },
  {
    id: 'document',
    labelKey: 'codeAIDocumentCode',
    kind: 'proposal',
    prompt: 'Add clear documentation comments to the selected code, matching the surrounding style.',
    includeDiagnostics: false,
    includeBuild: false,
    includeTests: false,
    includeProject: true,
    needsSelection: true
  },
  {
    id: 'explain-error',
    labelKey: 'codeAIExplainError',
    kind: 'answer',
    prompt: 'Explain the primary current diagnostic, why it happens, and the smallest safe fix. Cite file:line.',
    includeDiagnostics: true,
    includeBuild: true,
    includeTests: true,
    includeProject: true,
    needsSelection: false
  },
  {
    id: 'fix-build',
    labelKey: 'codeAIFixBuildFailure',
    kind: 'proposal',
    prompt: 'Diagnose the real build/test failure in the attached output and propose the smallest safe fix. Do not weaken tests or error handling.',
    includeDiagnostics: true,
    includeBuild: true,
    includeTests: true,
    includeProject: true,
    needsSelection: false
  },
  {
    id: 'ask',
    labelKey: 'codeAIAskAboutSelection',
    kind: 'seed',
    prompt: '',
    includeDiagnostics: false,
    includeBuild: false,
    includeTests: false,
    includeProject: false,
    needsSelection: true
  }
]

export function editorAIAction(id: EditorAIAction): EditorAIActionDefinition {
  const action = EDITOR_AI_ACTIONS.find((candidate) => candidate.id === id)
  if (action === undefined) throw new Error(`Unknown AI action: ${id}`)
  return action
}
