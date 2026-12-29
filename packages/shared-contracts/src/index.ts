import { z } from 'zod'
export * from './extension-documents'
import type { ToolchainSelectionInput, ToolchainSelectionResult } from './toolchain-selection'
export * from './toolchain-selection'
export * from './development-workspace'
export * from './ctest'
export * from './android-build'
export * from './project-hierarchy'
export * from './native-readiness'
import type { NativeReadinessRequest, NativeReadinessResult, CppIntelligenceInput, CppIntelligenceResult } from './native-readiness'
import type { ProjectHierarchyResult } from './project-hierarchy'
import type { CmakePresetsRequest, CmakePresetsResult, DevelopmentActionInput, DevelopmentModelsResult, DevelopmentPreferencesInput } from './development-workspace'
import type { CtestDiscoveryInput, CtestRunInput } from './ctest'
import type {
  LanguageAutoInstallResult,
  LanguageId,
  LanguageInstallResult,
  LanguageToolchainEvent,
  LanguageToolchainListResult
} from './languages'
import type {
  DesignerCapabilitiesResult,
  DesignerCloseResult,
  DesignerDocumentIdInput,
  DesignerDocumentResult,
  DesignerCloseInput,
  DesignerEditInput,
  DesignerOpenInput,
  DesignerSaveInput,
  DesignerSaveResult
} from './designer'
import { workspaceSchema } from './tools'
import type {
  WindowCloseRequest,
  WindowCloseStateInput,
  WindowEvent,
  WindowFocusInput,
  WindowListResult,
  WindowMutationResult,
  WindowOpenInput,
  WindowOpenResultEnvelope,
  WindowRevealInput,
  WindowSaveAllRequest,
  WindowSaveAllResultInput
} from './window'
import {
  envExposureApplyResultSchema,
  envExposurePreviewResultSchema,
  envDefaultRuntimeSchema,
  envPinFilePlanSchema,
  envPinPreviewResultSchema,
  envPlanVerificationSchema,
  type EnvDefaultRuntimeInput,
  type EnvExposureApplyInput,
  type EnvExposureStatus,
  type EnvPinApplyInput,
  type EnvPinPreviewInput,
  type EnvInstallJobIdInput,
  systemDiagnosticsResultSchema,
  systemCleanupResultSchema
} from './environment'
import {
  extensionsStateResultSchema,
  extensionSearchResultSchema,
  extensionCatalogDetailResultSchema,
  extensionInstallResultSchema,
  extensionInstallReviewResultSchema,
  extensionInstallReviewedInputSchema,
  extensionMutationResultSchema,
  extensionUpdatesResultSchema,
  extensionGrammarResultSchema,
  extensionHostStatusResultSchema,
  extensionHostCommandResultSchema,
  extensionAssetResultSchema,
  extensionTreeResultSchema,
  extensionConfigurationResultSchema,
  extensionTreeEventSchema,
  extensionOutputStateResultSchema,
  extensionUiValidationResultSchema,
  extensionWebviewOpenResultSchema,
  type ExtensionUiRequest,
  type ExtensionUiResponseInput,
  type ExtensionUiValidationInput,
  type ExtensionWebviewInput,
  type ExtensionWebviewMessageInput,
  type ExtensionWebviewEvent,
  type ExtensionOutputEvent,
  type ExtensionGrammarInput,
  type ExtensionHostActionInput,
  type ExtensionHostStopInput,
  type ExtensionHostCommandInput,
  type ExtensionPermissionsInput,
  type ExtensionIdInput,
  type ExtensionEnabledInput,
  type ExtensionRegistryInstallInput,
  type ExtensionSearchInput,
  type ExtensionCatalogDetailInput,
  type ExtensionAssetInput,
  type ExtensionTreeInput,
  type ExtensionConfigurationInput,
  type ExtensionConfigurationSetInput,
  type ExtensionConfigurationResetInput,
  type ExtensionConfiguration,
  type ExtensionTree,
  type ExtensionTreeEvent,
  type ExtensionAsset,
  type ExtensionContributions,
  type ExtensionCompatibilityStatus
} from './extensions'
import {
  codeAIActionInputSchema,
  codeAIActionResultEnvelopeSchema,
  codeAIContextRequestSchema,
  codeAIContextResultSchema,
  contextBlocksFromBundle,
  type CodeAIActionInput,
  type CodeAIActionResult,
  type CodeAIContextBundle,
  type CodeAIContextRequest
} from './code-ai'
import {
  buildStartResultSchema,
  buildStateResultSchema,
  buildCancelResultSchema,
  type BuildStartInput
} from './build'
import {
  testRunStartResultSchema,
  testRunStateResultSchema,
  testRunCancelResultSchema,
  testCancelSuiteResultSchema,
  testConcurrencyResultSchema,
  type TestRunStartInput
} from './test-run'
import {
  envRunConfigIdInputSchema,
  envRunConfigSchema,
  envRunConfigsSchema,
  type EnvRunConfig,
  type EnvRunConfigDraft,
  type EnvRunConfigIdInput
} from './environment-persistence'
import {
  envRepairApplyAllResultSchema as envRepairApplyAllSchema,
  envRepairHistorySchema,
  envRepairOutcomeSchema,
  envRepairReportSchema,
  type EnvRepairApplyInput
} from './environment-repair'

export * from './app-settings'
export * from './quiet-hours'
export * from './auth'
export * from './computer-use'
export * from './operator-menus'
export { operatorStrategy, youtubeTask, wantsPlayback } from './operator-strategy'
export * from './operator-mic'
export * from './chat'
export * from './flutter'
export * from './code-workspace'
export * from './code-terminal'
export * from './code-terminal-risk'
export * from './code-git'
export * from './code-tasks'
export * from './android'
export * from './android-virtual'
export * from './code-chat'
export * from './code-usage'
export * from './code-context'
export * from './ide-patch'
export * from './code-agent'
export * from './code-settings'
export * from './channel-security'
export * from './gateway'
export * from './ide'
export * from './phase11'
export * from './telegram'
export * from './sentinel/approval'
export * from './sentinel/lifecycle'
export * from './providers'
export * from './provider-label'
export * from './model-options'
export * from './agent-profile'
export * from './history-pagination'
export * from './project-setup'
import type { ProjectSetupApi } from './project-setup'
import type { HistoryPageInput, SessionsPageInput, MessagesPageInput, CodeMessagesPageInput, SessionsPageResult, MessagesPageResult, CodeSessionsPageResult, CodeMessagesPageResult } from './history-pagination'
export * from './sentinel/policy'
export * from './sentinel/modes'
export * from './sentinel/grants'
export * from './sentinel/permission-modes'
export * from './sentinel/hard-guards'
export * from './memory'
export * from './shell-preferences'
export * from './skills'
export * from './integrations'
export * from './tools'
export * from './workspace-trust'
export * from './window'
export * from './designer'
export * from './tutorial'
export * from './run-ledger'
export * from './errors'
export * from './environment'
export * from './languages'
export * from './extensions'
export * from './extension-when'
export * from './code-ai'
export * from './code-ai-proposal'
export * from './project-metadata'
export * from './test-output'
export * from './build'
export * from './test-run'
export * from './code-inline-completion'
export * from './code-format'
export * from './code-lint'
export * from './environment-persistence'
export * from './environment-repair'
export * from './env-secrets'

import {
  defaultAppSettings,
  appSettingsSchema,
  logsExportResultSchema,
  updateCheckSchema,
  checkpointCleanupPreviewSchema,
  type AppSettingsPatch,
  type ResetAppInput
} from './app-settings'
import {
  chatExportResultSchema,
  chatSearchHitSchema,
  chatStartSchema,
  messageSchema,
  sessionSchema,
  type ChatAbortInput,
  type ChatEditInput,
  type ChatEvent,
  type ChatExportInput,
  type ChatNoticeInput,
  type ChatRegenerateInput,
  type ChatSelectBranchInput,
  type ChatSearchQuery,
  type ChatSendInput,
  type SessionArchive,
  type SessionId,
  type SessionRename
} from './chat'
import {
  modelMetadataSchema,
  providerSchema,
  providerVerificationSchema,
  type CreateProviderInput,
  type ProviderModelSelection,
  type PreviewProviderInput,
  type UpdateProviderInput
} from './providers'
import {
  memoryDailyNoteSchema,
  memoryFileSchema,
  memorySearchHitSchema,
  memoryStatusSchema,
  type MemoryManageInput,
  type MemoryManageResult,
  redactionRulesSchema,
  type MemoryAppendDailyInput,
  type MemorySearchQuery,
  type MemoryUndoInput,
  type MemoryWriteInput,
  type RedactionRules
} from './memory'
import { confirmationRequestSchema, type ConfirmationRequest, type ConfirmationResponse } from './sentinel/approval'
import { batchConfirmationRequestSchema, type BatchConfirmationRequest, type BatchConfirmationResponse } from './sentinel/approval'
import { tutorialStateSchema, type TutorialCompletion } from './tutorial'
import {
  shellPreferencesPatchSchema,
  shellPreferencesSchema,
  type ShellPreferences,
  type ShellPreferencesPatch
} from './shell-preferences'
import {
  workspaceTrustResultSchema,
  workspaceTrustSetInputSchema,
  type WorkspaceTrustResult,
  type WorkspaceTrustSetInput
} from './workspace-trust'
import {
  type PermissionGrantsListInput,
  type PermissionGrantRevokeInput,
  type PermissionDecisionsListInput,
  type PermissionGrantsResult,
  type PermissionDecisionsResult
} from './sentinel/grants'
import {
  browserStatusSchema,
  searchProviderSchema,
  toolDescriptorSchema,
  workspaceStateSchema,
  type SearchProviderConfig
} from './tools'
import {
  channelControlResultSchema,
  channelControlSchema,
  channelsResultSchema,
  cronPreviewRequestSchema,
  cronPreviewResultSchema,
  gatewayHealthResultSchema,
  heartbeatResultSchema,
  scheduleCancelSchema,
  scheduleDraftSchema,
  scheduleIdSchema,
  scheduleMutationResultSchema,
  scheduleResultSchema,
  scheduleRunsResultSchema,
  schedulesResultSchema,
  scheduleUpdateSchema,
  type ChannelControl,
  type CronPreviewRequest,
  type GatewayEvent,
  type ScheduleCancel,
  type ScheduleDraft,
  type ScheduleId,
  type ScheduleUpdate
} from './gateway'
import {
  type RunActionInput,
  type RunActionResult,
  runDetailResultSchema,
  runIdInputSchema,
  runListInputSchema,
  runListResultSchema,
  runTasksListInputSchema,
  runTasksResultSchema,
  runLedgerPublishedEventSchema,
  checkpointReviewInputSchema,
  checkpointReviewResultSchema,
  checkpointRevertInputSchema,
  checkpointRevertResultSchema,
  runExportInputSchema,
  runExportResultSchema,
  type RunLedgerPublishedEvent,
  type CheckpointReviewInput,
  type CheckpointReviewResult,
  type CheckpointRevertInput,
  type CheckpointRevertResult,
  type RunExportInput,
  type RunExportResult,
  type RunDetailResult,
  type RunIdInput,
  type RunListInput,
  type RunListResult,
  type RunTasksListInput,
  type RunTasksResult,
  type RunTaskRenameInput,
  type RunTaskArchiveInput,
  type RunTaskDeleteInput,
  type RunTaskResult
} from './run-ledger'
import {
  skillRunResultSchema,
  skillSchema,
  type SkillAgentSelectionInput,
  type SkillCancelInput,
  type SkillInstallInput,
  type SkillRunRequest,
  type SkillSearchInput,
  type SkillSecretInput,
  type SkillToggleInput,
  type SkillUninstallInput
} from './skills'
import {
  telegramStatusResultSchema,
  type TelegramConfigureInput,
  type TelegramPeerInput
} from './telegram'
import {
  authStatusResultSchema,
  type AuthActionResult,
  type AuthCredentials,
  type AuthEmailInput,
  type AuthOtpVerifyInput,
  type AuthPasswordResetConfirmInput,
  type AuthPasswordResult,
  type UserProfilePatch,
  type UserProfileResult
} from './auth'
import {
  computerUseEngineReportSchema,
  computerUseEventSchema,
  computerUseSnapshotSchema,
  computerUseViewSchema,
  type ComputerUseControl,
  type ComputerUseEngineReport,
  type ComputerUseForgetSkill,
  type ComputerUseGuide,
  type ComputerUseGuideResult,
  type ComputerUseSettingsPatch,
  type ComputerUseTask
} from './computer-use'
import {
  dapAttachInputSchema,
  dapControlSchema,
  dapDotnetLaunchInputSchema,
  dapDotnetStatusSchema,
  dapNativeLaunchInputSchema,
  dapNativeStatusSchema,
  dapEvaluateDataSchema,
  dapEvaluateInputSchema,
  dapFrameInputSchema,
  dapLaunchInputSchema,
  debugLaunchConfigSchema,
  debugLaunchConfigsSchema,
  debugLaunchConfigRunInputSchema,
  type DebugLaunchConfig,
  type DebugLaunchConfigs,
  type DebugLaunchConfigRunInput,
  dapFlutterLaunchInputSchema,
  dapFlutterCommandInputSchema,
  type DapFlutterLaunchInput,
  type DapFlutterCommandInput,
  dapSessionIdSchema,
  dapSessionSchema,
  dapSetBreakpointsInputSchema,
  ideCancelQueryInputSchema,
  ideDocumentChangeInputSchema,
  ideDocumentCloseInputSchema,
  ideEventSchema,
  ideOpenSessionInputSchema,
  idePositionSchema,
  ideQueryDataSchema,
  ideCompletionDataSchema,
  ideCompletionInputSchema,
  ideRenameInputSchema,
  ideRenamePreviewSchema,
  ideRenamePlanInputSchema,
  ideRenameAppliedSchema,
  ideServerSchema,
  ideServersSchema,
  ideSessionIdSchema,
  ideSessionSchema,
  type DapAttachInput,
  type DapControl,
  type DapDotnetLaunchInput,
  type DapDotnetProject,
  type DapDotnetStatus,
  type DapEvaluateInput,
  type DapNativeLaunchInput,
  type DapNativeStatus,
  type DapFrameInput,
  type DapLaunchInput,
  type DapSessionId,
  type DapSetBreakpointsInput,
  type IdeCancelQueryInput,
  type IdeDocumentChangeInput,
  type IdeOpenSessionInput,
  type IdePosition,
  type IdeCompletionInput,
  type ProjectRefactorInput,
  type IdeRenameInput,
  type IdeSessionId
} from './ide'
import {
  codeEventSchema,
  codeFsCloneDataSchema,
  codeFsCloneInputSchema,
  codeFsCreateInputSchema,
  codeFsCreateProjectDataSchema,
  codeFsCreateProjectInputSchema,
  codeFsEntryResultSchema,
  codeFsListInputSchema,
  codeFsListSchema,
  codeFsMoveInputSchema,
  codeFsPathInputSchema,
  codeFsReadSchema,
  codeFsRenameInputSchema,
  codeFsSearchInputSchema,
  codeFsWriteInputSchema,
  codeFsWriteSchema,
  codeOpenFolderInputSchema,
  codeSearchDataSchema,
  codeStateSchema,
  codeUiStateDataSchema,
  codeUiStateInputSchema,
  codeWorkspaceIdSchema,
  type CodeFsCloneInput,
  type CodeFsCreateInput,
  type CodeFsCreateProjectInput,
  type CodeFsListInput,
  type CodeFsMoveInput,
  type CodeFsPathInput,
  type CodeFsRenameInput,
  type CodeFsSearchInput,
  type CodeFsWriteInput,
  codeProjectsResultSchema,
  codeTestSuiteSchema,
  type CodeOpenFolderInput,
  type CodeUiStateInput,
  type CodeWorkspaceId
} from './code-workspace'
import {
  codeGitBranchNameInputSchema,
  codeGitBranchesSchema,
  codeGitCommitInputSchema,
  codeGitAmendInputSchema,
  codeGitResetInputSchema,
  codeGitRemotesSchema,
  codeGitRemoteAddInputSchema,
  codeGitRemoteRemoveInputSchema,
  codeGitRemoteRenameInputSchema,
  codeGitRemoteSetUrlInputSchema,
  codeGitBranchSetUpstreamInputSchema,
  codeGitDiscardStateSchema,
  codeGitRecoverDiscardResultSchema,
  codeGitOperationStateSchema,
  codeGitAbortOperationInputSchema,
  codeGitContinueOperationInputSchema,
  codeGitCherryPickInputSchema,
  codeGitPushInputSchema,
  codeGitDeleteBranchInputSchema,
  codeGitRenameBranchInputSchema,
  codeGitDiffInputSchema,
  codeGitDiffSchema,
  codeGitEventSchema,
  codeGitLogInputSchema,
  codeGitLogSchema,
  codeGitPathsInputSchema,
  codeGitStatusSchema,
  codeGitStashListSchema,
  codeGitStashDropInputSchema,
  type CodeGitBranchNameInput,
  type CodeGitCommitInput,
  type CodeGitAmendInput,
  type CodeGitResetInput,
  type CodeGitRemoteAddInput,
  type CodeGitRemoteRemoveInput,
  type CodeGitRemoteRenameInput,
  type CodeGitRemoteSetUrlInput,
  type CodeGitBranchSetUpstreamInput,
  type CodeGitAbortOperationInput,
  type CodeGitContinueOperationInput,
  type CodeGitCherryPickInput,
  type CodeGitPushInput,
  type CodeGitDeleteBranchInput,
  type CodeGitRenameBranchInput,
  type CodeGitDiffInput,
  type CodeGitEvent,
  type CodeGitLogInput,
  type CodeGitCheckoutInput,
  type CodeGitPathsInput,
  type CodeGitStashList,
  type CodeGitStashDropInput
} from './code-git'
import {
  codeTaskEventSchema,
  codeTaskIdInputSchema,
  codeTaskRunIdInputSchema,
  codeTaskRunSchema,
  codeTasksStateSchema,
  type CodeTaskIdInput,
  type CodeRunFileInput,
  type CodeTaskRunIdInput
} from './code-tasks'
import {
  androidBuildDataSchema,
  androidBuildInputSchema,
  androidDevicesDataSchema,
  androidInstallApkDataSchema,
  androidInstallApkInputSchema,
  androidLaunchDataSchema,
  androidLaunchInputSchema,
  androidLogcatDataSchema,
  androidLogcatInputSchema,
  androidSdkCancelDataSchema,
  androidSdkInstallDataSchema,
  androidSdkListDataSchema,
  androidSdkPlanDataSchema,
  androidStatusDataSchema,
  type AndroidBuildInput,
  type AndroidInstallApkInput,
  type AndroidLaunchInput,
  type AndroidLogcatInput,
  type AndroidSdkInstallInput,
  type AndroidSdkPlanInput
} from './android'
import {
  androidAvdCreateInputSchema,
  androidAvdDeleteDataSchema,
  androidAvdDeleteInputSchema,
  androidAvdSchema,
  androidEmulatorInputSchema,
  androidEmulatorStopDataSchema,
  androidPairReportSchema, type AndroidPairInput,
  androidProfileDataSchema, type AndroidProfileInput,
  androidScreenshotDataSchema,
  androidInteractInputSchema,
  androidScreenshotInputSchema,
  androidVirtualStatusDataSchema,
  flutterCommandDataSchema,
  flutterCommandInputSchema,
  flutterRunInputSchema,
  flutterRunStateSchema,
  flutterStatusDataSchema,
  managedEmulatorSchema,
  type AndroidAvdCreateInput,
  type AndroidAvdDeleteInput,
  type AndroidEmulatorInput,
  type AndroidInteractInput,
  type AndroidScreenshotInput,
  type FlutterCommandInput,
  type FlutterRunInput
} from './android-virtual'
import {
  codeChatEventSchema,
  codeChatMessageSchema,
  codeChatModelsSchema,
  codeChatSendInputSchema,
  codeChatSessionIdInputSchema,
  codeChatSessionSchema,
  type CodeChatEvent,
  type CodeChatSendInput,
  type CodeChatSessionIdInput
} from './code-chat'
import {
  codeBuildContextInputSchema,
  codeBuildContextResultSchema,
  codeRepoMapResultSchema,
  codeRepoMapRefreshInputSchema,
  type CodeBuildContextInput,
  type CodeRepoMapRefreshInput
} from './code-context'
import {
  codePatchInputSchema,
  codePatchIdInputSchema,
  codePatchApplyInputSchema,
  codePatchApplyResultSchema,
  codePatchPreviewSchema,
  codePatchSchema,
  codePatchListInputSchema,
  codePatchListSchema,
  codePatchFileInputSchema,
  codePatchHunkApplyInputSchema,
  codePatchHunkDecisionInputSchema,
  codePatchHunkReviewInputSchema,
  codePatchHunkReviewSchema,
  codePatchUndoInputSchema,
  codePatchUndoResultEnvelopeSchema,
  type CodePatchFileInput,
  type CodePatchHunkApplyInput,
  type CodePatchHunkDecisionInput,
  type CodePatchHunkReview,
  type CodePatchHunkReviewInput,
  type CodePatchUndoInput,
  type CodePatchApplyInput,
  type CodePatchIdInput,
  type CodePatchReviewInput,
  type CodePatchInput,
  type CodePatchListInput
} from './ide-patch'
import {
  codeAgentStartInputSchema,
  codeAgentStartResultSchema,
  codeAgentTurnIdInputSchema,
  codeAgentSetPermissionInputSchema,
  codeAgentPermissionSchema,
  codeAgentEventSchema,
  codeAgentAuditListInputSchema,
  codeAgentAuditResultSchema,
  type CodeAgentStartInput,
  type CodeAgentTurnIdInput,
  type CodeAgentSetPermissionInput,
  type CodeAgentAuditListInput
} from './code-agent'
import {
  codeSettingsSchema,
  codeSettingsPatchSchema,
  type CodeSettingsPatch
} from './code-settings'
import {
  remoteWorkspaceInputSchema,
  remoteLanguageInputSchema,
  remoteLanguageResultSchema,
  remoteFilesInputSchema,
  remoteFilesResultSchema,
  codeTermCreateInputSchema,
  codeTermEventSchema,
  codeTermExecInputSchema,
  codeTermExecResultSchema,
  codeTermResizeInputSchema,
  codeTermSessionIdInputSchema,
  codeTermSessionSchema,
  codeTermStateSchema,
  codeTermWriteInputSchema,
  type CodeTermCreateInput,
  type CodeTermExecInput,
  type CodeTermResizeInput,
  type CodeTermSessionIdInput,
  type CodeTermWriteInput
} from './code-terminal'
import {
  adobeProbeInputSchema,
  adobeReportsSchema,
  resolveProbeInputSchema,
  resolveRunInputSchema,
  resolveRunResultDataSchema,
  resolveStatusSchema,
  spikeReportSchema,
  type AdobeProbeInput,
  type ResolveProbeInput,
  type ResolveRunInput
} from './phase11'

