// Dev-only mock runtime (PRD §16.5). Deterministic stand-ins for the real agent runtime so
// the Command Center (M5) and Mission Control (M6) can be built and demoed before the runtime
// exists. Never imported by production paths — only the dev harness and tests reach for it.
export { estimateForIntent } from './estimate'
export {
  buildScenario, buildAllScenarios, SCENARIO_IDS, SCENARIO_META,
  type ScenarioId, type ScenarioMeta, type CommandSnapshot,
} from './scenarios'
// §16.5 timed-event mock scenarios + replay player + the Ctrl+Alt+Shift+D dev panel.
export {
  buildEventScenario, buildAllEventScenarios, scenarioRunId,
  type EventBody, type TimedDraft,
} from './eventScenarios'
export {
  REPLAY_SPEEDS, DEFAULT_SPEED, START_CURSOR, eventOffsets, makeSession, advanceTo, stepOne,
  isComplete, totalDurationMs, buildInjection,
  type ReplaySession, type PlayerCursor, type DueResult, type InjectionKind, type InjectionBase,
} from './eventPlayer'
export { MockRuntimePanel } from './MockRuntimePanel'
