// Runtime barrel (PRD §16.3 event contract + §10.15 runs projection). Dev/renderer-side only;
// the mock runtime (§16.5) and — later — the real IPC bridge both feed AgentEvents through
// applyEvent into this normalised store. Pure, DOM-free; never touches apps/desktop main.
export type {
  AgentEvent, AgentEventType, RuntimeCommand, Base, PlanStep, Output, Target, ErrorInfo,
  Id, Mode, Residency, ActionKind, CustodyState,
} from './events'
export { TERMINAL_EVENT_TYPES, isTerminalEvent, CATCH_UP_MS, eventAnimates } from './events'
export * from './runsStore'
export * from './actionRowModel'
export * from './stepTrackModel'