export const IPC_CHANNELS = {
  appCopyText: 'app:copy-text',
  appGetInfo: 'app:get-info',
  preferencesGetShell: 'preferences:get-shell',
  preferencesUpdateShell: 'preferences:update-shell',
  providersList: 'providers:list',
  providersChanged: 'providers:changed',
  providersCreate: 'providers:create',
  providersUpdate: 'providers:update',
  providersDelete: 'providers:delete',
  providersDiscoverModels: 'providers:discover-models',
  providersPreview: 'providers:preview',
  providersSetDefaultModel: 'providers:set-default-model',
  providersVerifyModel: 'providers:verify-model',
  chatListSessions: 'chat:list-sessions',
  chatListSessionsPage: 'chat:list-sessions-page',
  chatListMessagesPage: 'chat:list-messages-page',
  chatListArchivedSessions: 'chat:list-archived-sessions',
  chatListMessages: 'chat:list-messages',
  chatSend: 'chat:send',
  chatAbort: 'chat:abort',
  chatEvent: 'chat:event',
  chatRenameSession: 'chat:rename-session',
  chatDeleteSession: 'chat:delete-session',
  chatArchiveSession: 'chat:archive-session',
  chatSearch: 'chat:search',
  chatExport: 'chat:export',
  chatRegenerate: 'chat:regenerate',
  chatEdit: 'chat:edit',
  chatSelectBranch: 'chat:select-branch',
  chatAppendNotice: 'chat:append-notice',
  appSettingsGet: 'app-settings:get',
  appSettingsUpdate: 'app-settings:update',
  appCheckUpdates: 'app:check-updates',
  appOpenLogs: 'app:open-logs',
  appExportLogs: 'app:export-logs',
  appReset: 'app:reset',
  appCheckpointCleanupPreview: 'app:checkpoint-cleanup-preview',
  appCheckpointCleanup: 'app:checkpoint-cleanup',
  appOpenExternal: 'app:open-external',
  workspaceGet: 'workspace:get',
  workspaceChoose: 'workspace:choose',
  workspaceClear: 'workspace:clear',
  /** Pushed after a successful choose/clear so every surface (Trust Bar) can re-read
   *  the workspace instead of waiting for a window focus it may never get. */
  workspaceChanged: 'workspace:changed',
  workspaceTrustGet: 'workspace-trust:get',
  workspaceTrustSet: 'workspace-trust:set',
  windowsList: 'windows:list',
  windowsCurrent: 'windows:current',
  windowsOpenNew: 'windows:open-new',
  windowsFocus: 'windows:focus',
  windowsReveal: 'windows:reveal',
  /** Pushed list changes to every IDE window. */
  windowsEvent: 'windows:event',
  /** Main → renderer: report dirty state before a window closes. */
  windowsCloseRequest: 'windows:close-request',
  windowsCloseState: 'windows:close-state',
  /** Main → renderer: save all dirty editors before closing/quitting. */
  windowsSaveAllRequest: 'windows:save-all-request',
  windowsSaveAllResult: 'windows:save-all-result',
  /** Frameless custom title bar (titleBarStyle hidden): the renderer's own window controls. */
  windowMinimize: 'window:minimize',
  windowMaximizeToggle: 'window:maximize-toggle',
  windowClose: 'window:close',
  /** Main → renderer: the window's maximize state changed (icon swap). */
  windowMaximizeState: 'window:maximize-state',
  runsListTasks: 'runs:list-tasks',
  runsRenameTask: 'runs:rename-task',
  runsArchiveTask: 'runs:archive-task',
  runsDeleteTask: 'runs:delete-task',
  runsList: 'runs:list',
  runsGet: 'runs:get',
  runsAction: 'runs:action',
  runsReviewCheckpoint: 'runs:review-checkpoint',
  runsRevertCheckpoint: 'runs:revert-checkpoint',
  runsExport: 'runs:export',
  runsEvent: 'runs:event',
  toolsList: 'tools:list',
  approvalRequest: 'approval:request',
  approvalRespond: 'approval:respond',
  /** §30.2 batching: one grouped consent for consecutive same-category actions. */
  approvalBatchRequest: 'approval:batch-request',
  approvalBatchRespond: 'approval:batch-respond',
  permissionsListGrants: 'permissions:list-grants',
  permissionsRevokeGrant: 'permissions:revoke-grant',
  permissionsListDecisions: 'permissions:list-decisions',
  memoryList: 'memory:list',
  memoryWrite: 'memory:write',
  memoryUndo: 'memory:undo',
  memorySearch: 'memory:search',
  memoryStatus: 'memory:status',
  memoryManage: 'memory:manage',
  memoryDailyToday: 'memory:daily-today',
  memoryAppendDaily: 'memory:append-daily',
  memoryGetRedactions: 'memory:get-redactions',
  memorySetRedactions: 'memory:set-redactions',
  tutorialGet: 'tutorial:get',
  tutorialSetCompletion: 'tutorial:set-completion',
  searchProviderGet: 'search-provider:get',
  searchProviderSet: 'search-provider:set',
  searchProviderClear: 'search-provider:clear',
  browserStatus: 'browser:status',
  browserClose: 'browser:close',
  integrations: 'integrations:manage',
  skillsList: 'skills:list',
  skillsSearch: 'skills:search',
  skillsInstall: 'skills:install',
  skillsUninstall: 'skills:uninstall',
  skillsToggle: 'skills:toggle',
  skillsConfigureEnv: 'skills:configure-env',
  skillsSelectAgent: 'skills:select-agent',
  skillsRun: 'skills:run',
  skillsCancel: 'skills:cancel',
  gatewayHealth: 'gateway:health',
  gatewayRestart: 'gateway:restart',
  gatewayEvent: 'gateway:event',
  channelsList: 'channels:list',
  channelsStart: 'channels:start',
  channelsStop: 'channels:stop',
  channelsRestart: 'channels:restart',
  schedulesList: 'schedules:list',
  schedulesPreviewCron: 'schedules:preview-cron',
  schedulesCreate: 'schedules:create',
  schedulesUpdate: 'schedules:update',
  schedulesDelete: 'schedules:delete',
  schedulesRunNow: 'schedules:run-now',
  schedulesListRuns: 'schedules:list-runs',
  schedulesCancelRun: 'schedules:cancel-run',
  heartbeatGet: 'heartbeat:get',
  heartbeatSetEnabled: 'heartbeat:set-enabled',
  telegramGetStatus: 'telegram:get-status',
  telegramConfigure: 'telegram:configure',
  telegramStartPairing: 'telegram:start-pairing',
  telegramDisconnect: 'telegram:disconnect',
  telegramAddAllowlist: 'telegram:add-allowlist',
  telegramRemoveAllowlist: 'telegram:remove-allowlist',
  authGetStatus: 'auth:get-status',
  authSignInWithGoogle: 'auth:sign-in-google',
  authSignInWithPassword: 'auth:sign-in-password',
  authSignUpWithPassword: 'auth:sign-up-password',
  authSignOut: 'auth:sign-out',
  authResendConfirmation: 'auth:resend-confirmation',
  authRequestPasswordReset: 'auth:request-password-reset',
  authVerifyEmailOtp: 'auth:verify-email-otp',
  authStartPasswordReset: 'auth:start-password-reset',
  authConfirmPasswordReset: 'auth:confirm-password-reset',
  authChangeEmail: 'auth:change-email',
  authEvent: 'auth:event',
  profileGet: 'profile:get',
  profileUpdate: 'profile:update',
  operatorMicLanguages: 'operator-mic:languages',
  operatorMicTranscribe: 'operator-mic:transcribe',
  computerUseGetStatus: 'computer-use:get-status',
  computerUseUpdateSettings: 'computer-use:update-settings',
  computerUseStart: 'computer-use:start',
  computerUseControl: 'computer-use:control',
  computerUseGetView: 'computer-use:get-view',
  computerUsePreview: 'computer-use:preview-screen',
  computerUseGuide: 'computer-use:guide',
  computerUseGetEngineReport: 'computer-use:get-engine-report',
  computerUseForgetSkill: 'computer-use:forget-skill',
  computerUseEvent: 'computer-use:event',
  ideProbeServers: 'ide:probe-servers',
  ideListSessions: 'ide:list-sessions',
  ideOpenSession: 'ide:open-session',
  ideCloseSession: 'ide:close-session',
  ideDocumentChange: 'ide:document-change',
  ideCancelQuery: 'ide:cancel-query',
  previewStart: 'preview:start',
  previewInspect: 'preview:inspect',
  previewStop: 'preview:stop',
  previewState: 'preview:state',
  previewEvent: 'preview:event',
  cloudStatus: 'cloud:status',
  hostedAgent: 'cloud:hosted-agent',
  cloudStartPairing: 'cloud:start-pairing',
  cloudConfirmPairing: 'cloud:confirm-pairing',
  cloudRevoke: 'cloud:revoke',
  cloudOpenDesktop: 'cloud:open-desktop',
  cloudConnect: 'cloud:connect',
  cloudDisconnect: 'cloud:disconnect',
  perfRendererTimeline: 'perf:renderer-timeline',
  ideDocumentClose: 'ide:document-close',
  ideSignature: 'ide:signature',
  ideFixes: 'ide:fixes',
  ideHover: 'ide:hover',
  ideDefinition: 'ide:definition',
  ideReferences: 'ide:references',
  ideSymbols: 'ide:symbols',
  ideCompletion: 'ide:completion',
  ideRenameDiff: 'ide:rename-diff',
  ideProjectRefactor: 'ide:project-refactor',
  idePrepareRename: 'ide:prepare-rename',
  ideApplyRename: 'ide:apply-rename',
  ideEvent: 'ide:event',
  dapLaunch: 'dap:launch',
  dapLaunchConfigs: 'dap:launch-configs',
  dapLaunchConfig: 'dap:launch-config',
  dapAttach: 'dap:attach',
  dapFlutterLaunch: 'dap:flutter-launch',
  dapFlutterCommand: 'dap:flutter-command',
  dapDotnetStatus: 'dap:dotnet-status',
  dapDotnetLaunch: 'dap:launch-dotnet',
  dapNativeStatus: 'dap:native-status',
  dapNativeLaunch: 'dap:launch-native',
  dapListSessions: 'dap:list-sessions',
  dapSelectFrame: 'dap:select-frame',
  dapSetBreakpoints: 'dap:set-breakpoints',
  dapEvaluate: 'dap:evaluate',
  dapControl: 'dap:control',
  dapEvent: 'dap:event',
  phase11ListHosts: 'phase11:list-hosts',
  phase11ProbeAdobe: 'phase11:probe-adobe',
  phase11ResolveStatus: 'phase11:resolve-status',
  phase11ResolveRun: 'phase11:resolve-run',
  phase11RunSpikes: 'phase11:run-spikes',
  codeGetState: 'code:get-state',
  codeOpenFolder: 'code:open-folder',
  codeCloseFolder: 'code:close-folder',
  codeRemoveRecent: 'code:remove-recent',
  codeListDir: 'code:list-dir',
  codeInspectFile: 'code:inspect-file',
  codeOpenCapture: 'code:open-capture',
  codeReadFile: 'code:read-file',
  codeWriteFile: 'code:write-file',
  codeCreateEntry: 'code:create-entry',
  codeCreateProject: 'code:create-project',
  codePendingCreations: 'code:pending-creations',
  codeResumeCreation: 'code:resume-creation',
  codeForgetCreation: 'code:forget-creation',
  codeTestSuites: 'code:test-suites',
  ctestDiscover: 'ctest:discover',
  ctestState: 'ctest:state',
  ctestStart: 'ctest:start',
  ctestCancel: 'ctest:cancel',
  ctestEvent: 'ctest:event',
  buildStart: 'build:start',
  buildState: 'build:state',
  buildCancel: 'build:cancel',
  buildProfileGet: 'build:profile-get',
  buildProfileSave: 'build:profile-save',
  buildArtifacts: 'build:artifacts',
  buildReveal: 'build:reveal',
  signingStatus: 'signing:status',
  signingSign: 'signing:sign',
  buildEnvStatus: 'build:env-status',
  testsRunStart: 'tests:run-start',
  testsRunState: 'tests:run-state',
  testsRunCancel: 'tests:run-cancel',
  testsRunEvent: 'tests:run-event',
  testsCancelSuite: 'tests:cancel-suite',
  testsConcurrencyGet: 'tests:concurrency-get',
  testsConcurrencySet: 'tests:concurrency-set',
  buildEvent: 'build:event',
  codeCloneRepository: 'code:clone-repository',
  codeDeleteEntry: 'code:delete-entry',
  codeRenameEntry: 'code:rename-entry',
  codeMoveEntry: 'code:move-entry',
  codeSearchText: 'code:search-text',
  codeCancelPanelSearch: 'code:cancel-panel-search',
  codeGetUiState: 'code:get-ui-state',
  codeSetUiState: 'code:set-ui-state',
  codeEvent: 'code:event',
  codeTermListState: 'code-term:list-state',
  remoteWorkspace: 'code-term:remote-workspace',
  remoteLanguage: 'code-term:remote-language',
  remoteFiles: 'code-term:remote-files',
  codeTermCreate: 'code-term:create',
  codeTermWrite: 'code-term:write',
  codeTermResize: 'code-term:resize',
  codeTermKill: 'code-term:kill',
  codeTermRestart: 'code-term:restart',
  codeTermExec: 'code-term:exec',
  codeTermEvent: 'code-term:event',
  codeGitGetStatus: 'code-git:get-status',
  codeGitStage: 'code-git:stage',
  codeGitUnstage: 'code-git:unstage',
  codeGitDiscard: 'code-git:discard',
  codeGitCommit: 'code-git:commit',
  codeGitAmend: 'code-git:amend',
  codeGitReset: 'code-git:reset',
  codeGitRemotes: 'code-git:remotes',
  codeGitRemoteAdd: 'code-git:remote-add',
  codeGitRemoteRemove: 'code-git:remote-remove',
  codeGitRemoteRename: 'code-git:remote-rename',
  codeGitRemoteSetUrl: 'code-git:remote-set-url',
  codeGitBranchSetUpstream: 'code-git:branch-set-upstream',
  codeGitDiscardState: 'code-git:discard-state',
  codeGitRecoverDiscard: 'code-git:recover-discard',
  codeGitOperation: 'code-git:operation',
  codeGitAbortOperation: 'code-git:abort-operation',
  codeGitContinueOperation: 'code-git:continue-operation',
  codeGitCherryPick: 'code-git:cherry-pick',
  codeGitDiff: 'code-git:diff',
  codeGitLog: 'code-git:log',
  codeGitBranches: 'code-git:branches',
  codeGitCheckout: 'code-git:checkout',
  codeGitCreateBranch: 'code-git:create-branch',
  codeGitDeleteBranch: 'code-git:delete-branch',
  codeGitRenameBranch: 'code-git:rename-branch',
  codeGitPush: 'code-git:push',
  codeGitPull: 'code-git:pull',
  codeGitFetch: 'code-git:fetch',
  codeGitInit: 'code-git:init',
  codeGitGithubAccounts: 'code-git:github-accounts',
  codeGitGithubLogin: 'code-git:github-login',
  codeGitStashSave: 'code-git:stash-save',
  codeGitStashList: 'code-git:stash-list',
  codeGitStashPop: 'code-git:stash-pop',
  codeGitStashDrop: 'code-git:stash-drop',
  codeGitEvent: 'code-git:event',
  codeTasksDetect: 'code-tasks:detect',
  desktopLibraries: 'code-tasks:desktop-libraries',
  controlPreview: 'code-tasks:control-preview',
  codeTasksState: 'code-tasks:state',
  codeTaskRun: 'code-tasks:run',
  codeRunFile: 'code-tasks:run-file',
  codeNotebook: 'code-tasks:notebook',
  codeProjectsDetect: 'code-projects:detect',
  codeFormatDocument: 'code:format-document',
  codeLintFile: 'code:lint-file',
  codeLintCancel: 'code:lint-cancel',
  codeInlineComplete: 'code:inline-complete',
  codeTaskStop: 'code-tasks:stop',
  codeTaskEvent: 'code-tasks:event',
  androidStatus: 'android:status',
  androidSdkList: 'android:sdk-list',
  androidSdkPlan: 'android:sdk-plan',
  androidSdkInstall: 'android:sdk-install',
  androidSdkCancel: 'android:sdk-cancel',
  androidSdkInstallState: 'android:sdk-install-state',
  androidDevices: 'android:devices',
  androidBuild: 'android:build',
  androidBuildReadiness: 'android:build-readiness',
  androidBuildCancel: 'android:build-cancel',
  androidInstallApk: 'android:install-apk',
  androidLaunch: 'android:launch',
  androidDebug: 'android:debug',
  androidLogcat: 'android:logcat',
  androidVirtualStatus: 'android:virtual-status',
  androidAvdCreate: 'android:avd-create',
  androidAvdDelete: 'android:avd-delete',
  androidEmulatorStart: 'android:emulator-start',
  androidEmulatorStop: 'android:emulator-stop',
  androidEmulatorRestart: 'android:emulator-restart',
  androidEmulatorEvent: 'android:emulator-event',
  androidPairTests: 'android:pair-tests',
  androidProfile: 'android:profile',
  androidInteract: 'android:interact',
  androidScreenshot: 'android:screenshot',
  androidFlutterStatus: 'android:flutter-status',
  androidFlutterState: 'android:flutter-state',
  androidFlutterRun: 'android:flutter-run',
  androidFlutterCommand: 'android:flutter-command',
  androidFlutterEvent: 'android:flutter-event',
  codeChatListModels: 'code-chat:list-models',
  codeChatListSessions: 'code-chat:list-sessions',
  codeChatListSessionsPage: 'code-chat:list-sessions-page',
  codeChatListMessagesPage: 'code-chat:list-messages-page',
  codeChatCreateSession: 'code-chat:create-session',
  codeChatLoadSession: 'code-chat:load-session',
  codeChatDeleteSession: 'code-chat:delete-session',
  codeChatSend: 'code-chat:send',
  codeChatStop: 'code-chat:stop',
  codeChatEvent: 'code-chat:event',
  codeContextGetMap: 'code-context:get-map',
  codeContextRefreshMap: 'code-context:refresh-map',
  codeContextBuild: 'code-context:build',
  codePatchPreview: 'code-patch:preview',
  /** Recompute an existing proposal's diff against current disk WITHOUT creating a new proposal. */
  codePatchReview: 'code-patch:review',
  designerDetect: 'designer:detect',
  designerOpen: 'designer:open',
  designerEdit: 'designer:edit',
  designerUndo: 'designer:undo',
  designerRedo: 'designer:redo',
  designerSave: 'designer:save',
  designerClose: 'designer:close',
  codePatchApply: 'code-patch:apply',
  codePatchReject: 'code-patch:reject',
  codePatchList: 'code-patch:list',
  codePatchGet: 'code-patch:get',
  codeAgentStart: 'code-agent:start',
  codeAgentStop: 'code-agent:stop',
  codeAgentPause: 'code-agent:pause',
  codeAgentResume: 'code-agent:resume',
  codeAgentReconnect: 'code-agent:reconnect',
  codeAgentGetPermission: 'code-agent:get-permission',
  codeAgentSetPermission: 'code-agent:set-permission',
  codeAgentListAudit: 'code-agent:list-audit',
  codeAgentEvent: 'code-agent:event',
  codeAIContext: 'code-ai:context',
  codeAIAction: 'code-ai:action',
  codePatchRejectFile: 'code-patch:reject-file',
  codePatchUndo: 'code-patch:undo',
  codePatchReviewHunks: 'code-patch:review-hunks',
  codePatchSetHunk: 'code-patch:set-hunk',
  codePatchApplyHunks: 'code-patch:apply-hunks',
  codeSettingsGet: 'code-settings:get',
  codeSettingsUpdate: 'code-settings:update',
  envGetState: 'env:get-state',
  envToolchainSelections: 'env:toolchain-selections',
  developmentModels: 'development:models',
  developmentPresets: 'development:presets',
  developmentAction: 'development:action',
  developmentPreferences: 'development:preferences',
  developmentHierarchy: 'development:hierarchy',
  developmentRevealFile: 'development:reveal-file',
  nativeReadiness: 'development:native-readiness',
  cppIntelligence: 'development:cpp-intelligence',
  envSelectToolchain: 'env:select-toolchain',
  envResetToolchain: 'env:reset-toolchain',
  envRevalidateToolchain: 'env:revalidate-toolchain',
  envEnsure: 'env:ensure',
  envRefresh: 'env:refresh',
  envCompose: 'env:compose',
  envPinPreview: 'env:pin-preview',
  envPinApply: 'env:pin-apply',
  envSetDefaultRuntime: 'env:set-default-runtime',
  envVerify: 'env:verify',
  envExposureStatus: 'env:exposure-status',
  envExposurePreview: 'env:exposure-preview',
  envExposureApply: 'env:exposure-apply',
  envRepairScan: 'env:repair-scan',
  envRepairApply: 'env:repair-apply',
  envRepairApplyAll: 'env:repair-apply-all',
  envRepairHistory: 'env:repair-history',
  envRunConfigsList: 'env:run-configs:list',
  envRunConfigsSave: 'env:run-configs:save',
  envRunConfigsDelete: 'env:run-configs:delete',
  envRunConfigRun: 'env:run-configs:run',
  envCatalogStatus: 'env:catalog-status',
  envCatalogRefresh: 'env:catalog-refresh',
  languageToolchains: 'language:toolchains',
  languageInstall: 'language:install',
  languageCancelInstall: 'language:install-cancel',
  languageInstallMissing: 'language:install-missing',
  languageSetAutoInstall: 'language:set-auto-install',
  languageOpenDownload: 'language:open-download',
  languageEvent: 'language:event',
  envInstall: 'env:install',
  envInstallCancel: 'env:install-cancel',
  envInstallRetry: 'env:install-retry',
  envInstallJobs: 'env:install-jobs',
  envBundledSetupRetry: 'env:bundled-setup-retry',
  envEvent: 'env:event',
  systemDiagnostics: 'system:diagnostics',
  systemCleanup: 'system:cleanup-disposable',
  extState: 'ext:state',
  extOpenWorkbench: 'ext:open-workbench',
  extSearch: 'ext:search',
  extCatalogDetail: 'ext:catalog-detail',
  extInstallVsix: 'ext:install-vsix',
  extInstallRegistry: 'ext:install-registry',
  extReviewRegistry: 'ext:review-registry',
  extInstallReviewed: 'ext:install-reviewed',
  extSetEnabled: 'ext:set-enabled',
  extUninstall: 'ext:uninstall',
  extCheckUpdates: 'ext:check-updates',
  extUpdate: 'ext:update',
  extReviewUpdate: 'ext:review-update',
  extRollbackUpdate: 'ext:rollback-update',
  extReadGrammar: 'ext:read-grammar',
  extHostStatus: 'ext:host-status',
  extHostActivate: 'ext:host-activate',
  extHostDeactivate: 'ext:host-deactivate',
  extPermissions: 'ext:permissions',
  extHostCommand: 'ext:host-command',
  extHostEvent: 'ext:host-event',
  extOutputState: 'ext:output-state',
  extOutputEvent: 'ext:output-event',
  extUiRequest: 'ext:ui-request',
  extDocumentRequest: 'ext:document-request',
  extDocumentRespond: 'ext:document-respond',
  extDocumentPublish: 'ext:document-publish',
  extUiCancel: 'ext:ui-cancel',
  extUiRespond: 'ext:ui-respond',
  extUiValidate: 'ext:ui-validate',
  extWebviewOpen: 'ext:webview-open',
  extWebviewClose: 'ext:webview-close',
  extWebviewMessage: 'ext:webview-message',
  extWebviewEvent: 'ext:webview-event',
  extReadAsset: 'ext:read-asset',
  extTreeGet: 'ext:tree-get',
  extTreeEvent: 'ext:tree-event',
  extConfigGet: 'ext:config-get',
  extConfigSet: 'ext:config-set',
  extConfigReset: 'ext:config-reset',
} as const

