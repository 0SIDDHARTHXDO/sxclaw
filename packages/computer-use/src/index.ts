export { desktopDiagnostics, healthReceipt } from './desktop-diagnostics'
export { AdapterRegistry, type AdapterCapability, type AdapterKind, type AdapterResult } from './adapters'
export { AppAccessControl, defaultTierForExe, eligibleDesktopApp, INPUT_ACTIONS, isUacWindow, normalizeExe, TYPING_ACTIONS, type AppGrant } from './acl'
export { AuditChain, type AuditEvent } from './audit'
export {
  blenderCapabilities,
  blenderRunScript,
  defaultExecVector,
  ffmpegRunEdl,
  gimpCapabilities,
  gimpRunScript,
  proveFallbacks,
  vscodeCapabilities,
  vscodeOpenWorkspace,
  type EdlSegment,
  type ExecOptions,
  type ExecOutcome,
  type ExecVector,
  type FallbackProofCase
} from './adapters-real'
export {
  ADOBE_PLUGIN_ID_PREFIX,
  photoshopCapabilities,
  photoshopRunScript,
  resolveCapabilityList,
  resolveRunScript,
  resolveStatus,
  runPhase11Spikes,
  spikeA1PremiereBackends,
  spikeA2ResolveFreeModernPython,
  spikeA3UnconfirmedHosts,
  type PhotoshopScriptResult,
  type ResolveAdapterStatus,
  type SpikeOptions,
  type SpikeReport,
  type SpikeResult
} from './adapters-phase11'
export {
  discoverAdobeHosts,
  extendScriptTarget,
  inspectAdobeHost,
  inspectPluginDeployment,
  probeExtendScriptEntryPoints,
  wrapExtendScript,
  type AdobeAdapterReport,
  type DiscoveredHost,
  type ExtendScriptProbeResult,
  type PluginDeploymentState
} from './adobe-scripting'
export {
  ADOBE_BACKEND_FLOORS,
  chooseScriptingBackend,
  compareVersions,
  describeBackendVerdict,
  isYearStyleVersion,
  parseVersion,
  PREMIERE_EXTENDSCRIPT_REPORTED_EOS,
  type AdobeHostApp,
  type AdobeHostInfo,
  type BackendFloor,
  type BackendInvocation,
  type BackendOption,
  type BackendVerdict,
  type EvidenceConfidence,
  type ScriptingBackend
} from './scripting-gates'
export {
  chooseResolveInterpreter,
  describeResolveInstall,
  discoverResolveInstall,
  listScriptingModules,
  parseResolveEdition,
  preflightPython,
  probeResolveConnection,
  resolveCapabilities,
  resolveScriptingCandidates,
  resolveScriptingEnvironment,
  RESOLVE_OPERATIONS,
  type InterpreterChoice,
  type PythonInterpreter,
  type ResolveCapabilityReport,
  type ResolveConnectionResult,
  type ResolveEdition,
  type ResolveInstall,
  type ResolveOperation,
  type ResolvePaths
} from './resolve-scripting'
export { assertHttpOk, compressAx, detectFlow, shouldStopForBotWall, type AxNode, type BrowserFlow, type CompressedAxSnapshot } from './browser-agent'
export { CircuitBreaker, ProviderCircuitMap, type CircuitState } from './circuit-breaker'
export { classifyBusy, type BusySignal, type BusyVerdict } from './busy-indicator'
export {
  buildContext,
  contextBudgetFor,
  detectFrameworks,
  detectLanguages,
  estimateTokens,
  formatRepoMapSummary,
  type BuildContextResult,
  type ContextCandidate,
  type ContextChip,
  type ContextDropped
} from './code-context'
export {
  applyInsertText,
  applyReplaceRange,
  applyReplaceSymbol,
  applyUnifiedDiff,
  countLineDelta,
  parseUnifiedDiff,
  type ContentOpFailure,
  type ContentOpFailureCode,
  type ContentOpResult,
  type ContentOpSuccess
} from './patch-engine'
export {
  bisectRegression,
  deltaDebug,
  type BisectCommit,
  type BisectResult,
  type BisectRunner
} from './debug'
export { abstractToSkillSteps, segmentDemonstration, type DemoEvent, type DemoSegment } from './demonstration'
export { EvidenceStore, type EvidenceRecord } from './evidence-store'
export {
  applyPatch,
  captureBaseline,
  detectProjectKind,
  DEFAULT_MAX_REPAIR_ATTEMPTS,
  ERROR_MAP,
  gateAgentTool,
  nextRepairDecision,
  parseErrorMap,
  parseFailingTests,
  RepoIndex,
  runOracle,
  selectOracle,
  validatePatch,
  withOracleEnv,
  type AgentGateInput,
  type AgentGateVerdict,
  type AgentToolCapability,
  type BaselineCapture,
  type CodePermissionLevel,
  type CodingOracle,
  type ErrorPattern,
  type ParsedDiagnostic,
  type PatchHunk,
  type ProjectKind,
  type RepairBudget,
  type RepairDecision,
  type RepoFile
} from './coding-agent'
export { CompositeDesktopHost } from './composite-host'
/**
 * Platform host selection (Phase 16). `createDesktopHost` is the entry point
 * the app uses; the individual hosts are exported for tests and for callers
 * that need to pin one platform explicitly.
 */
