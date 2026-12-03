// Agents feature barrel (PRD §11.7). A host mounts <AgentsScreen> and feeds it models + seed
// profiles over IPC; the pure model is re-exported so callers share the same types and helpers.
export { AgentsScreen } from './AgentsScreen'
export type { AgentsScreenProps } from './AgentsScreen'
export { AgentRow } from './AgentRow'
export type { AgentRowProps, AgentRowModelRef } from './AgentRow'
export { AgentProfileEditor } from './AgentProfileEditor'
export type { AgentProfileEditorProps } from './AgentProfileEditor'
export { AgentCapabilityTree } from './AgentCapabilityTree'
export type { AgentCapabilityTreeProps } from './AgentCapabilityTree'
export { AgentTestPanel } from './AgentTestPanel'
export type { AgentTestPanelProps } from './AgentTestPanel'
export * from './agentsModel'