export const platformSchema = z.enum(['win32', 'darwin', 'linux'])

export const appInfoSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  platform: platformSchema,
  isPackaged: z.boolean()
})

export const apiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1)
})

export const appInfoResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: appInfoSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const shellPreferencesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: shellPreferencesSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const providerResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: providerSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const providersResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(providerSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const providerDeleteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ id: z.uuid() }) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const providerModelsResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({
      models: z.array(modelMetadataSchema),
      latencyMs: z.number().nonnegative()
    })
  }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const providerVerificationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: providerVerificationSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const sessionsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(sessionSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const messagesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(messageSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const chatStartResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: chatStartSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const chatAbortResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ turnId: z.uuid() }) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const sessionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: sessionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const sessionMutationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ id: z.uuid() }) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const chatSearchResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(chatSearchHitSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const chatExportApiResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: chatExportResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const appSettingsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: appSettingsSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const updateCheckResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: updateCheckSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const checkpointCleanupPreviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: checkpointCleanupPreviewSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const logsExportApiResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: logsExportResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const emptyOkResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const computerUseSnapshotResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: computerUseSnapshotSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const computerUseViewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: computerUseViewSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const computerUseEngineReportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: computerUseEngineReportSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideServersResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ideServersSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideSessionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ideSessionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideSessionsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ sessions: z.array(ideSessionSchema).max(64) }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideQueryResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ideQueryDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideCompletionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ideCompletionDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideRenameDiffInputSchema = ideRenamePlanInputSchema.extend({
  path: z.string().min(1).max(1_024)
}).strict()

