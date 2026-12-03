// Public surface of the SXCLAW shell (PRD §8). The frame + Stage and their pure,
// node-tested models. Region components (Rail, Top Chrome, Inspector, Spine) and the
// assembled <Shell> are re-exported here as they are built.
export { ShellFrame, type ShellFrameProps, RAIL_WIDTH_EXPANDED, RAIL_WIDTH_COLLAPSED } from './ShellFrame'
export { Stage, type StageProps } from './Stage'
export {
  type ScreenId,
  type RailDestinationId,
  type ParsedRoute,
  type TaskView,
  TASK_VIEWS,
  DEFAULT_ROUTE,
  parseRoute,
  buildPath,
  activeDestination,
  normalizeTaskView,
} from './routerModel'
export {
  type StageMetrics,
  MIN_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_STAGE_WIDTH,
  RAIL_AUTOCOLLAPSE_BELOW,
  stageMetrics,
  availableStageWidth,
  inspectorMustOverlay,
} from './layoutModel'
export {
  type RegionId,
  type RegionVisibility,
  REGION_ORDER,
  visibleRegions,
  nextRegion,
} from './regionModel'
export {
  type SplitBounds,
  type SplitKeyOutcome,
  SPLIT_STEP,
  SPLIT_STEP_COARSE,
  SPLIT_SNAP_THRESHOLD,
  clampSplit,
  snapSplit,
  splitterKey,
  applySplitterKey,
} from './splitterModel'
// Rail model (§4.2, §4.6). RailDestinationId is already exported above from routerModel
// (the two definitions are identical), so it is intentionally not re-exported here.
export {
  type RailDestination,
  type RailGroupId,
  type RailBadgeKind,
  type RailGroup,
  type RecentTaskLike,
  RAIL_DESTINATIONS,
  RAIL_SETTINGS,
  railGroups,
  destinationById,
  recentTasks,
  pinnedTasks,
  canPin,
  moveRailFocus,
  RECENT_LIMIT,
  MAX_PINS,
  RAIL_LABEL_FADE_OUT_MS,
  RAIL_LABEL_FADE_IN_MS,
  HOVER_PEEK_ENTER_MS,
  HOVER_PEEK_LEAVE_MS,
  COLLAPSED_TOOLTIP_MS,
} from './railModel'
export { Rail, type RailProps, type RailTask, type RailBadges } from './Rail'
export {
  RailGlyph,
  type RailGlyphProps,
  type GlyphProps,
  CommandGlyph,
  AgentsGlyph,
} from './icons'
// Top Chrome model + component (§4.3, §8.4).
export {
  type Platform,
  type WindowControlsMode,
  type Crumb,
  type CrumbEllipsis,
  type CrumbNode,
  type AgentStatusInput,
  type AgentStatusView,
  platformInsetPx,
  windowControlsMode,
  searchTriggerWidthPx,
  collapseBreadcrumb,
  isCrumbEllipsis,
  agentStatusView,
} from './chromeModel'
export { TopChrome, type TopChromeProps } from './TopChrome'
// Spine model + component (§4.4).
export {
  type SpineSegmentId,
  type ModelStatus,
  type ResourceTicks,
  type RunsSummary,
  SPINE_SEGMENT_ORDER,
  SPINE_FLEX_AFTER,
  SPINE_RESOURCE_TICKS,
  SPINE_RESOURCE_AMBER_PCT,
  workspaceSegmentVisible,
  resourceTicks,
  runsSummary,
  modelStatusState,
  formatLatency,
} from './spineModel'
export { Spine, type SpineProps } from './Spine'
// Inspector model + component + Splitter (§4.7, §8.5).
export {
  type InspectorSelectionKind,
  type InspectorTab,
  INSPECTOR_TABS,
  INSPECTOR_MIN_WIDTH,
  INSPECTOR_MAX_WIDTH,
  INSPECTOR_DEFAULT_WIDTH,
  INSPECTOR_SNAP_POINTS,
  INSPECTOR_BOUNDS,
  inspectorTabs,
  hasTab,
  resolveActiveTab,
  clampInspectorWidth,
  snapInspectorWidth,
  inspectorWidthKey,
  resolveInspectorWidth,
  matchesInspectorToggle,
} from './inspectorModel'
export { Inspector, type InspectorProps } from './Inspector'
export { Splitter, type SplitterProps } from './Splitter'
// Assembled shell (§8) — composes all five regions + router + F6 + chords.
export { Shell, type ShellProps } from './Shell'
