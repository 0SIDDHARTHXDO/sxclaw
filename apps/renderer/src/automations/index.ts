// Automations feature barrel (PRD §11.8). A host mounts <AutomationsScreen> and feeds it seed
// automations + agent/model refs over IPC; the pure model is re-exported so callers share the
// same types and helpers.
export { AutomationsScreen } from './AutomationsScreen'
export type { AutomationsScreenProps } from './AutomationsScreen'
export { AutomationDetail, saveStateLabel } from './AutomationDetail'
export type { AutomationDetailProps, SaveState } from './AutomationDetail'
export { AutomationSentence } from './AutomationSentence'
export type { AutomationSentenceProps, AutomationSentenceRef } from './AutomationSentence'
export { AutomationRow } from './AutomationRow'
export type { AutomationRowProps } from './AutomationRow'
export { AutomationRunHistory } from './AutomationRunHistory'
export type { AutomationRunHistoryProps } from './AutomationRunHistory'
export * from './automationsModel'