export const ideRenameDiffResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({
    before: z.string().max(2 * 1024 * 1024),
    after: z.string().max(8 * 1024 * 1024)
  }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideRenamePlanResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ideRenamePreviewSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const ideRenameAppliedResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: ideRenameAppliedSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const dapSessionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: dapSessionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const debugLaunchConfigsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: debugLaunchConfigsSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const dapSessionsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ sessions: z.array(dapSessionSchema).max(16) }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const dapEvaluateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: dapEvaluateDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const dapDotnetStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: dapDotnetStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const dapNativeStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: dapNativeStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeFsListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFsListSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

const androidSizeRowSchema = z.object({
  label: z.string().max(320),
  count: z.number().int().nonnegative(),
  compressed: z.number().int().nonnegative(),
  expanded: z.number().int().nonnegative()
})
export const androidArchiveSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(false), reason: z.string().max(200) }),
  z.object({
    ok: z.literal(true),
    groups: z.array(androidSizeRowSchema).max(8),
    largest: z.array(androidSizeRowSchema).max(20),
    entries: z.number().int().nonnegative()
  })
])
export type AndroidArchive = z.infer<typeof androidArchiveSchema>
export const codeFileInspectionSchema = z.object({
  archive: androidArchiveSchema.optional(),
  gpuCapture: z.object({
    api:z.string().max(255),build:z.string().max(16),version:z.number().int(),
    width:z.number().int().nonnegative(),height:z.number().int().nonnegative(),
    packed:z.string().regex(/^\d{1,20}$/),original:z.string().regex(/^\d{1,20}$/)
  }).strict().optional(),
  format: z.enum(['binary', 'text']),
  size: z.number().int().nonnegative(),
  modifiedAt: z.number().int().nonnegative(),
  sample: z.string().max(8192)
}).strict()
export type CodeFileInspection = z.infer<typeof codeFileInspectionSchema>
export const codeInspectResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFileInspectionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeFsReadResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFsReadSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeFsWriteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFsWriteSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeFsEntryMutationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFsEntryResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeCreateProjectResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFsCreateProjectDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

/** Project creation journal (PRD PRJ-006): a resumable attempt, never a fake success. */
export const projectCreationStageSchema = z.enum(['planned', 'generating', 'written', 'verified', 'ready', 'failed'])
export const projectCreationSchema = z.object({
  id: z.uuid(),
  projectName: z.string().min(1).max(214),
  template: z.string().min(1).max(80),
  stage: projectCreationStageSchema,
  /** The last honest failure reason; null while the attempt is healthy. */
  error: z.string().max(500).nullable(),
  /** Absolute target path, so Resume can retry the same folder. */
  projectPath: z.string().min(1).max(4_096),
  updatedAt: z.number().int().nonnegative()
}).strict()
export type ProjectCreation = z.infer<typeof projectCreationSchema>

export const projectCreationsResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ creations: z.array(projectCreationSchema).max(20) }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema }).strict()
])

export const projectCreationIdInputSchema = z.object({ id: z.uuid() }).strict()
export type ProjectCreationIdInput = z.infer<typeof projectCreationIdInputSchema>

export const projectCreationMutationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema }).strict()
])

export const codeTestSuitesResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ suites: z.array(codeTestSuiteSchema).max(48) }).strict()
  }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema }).strict()
])

export const codeCloneResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeFsCloneDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeSearchResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeSearchDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeUiStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeUiStateDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeTermStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeTermStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeTermSessionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeTermSessionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeTermExecOutcomeResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeTermExecResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const githubAccountsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(z.string().min(1).max(100)).max(100) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitDiffResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitDiffSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitLogResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitLogSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitBranchesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitBranchesSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitStashListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitStashListSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitRemotesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitRemotesSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitOperationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitOperationStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitDiscardStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitDiscardStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeGitRecoverDiscardApiResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeGitRecoverDiscardResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const desktopLibraryInput=z.discriminatedUnion('action',[
  z.object({action:z.literal('search'),query:z.string().trim().min(2).max(100),page:z.number().int().min(0).max(1000)}).strict(),
  z.object({action:z.literal('review'),token:z.uuid(),project:z.string().min(1).max(1024)}).strict(),
  z.object({action:z.literal('gallery'),query:z.string().trim().min(2).max(100),page:z.number().int().min(0).max(1000)}).strict(),
  z.object({action:z.literal('listing'),id:z.string().min(3).max(301)}).strict(),
  z.object({action:z.literal('marketplace'),query:z.string().max(100)}).strict(),
  z.object({action:z.literal('inventory')}).strict(),
  z.object({action:z.literal('addSxToolkit')}).strict(),
  z.object({action:z.literal('inspectControls')}).strict(),
  z.object({action:z.literal('openVendorForm')}).strict(),
  z.object({action:z.literal('openVendorHost')}).strict(),
  z.object({action:z.literal('installVsix')}).strict()
])
export const desktopLibraryResult=z.object({
  controlTypes:z.array(z.string().max(180)).max(512).optional(),
  extensions:z.array(z.object({id:z.string(),title:z.string(),publisher:z.string(),description:z.string(),version:z.string(),targets:z.string(),trial:z.boolean()})).max(20).optional(),
  installed:z.array(z.object({id:z.string(),title:z.string(),version:z.string(),publisher:z.string()})).max(250).optional(),
  items:z.array(z.object({token:z.uuid(),id:z.string(),version:z.string(),description:z.string(),authors:z.string()})).max(20).optional(),
  projects:z.array(z.string()).optional(),more:z.boolean().optional(),taskId:z.string().optional(),
  message:z.string().max(500).optional(),error:z.string().max(500).optional()
}).strict()
export const codeTasksStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeTasksStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeNotebookInputSchema = z.discriminatedUnion('action', [
  z.object({action:z.literal('run'), path:z.string().min(1).max(2048), hash:z.string().regex(/^[a-f0-9]{64}$/), index:z.number().int().min(0).max(100000)}).strict(),
  z.object({action:z.literal('stop'), path:z.string().min(1).max(2048)}).strict(),
  z.object({action:z.literal('interrupt'), path:z.string().min(1).max(2048)}).strict()
])
export const codeNotebookResultSchema = z.discriminatedUnion('ok', [
  z.object({ok:z.literal(true),data:z.object({
    status:z.enum(['done','error','stopped','interrupting']),
    text:z.string().max(65536), count:z.number().int().nonnegative().optional(),
    variables:z.array(z.string().max(128)).max(100).optional(), png:z.string().max(1500000).optional()
  }).strict()}),
  z.object({ok:z.literal(false),error:apiErrorSchema})
])
export type CodeNotebookInput = z.infer<typeof codeNotebookInputSchema>
export type CodeNotebookResult = z.infer<typeof codeNotebookResultSchema>

export const codeTaskRunResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeTaskRunSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidStatusDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidSdkListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidSdkListDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidSdkPlanResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidSdkPlanDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidSdkInstallResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidSdkInstallDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidSdkCancelResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidSdkCancelDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidDevicesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidDevicesDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidBuildResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidBuildDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidInstallApkResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidInstallApkDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidLaunchResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidLaunchDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidLogcatResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidLogcatDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidVirtualStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidVirtualStatusDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidAvdCreateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ avd: androidAvdSchema }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidAvdDeleteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidAvdDeleteDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidEmulatorResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: managedEmulatorSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidEmulatorStopResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidEmulatorStopDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidPairResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok:z.literal(true), data:z.array(androidPairReportSchema).length(2) }),
  z.object({ ok:z.literal(false), error:apiErrorSchema })
])

export const androidProfileResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidProfileDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidScreenshotResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidScreenshotDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidFlutterStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: flutterStatusDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidFlutterStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: flutterRunStateSchema.nullable() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidFlutterRunResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: flutterRunStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const androidFlutterCommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: flutterCommandDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envRunConfigsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envRunConfigsSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envRunConfigResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envRunConfigSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeChatModelsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeChatModelsSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeChatSessionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeChatSessionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeChatSessionListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ sessions: z.array(codeChatSessionSchema).max(100) }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeChatMessageListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ messages: z.array(codeChatMessageSchema).max(500) }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeChatSendResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ turnId: z.uuid(), sessionId: z.uuid(), userMessage: codeChatMessageSchema }).strict()
  }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeRepoMapResultOkSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeRepoMapResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeBuildContextResultOkSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeBuildContextResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codePatchPreviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codePatchPreviewSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codePatchApplyResultOkSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codePatchApplyResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codePatchHunkReviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codePatchHunkReviewSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codePatchListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codePatchListSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codePatchGetResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codePatchSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeAgentStartResultOkSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeAgentStartResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeAgentPermissionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeAgentPermissionSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeAgentAuditResultOkSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeAgentAuditResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const codeSettingsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: codeSettingsSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envStateSchema = z.object({
  profile: z.custom<import('./environment').EnvPlatformProfile | null>(() => true),
  toolchains: z.array(z.custom<import('./environment').EnvToolchain>(() => true)),
  summary: z.custom<import('./environment').EnvHealthSummary>(() => true),
  plan: z.custom<import('./environment').EnvPlan | null>(() => true),
  /**
   * The stable identity of the composed plan (a hash of its PATH/variables/resolved
   * tools, not of its timestamp). Every E2 consumer reports this same id; null means
   * nothing has been composed yet.
   */
  planId: z.string().max(64).nullable().default(null),
  /**
   * The active workspace's requirements (E7), with the originating file and line.
   * Additive: the E15 chips need to know which runtimes the PROJECT asked for, so
   * "relevant to the active project" is a fact from manifests rather than a guess
   * from whatever happened to be installed.
   */
  requirements: z.array(z.custom<import('./environment-persistence').EnvProjectRequirement>(() => true)).default([]),
  /**
   * E16: the user's per-tool default runtime preference. It is a preference among
   * candidates that already passed a probe; the renderer must still show a default
   * whose toolchain no longer exists as unavailable rather than as in use.
   */
  defaults: z.array(envDefaultRuntimeSchema).max(16).default([]),
  notes: z.array(z.string()),
}).strict()

export const envStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

/**
 * E4/E8 release status. `configured` says a valid config file was found; `active`
 * says a catalog actually passed the pinned-key signature check and was activated.
 * Both facts are separate on purpose: a config alone never makes a catalog trusted.
 */
export const envCatalogStatusSchema = z.object({
  configured: z.boolean(),
  configPath: z.string().max(2_048).nullable(),
  reason: z.string().max(1_500).nullable(),
  url: z.string().max(2_048).nullable(),
  keyId: z.string().max(120).nullable(),
  /** The app's OWN platform in catalog terms (win-x64 / darwin-arm64 / ...). The
   *  Available tab matches a toolchain against this, not against a renderer guess. */
  platform: z.string().min(3).max(20),
  active: z.object({
    catalogVersion: z.number().int().nonnegative(),
    signedBy: z.string().max(120),
    fetchedAt: z.number().int().nonnegative(),
    toolchains: z.array(z.custom<import('./environment').EnvCatalogToolchain>(() => true)).max(24)
  }).strict().nullable(),
  jobs: z.array(z.custom<import('./environment').EnvInstallJob>(() => true)).max(50)
}).strict()
export type EnvCatalogStatusPayload = z.infer<typeof envCatalogStatusSchema>

export const envCatalogStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envCatalogStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envInstallInputSchema = z.object({
  toolchainId: z.string().min(1).max(64)
}).strict()
export type EnvInstallInput = z.infer<typeof envInstallInputSchema>

export const envInstallJobResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.custom<import('./environment').EnvInstallJob>(() => true) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envInstallJobsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(z.custom<import('./environment').EnvInstallJob>(() => true)).max(50) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envComposeStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const envEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('state'), state: envStateSchema }).strict(),
])

/**
 * The result of an E15 pin write.
 *
 * It carries the plan that was actually written AND the freshly re-composed state, so
 * the renderer can update from the same backend truth that produced the write instead
 * of waiting for a broadcast or guessing that the requirement changed.
 */
export const envPinApplyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({
    plan: envPinFilePlanSchema,
    state: envStateSchema
  }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export type EnvPinApplyResult = z.infer<typeof envPinApplyResultSchema>

/**
 * The result of an E16 "Set default" / "Clear default".
 *
 * It returns the persisted preference list and the freshly composed state, so the
 * Runtime Manager updates from backend truth (including the new plan reason) rather
 * than from an optimistic label. A refusal is typed and changes nothing.
 */
export const envSetDefaultRuntimeResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({
    defaults: z.array(envDefaultRuntimeSchema).max(16),
    state: envStateSchema
  }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export type EnvSetDefaultRuntimeResult = z.infer<typeof envSetDefaultRuntimeResultSchema>

/**
 * E2's verification result: the persisted plan record plus the consumer/tool checks.
 * A failed verification is an error; a successful call can still contain `different`
 * or `not-found` rows, and the UI must render those words.
 */
export const envVerifyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envPlanVerificationSchema }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export type EnvVerifyResult = z.infer<typeof envVerifyResultSchema>

/** E18 repairs: a scan, an apply, "repair all automatic", and the recorded history. */
export const envRepairReportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envRepairReportSchema }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export const envRepairApplyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envRepairOutcomeSchema }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export const envRepairApplyAllResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envRepairApplyAllSchema }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export const envRepairHistoryResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: envRepairHistorySchema }).strict(),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])
export type EnvRepairReportResult = z.infer<typeof envRepairReportResultSchema>
export type EnvRepairApplyResult = z.infer<typeof envRepairApplyResultSchema>
/** Named "Response" because the E18 data type `EnvRepairApplyAllResult` is re-exported. */
export type EnvRepairApplyAllResponse = z.infer<typeof envRepairApplyAllResultSchema>


export const adobeReportsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: adobeReportsSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const resolveStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: resolveStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const resolveRunResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: resolveRunResultDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const spikeReportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: spikeReportSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const workspaceChangedPayloadSchema = z.object({
  workspace: workspaceSchema.nullable()
}).strict()
export type WorkspaceChangedPayload = z.infer<typeof workspaceChangedPayloadSchema>

export const workspaceResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: workspaceStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const toolsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(toolDescriptorSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const approvalResponseResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ requestId: z.string().min(1) }) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const approvalRequestEventSchema = confirmationRequestSchema
export const approvalBatchRequestEventSchema = batchConfirmationRequestSchema

