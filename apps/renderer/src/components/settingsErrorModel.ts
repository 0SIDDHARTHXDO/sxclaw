// §31 operation errors for the Settings surfaces that are not memory (Profile,
// Permissions). Same shape as `memoryErrorModel.ts` / `code/codeErrorModel.ts`: a
// locale-free op id next to the normalized cause, and the view supplies the localized
// "What happened" title via the shared generic `presentOpError`.
import type { SxError } from '@openassist/shared-contracts'
import { presentOpError, type OpError } from '../errors/opError'

export type ProfileOp = 'load' | 'save'
export type ProfileErrorKey = 'profileErrLoad' | 'profileErrSave'

const PROFILE_OP_TITLE: Record<ProfileOp, ProfileErrorKey> = {
  load: 'profileErrLoad',
  save: 'profileErrSave'
}

export function profileErrorToSx(err: OpError<ProfileOp>, text: Record<ProfileErrorKey, string>): SxError {
  return presentOpError(err, (op) => text[PROFILE_OP_TITLE[op]])
}

export type PermissionsOp = 'load' | 'revoke'
export type PermissionsErrorKey = 'permissionsErrLoad' | 'permissionsErrRevoke'

const PERMISSIONS_OP_TITLE: Record<PermissionsOp, PermissionsErrorKey> = {
  load: 'permissionsErrLoad',
  revoke: 'permissionsErrRevoke'
}

export function permissionsErrorToSx(
  err: OpError<PermissionsOp>,
  text: Record<PermissionsErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[PERMISSIONS_OP_TITLE[op]])
}

export type SkillOp = 'load' | 'install' | 'toggle' | 'select' | 'configure' | 'run' | 'uninstall'

export type SkillErrorKey =
  | 'skillErrLoad'
  | 'skillErrInstall'
  | 'skillErrToggle'
  | 'skillErrSelect'
  | 'skillErrConfigure'
  | 'skillErrRun'
  | 'skillErrUninstall'

const SKILL_OP_TITLE: Record<SkillOp, SkillErrorKey> = {
  load: 'skillErrLoad',
  install: 'skillErrInstall',
  toggle: 'skillErrToggle',
  select: 'skillErrSelect',
  configure: 'skillErrConfigure',
  run: 'skillErrRun',
  uninstall: 'skillErrUninstall'
}

export function skillErrorToSx(err: OpError<SkillOp>, text: Record<SkillErrorKey, string>): SxError {
  return presentOpError(err, (op) => text[SKILL_OP_TITLE[op]])
}

export type ProviderOp = 'load' | 'save' | 'remove'
export type ProviderErrorKey = 'providerErrLoad' | 'providerErrSave' | 'providerErrRemove'

const PROVIDER_OP_TITLE: Record<ProviderOp, ProviderErrorKey> = {
  load: 'providerErrLoad',
  save: 'providerErrSave',
  remove: 'providerErrRemove'
}

export function providerErrorToSx(
  err: OpError<ProviderOp>,
  text: Record<ProviderErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[PROVIDER_OP_TITLE[op]])
}

export type SearchProviderOp = 'load' | 'save' | 'clear' | 'browser'

export type SearchProviderErrorKey =
  | 'searchErrLoad'
  | 'searchErrSave'
  | 'searchErrClear'
  | 'searchErrBrowser'

const SEARCH_OP_TITLE: Record<SearchProviderOp, SearchProviderErrorKey> = {
  load: 'searchErrLoad',
  save: 'searchErrSave',
  clear: 'searchErrClear',
  browser: 'searchErrBrowser'
}

export function searchProviderErrorToSx(
  err: OpError<SearchProviderOp>,
  text: Record<SearchProviderErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[SEARCH_OP_TITLE[op]])
}

export type TutorialOp = 'load' | 'complete'
export type TutorialErrorKey = 'tutorialErrLoad' | 'tutorialErrComplete'

const TUTORIAL_OP_TITLE: Record<TutorialOp, TutorialErrorKey> = {
  load: 'tutorialErrLoad',
  complete: 'tutorialErrComplete'
}

export function tutorialErrorToSx(
  err: OpError<TutorialOp>,
  text: Record<TutorialErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[TUTORIAL_OP_TITLE[op]])
}