export { createDesktopHost, type HostPlatform, type HostSelection } from './host-factory'
export { LineProcessDesktopHost, type HostLaunch, type HostResponse } from './host-process'
export { LinuxDesktopHost } from './linux-host'
export { MacDesktopHost } from './macos-host'
export { compactMessages, type CompactableMessage, type CompactionResult } from './compaction'
export {
  buildAndVerifyDeck,
  buildDeckFromWorkbook,
  digestWorkbook,
  fillTableSlideFromSheet,
  planDeckFromWorkbook,
  type ColumnDigest,
  type DeckAudience,
  type DeckPlanOptions,
  type DeckVerification,
  type DocumentBuildResult,
  type PlannedDeck,
  type SheetDigest,
  type WorkbookDigest
} from './documents'
export {
  assessFlakiness,
  describeCategory,
  diffAgainstBaseline,
  ERROR_RULES,
  errorMapCoverage,
  groupDiagnostics,
  matchDiagnostics,
  primaryFailure,
  summarizeDiagnostics,
  type BaselineDiff,
  type DiagnosticGroup,
  type DiagnosticMatch,
  type DiagnosticSummary,
  type ErrorCategory,
  type ErrorLanguage,
  type ErrorRule,
  type MatchOptions
} from './error-map'
export {
  CONTENT_TYPES,
  EMU_PER_INCH,
  EMU_PER_POINT,
  OpcPackage,
  REL_TYPES,
  RelationshipIds,
  SLIDE_HEIGHT_EMU,
  SLIDE_WIDTH_EMU,
  XML_DECLARATION,
  buildRelationships,
  contentTypeForPath,
  inchesToEmu,
  normalisePartPath,
  parseRelationships,
  pointsToEmu,
  readPngSize,
  relsPathFor,
  resolveTarget,
  type OpcPart,
  type OpcRelationship
} from './ooxml'
export {
  DEFAULT_THEME,
  buildDeck,
  findUntraceableFigures,
  inspectDeck,
  type DeckBuildResult,
  type DeckInspection,
  type DeckSpec,
  type DeckTheme,
  type InspectedSlide,
  type SlideSpec,
  type TableCellInput,
  type ValueProvenance
} from './presentation'
export {
  collectFormulas,
  columnLetter,
  columnStats,
  detectTable,
  formatExcelSerialDate,
  parseAddress,
  readWorkbook,
  renderColumnChartPng,
  writeWorkbook,
  type CellKind,
  type ColumnStats,
  type Sheet,
  type SheetCell,
  type SheetInput,
  type WorkbookInspection
} from './spreadsheet'
export {
  attrOf,
  childNamed,
  childrenNamed,
  collectText,
  decodeEntities,
  escapeXmlAttr,
  escapeXmlText,
  findAllDescendants,
  findDescendant,
  localNameOf,
  parseXml,
  textOf,
  tryParseXml,
  type XmlNode
} from './xml-lite'
export {
  DapClient,
  type DapBreakpoint,
  type DapStackFrame,
  type DapStopEvent,
  type DapTransport,
  type DapVariable
} from './dap-client'
export {
  dapServersFor,
  fileUriToPath,
  findServerSpec,
  IDE_SERVERS,
  languageIdForPath,
  lspServersFor,
  pathToFileUri,
  probeIdeServers,
  resolveExecutable,
  resolveNodeModuleFile,
  type IdeServerAvailability,
  type IdeServerKind,
  type IdeServerSpec,
  type ProbeOptions
} from './server-registry'
export {
  NodeInspectorAdapter,
  type InProcessAdapter,
  type NodeInspectorAdapterOptions
} from './node-inspector-adapter'
export {
  LspClient,
  LspQueryError,
  type LspFeature,
  type LspRequestOptions,
  type LspDiagnostic,
  type LspLocation,
  type LspPosition,
  type LspServerSpec,
  type LspSymbol,
  type LspTransport
} from './lsp-client'
export {
  goldenCaseFromSnapshot,
  runGroundBench,
  type GoldenFrameCase,
  type GroundBenchSummary,
  type GroundCaseResult
} from './ground-bench'
export {
  makeE2eTest,
  renderSpecFile,
  renderTestFile,
  scaffoldFromSnapshot,
  type E2eStep,
  type E2eTest
} from './e2e-gen'
export {
  defaultParameterize,
  skillConfidence,
  SkillCapture,
  statusSummary
} from './skill-capture'
export {
  GenAiTracer,
  StepTimer,
  type GenAiAttributes,
  type Span,
  type SpanKind
} from './tracing'
export {
  formatGateReport,
  runBenchmark,
  type BenchRunner,
  type BenchSummary,
  type BenchTask,
  type BenchTaskResult,
  type BenchCaseDetail,
  type BenchRunReport
} from './benchmark'
export {
  FixtureDesktopHost,
  FixtureFaultError,
  fixtureRect,
  type FixtureCall,
  type FixtureElement,
  type FixtureMutation,
  type FixtureSpec,
  type FixtureWindow,
  type FaultSpec
} from './bench-fixture'
export {
  ScriptedModelAdapter,
  changedAtLeast,
  clipboardHolds,
  elementExists,
  fileContains,
  fileCreated,
  noUac,
  processRunning,
  windowTitled,
  type DeclaredState,
  type PlanStep,
  type ScriptedModelOptions
} from './bench-model'
export {
  FixtureBenchRunner,
  assertSuitesMeasured,
  formatSuiteRollup,
  runAllSuites,
  runSuite,
  type BenchCase,
  type BenchCaseOutcome,
  type SuiteDefinition
} from './bench-suite'
export { BENCH_SUITES, benchCaseCount } from './bench-cases'
export { assertFrameMatch, centroid, frameFromScreenshot, mapScreenshotPoint } from './coordinates'
export { assertCoordinateAnchor, resolveElement, type GroundingResolution } from './grounding'
export { ActuationLease } from './lease'
export { compactHistory, readCheckpoint, resumeGraph, resumeSession, writeCheckpoint, type LongHorizonCheckpoint } from './long-horizon'
export { planImageBatch, planVerticalShort, type ImageBatchJob, type VideoEditDecision } from './media'
export {
  convertMedia,
  extractAudio,
  makeThumbnail,
  mediaTooling,
  parseFrameRate,
  planEdl,
  probeMedia,
  renderEdl,
  FFMPEG_INSTALL_HINT,
  FFPROBE_INSTALL_HINT,
  type EdlPlan,
  type MediaConvertOptions,
  type MediaProbe,
  type MediaRenderResult,
  type MediaStream,
  type ToolAvailability
} from './media'
export {
  afterEffectsAvailability,
  basicEditSequence,
  composeEditScript,
  escapeJsxString,
  findAerender,
  renderAfterEffectsComp,
  runAfterEffectsEdit,
  type AfterEffectsAvailability,
  type AfterEffectsEdit,
  type AfterEffectsOperation,
  type AfterEffectsRenderOptions,
  type AfterEffectsRunResult
} from './after-effects'
export { isKnownAdobeApp, runAdobeScript, type AdobeScriptResult } from './adobe-run'
export {
  checkEntitlement,
  filterToolsForEntitlement,
  lockedToolNames,
  toolRequiresByok,
  PREMIUM_TOOL_PREFIXES,
  type Entitlement,
  type EntitlementInput,
  type EntitlementTier
} from './entitlements'
export { CapabilityProbeCache, CostLedger, routeOperatorModel, type CostLedgerEntry, type ModelCapabilities, type RoutingDecision } from './model-router'
export {
  PROBE_SUITE,
  repairStructuredOutput,
  routeWithFallbackChain,
  runProbeSuite,
  type FallbackBinding,
  type FallbackRoute,
  type ProbeDefinition,
  type ProbeExecutor,
  type ProbeId,
  type ProbeOutcome,
  type ProbeSuiteResult,
  type RepairResult
} from './model-router'
export {
  annotateSom,
  resolveSomIndex,
  TemplateAnchorStore,
  type SomAnnotation,
  type SomMark,
  type TemplateAnchor,
  type TemplateEnv,
  type TemplateResolution
} from './som'
export { gateGameMode, twoRateController, type GameModeGate } from './game-mode'
export { VisualIdeFallback, type IdeAdapter, type IdeSymbol } from './ide-adapter'
export { ObservationCache } from './observation-cache'
export { OperatorLoop, type OperatorLoopInput, type OperatorLoopResult, type OperatorStatus, type OperatorProject } from './orchestrator'
export { actionSignature, OPERATOR_TOOLS, parseActionRequest } from './operator-tools'
export { detectOscillation, detectPingPongFocus } from './oscillation'
export { nextPerception, type PerceptionDecision, type PerceptionMode } from './perception'
export { PolicyEngine, type PolicyDecision, type RiskLevel } from './policy'
export { operatorSystemPrompt } from './prompt'
export { classifyFailure, nextRecovery, type FailureClass, type RecoveryContext } from './recovery'
export { detectRepeatedAction, inspectSafety, classifyRisk, type SafetyVerdict } from './safety'
export { SessionRecorder, type RecordedStep } from './session-store'
export { settleAfterAction } from './settle'
export { promote, rankSkills, SkillStore, wilsonLowerBound, type SkillRecord, type SkillStatus, type SkillStep } from './skills'
export { PersistentSkillStore, type SkillPersistencePort } from './skills'
export { matchSystemRules, SYSTEM_RULES, type SystemRule } from './system-rules'
export { seedDesktopPlan, TaskGraph, type TaskCheckpoint, type TaskNode, type TaskNodeStatus } from './task-graph'
export {
  LOOP_CAPS,
  type ActionRequest,
  type ActionResult,
  type AppTier,
  type AutonomyLevel,
  type ComputerUsePorts,
  type CoordinateFrame,
  type DesktopHost,
  type EvidenceTier,
  type ExpectedState,
  type Observation,
  type OrchestratorState,
  type PixelDiff,
  type Point,
  type ProcessInfo,
  type Rect,
  type RecoveryDecision,
  type RecoveryStep,
  type ScreenFrame,
  type StatePredicate,
  type UiElement,
  type VerificationResult,
  type WindowInfo
} from './types'
export { defaultExpectedState, VerificationEngine } from './verification'
export { PowerShellDesktopHost } from './windows-host'
export { stampFrame, WorldModel } from './world-model'
export { indexMaskedFrame } from './pixel-diff'
export {
  CalibrationCorpus,
  formatCalibration,
  measureCalibration,
  MIN_CASES_FOR_GATE,
  vacuousPredicates,
  type CalibrationCase,
  type CalibrationCell,
  type CalibrationGate,
  type CalibrationOutcome,
  type CalibrationReport
} from './calibration'
export { buildCalibrationCorpus } from './calibration-corpus'
export {
  categorizeModelCall,
  EgressLedger,
  safeDestination,
  type EgressCategory,
  type EgressDirection,
  type EgressEntry,
  type EgressReport,
  type EgressSummary
} from './egress'
export {
  FENCE_CLOSE,
  FENCE_OPEN,
  frameObservation,
  INJECTION_PATTERNS,
  scanForInjection,
  SUSPICION_THRESHOLD,
  UNTRUSTED_CONTENT_RULE,
  type InjectionFinding,
  type InjectionScan,
  type InjectionSeverity
} from './injection'
export {
  assessCommand,
  checkpointFor,
  classifyCommandRisk,
  createRestorePoint,
  destructiveCommandRules,
  requiresRestorePoint,
  restoreCapability,
  systemChangeRules,
  type CommandRiskVerdict,
  type RestoreCapability,
  type RestorePoint,
  type RestoreRecord
} from './restore'
export {
  canWrite,
  PROTECTED_PATHS,
  PROTECTED_PREFIXES,
  refusalFor,
  verifyReadOnly,
  type WriteVerdict
} from './self-guard'
export { ResearchSources } from './research-sources'

export * from './operator-compatibility'
export * from './workflow-learning'
export * from './mission'
export type { BatchKind, BatchReceipt } from './batch-intent'