export const memoryFilesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(memoryFileSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const memoryFileResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: memoryFileSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const memoryDailyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: memoryDailyNoteSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const memorySearchResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(memorySearchHitSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const memoryStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: memoryStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const redactionRulesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: redactionRulesSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const searchProviderResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: searchProviderSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const browserStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: browserStatusSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const tutorialStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: tutorialStateSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const skillResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: skillSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const skillsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(skillSchema) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const skillRunApiResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: skillRunResultSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const skillMutationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ id: z.string().min(1).max(80) }) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export { defaultAppSettings }

export const defaultShellPreferences: ShellPreferences = {
  theme: 'dark',
  language: 'en',
  primarySection: 'agent',
  rightTab: 'home',
  rightPanelWidth: 460,
  rightPanelCollapsed: false,
  navigatorCollapsed: false
}

export type AppInfo = z.infer<typeof appInfoSchema>
export type AppInfoResult = z.infer<typeof appInfoResultSchema>
export type ShellPreferencesResult = z.infer<typeof shellPreferencesResultSchema>
export type ProviderResult = z.infer<typeof providerResultSchema>
export type ProvidersResult = z.infer<typeof providersResultSchema>
export type ProviderDeleteResult = z.infer<typeof providerDeleteResultSchema>
export type ProviderModelsResult = z.infer<typeof providerModelsResultSchema>
export type ProviderVerificationResult = z.infer<typeof providerVerificationResultSchema>
export type SessionsResult = z.infer<typeof sessionsResultSchema>
export type MessagesResult = z.infer<typeof messagesResultSchema>
export type ChatStartResult = z.infer<typeof chatStartResultSchema>
export type ChatAbortResult = z.infer<typeof chatAbortResultSchema>
export type SessionResult = z.infer<typeof sessionResultSchema>
export type SessionMutationResult = z.infer<typeof sessionMutationResultSchema>
export type ChatSearchResult = z.infer<typeof chatSearchResultSchema>
export type ChatExportApiResult = z.infer<typeof chatExportApiResultSchema>
export type AppSettingsResult = z.infer<typeof appSettingsResultSchema>
export type UpdateCheckResult = z.infer<typeof updateCheckResultSchema>
export type CheckpointCleanupPreviewResult = z.infer<typeof checkpointCleanupPreviewResultSchema>
export type LogsExportApiResult = z.infer<typeof logsExportApiResultSchema>
export type EmptyOkResult = z.infer<typeof emptyOkResultSchema>
export type WorkspaceResult = z.infer<typeof workspaceResultSchema>
export type ToolsResult = z.infer<typeof toolsResultSchema>
export type ApprovalResponseResult = z.infer<typeof approvalResponseResultSchema>
export type MemoryFilesResult = z.infer<typeof memoryFilesResultSchema>
export type MemoryFileResult = z.infer<typeof memoryFileResultSchema>
export type MemoryDailyResult = z.infer<typeof memoryDailyResultSchema>
export type MemorySearchResult = z.infer<typeof memorySearchResultSchema>
export type MemoryStatusResult = z.infer<typeof memoryStatusResultSchema>
export type RedactionRulesResult = z.infer<typeof redactionRulesResultSchema>
export type TutorialStateResult = z.infer<typeof tutorialStateResultSchema>
export type SearchProviderResult = z.infer<typeof searchProviderResultSchema>
export type BrowserStatusResult = z.infer<typeof browserStatusResultSchema>
export type SkillResult = z.infer<typeof skillResultSchema>
export type SkillsResult = z.infer<typeof skillsResultSchema>
export type SkillRunApiResult = z.infer<typeof skillRunApiResultSchema>
export type SkillMutationResult = z.infer<typeof skillMutationResultSchema>
export type ComputerUseSnapshotResult = z.infer<typeof computerUseSnapshotResultSchema>
export type ComputerUseViewResult = z.infer<typeof computerUseViewResultSchema>
export type ComputerUseEngineReportResult = z.infer<typeof computerUseEngineReportResultSchema>
export {
  cloudStatusSchema,
  cloudPairingCodeSchema,
  cloudPairConfirmSchema,
  type CloudStatus,
  type CloudPairingCode,
  type CloudPairConfirm,
  type CloudDeviceIdentity,
  type CloudPairing,
  type CloudConnection
} from './cloud'
export type { CloudStore, CloudSecrets } from './cloud-store'
export * from './hosted-agent'
import type { CloudStatus, CloudPairingCode, CloudPairConfirm } from './cloud'
export {
  previewStartInputSchema,
  previewPointSchema, previewElementSchema, type PreviewPoint, type PreviewElement,
  previewStateSchema,
  previewStatusSchema,
  type PreviewStartInput,
  type PreviewState,
  type PreviewStatus
} from './preview'
import type { PreviewStartInput, PreviewState, PreviewPoint, PreviewElement } from './preview'
export type { ComputerUseEngineReport }