/** The add/edit-schedule dialog: `save` is the create/update IPC; `validate` is a client-side
 *  field check whose specific rule text (e.g. "pick a future time") is carried as the cause. */
export type ScheduleDialogOp = 'save' | 'validate'
export type ScheduleDialogErrorKey = 'schedErrSave' | 'schedErrValidate'

const SCHEDULE_DIALOG_OP_TITLE: Record<ScheduleDialogOp, ScheduleDialogErrorKey> = {
  save: 'schedErrSave',
  validate: 'schedErrValidate'
}

export function scheduleDialogErrorToSx(
  err: OpError<ScheduleDialogOp>,
  text: Record<ScheduleDialogErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[SCHEDULE_DIALOG_OP_TITLE[op]])
}

export type SchedulesPanelOp = 'load' | 'heartbeat' | 'toggle' | 'run' | 'remove' | 'history' | 'cancel'

export type SchedulesPanelErrorKey =
  | 'schedPanelLoad'
  | 'schedPanelHeartbeat'
  | 'schedPanelToggle'
  | 'schedPanelRun'
  | 'schedPanelRemove'
  | 'schedPanelHistory'
  | 'schedPanelCancel'

const SCHEDULES_PANEL_OP_TITLE: Record<SchedulesPanelOp, SchedulesPanelErrorKey> = {
  load: 'schedPanelLoad',
  heartbeat: 'schedPanelHeartbeat',
  toggle: 'schedPanelToggle',
  run: 'schedPanelRun',
  remove: 'schedPanelRemove',
  history: 'schedPanelHistory',
  cancel: 'schedPanelCancel'
}

export function schedulesPanelErrorToSx(
  err: OpError<SchedulesPanelOp>,
  text: Record<SchedulesPanelErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[SCHEDULES_PANEL_OP_TITLE[op]])
}

/** The one-time onboarding gate: `validate` is the required-name check (its localized
 *  text is the cause); `save` is the profile.update IPC. */
export type OnboardingOp = 'validate' | 'save'
export type OnboardingErrorKey = 'onbErrValidate' | 'onbErrSave'

const ONBOARDING_OP_TITLE: Record<OnboardingOp, OnboardingErrorKey> = {
  validate: 'onbErrValidate',
  save: 'onbErrSave'
}

export function onboardingErrorToSx(
  err: OpError<OnboardingOp>,
  text: Record<OnboardingErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[ONBOARDING_OP_TITLE[op]])
}

export type ChannelsOp = 'status' | 'configure' | 'pair' | 'disconnect' | 'allowlist'

export type ChannelsErrorKey =
  | 'channelsErrStatus'
  | 'channelsErrConfigure'
  | 'channelsErrPair'
  | 'channelsErrDisconnect'
  | 'channelsErrAllowlist'

const CHANNELS_OP_TITLE: Record<ChannelsOp, ChannelsErrorKey> = {
  status: 'channelsErrStatus',
  configure: 'channelsErrConfigure',
  pair: 'channelsErrPair',
  disconnect: 'channelsErrDisconnect',
  allowlist: 'channelsErrAllowlist'
}

export function channelsErrorToSx(err: OpError<ChannelsOp>, text: Record<ChannelsErrorKey, string>): SxError {
  return presentOpError(err, (op) => text[CHANNELS_OP_TITLE[op]])
}

export type ComputerUseOp = 'settings' | 'start' | 'control' | 'view' | 'guide' | 'report'

export type ComputerUseErrorKey =
  | 'computerUseErrSettings'
  | 'computerUseErrStart'
  | 'computerUseErrControl'
  | 'computerUseErrView'
  | 'computerUseErrGuide'
  | 'computerUseErrReport'

const COMPUTER_USE_OP_TITLE: Record<ComputerUseOp, ComputerUseErrorKey> = {
  settings: 'computerUseErrSettings',
  start: 'computerUseErrStart',
  control: 'computerUseErrControl',
  view: 'computerUseErrView',
  guide: 'computerUseErrGuide',
  report: 'computerUseErrReport'
}

export function computerUseErrorToSx(
  err: OpError<ComputerUseOp>,
  text: Record<ComputerUseErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[COMPUTER_USE_OP_TITLE[op]])
}
