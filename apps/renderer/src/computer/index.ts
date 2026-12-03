// Computer control barrel (PRD M7 — §16.4). Renderer-buildable, additive pieces that layer over the
// existing Aperture primitives and the M4 custody components. M7 Increment A: the §13.18 permission
// dialog (first use of a capability in a workspace) and its pure model. Later increments append the
// Custody Pill dodging model (§13.30) and the Computer screen.
export { PermissionDialog, type PermissionDialogProps } from './PermissionDialog'
export {
  type PermissionCapability,
  type PermissionDecision,
  ESCAPE_DECISION,
  DONT_ALLOW_LABEL,
  ALLOW_ONCE_LABEL,
  CAPABILITY_PERMITS,
  isGrant,
  capabilityResidency,
  permissionTitle,
  allowWorkspaceLabel,
} from './permissionModel'
/* @APPEND-COMPUTER-INDEX */
export {
  CUSTODY_DODGE_LEAD_MS,
  DODGE_MARGIN_PX,
  DODGE_EDGE_PAD_PX,
  type CustodyHalf,
  type Point,
  type DodgeRect,
  type DodgeInput,
  type DodgeResult,
  halfOf,
  targetUnderPill,
  dodgeHalf,
  halfDockX,
  computeDodge,
} from './dodgeModel'
export { CustodyHeader, type CustodyHeaderProps } from './CustodyHeader'
export {
  type ComputerControl,
  type ControlVariant,
  type HeaderControl,
  type CustodyHeaderContent,
  COMPUTER_CONTROL_LABEL,
  custodyHeaderControls,
  custodyHeaderExplanation,
  custodyHeaderContent,
} from './custodyHeaderModel'
export { DisplayArrangement, type DisplayArrangementProps } from './DisplayArrangement'
export {
  ARRANGEMENT_HEIGHT_PX,
  ARRANGEMENT_HEIGHT_COMPACT_PX,
  ARRANGEMENT_COMPACT_MAX_PX,
  arrangementHeight,
  formatResolution,
  layoutArrangement,
  type DisplayBounds,
  type DisplayInput,
  type DisplayTileLayout,
  type ArrangementLayout,
} from './displayArrangementModel'
export {
  type AccessScope,
  type AlwaysAskKey,
  type AlwaysAskItem,
  type SafetyToggleKey,
  type SafetyToggleDef,
  type StopShortcut,
  ACCESS_SCOPE_ORDER,
  ACCESS_SCOPE_LABEL,
  DEFAULT_ACCESS_SCOPE,
  ALWAYS_ASK_ITEMS,
  isAlwaysAskLocked,
  defaultAlwaysAsk,
  SAFETY_TOGGLES,
  defaultSafetyToggles,
  MIN_ACTION_GAP_MIN,
  MIN_ACTION_GAP_MAX,
  MIN_ACTION_GAP_STEP,
  MIN_ACTION_GAP_DEFAULT,
  formatActionGap,
  STOP_SHORTCUTS,
} from './safetyModel'
export {
  type AppAccessLevel,
  type AppEntry,
  type SensitiveKind,
  APP_ACCESS_LEVELS,
  APP_ACCESS_LABEL,
  detectSensitiveApp,
  isSensitiveApp,
  defaultAppAccess,
  isHiddenFromCaptures,
} from './appAccessModel'
export {
  type PermissionStatus,
  type PermissionGlyph,
  type OsPlatform,
  type LinuxSession,
  type OsPermissionDef,
  type PermissionModalButton,
  PERMISSION_GLYPH,
  PERMISSION_STATUS_LABEL,
  permissionGlyph,
  MAC_PERMISSIONS,
  WINDOWS_PERMISSIONS,
  LINUX_X11_PERMISSIONS,
  LINUX_WAYLAND_PERMISSIONS,
  osPermissions,
  permissionModalButton,
  permissionRowAction,
} from './osPermissionModel'
export {
  type ControlSession,
  CONTROL_SESSION_LIMIT,
  controlSessionHref,
  formatActionCount,
  formatDisplayList,
  recentControlSessions,
  controlSessionLabel,
} from './controlSessionModel'
export { AccessScopePanel, type AccessScopePanelProps } from './AccessScopePanel'
export { SafetyPanel, type SafetyPanelProps } from './SafetyPanel'
export { AppAccessTable, type AppAccessTableProps } from './AppAccessTable'
export { OsPermissionList, type OsPermissionListProps } from './OsPermissionList'
export { ComputerScreen, type ComputerScreenProps } from './ComputerScreen'