export interface DesktopApi {
  readonly projectSetup: ProjectSetupApi
  readonly app: {
    copyText: (text: string) => Promise<boolean>
    getInfo: () => Promise<AppInfoResult>
    getSettings: () => Promise<AppSettingsResult>
    updateSettings: (patch: AppSettingsPatch) => Promise<AppSettingsResult>
    checkUpdates: (action?: 'check' | 'status' | 'download' | 'install') => Promise<UpdateCheckResult>
    openLogs: () => Promise<EmptyOkResult>
    exportLogs: () => Promise<LogsExportApiResult>
    reset: (input: ResetAppInput) => Promise<EmptyOkResult>
    checkpointCleanupPreview: () => Promise<CheckpointCleanupPreviewResult>
    checkpointCleanup: () => Promise<EmptyOkResult>
    openExternal: (url: string) => Promise<EmptyOkResult>
  }
  readonly preferences: {
    getShell: () => Promise<ShellPreferencesResult>
    updateShell: (patch: ShellPreferencesPatch) => Promise<ShellPreferencesResult>
  }
  readonly chat: {
    listSessionsPage: (input?: SessionsPageInput) => Promise<SessionsPageResult>
    listMessagesPage: (input: MessagesPageInput) => Promise<MessagesPageResult>
    listSessions: () => Promise<SessionsResult>
    listArchivedSessions: () => Promise<SessionsResult>
    listMessages: (sessionId: string) => Promise<MessagesResult>
    send: (input: ChatSendInput) => Promise<ChatStartResult>
    abort: (input: ChatAbortInput) => Promise<ChatAbortResult>
    renameSession: (input: SessionRename) => Promise<SessionResult>
    deleteSession: (input: SessionId) => Promise<SessionMutationResult>
    archiveSession: (input: SessionArchive) => Promise<SessionResult>
    search: (input: ChatSearchQuery) => Promise<ChatSearchResult>
    exportSession: (input: ChatExportInput) => Promise<ChatExportApiResult>
    regenerate: (input: ChatRegenerateInput) => Promise<ChatStartResult>
    edit: (input: ChatEditInput) => Promise<ChatStartResult>
    selectBranch: (input: ChatSelectBranchInput) => Promise<MessagesResult>
    appendNotice: (input: ChatNoticeInput) => Promise<MessagesResult>
    onEvent: (listener: (event: ChatEvent) => void) => () => void
  }
  readonly workspace: {
    get: () => Promise<WorkspaceResult>
    onChanged: (listener: (payload: WorkspaceChangedPayload) => void) => () => void
    choose: () => Promise<WorkspaceResult>
    clear: () => Promise<WorkspaceResult>
    trustGet: () => Promise<WorkspaceTrustResult>
    trustSet: (input: WorkspaceTrustSetInput) => Promise<WorkspaceTrustResult>
  }
  readonly window: {
    /** All IDE windows for this profile, plus the caller's stable id (sender-derived). */
    getState: () => Promise<WindowListResult>
    /** Open a project in a new native window; focuses an existing window for the same project. */
    openNew: (input: WindowOpenInput) => Promise<WindowOpenResultEnvelope>
    focus: (input: WindowFocusInput) => Promise<WindowMutationResult>
    /** Reveal a project folder in the OS file manager (path is validated in main). */
    reveal: (input: WindowRevealInput) => Promise<WindowMutationResult>
    onEvent: (listener: (event: WindowEvent) => void) => () => void
    /** Main asks this window for its real unsaved count before allowing a close. */
    onCloseRequest: (listener: (request: WindowCloseRequest) => void) => () => void
    respondCloseState: (input: WindowCloseStateInput) => Promise<WindowMutationResult>
    /** Main asks this window to save every dirty editor before closing/quitting. */
    onSaveAllRequest: (listener: (request: WindowSaveAllRequest) => void) => () => void
    respondSaveAll: (input: WindowSaveAllResultInput) => Promise<WindowMutationResult>
    /** Frameless custom title bar: minimize this window. */
    minimize: () => Promise<WindowMutationResult>
    /** Frameless custom title bar: maximize/restore this window. */
    maximizeToggle: () => Promise<WindowMutationResult>
    /**
     * Frameless custom title bar: close this window. Runs the SAME close
     * handshake as the native close button (unsaved-editor prompts included).
     */
    close: () => Promise<WindowMutationResult>
    /** Main → renderer: maximize state changed so the title-bar icon can swap. */
    onMaximizeState: (listener: (maximized: boolean) => void) => () => void
  }
  readonly runs: {
    listTasks: (input?: RunTasksListInput) => Promise<RunTasksResult>
    renameTask: (input: RunTaskRenameInput) => Promise<RunTaskResult>
    archiveTask: (input: RunTaskArchiveInput) => Promise<RunTaskResult>
    deleteTask: (input: RunTaskDeleteInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    list: (input?: RunListInput) => Promise<RunListResult>
    get: (input: RunIdInput) => Promise<RunDetailResult>
    action: (input: RunActionInput) => Promise<RunActionResult>
    reviewCheckpoint: (input: CheckpointReviewInput) => Promise<CheckpointReviewResult>
    revertCheckpoint: (input: CheckpointRevertInput) => Promise<CheckpointRevertResult>
    export: (input: RunExportInput) => Promise<RunExportResult>
    onEvent: (listener: (event: RunLedgerPublishedEvent) => void) => () => void
  }
  readonly tools: {
    list: () => Promise<ToolsResult>
  }
  readonly permissions: {
    listGrants: (input?: PermissionGrantsListInput) => Promise<PermissionGrantsResult>
    revokeGrant: (input: PermissionGrantRevokeInput) => Promise<PermissionGrantsResult>
    listDecisions: (input: PermissionDecisionsListInput) => Promise<PermissionDecisionsResult>
  }
  readonly search: {
    get: () => Promise<SearchProviderResult>
    set: (config: SearchProviderConfig) => Promise<SearchProviderResult>
    clear: () => Promise<SearchProviderResult>
  }
  readonly browser: {
    status: () => Promise<BrowserStatusResult>
    close: () => Promise<BrowserStatusResult>
  }
  readonly memory: {
    manage: (input: MemoryManageInput) => Promise<MemoryManageResult>
    list: () => Promise<MemoryFilesResult>
    write: (input: MemoryWriteInput) => Promise<MemoryFileResult>
    undo: (input: MemoryUndoInput) => Promise<MemoryFileResult>
    search: (query: MemorySearchQuery) => Promise<MemorySearchResult>
    status: () => Promise<MemoryStatusResult>
    today: () => Promise<MemoryDailyResult>
    appendDaily: (input: MemoryAppendDailyInput) => Promise<MemoryDailyResult>
    getRedactions: () => Promise<RedactionRulesResult>
    setRedactions: (rules: RedactionRules) => Promise<RedactionRulesResult>
  }
  readonly tutorial: {
    get: () => Promise<TutorialStateResult>
    setCompletion: (completion: TutorialCompletion) => Promise<TutorialStateResult>
  }
  readonly integrations: { manage: (input: import('./integrations').IntegrationInput) => Promise<import('./integrations').IntegrationResult> }
  readonly skills: {
    list: () => Promise<SkillsResult>
    search: (input: SkillSearchInput) => Promise<SkillsResult>
    install: (input: SkillInstallInput) => Promise<SkillResult>
    uninstall: (input: SkillUninstallInput) => Promise<SkillMutationResult>
    toggle: (input: SkillToggleInput) => Promise<SkillResult>
    configureEnv: (input: SkillSecretInput) => Promise<SkillResult>
    selectAgent: (input: SkillAgentSelectionInput) => Promise<SkillResult>
    run: (input: SkillRunRequest) => Promise<SkillRunApiResult>
    cancel: (input: SkillCancelInput) => Promise<SkillMutationResult>
  }
  readonly gateway: {
    health: () => Promise<ReturnType<typeof gatewayHealthResultSchema.parse>>
    restart: () => Promise<ReturnType<typeof gatewayHealthResultSchema.parse>>
    onEvent: (listener: (event: GatewayEvent) => void) => () => void
  }
  readonly channels: {
    list: () => Promise<ReturnType<typeof channelsResultSchema.parse>>
    start: (input: ChannelControl) => Promise<ReturnType<typeof channelControlResultSchema.parse>>
    stop: (input: ChannelControl) => Promise<ReturnType<typeof channelControlResultSchema.parse>>
    restart: (input: ChannelControl) => Promise<ReturnType<typeof channelControlResultSchema.parse>>
  }
  readonly telegram: {
    getStatus: () => Promise<ReturnType<typeof telegramStatusResultSchema.parse>>
    configure: (input: TelegramConfigureInput) => Promise<ReturnType<typeof telegramStatusResultSchema.parse>>
    startPairing: () => Promise<ReturnType<typeof telegramStatusResultSchema.parse>>
    disconnect: () => Promise<ReturnType<typeof telegramStatusResultSchema.parse>>
    addAllowlist: (input: TelegramPeerInput) => Promise<ReturnType<typeof telegramStatusResultSchema.parse>>
    removeAllowlist: (input: TelegramPeerInput) => Promise<ReturnType<typeof telegramStatusResultSchema.parse>>
  }
  readonly schedules: {
    list: () => Promise<ReturnType<typeof schedulesResultSchema.parse>>
    previewCron: (input: CronPreviewRequest) => Promise<ReturnType<typeof cronPreviewResultSchema.parse>>
    create: (input: ScheduleDraft) => Promise<ReturnType<typeof scheduleResultSchema.parse>>
    update: (input: ScheduleUpdate) => Promise<ReturnType<typeof scheduleResultSchema.parse>>
    delete: (input: ScheduleId) => Promise<ReturnType<typeof scheduleMutationResultSchema.parse>>
    runNow: (input: ScheduleId) => Promise<ReturnType<typeof scheduleResultSchema.parse>>
    listRuns: (input: ScheduleId) => Promise<ReturnType<typeof scheduleRunsResultSchema.parse>>
    cancelRun: (input: ScheduleCancel) => Promise<ReturnType<typeof scheduleMutationResultSchema.parse>>
  }
  readonly heartbeat: {
    get: () => Promise<ReturnType<typeof heartbeatResultSchema.parse>>
    setEnabled: (enabled: boolean) => Promise<ReturnType<typeof heartbeatResultSchema.parse>>
  }
  readonly approvals: {
    respond: (response: ConfirmationResponse) => Promise<ApprovalResponseResult>
    onRequest: (listener: (request: ConfirmationRequest) => void) => () => void
    /** §30.2 batching: respond with the per-item checkbox outcome. */
    respondBatch: (response: BatchConfirmationResponse) => Promise<ApprovalResponseResult>
    onBatchRequest: (listener: (request: BatchConfirmationRequest) => void) => () => void
  }
  readonly providers: {
    onChanged: (listener: () => void) => () => void
    list: () => Promise<ProvidersResult>
    create: (input: CreateProviderInput) => Promise<ProviderResult>
    update: (input: UpdateProviderInput) => Promise<ProviderResult>
    delete: (id: string) => Promise<ProviderDeleteResult>
    discoverModels: (id: string) => Promise<ProviderModelsResult>
    /** Test unsaved credentials and list real models; nothing is persisted. */
    preview: (input: PreviewProviderInput) => Promise<ProviderModelsResult>
    verifyModel: (selection: ProviderModelSelection) => Promise<ProviderVerificationResult>
    setDefaultModel: (selection: ProviderModelSelection) => Promise<ProviderResult>
  }
  readonly auth: {
    getStatus: () => Promise<ReturnType<typeof authStatusResultSchema.parse>>
    signInWithGoogle: () => Promise<ReturnType<typeof authStatusResultSchema.parse>>
    signInWithPassword: (credentials: AuthCredentials) => Promise<AuthPasswordResult>
    signUpWithPassword: (credentials: AuthCredentials) => Promise<AuthPasswordResult>
    signOut: () => Promise<ReturnType<typeof authStatusResultSchema.parse>>
    /** Re-sends the sign-up confirmation email (Supabase sends it via its SMTP). */
    resendConfirmation: (input: AuthEmailInput) => Promise<AuthActionResult>
    /** Asks Supabase to email a password-reset link; same answer for any address. */
    requestPasswordReset: (input: AuthEmailInput) => Promise<AuthActionResult>
    /** Confirms a sign-up with the numeric code Supabase emailed (no browser, no site domain). */
    verifyEmailOtp: (input: AuthOtpVerifyInput) => Promise<AuthPasswordResult>
    /** Emails a password-reset code that is completed in-app; same answer for any address. */
    startPasswordReset: (input: AuthEmailInput) => Promise<AuthActionResult>
    /** Finishes a password reset with the emailed code and a new password; signs the user in. */
    confirmPasswordReset: (input: AuthPasswordResetConfirmInput) => Promise<AuthPasswordResult>
    /** Starts a change of the signed-in account's email; Supabase emails the confirmation. */
    changeEmail: (input: AuthEmailInput) => Promise<AuthActionResult>
    onEvent: (listener: (status: ReturnType<typeof authStatusResultSchema.parse>) => void) => () => void
  }
  /**
   * The local user profile (name, date of birth, interests). Stored on-device
   * only, keyed to the signed-in account; never sent to Supabase. `get` always
   * returns a profile — a default is materialised on first read so the UI never
   * has to handle "no profile yet" separately from "onboarding not done".
   */
  readonly profile: {
    get: () => Promise<UserProfileResult>
    update: (patch: UserProfilePatch) => Promise<UserProfileResult>
  }
  readonly operatorMic: import('./operator-mic').OperatorMicApi
  readonly computerUse: {
    getStatus: () => Promise<ComputerUseSnapshotResult>
    updateSettings: (patch: ComputerUseSettingsPatch) => Promise<ComputerUseSnapshotResult>
    start: (input: ComputerUseTask) => Promise<ComputerUseSnapshotResult>
    control: (input: ComputerUseControl) => Promise<ComputerUseSnapshotResult>
    getView: () => Promise<ComputerUseViewResult>
    /** One explicit user-initiated screen capture, shown locally only. */
    previewScreen: () => Promise<ComputerUseViewResult>
    /** Live mid-task guidance for a running session; delivered at the next step boundary. */
    guide: (input: ComputerUseGuide) => Promise<ComputerUseGuideResult>
    /**
     * What the engine can reach on this machine, what is locked behind a
     * bring-your-own model, and the procedures it has learned so far.
     */
    getEngineReport: () => Promise<ComputerUseEngineReportResult>
    /** User curation: forget a learned procedure; returns the refreshed report. */
    forgetSkill: (input: ComputerUseForgetSkill) => Promise<ComputerUseEngineReportResult>
    onEvent: (listener: (event: ReturnType<typeof computerUseEventSchema.parse>) => void) => () => void
  }
  /**
   * Language servers and debug adapters.
   *
   * `probeServers` reports what is installed on disk. It is not a connection
   * test, and the UI is expected to present it as an installation check.
   */
  readonly ide: {
    probeServers: () => Promise<ReturnType<typeof ideServersResultSchema.parse>>
    listSessions: () => Promise<ReturnType<typeof ideSessionsResultSchema.parse>>
    openSession: (input: IdeOpenSessionInput) => Promise<ReturnType<typeof ideSessionResultSchema.parse>>
    closeSession: (input: IdeSessionId) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    /** Full-text document sync (didChange); main owns the version counter. */
    documentChange: (input: IdeDocumentChangeInput) => Promise<ReturnType<typeof ideSessionResultSchema.parse>>
    /** didClose for a document whose tab was closed; the session stays warm. */
    documentClose: (input: IdeSessionId) => Promise<ReturnType<typeof ideSessionResultSchema.parse>>
    /** Cancel an in-flight hover/definition/references query by its caller id. */
    cancelQuery: (input: IdeCancelQueryInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    signature: (input: IdePosition) => Promise<ReturnType<typeof ideQueryResultSchema.parse>>
    fixes: (input: IdePosition) => Promise<ReturnType<typeof ideQueryResultSchema.parse>>
    hover: (input: IdePosition) => Promise<ReturnType<typeof ideQueryResultSchema.parse>>
    definition: (input: IdePosition) => Promise<ReturnType<typeof ideQueryResultSchema.parse>>
    references: (input: IdePosition) => Promise<ReturnType<typeof ideQueryResultSchema.parse>>
    symbols: (input: IdeSessionId) => Promise<ReturnType<typeof ideQueryResultSchema.parse>>
    /** LANG-002 — textDocument/completion through the same session/cancel path. */
    completion: (input: IdeCompletionInput) => Promise<ReturnType<typeof ideCompletionResultSchema.parse>>
    /** LANG-006 — ask the server for a rename plan; NOTHING is written yet. */
    renameDiff: (input: { planId: string; path: string }) => Promise<ReturnType<typeof ideRenameDiffResultSchema.parse>>
    projectRefactor: (input: ProjectRefactorInput) => Promise<ReturnType<typeof ideRenamePlanResultSchema.parse>>
    prepareRename: (input: IdeRenameInput) => Promise<ReturnType<typeof ideRenamePlanResultSchema.parse>>
    /** Apply a reviewed plan; refuses if any file changed since the preview. */
    applyRename: (input: { planId: string }) => Promise<ReturnType<typeof ideRenameAppliedResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof ideEventSchema.parse>) => void) => () => void
  }
  /**
   * Startup instrumentation (Milestone 32). Present only so the measurement
   * harness can read the renderer's own timeline; `startupTrace` is false unless
   * `OPENASSIST_STARTUP_TRACE=1` was set for the process, in which case nothing in
   * the renderer records or sends anything.
   */
  readonly perf: {
    readonly startupTrace: boolean
    reportStartup: (timeline: unknown) => Promise<void>
  }
  /**
   * Static site preview. `start` also opens the preview window in main; the
   * returned state is what that window is showing.
   */
  /**
   * Cloud computers and pairing. Every call reports the REAL state machine; with no
   * relay configured `connect` fails with E-CLOUD-NO-RELAY rather than faking a link.
   */
  readonly cloud: {
    hostedAgent: (input: import('./hosted-agent').HostedRequest) => Promise<import('./hosted-agent').HostedResult>
    openDesktop: () => Promise<EmptyOkResult>
    status: () => Promise<
      { readonly ok: true; readonly data: CloudStatus }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    startPairing: () => Promise<
      { readonly ok: true; readonly data: CloudPairingCode }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    confirmPairing: (input: CloudPairConfirm) => Promise<
      { readonly ok: true; readonly data: CloudStatus }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    revoke: () => Promise<
      { readonly ok: true; readonly data: CloudStatus }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    connect: () => Promise<
      { readonly ok: true; readonly data: CloudStatus }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    disconnect: () => Promise<
      { readonly ok: true; readonly data: CloudStatus }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
  }
  readonly preview: {
    inspect: (point: PreviewPoint) => Promise<PreviewElement | null>
    start: (input?: PreviewStartInput) => Promise<
      | { readonly ok: true; readonly data: PreviewState }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    stop: () => Promise<
      | { readonly ok: true; readonly data: PreviewState }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    state: () => Promise<
      | { readonly ok: true; readonly data: PreviewState }
      | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
    >
    onEvent: (listener: (state: PreviewState) => void) => () => void
  }
  readonly dap: {
    launch: (input: DapLaunchInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    launchConfigs: () => Promise<ReturnType<typeof debugLaunchConfigsResultSchema.parse>>
    launchConfig: (input: DebugLaunchConfigRunInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    attach: (input: DapAttachInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    /** Flutter/Dart debugging through the official `flutter debug-adapter`. */
    launchFlutter: (input: DapFlutterLaunchInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    flutterCommand: (input: DapFlutterCommandInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    /** .NET managed debugging (NetCoreDbg). Status is read-only and exact. */
    dotnetStatus: () => Promise<ReturnType<typeof dapDotnetStatusResultSchema.parse>>
    launchDotnet: (input: DapDotnetLaunchInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    /** C/C++ native debugging (LLDB-DAP or GDB 14+). */
    nativeStatus: () => Promise<ReturnType<typeof dapNativeStatusResultSchema.parse>>
    launchNative: (input: DapNativeLaunchInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    listSessions: () => Promise<ReturnType<typeof dapSessionsResultSchema.parse>>
    selectFrame: (input: DapFrameInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    setBreakpoints: (input: DapSetBreakpointsInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    evaluate: (input: DapEvaluateInput) => Promise<ReturnType<typeof dapEvaluateResultSchema.parse>>
    control: (input: DapControl) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof ideEventSchema.parse>) => void) => () => void
  }
  /**
   * The Code section's workspace filesystem.
   *
   * Paths are workspace-relative POSIX strings; main confines every one to
   * the active workspace root before touching disk. `getState` returns the
   * shared workspace pointer plus the Code recents list in one payload.
   */
  readonly codefs: {
    getState: () => Promise<ReturnType<typeof codeStateResultSchema.parse>>
    openFolder: (input: CodeOpenFolderInput) => Promise<ReturnType<typeof codeStateResultSchema.parse>>
    /** Adaptive IDE: detected project types in the open workspace (reads only). */
    detectProjects: () => Promise<ReturnType<typeof codeProjectsResultSchema.parse>>
    closeFolder: () => Promise<ReturnType<typeof codeStateResultSchema.parse>>
    removeRecent: (input: CodeWorkspaceId) => Promise<ReturnType<typeof codeStateResultSchema.parse>>
    listDir: (input: CodeFsListInput) => Promise<ReturnType<typeof codeFsListResultSchema.parse>>
    openCapture?: (input: CodeFsPathInput, replayOnce?: boolean) => Promise<ReturnType<typeof import('./build').buildRevealResultSchema.parse>>
    inspectFile: (input: CodeFsPathInput) => Promise<ReturnType<typeof codeInspectResultSchema.parse>>
    readFile: (input: CodeFsPathInput) => Promise<ReturnType<typeof codeFsReadResultSchema.parse>>
    writeFile: (input: CodeFsWriteInput) => Promise<ReturnType<typeof codeFsWriteResultSchema.parse>>
    createEntry: (input: CodeFsCreateInput) => Promise<ReturnType<typeof codeFsEntryMutationResultSchema.parse>>
    createProject: (input: CodeFsCreateProjectInput) => Promise<ReturnType<typeof codeCreateProjectResultSchema.parse>>
    /** Unfinished creations that can be resumed (PRD PRJ-006). */
    pendingCreations: () => Promise<ReturnType<typeof projectCreationsResultSchema.parse>>
    resumeCreation: (input: ProjectCreationIdInput) => Promise<ReturnType<typeof codeCreateProjectResultSchema.parse>>
    /** Stop tracking an attempt; project files are deliberately left on disk. */
    forgetCreation: (input: ProjectCreationIdInput) => Promise<ReturnType<typeof projectCreationMutationResultSchema.parse>>
    cloneRepository: (input: CodeFsCloneInput) => Promise<ReturnType<typeof codeCloneResultSchema.parse>>
    deleteEntry: (input: CodeFsPathInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    renameEntry: (input: CodeFsRenameInput) => Promise<ReturnType<typeof codeFsEntryMutationResultSchema.parse>>
    moveEntry: (input: CodeFsMoveInput) => Promise<ReturnType<typeof codeFsEntryMutationResultSchema.parse>>
    cancelPanelSearch: () => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    searchText: (input: CodeFsSearchInput) => Promise<ReturnType<typeof codeSearchResultSchema.parse>>
    getUiState: (input: CodeWorkspaceId) => Promise<ReturnType<typeof codeUiStateResultSchema.parse>>
    setUiState: (input: CodeUiStateInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof codeEventSchema.parse>) => void) => () => void
  }
  /**
   * The Code section's integrated terminal pool (PRDIDE §6.6).
   *
   * `codeterm` owns real PTY sessions in the main process. Output arrives as
   * pushed `data` events; a session snapshot reports `exitCode: null` while
   * running. `exec` is the agent-facing command runner: it classifies the
   * command against the risk table and refuses 'danger' commands unless the
   * caller's `confirmDanger` was granted by a real user approval in main.
   */
  readonly codeterm: {
    getState: () => Promise<ReturnType<typeof codeTermStateResultSchema.parse>>
    remoteWorkspace: (input:ReturnType<typeof remoteWorkspaceInputSchema.parse>)=>Promise<boolean>
    remoteLanguage: (input: ReturnType<typeof remoteLanguageInputSchema.parse>) => Promise<ReturnType<typeof remoteLanguageResultSchema.parse>>
    remoteFiles: (input: ReturnType<typeof remoteFilesInputSchema.parse>) => Promise<ReturnType<typeof remoteFilesResultSchema.parse>>
    create: (input: CodeTermCreateInput) => Promise<ReturnType<typeof codeTermSessionResultSchema.parse>>
    write: (input: CodeTermWriteInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    resize: (input: CodeTermResizeInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    kill: (input: CodeTermSessionIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    restart: (input: CodeTermSessionIdInput) => Promise<ReturnType<typeof codeTermSessionResultSchema.parse>>
    exec: (input: CodeTermExecInput & { confirmRisk?: boolean }) => Promise<ReturnType<typeof codeTermExecOutcomeResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof codeTermEventSchema.parse>) => void) => () => void
  }
  /**
   * The Code section's Git integration (PRDIDE §6.9). All operations run the
   * system `git` binary as an argv vector inside the workspace. Discard is
   * destructive and gated at the UI with an explicit confirmation; push/pull
   * are always user-initiated — the agent never invokes them.
   */
  readonly codegit: {
    getStatus: () => Promise<ReturnType<typeof codeGitStatusResultSchema.parse>>
    stage: (input: CodeGitPathsInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    unstage: (input: CodeGitPathsInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    discard: (input: CodeGitPathsInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    commit: (input: CodeGitCommitInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    amendCommit: (input: CodeGitAmendInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    reset: (input: CodeGitResetInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    remotes: () => Promise<ReturnType<typeof codeGitRemotesResultSchema.parse>>
    addRemote: (input: CodeGitRemoteAddInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    removeRemote: (input: CodeGitRemoteRemoveInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    renameRemote: (input: CodeGitRemoteRenameInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    setRemoteUrl: (input: CodeGitRemoteSetUrlInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    setBranchUpstream: (input: CodeGitBranchSetUpstreamInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    discardState: () => Promise<ReturnType<typeof codeGitDiscardStateResultSchema.parse>>
    recoverDiscard: () => Promise<ReturnType<typeof codeGitRecoverDiscardApiResultSchema.parse>>
    operation: () => Promise<ReturnType<typeof codeGitOperationResultSchema.parse>>
    abortOperation: (input: CodeGitAbortOperationInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    continueOperation: (input: CodeGitContinueOperationInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    cherryPick: (input: CodeGitCherryPickInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    diff: (input: CodeGitDiffInput) => Promise<ReturnType<typeof codeGitDiffResultSchema.parse>>
    log: (input: CodeGitLogInput) => Promise<ReturnType<typeof codeGitLogResultSchema.parse>>
    branches: () => Promise<ReturnType<typeof codeGitBranchesResultSchema.parse>>
    checkout: (input: CodeGitCheckoutInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    createBranch: (input: CodeGitBranchNameInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    deleteBranch: (input: CodeGitDeleteBranchInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    renameBranch: (input: CodeGitRenameBranchInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    push: (input?: CodeGitPushInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    pull: () => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    fetch: () => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    githubAccounts: () => Promise<ReturnType<typeof githubAccountsResultSchema.parse>>
    githubLogin: () => Promise<ReturnType<typeof githubAccountsResultSchema.parse>>
    init: () => Promise<ReturnType<typeof codeGitStatusResultSchema.parse>>
    stashSave: () => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    stashList: () => Promise<ReturnType<typeof codeGitStashListResultSchema.parse>>
    stashPop: () => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    stashDrop: (input: CodeGitStashDropInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof codeGitEventSchema.parse>) => void) => () => void
  }
  /**
   * The Code section's task runner (PRDIDE §6.7). Detected tasks are STATIC
   * argv vectors from real manifests (package.json scripts, Makefile targets,
   * pytest/cargo/go/dotnet). Runs stream output as pushed events.
   */
  /** Session I — constrained, source-synchronized HTML/CSS visual designer. */
  readonly designer: {
    detect: () => Promise<DesignerCapabilitiesResult>
    open: (input: DesignerOpenInput) => Promise<DesignerDocumentResult>
    edit: (input: DesignerEditInput) => Promise<DesignerDocumentResult>
    undo: (input: DesignerDocumentIdInput) => Promise<DesignerDocumentResult>
    redo: (input: DesignerDocumentIdInput) => Promise<DesignerDocumentResult>
    save: (input: DesignerSaveInput) => Promise<DesignerSaveResult>
    close: (input: DesignerCloseInput) => Promise<DesignerCloseResult>
  }
  /** Dependency-aware build orchestration (PRD BLD). */
  readonly build: {
    start: (input: BuildStartInput) => Promise<ReturnType<typeof buildStartResultSchema.parse>>
    state: () => Promise<ReturnType<typeof buildStateResultSchema.parse>>
    cancel: () => Promise<ReturnType<typeof buildCancelResultSchema.parse>>
    onEvent: (listener: (run: import('./build').BuildRun) => void) => () => void
    profile: () => Promise<ReturnType<typeof import('./build').buildProfileResultSchema.parse>>
    saveProfile: (input: import('./build').BuildProfileContract) => Promise<ReturnType<typeof import('./build').buildProfileResultSchema.parse>>
    artifacts: () => Promise<ReturnType<typeof import('./build').buildArtifactsResultSchema.parse>>
    revealArtifact: (input: { path: string }) => Promise<ReturnType<typeof import('./build').buildRevealResultSchema.parse>>
  }
  /** Artifact signing foundation (PKG-003/004): detection + approval gate only. */
  readonly signing: {
    status: (input: { path: string; credentialRef: string | null }) => Promise<ReturnType<typeof import('./build').signingStatusResultSchema.parse>>
    sign: (input: import('./build').SigningRequest) => Promise<ReturnType<typeof import('./build').signingSignResultSchema.parse>>
    envStatus: (input: { refs: string[] }) => Promise<ReturnType<typeof import('./build').buildEnvStatusResultSchema.parse>>
  }
  /** Dependency-aware test run-all orchestration (PRD TST-002). */
  readonly tests: {
    start: (input: TestRunStartInput) => Promise<ReturnType<typeof testRunStartResultSchema.parse>>
    state: () => Promise<ReturnType<typeof testRunStateResultSchema.parse>>
    cancel: () => Promise<ReturnType<typeof testRunCancelResultSchema.parse>>
    /** Cancel ONE running suite; other suites keep running. */
    cancelSuite: (input: { suiteId: string }) => Promise<ReturnType<typeof testCancelSuiteResultSchema.parse>>
    /** Persisted 1-4 concurrency policy; applies to NEW runs only. */
    concurrency: () => Promise<ReturnType<typeof testConcurrencyResultSchema.parse>>
    setConcurrency: (input: { concurrency: number }) => Promise<ReturnType<typeof testConcurrencyResultSchema.parse>>
    onEvent: (listener: (run: import('./test-run').TestRunContract) => void) => () => void
  }
  /** Test Explorer discovery (PRD TST): suites paired with the tasks that run them. */
  readonly codetests: {
    suites: () => Promise<ReturnType<typeof codeTestSuitesResultSchema.parse>>
  }
  /** Real CTest discovery/execution for configured CMake projects. */
  readonly ctest: {
    discover: (input?: CtestDiscoveryInput) => Promise<ReturnType<typeof import('./ctest').ctestDiscoveryResultSchema.parse>>
    state: () => Promise<ReturnType<typeof import('./ctest').ctestStateResultSchema.parse>>
    start: (input: CtestRunInput) => Promise<ReturnType<typeof import('./ctest').ctestRunResultSchema.parse>>
    cancel: () => Promise<ReturnType<typeof import('./ctest').ctestCancelResultSchema.parse>>
    onEvent: (listener: (run: import('./ctest').CtestRun) => void) => () => void
  }
  readonly codetasks: {
    desktopLibraries?: (input:z.infer<typeof desktopLibraryInput>)=>Promise<z.infer<typeof desktopLibraryResult>>
    controlPreview?: (command:string[])=>Promise<string>
    getState: () => Promise<ReturnType<typeof codeTasksStateResultSchema.parse>>
    detect: () => Promise<ReturnType<typeof codeTasksStateResultSchema.parse>>
    run: (input: CodeTaskIdInput) => Promise<ReturnType<typeof codeTaskRunResultSchema.parse>>
    /** E14.1 — run the active editor file through the same managed lifecycle. */
    notebook: (input: CodeNotebookInput) => Promise<CodeNotebookResult>
    runFile: (input: CodeRunFileInput) => Promise<ReturnType<typeof codeTaskRunResultSchema.parse>>
    stop: (input: CodeTaskRunIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof codeTaskEventSchema.parse>) => void) => () => void
  }
  /**
   * Android toolchain, SDK and device operations (AND-001..020). Everything is a
   * real probe or a real official-tool invocation; installs require a plan plus
   * explicit approval, and every path is confined to the open workspace.
   */
  readonly codeandroid: {
    debug: (input: import('./android').AndroidDebugInput) => Promise<ReturnType<typeof dapSessionResultSchema.parse>>
    status: () => Promise<ReturnType<typeof androidStatusResultSchema.parse>>
    sdkList: () => Promise<ReturnType<typeof androidSdkListResultSchema.parse>>
    sdkPlan: (input: AndroidSdkPlanInput) => Promise<ReturnType<typeof androidSdkPlanResultSchema.parse>>
    sdkInstall: (input: AndroidSdkInstallInput) => Promise<ReturnType<typeof androidSdkInstallResultSchema.parse>>
    sdkCancel: (input: { planId: string }) => Promise<ReturnType<typeof androidSdkCancelResultSchema.parse>>
    /** Live SDK install state for progress polling; null when nothing is running. */
    sdkInstallState: () => Promise<{ ok: true; data: { planId: string; packages: readonly string[]; tail: string; startedAt: number } | null }>
    devices: () => Promise<ReturnType<typeof androidDevicesResultSchema.parse>>
    build: (input: AndroidBuildInput) => Promise<ReturnType<typeof androidBuildResultSchema.parse>>
    buildReadiness: (input: import('./android-build').AndroidBuildReadinessInput) => Promise<ReturnType<typeof import('./android-build').androidBuildReadinessResultSchema.parse>>
    cancelBuild: () => Promise<ReturnType<typeof import('./android-build').androidBuildCancelResultSchema.parse>>
    installApk: (input: AndroidInstallApkInput) => Promise<ReturnType<typeof androidInstallApkResultSchema.parse>>
    launch: (input: AndroidLaunchInput) => Promise<ReturnType<typeof androidLaunchResultSchema.parse>>
    logcat: (input: AndroidLogcatInput) => Promise<ReturnType<typeof androidLogcatResultSchema.parse>>
    virtualStatus: () => Promise<ReturnType<typeof androidVirtualStatusResultSchema.parse>>
    createAvd: (input: AndroidAvdCreateInput) => Promise<ReturnType<typeof androidAvdCreateResultSchema.parse>>
    deleteAvd: (input: AndroidAvdDeleteInput) => Promise<ReturnType<typeof androidAvdDeleteResultSchema.parse>>
    startEmulator: (input: AndroidEmulatorInput) => Promise<ReturnType<typeof androidEmulatorResultSchema.parse>>
    stopEmulator: (input: AndroidEmulatorInput) => Promise<ReturnType<typeof androidEmulatorStopResultSchema.parse>>
    restartEmulator: (input: AndroidEmulatorInput) => Promise<ReturnType<typeof androidEmulatorResultSchema.parse>>
    testPair: (input: AndroidPairInput) => Promise<ReturnType<typeof androidPairResultSchema.parse>>
    profile: (input: AndroidProfileInput) => Promise<ReturnType<typeof androidProfileResultSchema.parse>>
    interact: (input: AndroidInteractInput) => Promise<ReturnType<typeof androidScreenshotResultSchema.parse>>
    screenshot: (input: AndroidScreenshotInput) => Promise<ReturnType<typeof androidScreenshotResultSchema.parse>>
    flutterStatus: () => Promise<ReturnType<typeof androidFlutterStatusResultSchema.parse>>
    flutterState: () => Promise<ReturnType<typeof androidFlutterStateResultSchema.parse>>
    flutterRun: (input: FlutterRunInput) => Promise<ReturnType<typeof androidFlutterRunResultSchema.parse>>
    flutterCommand: (input: FlutterCommandInput) => Promise<ReturnType<typeof androidFlutterCommandResultSchema.parse>>
    onEmulatorEvent: (listener: (event: ReturnType<typeof managedEmulatorSchema.parse>) => void) => () => void
    onFlutterEvent: (listener: (event: ReturnType<typeof flutterRunStateSchema.parse>) => void) => () => void
  }
  /**
   * The Code section's AI chat (PRDIDE PHASE 8, FR-CODE-044…050). Models
   * come from the existing BYOK provider stack; turns stream as pushed
   * deltas and STOP aborts the upstream request mid-flight.
   */
  readonly codechat: {
    listSessionsPage: (input?: import('./history-pagination').CodeSessionsPageInput) => Promise<CodeSessionsPageResult>
    listMessagesPage: (input: CodeMessagesPageInput) => Promise<CodeMessagesPageResult>
    listModels: () => Promise<ReturnType<typeof codeChatModelsResultSchema.parse>>
    listSessions: () => Promise<ReturnType<typeof codeChatSessionListResultSchema.parse>>
    createSession: (input: { title?: string; modelRef?: string }) => Promise<ReturnType<typeof codeChatSessionResultSchema.parse>>
    loadSession: (input: CodeChatSessionIdInput) => Promise<ReturnType<typeof codeChatMessageListResultSchema.parse>>
    deleteSession: (input: CodeChatSessionIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    send: (input: CodeChatSendInput) => Promise<ReturnType<typeof codeChatSendResultSchema.parse>>
    stop: (input: { turnId: string }) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof codeChatEventSchema.parse>) => void) => () => void
  }
  /**
   * Repository context engine (PRDIDE §9, PHASE 9): the budgeted repo map and
   * transparent context packing. `getMap` returns the cached map when fresh;
   * `refreshMap` forces a rebuild; `buildContext` packs candidates into a
   * token budget with secret redaction for remote providers.
   */
  readonly codecontext: {
    getMap: () => Promise<ReturnType<typeof codeRepoMapResultOkSchema.parse>>
    refreshMap: (input: CodeRepoMapRefreshInput) => Promise<ReturnType<typeof codeRepoMapResultOkSchema.parse>>
    buildContext: (input: CodeBuildContextInput) => Promise<ReturnType<typeof codeBuildContextResultOkSchema.parse>>
  }
  /**
   * Structured patch engine (PRDIDE §7.3, §7.9, PHASE 10). `preview` runs the
   * validation pipeline and returns the real before/after per file plus any
   * issues WITHOUT touching disk; `apply` writes an approved patch (optionally
   * a file subset) with a base-hash conflict guard; `reject` records the
   * decision; `list`/`get` back the Changes review surface.
   */
  readonly codepatch: {
    preview: (input: CodePatchInput) => Promise<ReturnType<typeof codePatchPreviewResultSchema.parse>>
    /** Recompute an EXISTING proposal's diff against current disk; never inserts a duplicate. */
    review: (input: CodePatchReviewInput) => Promise<ReturnType<typeof codePatchPreviewResultSchema.parse>>
    apply: (input: CodePatchApplyInput) => Promise<ReturnType<typeof codePatchApplyResultOkSchema.parse>>
    reviewHunks: (input: CodePatchHunkReviewInput) => Promise<ReturnType<typeof codePatchHunkReviewResultSchema.parse>>
    setHunk: (input: CodePatchHunkDecisionInput) => Promise<ReturnType<typeof codePatchHunkReviewResultSchema.parse>>
    applyHunks: (input: CodePatchHunkApplyInput) => Promise<ReturnType<typeof codePatchApplyResultOkSchema.parse>>
    reject: (input: CodePatchIdInput) => Promise<ReturnType<typeof codePatchGetResultSchema.parse>>
    rejectFile: (input: CodePatchFileInput) => Promise<ReturnType<typeof codePatchGetResultSchema.parse>>
    undo: (input: CodePatchUndoInput) => Promise<ReturnType<typeof codePatchUndoResultEnvelopeSchema.parse>>
    list: (input: CodePatchListInput) => Promise<ReturnType<typeof codePatchListResultSchema.parse>>
    get: (input: CodePatchIdInput) => Promise<ReturnType<typeof codePatchGetResultSchema.parse>>
  }
  /**
   * Session G — context-aware editor AI. `context` builds the exact, redacted,
   * budgeted bundle and returns a disclosure list before anything is sent;
   * `runAction` performs a real model call and either answers or proposes a
   * structured multi-file patch that still requires review/approval.
   */
  readonly codeai: {
    context: (input: CodeAIContextRequest) => Promise<ReturnType<typeof codeAIContextResultSchema.parse>>
    runAction: (input: CodeAIActionInput) => Promise<ReturnType<typeof codeAIActionResultEnvelopeSchema.parse>>
  }
  /**
   * Coding agent (PRDIDE §7, PHASE 11). `start` launches an agent turn in main
   * over the shared AgentLoopRunner + tool-runner (never a renderer loop);
   * `stop` guarantees no further model/tool/file activity for that turn;
   * `getPermission`/`setPermission` read and elevate the per-workspace level
   * (§7.4); `onEvent` streams plan, activity, deltas, and the final summary.
   */
  readonly codeagent: {
    start: (input: CodeAgentStartInput) => Promise<ReturnType<typeof codeAgentStartResultOkSchema.parse>>
    stop: (input: CodeAgentTurnIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    pause: (input: CodeAgentTurnIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    resume: (input: CodeAgentTurnIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    reconnect: () => Promise<ReturnType<typeof codeAgentPermissionResultSchema.parse>>
    getPermission: () => Promise<ReturnType<typeof codeAgentPermissionResultSchema.parse>>
    setPermission: (input: CodeAgentSetPermissionInput) => Promise<ReturnType<typeof codeAgentPermissionResultSchema.parse>>
    listAudit: (input: CodeAgentAuditListInput) => Promise<ReturnType<typeof codeAgentAuditResultOkSchema.parse>>
    onEvent: (listener: (event: ReturnType<typeof codeAgentEventSchema.parse>) => void) => () => void
  }
  /**
   * Code settings (PRDIDE §6.12). Editor/AI/terminal/git preferences persisted
   * through the existing settings repository (one `code.settings` key, no
   * parallel system). `get` hydrates the complete object; `update` replaces the
   * changed group(s) and returns the merged, validated result — the renderer
   * applies it live from that return value.
   */
  readonly codesettings: {
    get: () => Promise<ReturnType<typeof codeSettingsResultSchema.parse>>
    update: (input: CodeSettingsPatch) => Promise<ReturnType<typeof codeSettingsResultSchema.parse>>
  }
  readonly env: {
    developmentModels: () => Promise<DevelopmentModelsResult>
    developmentPresets: (input: CmakePresetsRequest) => Promise<CmakePresetsResult>
    projectHierarchy: () => Promise<ProjectHierarchyResult>
    revealProjectFile: (input: { path: string }) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    nativeReadiness: (input: NativeReadinessRequest) => Promise<NativeReadinessResult>
    cppIntelligence: (input: CppIntelligenceInput) => Promise<CppIntelligenceResult>
    saveDevelopmentPreferences: (input: DevelopmentPreferencesInput) => Promise<DevelopmentModelsResult>
    developmentAction: (input: DevelopmentActionInput) => Promise<ReturnType<typeof codeTaskRunResultSchema.parse>>
    toolchainSelections: () => Promise<ToolchainSelectionResult>
    selectToolchain: (input: ToolchainSelectionInput) => Promise<ToolchainSelectionResult>
    resetToolchain: (input: ToolchainSelectionInput) => Promise<ToolchainSelectionResult>
    revalidateToolchain: (input: ToolchainSelectionInput) => Promise<ToolchainSelectionResult>
    getState: () => Promise<ReturnType<typeof envStateResultSchema.parse>>
    ensure: (input?: { workspaceRoot?: string | null }) => Promise<ReturnType<typeof envStateResultSchema.parse>>
    refresh: (input?: { workspaceRoot?: string | null }) => Promise<ReturnType<typeof envStateResultSchema.parse>>
    compose: (input?: { workspaceRoot?: string | null }) => Promise<ReturnType<typeof envStateResultSchema.parse>>
    previewPin: (input: EnvPinPreviewInput) => Promise<ReturnType<typeof envPinPreviewResultSchema.parse>>
    applyPin: (input: EnvPinApplyInput) => Promise<EnvPinApplyResult>
    /** E16: set or clear the user's default runtime for one tool. */
    setDefaultRuntime: (input: EnvDefaultRuntimeInput) => Promise<EnvSetDefaultRuntimeResult>
    /** E2: verify every spawn consumer returns the current plan and PATH resolves its tools. */
    verify: () => Promise<EnvVerifyResult>
    /** E11: opt-in user-scope exposure of store shims to other terminals. */
    exposureStatus: () => Promise<EnvExposureStatus>
    previewExposure: (input: { action: 'enable' | 'disable' }) => Promise<ReturnType<typeof envExposurePreviewResultSchema.parse>>
    applyExposure: (input: EnvExposureApplyInput) => Promise<ReturnType<typeof envExposureApplyResultSchema.parse>>
    /** E18: diagnose SXCLAW-owned state and record the repair plans. */
    scanRepairs: () => Promise<ReturnType<typeof envRepairReportResultSchema.parse>>
    /** E18: apply exactly the scanned plan (stale-checked). */
    applyRepair: (input: EnvRepairApplyInput) => Promise<ReturnType<typeof envRepairApplyResultSchema.parse>>
    /** E18: apply every automatic fix and stop before the first consent prompt. */
    applyAllRepairs: () => Promise<ReturnType<typeof envRepairApplyAllResultSchema.parse>>
    /** E18: the recorded repair rows, newest first. */
    repairHistory: () => Promise<ReturnType<typeof envRepairHistoryResultSchema.parse>>
    /** E14.1/E23: explicit saved run configurations for the active workspace. */
    listRunConfigs: () => Promise<ReturnType<typeof envRunConfigsResultSchema.parse>>
    saveRunConfig: (input: EnvRunConfigDraft) => Promise<ReturnType<typeof envRunConfigResultSchema.parse>>
    deleteRunConfig: (input: EnvRunConfigIdInput) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    runRunConfig: (input: EnvRunConfigIdInput) => Promise<ReturnType<typeof codeTaskRunResultSchema.parse>>
    /** E4/E8: the catalog release status (config present? active catalog? install jobs). */
    catalogStatus: () => Promise<ReturnType<typeof envCatalogStatusResultSchema.parse>>
    /** E4: fetch the signed catalog from the configured URL and verify it against the pinned key. */
    catalogRefresh: () => Promise<ReturnType<typeof envCatalogStatusResultSchema.parse>>
    /** E8: queue an install of one catalog toolchain (consent via the approval dialog). */
    install: (input: EnvInstallInput) => Promise<ReturnType<typeof envInstallJobResultSchema.parse>>
    installJobs: () => Promise<ReturnType<typeof envInstallJobsResultSchema.parse>>
    /** Cancel an ACTIVE install; the job ends `cancelled`, partial files cleaned. */
    cancelInstall: (input: EnvInstallJobIdInput) => Promise<ReturnType<typeof envInstallJobResultSchema.parse>>
    /** Retry a failed/cancelled install as a NEW job (consent is asked again). */
    retryInstall: (input: EnvInstallJobIdInput) => Promise<ReturnType<typeof envInstallJobResultSchema.parse>>
    /** BUNDLED setup: retry the installer's own runtime hydration after a failure.
     *  Idempotent — a healthy installed runtime is skipped, never reinstalled. */
    retryBundledSetup: () => Promise<ReturnType<typeof envInstallJobsResultSchema.parse>>
    /** Languages: every ecosystem the editor can compile/run, with a real probe. */
    languageToolchains: () => Promise<LanguageToolchainListResult>
    /** Languages: install one toolchain (winget), streaming its own output. */
    installLanguage: (input: { id: LanguageId }) => Promise<LanguageInstallResult>
    /** Languages: cancel a queued or running toolchain install. */
    cancelLanguageInstall: (input: { id: LanguageId }) => Promise<LanguageInstallResult>
    /** Languages: install every missing toolchain that has an automatic installer. */
    installMissingLanguages: () => Promise<LanguageInstallResult>
    /** Languages: turn automatic install-on-project-create on or off. */
    setLanguageAutoInstall: (input: { enabled: boolean }) => Promise<LanguageAutoInstallResult>
    /** Languages: open the official download page for a toolchain. */
    openLanguageDownload: (input: { id: LanguageId }) => Promise<ReturnType<typeof emptyOkResultSchema.parse>>
    /** Languages: live install state pushed by the main process (real phases only). */
    onLanguageEvent: (listener: (event: LanguageToolchainEvent) => void) => () => void
    onEvent: (listener: (event: ReturnType<typeof envEventSchema.parse>) => void) => () => void
  }
  /**
   * A25 §25 — declarative (Tier 2) extensions. This build activates language
   * configurations and snippets; VS Code API extensions are refused with a named
   * error rather than silently failing.
   */
  readonly extensions: {
    tool: (input: {
      action: 'list' | 'python' | 'select' | 'run' | 'install' | 'uninstall' | 'commands' | 'invoke' | 'format' | 'workspace' | 'closeDock'
      dockId?: string | undefined
      value?: string | undefined
      commandId?: string | undefined
      editorFile?: string | undefined
    }) => Promise<{id: string; name: string; version: string; icon?: string; hasCommands?: boolean; sidebarViews?: {id: string; title: string}[]}[]>
    state: () => Promise<ReturnType<typeof extensionsStateResultSchema.parse>>
    /** Search Open VSX (never the Microsoft Marketplace). */
    search: (input: ExtensionSearchInput) => Promise<ReturnType<typeof extensionSearchResultSchema.parse>>
    catalogDetail: (input: ExtensionCatalogDetailInput) => Promise<ReturnType<typeof extensionCatalogDetailResultSchema.parse>>
    /** Open a native file picker and install the chosen `.vsix` (offline path). */
    installFromVsix: () => Promise<ReturnType<typeof extensionInstallResultSchema.parse>>
    installFromRegistry: (input: ExtensionRegistryInstallInput) => Promise<ReturnType<typeof extensionInstallResultSchema.parse>>
    reviewRegistryInstall: (input: ExtensionRegistryInstallInput) => Promise<ReturnType<typeof extensionInstallReviewResultSchema.parse>>
    installReviewed: (input: import('./extensions').ExtensionInstallReviewedInput) => Promise<ReturnType<typeof extensionInstallResultSchema.parse>>
    setEnabled: (input: ExtensionEnabledInput) => Promise<ReturnType<typeof extensionMutationResultSchema.parse>>
    uninstall: (input: ExtensionIdInput) => Promise<ReturnType<typeof extensionMutationResultSchema.parse>>
    /** §25.2 Update: compare installed versions against Open VSX. */
    checkForUpdates: () => Promise<ReturnType<typeof extensionUpdatesResultSchema.parse>>
    /** Legacy one-click update; refuses so callers use reviewUpdate. */
    update: (input: ExtensionIdInput) => Promise<ReturnType<typeof extensionInstallResultSchema.parse>>
    /** Stage an update: version, permission delta and recoverable previous copy. */
    reviewUpdate: (input: ExtensionIdInput) => Promise<ReturnType<typeof extensionInstallReviewResultSchema.parse>>
    /** Restore the retained previous version after a staged update. */
    rollbackUpdate: (input: ExtensionIdInput) => Promise<ReturnType<typeof extensionInstallResultSchema.parse>>
    /**
     * Text of one activated TextMate grammar (Milestone 40). The main process re-validates
     * that the scope belongs to an enabled extension and that the file stays inside it.
     */
    readGrammar: (input: ExtensionGrammarInput) => Promise<ReturnType<typeof extensionGrammarResultSchema.parse>>
    /** Tier 1 host: status, explicit permission grant, start/stop, and command execution. */
    hostStatus: () => Promise<ReturnType<typeof extensionHostStatusResultSchema.parse>>
    setPermissions: (input: ExtensionPermissionsInput) => Promise<ReturnType<typeof extensionHostStatusResultSchema.parse>>
    activateHost: (input: ExtensionHostActionInput) => Promise<ReturnType<typeof extensionHostStatusResultSchema.parse>>
    deactivateHost: (input?: ExtensionHostStopInput) => Promise<ReturnType<typeof extensionHostStatusResultSchema.parse>>
    runCommand: (input: ExtensionHostCommandInput) => Promise<ReturnType<typeof extensionHostCommandResultSchema.parse>>
    /** Live host status (activation, commands, notifications). Returns an unsubscribe. */
    onHostEvent: (listener: (status: import('./extensions').ExtensionHostStatus) => void) => () => void
    /** Current extension output channels and their bounded session buffers. */
    outputState: () => Promise<ReturnType<typeof extensionOutputStateResultSchema.parse>>
    onOutputEvent: (listener: (event: import('./extensions').ExtensionOutputEvent) => void) => () => void
    /** A real extension prompt awaiting a user answer in this window. */
    onUiRequest: (listener: (request: import('./extensions').ExtensionUiRequest) => void) => () => void
    onDocumentRequest: (listener: (request: import('./extension-documents').ExtensionDocumentRequest) => void) => () => void
    respondDocument: (input: import('./extension-documents').ExtensionDocumentResponse) => Promise<void>
    publishDocument: (input: import('./extension-documents').ExtensionDocumentEvent) => Promise<void>
    onUiCancel: (listener: (requestId: string) => void) => () => void
    respondUi: (input: import('./extensions').ExtensionUiResponseInput) => Promise<ReturnType<typeof extensionMutationResultSchema.parse>>
    validateUiInput: (input: import('./extensions').ExtensionUiValidationInput) => Promise<ReturnType<typeof extensionUiValidationResultSchema.parse>>
    /** Resolve a contributed webview through its extension provider. */
    openWebview: (input: import('./extensions').ExtensionWebviewInput) => Promise<ReturnType<typeof extensionWebviewOpenResultSchema.parse>>
    closeWebview: (input: import('./extensions').ExtensionWebviewInput) => Promise<ReturnType<typeof extensionMutationResultSchema.parse>>
    postWebviewMessage: (input: import('./extensions').ExtensionWebviewMessageInput) => Promise<ReturnType<typeof extensionMutationResultSchema.parse>>
    onWebviewEvent: (listener: (event: import('./extensions').ExtensionWebviewEvent) => void) => () => void
    /** Secure package icon bytes for a contributed container/view, as a data URL. */
    readAsset: (input: ExtensionAssetInput) => Promise<ReturnType<typeof extensionAssetResultSchema.parse>>
    /** Children of one tree node (null/absent = root) from the extension's real provider. */
    getTree: (input: ExtensionTreeInput) => Promise<ReturnType<typeof extensionTreeResultSchema.parse>>
    /** A provider fired onDidChangeTreeData; reload the affected view. */
    onTreeEvent: (listener: (event: ExtensionTreeEvent) => void) => () => void
    /** Merged defaults + user + current-workspace overrides for one extension. */
    getConfiguration: (input: ExtensionConfigurationInput) => Promise<ReturnType<typeof extensionConfigurationResultSchema.parse>>
    setConfiguration: (input: ExtensionConfigurationSetInput) => Promise<ReturnType<typeof extensionConfigurationResultSchema.parse>>
    resetConfiguration: (input: ExtensionConfigurationResetInput) => Promise<ReturnType<typeof extensionConfigurationResultSchema.parse>>
  }
  /** Performance & storage diagnostics (real process metrics + bounded sizes). */
  readonly system: {
    diagnostics: () => Promise<ReturnType<typeof systemDiagnosticsResultSchema.parse>>
    /** Delete ONLY downloaded archives and stale installer work dirs. */
    cleanupDisposable: () => Promise<ReturnType<typeof systemCleanupResultSchema.parse>>
  }
  /** Priority 1 — lint the current buffer with the project's real ESLint. */
  readonly linting: {
    file: (input: import('./code-lint').CodeLintInput) => Promise<import('./code-lint').CodeLintResult>
    cancel: (input: import('./code-lint').CodeLintCancelInput) => Promise<{ ok: boolean }>
  }
  /** Priority B — format the current buffer with a real, project-aware formatter. */
  readonly formatting: {
    document: (input: import('./code-format').CodeFormatInput) => Promise<import('./code-format').CodeFormatResult>
  }
  /** AI10 — inline ghost-text completion through the shared model registry. */
  readonly inlineCompletion: {
    complete: (input: import('./code-inline-completion').CodeInlineCompletionInput) => Promise<import('./code-inline-completion').CodeInlineCompletionResult>
  }
  /**
   * Phase 11 host adapters: Adobe (UXP/CEP/ExtendScript) and DaVinci Resolve.
   *
   * These return probe results, not capability claims. `runSpikes` is the §48
   * acceptance report and reports `unknown` for any assumption the machine could
   * not settle — the UI is expected to render that as "not established" rather
   * than as a failure or a success.
   */
  readonly phase11: {
    listHosts: () => Promise<ReturnType<typeof adobeReportsResultSchema.parse>>
    probeAdobe: (input: AdobeProbeInput) => Promise<ReturnType<typeof adobeReportsResultSchema.parse>>
    resolveStatus: (input: ResolveProbeInput) => Promise<ReturnType<typeof resolveStatusResultSchema.parse>>
    resolveRun: (input: ResolveRunInput) => Promise<ReturnType<typeof resolveRunResultSchema.parse>>
    runSpikes: () => Promise<ReturnType<typeof spikeReportResultSchema.parse>>
  }
}
