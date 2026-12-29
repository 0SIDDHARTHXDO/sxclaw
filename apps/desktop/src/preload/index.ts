import { nativeReadinessRequestSchema, nativeReadinessResultSchema, cppIntelligenceInputSchema, cppIntelligenceResultSchema, type NativeReadinessRequest, type CppIntelligenceInput } from '@openassist/shared-contracts'
import { extensionDocumentRequestSchema, extensionDocumentResponseSchema, extensionDocumentEventSchema, type ExtensionDocumentEvent, type ExtensionDocumentRequest, type ExtensionDocumentResponse } from '@openassist/shared-contracts'
import { androidBuildReadinessInputSchema, androidBuildReadinessResultSchema, androidBuildCancelResultSchema, type AndroidBuildReadinessInput } from '@openassist/shared-contracts'
import { projectHierarchyResultSchema } from '@openassist/shared-contracts'
import { developmentActionInputSchema, developmentModelsResultSchema, developmentPreferencesInputSchema, cmakePresetsInputSchema, cmakePresetsResultSchema, type CmakePresetsRequest, type DevelopmentActionInput, type DevelopmentPreferencesInput } from '@openassist/shared-contracts'
import { toolchainSelectionInputSchema, toolchainSelectionResultSchema, type ToolchainSelectionInput } from '@openassist/shared-contracts'
import { languageToolchainListResultSchema, languageInstallResultSchema, languageInstallInputSchema, languageAutoInstallInputSchema, languageAutoInstallResultSchema, languageToolchainEventSchema, type LanguageId, type LanguageToolchainEvent } from '@openassist/shared-contracts'
import { androidDebugInputSchema, type AndroidDebugInput } from '@openassist/shared-contracts'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { integrationInputSchema, integrationResultSchema, type IntegrationInput } from '@openassist/shared-contracts'
import { micInputSchema, micResultSchema, micLanguagesSchema, type MicInput } from '@openassist/shared-contracts'
import {
  PROJECT_SETUP_CHANNELS, projectSetupPlanInputSchema, projectSetupApproveInputSchema, projectSetupIdInputSchema, projectSetupResultSchema,
  projectPendingResultSchema, projectSetupDeferSchema, projectPendingRemoveSchema,
  sessionsPageInputSchema, messagesPageInputSchema, historyPageInputSchema, codeSessionsPageInputSchema, codeMessagesPageInputSchema,
  sessionsPageResultSchema, messagesPageResultSchema, codeSessionsPageResultSchema, codeMessagesPageResultSchema,
  type ProjectSetupApi, type SessionsPageInput, type MessagesPageInput, type HistoryPageInput, type CodeMessagesPageInput
} from '@openassist/shared-contracts'
import {
  appInfoResultSchema,
  appSettingsPatchSchema,
  appSettingsResultSchema,
  checkpointCleanupPreviewResultSchema,
  authActionResultSchema,
  authCredentialsSchema,
  authEmailInputSchema,
  authOtpVerifySchema,
  authPasswordResetConfirmSchema,
  authPasswordResultSchema,
  authStatusResultSchema,
  userProfileResultSchema,
  userProfilePatchSchema,
  computerUseControlSchema,
  computerUseEngineReportResultSchema,
  computerUseEventSchema,
  computerUseForgetSkillSchema,
  computerUseSettingsPatchSchema,
  computerUseGuideSchema,
  computerUseGuideResultSchema,
  computerUseViewResultSchema,
  computerUseSnapshotResultSchema,
  computerUseTaskSchema,
  channelControlResultSchema,
  channelControlSchema,
  channelsResultSchema,
  cronPreviewRequestSchema,
  cronPreviewResultSchema,
  emptyOkResultSchema,
  gatewayEventSchema,
  gatewayHealthResultSchema,
  heartbeatResultSchema,
  logsExportApiResultSchema,
  resetAppSchema,
  scheduleCancelSchema,
  scheduleDraftSchema,
  scheduleIdSchema,
  scheduleMutationResultSchema,
  scheduleResultSchema,
  scheduleRunsResultSchema,
  schedulesResultSchema,
  scheduleUpdateSchema,
  sessionArchiveSchema,
  sessionIdSchema as sessionIdObjectSchema,
  sessionMutationResultSchema,
  sessionRenameSchema,
  sessionResultSchema,
  updateCheckResultSchema,
  chatAbortResultSchema,
  chatAbortSchema,
  chatEventSchema,
  chatExportApiResultSchema,
  chatExportSchema,
  chatEditSchema,
  chatNoticeSchema,
  chatRegenerateSchema,
  chatSelectBranchSchema,
  chatSearchResultSchema,
  chatSearchSchema,
  chatSendSchema,
  chatStartResultSchema,
  createProviderSchema,
  IPC_CHANNELS,
  approvalResponseResultSchema,
  permissionGrantsListInputSchema,
  permissionGrantRevokeInputSchema,
  permissionDecisionsListInputSchema,
  permissionGrantsResultSchema,
  permissionDecisionsResultSchema,
  type PermissionGrantsListInput,
  type PermissionGrantRevokeInput,
  type PermissionDecisionsListInput,
  browserStatusResultSchema,
  batchConfirmationRequestSchema,
  batchConfirmationResponseSchema,
  confirmationRequestSchema,
  confirmationResponseSchema,
  adobeProbeInputSchema,
  adobeReportsResultSchema,
  resolveProbeInputSchema,
  resolveRunInputSchema,
  resolveRunResultSchema,
  resolveStatusResultSchema,
  spikeReportResultSchema,
  envEventSchema,
  envPinApplyInputSchema,
  envPinApplyResultSchema,
  envPinPreviewInputSchema,
  envPinPreviewResultSchema,
  envDefaultRuntimeInputSchema,
  envSetDefaultRuntimeResultSchema,
  envExposureApplyInputSchema,
  envCatalogStatusResultSchema,
  envInstallInputSchema,
  envInstallJobResultSchema,
  envInstallJobsResultSchema,
  envInstallJobIdInputSchema,
  systemDiagnosticsResultSchema,
  systemCleanupResultSchema,
  extensionsStateResultSchema,
  extensionSearchResultSchema,
  extensionSearchInputSchema,
  extensionCatalogDetailInputSchema,
  extensionCatalogDetailResultSchema,
  extensionInstallResultSchema,
  extensionInstallReviewResultSchema,
  extensionInstallReviewedInputSchema,
  extensionMutationResultSchema,
  extensionUpdatesResultSchema,
  extensionGrammarInputSchema,
  extensionGrammarResultSchema,
  extensionHostStatusResultSchema,
  extensionHostCommandResultSchema,
  extensionHostStatusSchema,
  extensionOutputEventSchema,
  extensionOutputStateResultSchema,
  extensionUiRequestSchema,
  extensionUiCanceledSchema,
  extensionUiResponseInputSchema,
  extensionUiValidationInputSchema,
  extensionUiValidationResultSchema,
  extensionWebviewInputSchema,
  extensionWebviewMessageInputSchema,
  extensionWebviewOpenResultSchema,
  extensionWebviewEventSchema,
  extensionPermissionsInputSchema,
  extensionHostActionInputSchema,
  extensionHostStopInputSchema,
  extensionHostCommandInputSchema,
  extensionAssetInputSchema,
  extensionAssetResultSchema,
  extensionTreeInputSchema,
  extensionTreeResultSchema,
  extensionTreeEventSchema,
  extensionConfigurationInputSchema,
  extensionConfigurationSetInputSchema,
  extensionConfigurationResetInputSchema,
  extensionConfigurationResultSchema,
  envExposureApplyResultSchema,
  envExposurePreviewResultSchema,
  envExposureStatusSchema,
  envRepairApplyAllResultSchema,
  envRepairApplyInputSchema,
  envRepairApplyResultSchema,
  envRepairHistoryResultSchema,
  envRepairReportResultSchema,
  envVerifyResultSchema,
  envStateResultSchema,
  envRunConfigIdInputSchema,
  envRunConfigResultSchema,
  envRunConfigsResultSchema,
  envRunConfigDraftSchema,
  type EnvExposureApplyInput,
  type EnvInstallInput,
  type EnvPinApplyInput,
  type EnvPinPreviewInput,
  type EnvDefaultRuntimeInput,
  type EnvRunConfigIdInput,
  type EnvRunConfigDraft,
  type EnvRepairApplyInput,
  dapAttachInputSchema,
  dapControlSchema,
  dapDotnetLaunchInputSchema,
  dapDotnetStatusResultSchema,
  dapNativeLaunchInputSchema,
  dapNativeStatusResultSchema,
  dapEvaluateInputSchema,
  dapEvaluateResultSchema,
  dapFrameInputSchema,
  dapLaunchInputSchema,
  debugLaunchConfigsResultSchema,
  debugLaunchConfigRunInputSchema,
  type DebugLaunchConfigRunInput,
  dapFlutterLaunchInputSchema,
  dapFlutterCommandInputSchema,
  dapSessionIdSchema,
  dapSessionResultSchema,
  dapSessionsResultSchema,
  dapSetBreakpointsInputSchema,
  type DapFlutterLaunchInput,
  type DapFlutterCommandInput,
  ideEventSchema,
  ideOpenSessionInputSchema,
  idePositionSchema,
  ideQueryResultSchema,
  ideCompletionInputSchema,
  ideCompletionResultSchema,
  projectRefactorInputSchema,
  ideRenameInputSchema,
  ideRenameDiffInputSchema,
  ideRenameDiffResultSchema,
  ideRenamePlanInputSchema,
  ideRenamePlanResultSchema,
  ideRenameAppliedResultSchema,
  ideServersResultSchema,
  cloudPairConfirmSchema,
  hostedRequestSchema, hostedResultSchema,
  previewStartInputSchema,
  previewPointSchema, previewElementSchema, type PreviewPoint,
  previewStateSchema,
  type PreviewStartInput,
  type PreviewState,
  type CloudPairConfirm,
  ideCancelQueryInputSchema,
  ideDocumentChangeInputSchema,
  ideSessionIdSchema,
  ideSessionResultSchema,
  ideSessionsResultSchema,
  memoryAppendDailySchema,
  memoryDailyResultSchema,
  memoryFileResultSchema,
  memoryFilesResultSchema,
  memorySearchQuerySchema,
  memorySearchResultSchema,
  memoryStatusResultSchema,
  memoryManageInputSchema,
  memoryManageResultSchema,
  type MemoryManageInput,
  memoryUndoSchema,
  memoryWriteSchema,
  messagesResultSchema,
  redactionRulesResultSchema,
  redactionRulesSchema,
  searchProviderConfigSchema,
  searchProviderResultSchema,
  sessionsResultSchema,
  skillAgentSelectionSchema,
  skillCancelSchema,
  skillInstallSchema,
  skillMutationResultSchema,
  skillRunApiResultSchema,
  skillRunRequestSchema,
  skillSearchSchema,
  skillSecretSchema,
  skillResultSchema,
  skillsResultSchema,
  skillToggleSchema,
  skillUninstallSchema,
  telegramConfigureSchema,
  telegramPeerSchema,
  telegramStatusResultSchema,
  toolsResultSchema,
  tutorialCompletionSchema,
  tutorialStateResultSchema,
  workspaceChangedPayloadSchema,
  windowCloseRequestSchema,
  windowCloseStateInputSchema,
  windowEventSchema,
  windowFocusInputSchema,
  windowListResultSchema,
  windowMutationResultSchema,
  windowOpenInputSchema,
  windowOpenResultEnvelopeSchema,
  windowRevealInputSchema,
  windowSaveAllRequestSchema,
  windowSaveAllResultInputSchema,
  type WindowCloseRequest,
  type WindowEvent,
  type WindowSaveAllRequest,
  type WindowOpenInput,
  type WindowFocusInput,
  type WindowRevealInput,
  type WindowCloseStateInput,
  type WindowSaveAllResultInput,
  workspaceResultSchema,
  workspaceTrustResultSchema,
  workspaceTrustSetInputSchema,
  type WorkspaceTrustSetInput,
  runDetailResultSchema,
  runIdInputSchema,
  runListInputSchema,
  runListResultSchema,
  runTasksListInputSchema,
  runTasksResultSchema,
  runTaskRenameInputSchema,
  runTaskResultSchema,
  runTaskArchiveInputSchema,
  runTaskDeleteInputSchema,
  runLedgerPublishedEventSchema,
  checkpointReviewInputSchema,
  checkpointReviewResultSchema,
  checkpointRevertInputSchema,
  checkpointRevertResultSchema,
  runExportInputSchema,
  runExportResultSchema,
  providerDeleteResultSchema,
  providerIdSchema,
  providerModelSelectionSchema,
  providerVerificationResultSchema,
  updateProviderSchema,
  providerModelsResultSchema,
  previewProviderSchema,
  providerResultSchema,
  providersResultSchema,
  shellPreferencesPatchSchema,
  shellPreferencesResultSchema,
  type AppSettingsPatch,
  type AuthCredentials,
  type AuthEmailInput,
  type AuthOtpVerifyInput,
  type AuthPasswordResetConfirmInput,
  type UserProfilePatch,
  type ChatAbortInput,
  type ChatEvent,
  type ChatExportInput,
  type ChatEditInput,
  type ChatNoticeInput,
  type ChatRegenerateInput,
  type ChatSelectBranchInput,
  type ChatSearchQuery,
  type ChannelControl,
  type CronPreviewRequest,
  type GatewayEvent,
  type ResetAppInput,
  type ScheduleCancel,
  type ScheduleDraft,
  type ScheduleId,
  type ScheduleUpdate,
  type SessionArchive,
  type SessionId,
  type SessionRename,
  type ChatSendInput,
  type ComputerUseControl,
  type ComputerUseForgetSkill,
  type ComputerUseGuide,
  type ComputerUseSettingsPatch,
  type ComputerUseTask,
  type BatchConfirmationRequest,
  type BatchConfirmationResponse,
  type ConfirmationRequest,
  type ConfirmationResponse,
  type DapAttachInput,
  type DapControl,
  type DapDotnetLaunchInput,
  type DapEvaluateInput,
  type DapNativeLaunchInput,
  type DapFrameInput,
  type DapLaunchInput,
  type DapSessionId,
  type DapSetBreakpointsInput,
  type IdeOpenSessionInput,
  type IdeCancelQueryInput,
  type BuildRun,
  type IdeCompletionInput,
  type ProjectRefactorInput,
  type IdeRenameInput,
  type IdeDocumentChangeInput,
  type IdePosition,
  type IdeSessionId,
  type MemoryAppendDailyInput,
  type MemorySearchQuery,
  type MemoryUndoInput,
  type MemoryWriteInput,
  type RedactionRules,
  type SearchProviderConfig,
  runActionInputSchema,
  runActionResultSchema,
  type RunActionInput,
  type RunIdInput,
  type RunListInput,
  type RunTasksListInput,
  type RunTaskRenameInput,
  type RunTaskArchiveInput,
  type RunTaskDeleteInput,
  type RunLedgerPublishedEvent,
  type CheckpointReviewInput,
  type CheckpointReviewResult,
  type CheckpointRevertInput,
  type RunExportInput,
  type SkillAgentSelectionInput,
  type SkillCancelInput,
  type SkillInstallInput,
  type SkillRunRequest,
  type SkillSearchInput,
  type SkillSecretInput,
  type SkillToggleInput,
  type SkillUninstallInput,
  type TelegramConfigureInput,
  type TelegramPeerInput,
  type TutorialCompletion,
  type CreateProviderInput,
  codeEventSchema,
  codeFsCreateInputSchema,
  codeCreateProjectResultSchema,
  projectCreationsResultSchema,
  projectCreationIdInputSchema,
  projectCreationMutationResultSchema,
  codeTestSuitesResultSchema,
  ctestCancelResultSchema,
  ctestDiscoveryInputSchema,
  ctestDiscoveryResultSchema,
  ctestRunInputSchema,
  ctestRunResultSchema,
  ctestRunSchema,
  ctestStateResultSchema,
  type CtestDiscoveryInput,
  type CtestRunInput,
  testRunStartInputSchema,
  testRunStartResultSchema,
  testRunStateResultSchema,
  testRunCancelResultSchema,
  testCancelSuiteResultSchema,
  testConcurrencyResultSchema,
  testRunSchema,
  type TestRunContract,
  buildStartInputSchema,
  buildStartResultSchema,
  buildStateResultSchema,
  buildCancelResultSchema,
  buildRunSchema,
  buildProfileResultSchema,
  buildArtifactsResultSchema,
  buildRevealInputSchema,
  buildRevealResultSchema,
  signingStatusInputSchema,
  signingStatusResultSchema,
  signingRequestSchema,
  signingSignResultSchema,
  buildEnvStatusInputSchema,
  buildEnvStatusResultSchema,
  codeProjectsResultSchema,
  codeFsCreateProjectInputSchema,
  codeCloneResultSchema,
  codeFsCloneInputSchema,
  codeFsEntryMutationResultSchema,
  codeFsListInputSchema,
  codeFsListResultSchema,
  codeFsMoveInputSchema,
  codeFsPathInputSchema,
  codeInspectResultSchema,
  codeFsReadResultSchema,
  codeFsRenameInputSchema,
  codeFsSearchInputSchema,
  codeFsWriteInputSchema,
  codeFsWriteResultSchema,
  codeOpenFolderInputSchema,
  codeSearchResultSchema,
  codeStateResultSchema,
  codeUiStateInputSchema,
  codeUiStateResultSchema,
  codeWorkspaceIdSchema,
  type CodeFsCreateInput,
  type CodeFsCreateProjectInput,
  type CodeFsCloneInput,
  type CodeFsListInput,
  type CodeFsMoveInput,
  type CodeFsPathInput,
  type CodeFsRenameInput,
  type CodeFsSearchInput,
  type CodeFsWriteInput,
  type CodeOpenFolderInput,
  type CodeUiStateInput,
  type CodeWorkspaceId,
  remoteWorkspaceInputSchema,
  remoteLanguageInputSchema,
  remoteLanguageResultSchema,
  remoteFilesInputSchema,
  remoteFilesResultSchema,
  codeTermCreateInputSchema,
  codeTermEventSchema,
  codeTermExecInputSchema,
  codeTermExecOutcomeResultSchema,
  codeTermResizeInputSchema,
  codeTermSessionIdInputSchema,
  codeTermSessionResultSchema,
  codeTermStateResultSchema,
  codeTermWriteInputSchema,
  type CodeTermCreateInput,
  type CodeTermExecInput,
  type CodeTermResizeInput,
  type CodeTermSessionIdInput,
  type CodeTermWriteInput,
  codeGitBranchNameInputSchema,
  codeGitBranchesResultSchema,
  codeGitCheckoutInputSchema,
  codeGitCommitInputSchema,
  codeGitAmendInputSchema,
  codeGitResetInputSchema,
  codeGitRemotesResultSchema,
  codeGitOperationResultSchema,
  codeGitAbortOperationInputSchema,
  codeGitContinueOperationInputSchema,
  codeGitCherryPickInputSchema,
  codeGitRemoteAddInputSchema,
  codeGitRemoteRemoveInputSchema,
  codeGitRemoteRenameInputSchema,
  codeGitRemoteSetUrlInputSchema,
  codeGitBranchSetUpstreamInputSchema,
  codeGitPushInputSchema,
  codeGitDeleteBranchInputSchema,
  codeGitRenameBranchInputSchema,
  codeGitStashListResultSchema,
  codeGitStashDropInputSchema,
  codeGitDiscardStateResultSchema,
  codeGitRecoverDiscardApiResultSchema,
  codeGitDiffInputSchema,
  codeGitDiffResultSchema,
  codeGitEventSchema,
  codeGitLogInputSchema,
  codeGitLogResultSchema,
  codeGitPathsInputSchema,
  codeGitStatusResultSchema,
  githubAccountsResultSchema,
  type CodeGitBranchNameInput,
  type CodeGitCheckoutInput,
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
  type CodeGitStashDropInput,
  type CodeGitDeleteBranchInput,
  type CodeGitRenameBranchInput,
  type CodeGitDiffInput,
  type CodeGitEvent,
  type CodeGitLogInput,
  type CodeGitPathsInput,
  codeTaskEventSchema,
  codeTaskIdInputSchema,
  codeRunFileInputSchema,
  codeNotebookInputSchema,
  codeNotebookResultSchema,
  codeInlineCompletionResultSchema,
  codeFormatInputSchema,
  codeFormatResultSchema,
  codeLintInputSchema,
  codeLintCancelInputSchema,
  codeLintResultSchema,
  codeTaskRunIdInputSchema,
  codeTaskRunResultSchema,
  desktopLibraryInput, desktopLibraryResult,
  codeTasksStateResultSchema,
  type CodeTaskIdInput,
  type CodeRunFileInput,
  type CodeTaskRunIdInput,
  androidStatusResultSchema,
  androidSdkListResultSchema,
  androidSdkPlanInputSchema,
  androidSdkPlanResultSchema,
  androidSdkInstallInputSchema,
  androidSdkInstallResultSchema,
  androidSdkCancelInputSchema,
  androidSdkCancelResultSchema,
  androidDevicesResultSchema,
  androidBuildInputSchema,
  androidBuildResultSchema,
  androidInstallApkInputSchema,
  androidInstallApkResultSchema,
  androidLaunchInputSchema,
  androidLaunchResultSchema,
  androidLogcatInputSchema,
  androidLogcatResultSchema,
  androidVirtualStatusResultSchema,
  androidAvdCreateInputSchema,
  androidAvdCreateResultSchema,
  androidAvdDeleteInputSchema,
  androidAvdDeleteResultSchema,
  androidEmulatorInputSchema,
  androidEmulatorResultSchema,
  androidEmulatorStopResultSchema,
  androidPairInputSchema, androidPairResultSchema, type AndroidPairInput,
  androidProfileInputSchema, androidProfileResultSchema, type AndroidProfileInput,
  androidInteractInputSchema,
  androidScreenshotInputSchema,
  androidScreenshotResultSchema,
  androidFlutterStatusResultSchema,
  androidFlutterStateResultSchema,
  flutterRunInputSchema,
  androidFlutterRunResultSchema,
  flutterCommandInputSchema,
  androidFlutterCommandResultSchema,
  managedEmulatorSchema,
  flutterRunStateSchema,
  type AndroidAvdCreateInput,
  type AndroidAvdDeleteInput,
  type AndroidEmulatorInput,
  type AndroidInteractInput,
  type AndroidScreenshotInput,
  type FlutterRunInput,
  type FlutterCommandInput,
  type AndroidSdkPlanInput,
  type AndroidSdkInstallInput,
  type AndroidBuildInput,
  type AndroidInstallApkInput,
  type AndroidLaunchInput,
  type AndroidLogcatInput,
  codeChatEventSchema,
  codeChatMessageListResultSchema,
  codeChatModelsResultSchema,
  codeChatSendInputSchema,
  codeChatSendResultSchema,
  codeChatSessionIdInputSchema,
  codeChatSessionListResultSchema,
  codeChatSessionResultSchema,
  codeBuildContextInputSchema,
  codeBuildContextResultOkSchema,
  codeRepoMapResultOkSchema,
  codeRepoMapRefreshInputSchema,
  codePatchInputSchema,
  codePatchApplyInputSchema,
  designerCapabilitiesResultSchema,
  designerDocumentResultSchema,
  designerSaveResultSchema,
  designerCloseResultSchema,
  designerOpenInputSchema,
  designerEditInputSchema,
  designerDocumentIdInputSchema,
  designerSaveInputSchema,
  designerCloseInputSchema,
  type DesignerCloseInput,
  type DesignerOpenInput,
  type DesignerEditInput,
  type DesignerDocumentIdInput,
  type DesignerSaveInput,
  codePatchIdInputSchema,
  codePatchReviewInputSchema,
  type CodePatchReviewInput,
  codePatchFileInputSchema,
  codePatchListInputSchema,
  codePatchUndoInputSchema,
  codePatchUndoResultEnvelopeSchema,
  codeAIContextRequestSchema,
  codeAIContextResultSchema,
  codeAIActionInputSchema,
  codeAIActionResultEnvelopeSchema,
  codePatchPreviewResultSchema,
  codePatchApplyResultOkSchema,
  codePatchHunkReviewResultSchema,
  codePatchHunkReviewInputSchema,
  codePatchHunkDecisionInputSchema,
  codePatchHunkApplyInputSchema,
  codePatchListResultSchema,
  codePatchGetResultSchema,
  codeAgentStartInputSchema,
  codeAgentStartResultOkSchema,
  codeAgentTurnIdInputSchema,
  codeAgentSetPermissionInputSchema,
  codeAgentPermissionResultSchema,
  codeAgentAuditListInputSchema,
  codeAgentAuditResultOkSchema,
  codeAgentEventSchema,
  codeSettingsPatchSchema,
  codeSettingsResultSchema,
  type CodeAgentStartInput,
  type CodeAgentTurnIdInput,
  type CodeAgentSetPermissionInput,
  type CodeAgentAuditListInput,
  type CodeSettingsPatch,
  type CodeChatEvent,
  type CodeChatSendInput,
  type CodeChatSessionIdInput,
  type CodeBuildContextInput,
  type CodeRepoMapRefreshInput,
  type CodePatchInput,
  type CodePatchApplyInput,
  type CodePatchHunkApplyInput,
  type CodePatchHunkDecisionInput,
  type CodePatchHunkReviewInput,
  type CodePatchIdInput,
  type CodePatchListInput,
  type DesktopApi,
  type ProviderModelSelection,
  type PreviewProviderInput,
  type UpdateProviderInput,
  type ShellPreferencesPatch,
  type AdobeProbeInput,
  type ResolveProbeInput,
  type ResolveRunInput
} from '@openassist/shared-contracts'
import { z } from 'zod'
import type { WorkspaceChangedPayload } from '@openassist/shared-contracts'

const sessionUuidSchema = z.uuid()

// The close handshake's renderer-side responder. When NO app surface is mounted
// (the auth gate renders instead of the shell), nothing can be unsaved — the
// preload answers the close request itself with dirtyCount 0, or the window
// would hang open for the full 15s timeout and then be REFUSED. The listener is
// registered at preload load so the responder works at the gate too.
let closeRequestResponder: ((request: WindowCloseRequest) => void) | null = null
const closeRequestHandler = (_event: IpcRendererEvent, payload: unknown): void => {
  const validated = windowCloseRequestSchema.safeParse(payload)
  if (!validated.success) return
  const current = closeRequestResponder
  if (current === null) {
    void ipcRenderer.invoke(IPC_CHANNELS.windowsCloseState, {
      requestId: validated.data.requestId,
      dirtyCount: 0
    }).catch(() => undefined)
    return
  }
  current(validated.data)
}
ipcRenderer.on(IPC_CHANNELS.windowsCloseRequest, closeRequestHandler)

const invalidCredentialsResult = (): Awaited<ReturnType<DesktopApi['auth']['signInWithPassword']>> =>
  authPasswordResultSchema.parse({
    ok: false,
    error: { code: 'E-AUTH-INVALID', message: 'Enter an email address and a password of at least 8 characters.' }
  })

const desktopApi: DesktopApi = Object.freeze({
  projectSetup: Object.freeze({
    onOpenReview: (listener: () => void) => {
      const handler = (): void => listener()
      ipcRenderer.on(PROJECT_SETUP_CHANNELS.openReview, handler)
      return () => { ipcRenderer.removeListener(PROJECT_SETUP_CHANNELS.openReview, handler) }
    },
    pending: async (input: Parameters<ProjectSetupApi['pending']>[0]) => projectPendingResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.pending, projectSetupPlanInputSchema.parse(input))),
    defer: async (input: Parameters<ProjectSetupApi['defer']>[0]) => projectPendingResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.defer, projectSetupDeferSchema.parse(input))),
    removePending: async (input: Parameters<ProjectSetupApi['removePending']>[0]) => projectPendingResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.removePending, projectPendingRemoveSchema.parse(input))),
    plan: async (input: Parameters<ProjectSetupApi['plan']>[0]) => projectSetupResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.plan, projectSetupPlanInputSchema.parse(input))),
    approve: async (input: Parameters<ProjectSetupApi['approve']>[0]) => projectSetupResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.approve, projectSetupApproveInputSchema.parse(input))),
    status: async (input: Parameters<ProjectSetupApi['status']>[0]) => projectSetupResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.status, projectSetupIdInputSchema.parse(input))),
    cancel: async (input: Parameters<ProjectSetupApi['cancel']>[0]) => projectSetupResultSchema.parse(await ipcRenderer.invoke(PROJECT_SETUP_CHANNELS.cancel, projectSetupIdInputSchema.parse(input)))
  }),
  app: Object.freeze({
    copyText: async (text: string) => typeof text === 'string' && text.length <= 4_194_304 &&
      (await ipcRenderer.invoke(IPC_CHANNELS.appCopyText, text)) === true,
    getInfo: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appGetInfo)
      return appInfoResultSchema.parse(response)
    },
    getSettings: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appSettingsGet)
      return appSettingsResultSchema.parse(response)
    },
    updateSettings: async (patch: AppSettingsPatch) => {
      const validated = appSettingsPatchSchema.parse(patch)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appSettingsUpdate, validated)
      return appSettingsResultSchema.parse(response)
    },
    checkUpdates: async (action: 'check' | 'status' | 'download' | 'install' = 'check') => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appCheckUpdates, action)
      return updateCheckResultSchema.parse(response)
    },
    openLogs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appOpenLogs)
      return emptyOkResultSchema.parse(response)
    },
    exportLogs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appExportLogs)
      return logsExportApiResultSchema.parse(response)
    },
    reset: async (input: ResetAppInput) => {
      const validated = resetAppSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appReset, validated)
      return emptyOkResultSchema.parse(response)
    },
    openExternal: async (url: string) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appOpenExternal, url)
      return emptyOkResultSchema.parse(response)
    },
    checkpointCleanupPreview: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appCheckpointCleanupPreview)
      return checkpointCleanupPreviewResultSchema.parse(response)
    },
    checkpointCleanup: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appCheckpointCleanup)
      return emptyOkResultSchema.parse(response)
    }
  }),
  chat: Object.freeze({
    listSessionsPage: async (input: SessionsPageInput = {}) => sessionsPageResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.chatListSessionsPage, sessionsPageInputSchema.parse(input))),
    listMessagesPage: async (input: MessagesPageInput) => messagesPageResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.chatListMessagesPage, messagesPageInputSchema.parse(input))),
    listSessions: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatListSessions)
      return sessionsResultSchema.parse(response)
    },
    listArchivedSessions: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatListArchivedSessions)
      return sessionsResultSchema.parse(response)
    },
    listMessages: async (sessionId: string) => {
      const validatedSessionId = sessionUuidSchema.parse(sessionId)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.chatListMessages,
        validatedSessionId
      )
      return messagesResultSchema.parse(response)
    },
    send: async (input: ChatSendInput) => {
      const validatedInput = chatSendSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatSend, validatedInput)
      return chatStartResultSchema.parse(response)
    },
    abort: async (input: ChatAbortInput) => {
      const validatedInput = chatAbortSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatAbort, validatedInput)
      return chatAbortResultSchema.parse(response)
    },
    renameSession: async (input: SessionRename) => {
      const validated = sessionRenameSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatRenameSession, validated)
      return sessionResultSchema.parse(response)
    },
    deleteSession: async (input: SessionId) => {
      const validated = sessionIdObjectSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatDeleteSession, validated)
      return sessionMutationResultSchema.parse(response)
    },
    archiveSession: async (input: SessionArchive) => {
      const validated = sessionArchiveSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatArchiveSession, validated)
      return sessionResultSchema.parse(response)
    },
    search: async (input: ChatSearchQuery) => {
      const validated = chatSearchSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatSearch, validated)
      return chatSearchResultSchema.parse(response)
    },
    exportSession: async (input: ChatExportInput) => {
      const validated = chatExportSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatExport, validated)
      return chatExportApiResultSchema.parse(response)
    },
    regenerate: async (input: ChatRegenerateInput) => {
      const validated = chatRegenerateSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatRegenerate, validated)
      return chatStartResultSchema.parse(response)
    },
    edit: async (input: ChatEditInput) => {
      const validated = chatEditSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatEdit, validated)
      return chatStartResultSchema.parse(response)
    },
    selectBranch: async (input: ChatSelectBranchInput) => {
      const validated = chatSelectBranchSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatSelectBranch, validated)
      return messagesResultSchema.parse(response)
    },
    appendNotice: async (input: ChatNoticeInput) => {
      const validated = chatNoticeSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatAppendNotice, validated)
      return messagesResultSchema.parse(response)
    },
    onEvent: (listener: (event: ChatEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = chatEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.chatEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.chatEvent, handler)
      }
    }
  }),
  profile: Object.freeze({
    get: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.profileGet)
      return userProfileResultSchema.parse(response)
    },
    update: async (patch: UserProfilePatch) => {
      const validated = userProfilePatchSchema.parse(patch)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.profileUpdate, validated)
      return userProfileResultSchema.parse(response)
    }
  }),
  workspace: Object.freeze({
    get: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceGet)
      return workspaceResultSchema.parse(response)
    },
    choose: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceChoose)
      return workspaceResultSchema.parse(response)
    },
    clear: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceClear)
      return workspaceResultSchema.parse(response)
    },
    onChanged: (listener: (payload: WorkspaceChangedPayload) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = workspaceChangedPayloadSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.workspaceChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.workspaceChanged, handler)
      }
    },
    trustGet: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceTrustGet)
      return workspaceTrustResultSchema.parse(response)
    },
    trustSet: async (input: WorkspaceTrustSetInput) => {
      const validated = workspaceTrustSetInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceTrustSet, validated)
      return workspaceTrustResultSchema.parse(response)
    }
  }),
  window: Object.freeze({
    getState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowsList)
      return windowListResultSchema.parse(response)
    },
    openNew: async (input: WindowOpenInput) => {
      const validated = windowOpenInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowsOpenNew, validated)
      return windowOpenResultEnvelopeSchema.parse(response)
    },
    focus: async (input: WindowFocusInput) => {
      const validated = windowFocusInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowsFocus, validated)
      return windowMutationResultSchema.parse(response)
    },
    reveal: async (input: WindowRevealInput) => {
      const validated = windowRevealInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowsReveal, validated)
      return windowMutationResultSchema.parse(response)
    },
    onEvent: (listener: (event: WindowEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = windowEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.windowsEvent, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.windowsEvent, handler)
    },
    onCloseRequest: (listener: (request: WindowCloseRequest) => void) => {
      closeRequestResponder = listener
      return () => { closeRequestResponder = null }
    },
    respondCloseState: async (input: WindowCloseStateInput) => {
      const validated = windowCloseStateInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowsCloseState, validated)
      return windowMutationResultSchema.parse(response)
    },
    onSaveAllRequest: (listener: (request: WindowSaveAllRequest) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = windowSaveAllRequestSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.windowsSaveAllRequest, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.windowsSaveAllRequest, handler)
    },
    respondSaveAll: async (input: WindowSaveAllResultInput) => {
      const validated = windowSaveAllResultInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowsSaveAllResult, validated)
      return windowMutationResultSchema.parse(response)
    },
    minimize: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowMinimize)
      return windowMutationResultSchema.parse(response)
    },
    maximizeToggle: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowMaximizeToggle)
      return windowMutationResultSchema.parse(response)
    },
    close: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.windowClose)
      return windowMutationResultSchema.parse(response)
    },
    onMaximizeState: (listener: (maximized: boolean) => void) => {
      const handler = (_event: IpcRendererEvent, maximized: boolean): void => listener(maximized)
      ipcRenderer.on(IPC_CHANNELS.windowMaximizeState, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.windowMaximizeState, handler)
    }
  }),
  runs: Object.freeze({
    action: async (input: RunActionInput) => {
      const validated = runActionInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsAction, validated)
      return runActionResultSchema.parse(response)
    },
    listTasks: async (input?: RunTasksListInput) => {
      const validated = runTasksListInputSchema.parse(input ?? {})
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsListTasks, validated)
      return runTasksResultSchema.parse(response)
    },
    renameTask: async (input: RunTaskRenameInput) => {
      const validated = runTaskRenameInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsRenameTask, validated)
      return runTaskResultSchema.parse(response)
    },
    archiveTask: async (input: RunTaskArchiveInput) => {
      const validated = runTaskArchiveInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsArchiveTask, validated)
      return runTaskResultSchema.parse(response)
    },
    deleteTask: async (input: RunTaskDeleteInput) => {
      const validated = runTaskDeleteInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsDeleteTask, validated)
      return emptyOkResultSchema.parse(response)
    },
    list: async (input?: RunListInput) => {
      const validated = runListInputSchema.parse(input ?? {})
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsList, validated)
      return runListResultSchema.parse(response)
    },
    get: async (input: RunIdInput) => {
      const validated = runIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsGet, validated)
      return runDetailResultSchema.parse(response)
    },
    reviewCheckpoint: async (input: CheckpointReviewInput): Promise<CheckpointReviewResult> => {
      const validated = checkpointReviewInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsReviewCheckpoint, validated)
      return checkpointReviewResultSchema.parse(response)
    },
    revertCheckpoint: async (input: CheckpointRevertInput) => {
      const validated = checkpointRevertInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsRevertCheckpoint, validated)
      return checkpointRevertResultSchema.parse(response)
    },
    export: async (input: RunExportInput) => {
      const validated = runExportInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.runsExport, validated)
      return runExportResultSchema.parse(response)
    },
    onEvent: (listener: (event: RunLedgerPublishedEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = runLedgerPublishedEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.runsEvent, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.runsEvent, handler)
    }
  }),
  tools: Object.freeze({
    list: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.toolsList)
      return toolsResultSchema.parse(response)
    }
  }),
  search: Object.freeze({
    get: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.searchProviderGet)
      return searchProviderResultSchema.parse(response)
    },
    set: async (config: SearchProviderConfig) => {
      const validatedConfig = searchProviderConfigSchema.parse(config)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.searchProviderSet, validatedConfig)
      return searchProviderResultSchema.parse(response)
    },
    clear: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.searchProviderClear)
      return searchProviderResultSchema.parse(response)
    }
  }),
  browser: Object.freeze({
    status: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.browserStatus)
      return browserStatusResultSchema.parse(response)
    },
    close: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.browserClose)
      return browserStatusResultSchema.parse(response)
    }
  }),
  memory: Object.freeze({
    manage: async (input: MemoryManageInput) => {
      const validated = memoryManageInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryManage, validated)
      return memoryManageResultSchema.parse(response)
    },
    list: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryList)
      return memoryFilesResultSchema.parse(response)
    },
    write: async (input: MemoryWriteInput) => {
      const validatedInput = memoryWriteSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryWrite, validatedInput)
      return memoryFileResultSchema.parse(response)
    },
    undo: async (input: MemoryUndoInput) => {
      const validatedInput = memoryUndoSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryUndo, validatedInput)
      return memoryFileResultSchema.parse(response)
    },
    search: async (query: MemorySearchQuery) => {
      const validatedQuery = memorySearchQuerySchema.parse(query)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memorySearch, validatedQuery)
      return memorySearchResultSchema.parse(response)
    },
    status: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryStatus)
      return memoryStatusResultSchema.parse(response)
    },
    today: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryDailyToday)
      return memoryDailyResultSchema.parse(response)
    },
    appendDaily: async (input: MemoryAppendDailyInput) => {
      const validatedInput = memoryAppendDailySchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryAppendDaily, validatedInput)
      return memoryDailyResultSchema.parse(response)
    },
    getRedactions: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memoryGetRedactions)
      return redactionRulesResultSchema.parse(response)
    },
    setRedactions: async (rules: RedactionRules) => {
      const validatedRules = redactionRulesSchema.parse(rules)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.memorySetRedactions, validatedRules)
      return redactionRulesResultSchema.parse(response)
    }
  }),
  tutorial: Object.freeze({
    get: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.tutorialGet)
      return tutorialStateResultSchema.parse(response)
    },
    setCompletion: async (completion: TutorialCompletion) => {
      const validatedCompletion = tutorialCompletionSchema.parse(completion)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.tutorialSetCompletion,
        validatedCompletion
      )
      return tutorialStateResultSchema.parse(response)
    }
  }),
  gateway: Object.freeze({
    health: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.gatewayHealth)
      return gatewayHealthResultSchema.parse(response)
    },
    restart: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.gatewayRestart)
      return gatewayHealthResultSchema.parse(response)
    },
    onEvent: (listener: (event: GatewayEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = gatewayEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.gatewayEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.gatewayEvent, handler)
      }
    }
  }),
  channels: Object.freeze({
    list: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.channelsList)
      return channelsResultSchema.parse(response)
    },
    start: async (input: ChannelControl) => {
      const validatedInput = channelControlSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.channelsStart, validatedInput)
      return channelControlResultSchema.parse(response)
    },
    stop: async (input: ChannelControl) => {
      const validatedInput = channelControlSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.channelsStop, validatedInput)
      return channelControlResultSchema.parse(response)
    },
    restart: async (input: ChannelControl) => {
      const validatedInput = channelControlSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.channelsRestart, validatedInput)
      return channelControlResultSchema.parse(response)
    }
  }),
  telegram: Object.freeze({
    getStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.telegramGetStatus)
      return telegramStatusResultSchema.parse(response)
    },
    configure: async (input: TelegramConfigureInput) => {
      const validated = telegramConfigureSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.telegramConfigure, validated)
      return telegramStatusResultSchema.parse(response)
    },
    startPairing: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.telegramStartPairing)
      return telegramStatusResultSchema.parse(response)
    },
    disconnect: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.telegramDisconnect)
      return telegramStatusResultSchema.parse(response)
    },
    addAllowlist: async (input: TelegramPeerInput) => {
      const validated = telegramPeerSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.telegramAddAllowlist, validated)
      return telegramStatusResultSchema.parse(response)
    },
    removeAllowlist: async (input: TelegramPeerInput) => {
      const validated = telegramPeerSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.telegramRemoveAllowlist, validated)
      return telegramStatusResultSchema.parse(response)
    }
  }),
  schedules: Object.freeze({
    list: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesList)
      return schedulesResultSchema.parse(response)
    },
    previewCron: async (input: CronPreviewRequest) => {
      const validatedInput = cronPreviewRequestSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.schedulesPreviewCron,
        validatedInput
      )
      return cronPreviewResultSchema.parse(response)
    },
    create: async (input: ScheduleDraft) => {
      const validatedInput = scheduleDraftSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesCreate, validatedInput)
      return scheduleResultSchema.parse(response)
    },
    update: async (input: ScheduleUpdate) => {
      const validatedInput = scheduleUpdateSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesUpdate, validatedInput)
      return scheduleResultSchema.parse(response)
    },
    delete: async (input: ScheduleId) => {
      const validatedInput = scheduleIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesDelete, validatedInput)
      return scheduleMutationResultSchema.parse(response)
    },
    runNow: async (input: ScheduleId) => {
      const validatedInput = scheduleIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesRunNow, validatedInput)
      return scheduleResultSchema.parse(response)
    },
    listRuns: async (input: ScheduleId) => {
      const validatedInput = scheduleIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesListRuns, validatedInput)
      return scheduleRunsResultSchema.parse(response)
    },
    cancelRun: async (input: ScheduleCancel) => {
      const validatedInput = scheduleCancelSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.schedulesCancelRun, validatedInput)
      return scheduleMutationResultSchema.parse(response)
    }
  }),
  heartbeat: Object.freeze({
    get: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.heartbeatGet)
      return heartbeatResultSchema.parse(response)
    },
    setEnabled: async (enabled: boolean) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.heartbeatSetEnabled, z.boolean().parse(enabled))
      return heartbeatResultSchema.parse(response)
    }
  }),
  integrations: Object.freeze({
    manage: async (input: IntegrationInput) => integrationResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.integrations, integrationInputSchema.parse(input)))
  }),
  skills: Object.freeze({
    list: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsList)
      return skillsResultSchema.parse(response)
    },
    search: async (input: SkillSearchInput) => {
      const validatedInput = skillSearchSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsSearch, validatedInput)
      return skillsResultSchema.parse(response)
    },
    install: async (input: SkillInstallInput) => {
      const validatedInput = skillInstallSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsInstall, validatedInput)
      return skillResultSchema.parse(response)
    },
    uninstall: async (input: SkillUninstallInput) => {
      const validatedInput = skillUninstallSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsUninstall, validatedInput)
      return skillMutationResultSchema.parse(response)
    },
    toggle: async (input: SkillToggleInput) => {
      const validatedInput = skillToggleSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsToggle, validatedInput)
      return skillResultSchema.parse(response)
    },
    configureEnv: async (input: SkillSecretInput) => {
      const validatedInput = skillSecretSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsConfigureEnv, validatedInput)
      return skillResultSchema.parse(response)
    },
    selectAgent: async (input: SkillAgentSelectionInput) => {
      const validatedInput = skillAgentSelectionSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsSelectAgent, validatedInput)
      return skillResultSchema.parse(response)
    },
    run: async (input: SkillRunRequest) => {
      const validatedInput = skillRunRequestSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsRun, validatedInput)
      return skillRunApiResultSchema.parse(response)
    },
    cancel: async (input: SkillCancelInput) => {
      const validatedInput = skillCancelSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.skillsCancel, validatedInput)
      return skillMutationResultSchema.parse(response)
    }
  }),
  approvals: Object.freeze({
    respond: async (response: ConfirmationResponse) => {
      const validatedResponse = confirmationResponseSchema.parse(response)
      const result: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.approvalRespond,
        validatedResponse
      )
      return approvalResponseResultSchema.parse(result)
    },
    onRequest: (listener: (request: ConfirmationRequest) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = confirmationRequestSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.approvalRequest, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.approvalRequest, handler)
      }
    },
    respondBatch: async (response: BatchConfirmationResponse) => {
      const validatedResponse = batchConfirmationResponseSchema.parse(response)
      const result: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.approvalBatchRespond,
        validatedResponse
      )
      return approvalResponseResultSchema.parse(result)
    },
    onBatchRequest: (listener: (request: BatchConfirmationRequest) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = batchConfirmationRequestSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.approvalBatchRequest, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.approvalBatchRequest, handler)
      }
    }
  }),
  permissions: Object.freeze({
    listGrants: async (input?: PermissionGrantsListInput) => {
      const validatedInput = permissionGrantsListInputSchema.parse(input ?? {})
      const result: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.permissionsListGrants,
        validatedInput
      )
      return permissionGrantsResultSchema.parse(result)
    },
    revokeGrant: async (input: PermissionGrantRevokeInput) => {
      const validatedInput = permissionGrantRevokeInputSchema.parse(input)
      const result: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.permissionsRevokeGrant,
        validatedInput
      )
      return permissionGrantsResultSchema.parse(result)
    },
    listDecisions: async (input: PermissionDecisionsListInput) => {
      const validatedInput = permissionDecisionsListInputSchema.parse(input)
      const result: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.permissionsListDecisions,
        validatedInput
      )
      return permissionDecisionsResultSchema.parse(result)
    }
  }),
  providers: Object.freeze({
    onChanged: (listener: () => void) => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC_CHANNELS.providersChanged, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.providersChanged, handler) }
    },
    list: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providersList)
      return providersResultSchema.parse(response)
    },
    create: async (input: CreateProviderInput) => {
      const validatedInput = createProviderSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.providersCreate,
        validatedInput
      )
      return providerResultSchema.parse(response)
    },
    update: async (input: UpdateProviderInput) => {
      const validatedInput = updateProviderSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.providersUpdate,
        validatedInput
      )
      return providerResultSchema.parse(response)
    },
    delete: async (id: string) => {
      const validatedId = providerIdSchema.parse(id)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.providersDelete,
        validatedId
      )
      return providerDeleteResultSchema.parse(response)
    },
    discoverModels: async (id: string) => {
      const validatedId = providerIdSchema.parse(id)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.providersDiscoverModels,
        validatedId
      )
      return providerModelsResultSchema.parse(response)
    },
    preview: async (input: PreviewProviderInput) => {
      const validated = previewProviderSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providersPreview, validated)
      return providerModelsResultSchema.parse(response)
    },
    verifyModel: async (selection: ProviderModelSelection) => {
      const validatedSelection = providerModelSelectionSchema.parse(selection)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.providersVerifyModel,
        validatedSelection
      )
      return providerVerificationResultSchema.parse(response)
    },
    setDefaultModel: async (selection: ProviderModelSelection) => {
      const validatedSelection = providerModelSelectionSchema.parse(selection)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.providersSetDefaultModel,
        validatedSelection
      )
      return providerResultSchema.parse(response)
    }
  }),
  preferences: Object.freeze({
    getShell: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.preferencesGetShell)
      return shellPreferencesResultSchema.parse(response)
    },
    updateShell: async (patch: ShellPreferencesPatch) => {
      const validatedPatch = shellPreferencesPatchSchema.parse(patch)
      const response: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.preferencesUpdateShell,
        validatedPatch
      )
      return shellPreferencesResultSchema.parse(response)
    }
  }),
  auth: Object.freeze({
    getStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authGetStatus)
      return authStatusResultSchema.parse(response)
    },
    signInWithGoogle: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authSignInWithGoogle)
      return authStatusResultSchema.parse(response)
    },
    signInWithPassword: async (credentials: AuthCredentials) => {
      // Invalid input is a structured failure, not a thrown zod error: a rejected
      // promise crosses IPC as an opaque string and the UI has nothing to render.
      const validated = authCredentialsSchema.safeParse(credentials)
      if (!validated.success) return invalidCredentialsResult()
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authSignInWithPassword, validated.data)
      return authPasswordResultSchema.parse(response)
    },
    signUpWithPassword: async (credentials: AuthCredentials) => {
      const validated = authCredentialsSchema.safeParse(credentials)
      if (!validated.success) return invalidCredentialsResult()
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authSignUpWithPassword, validated.data)
      return authPasswordResultSchema.parse(response)
    },
    signOut: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authSignOut)
      return authStatusResultSchema.parse(response)
    },
    resendConfirmation: async (input: AuthEmailInput) => {
      const validated = authEmailInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authResendConfirmation, validated)
      return authActionResultSchema.parse(response)
    },
    requestPasswordReset: async (input: AuthEmailInput) => {
      const validated = authEmailInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authRequestPasswordReset, validated)
      return authActionResultSchema.parse(response)
    },
    verifyEmailOtp: async (input: AuthOtpVerifyInput) => {
      const validated = authOtpVerifySchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authVerifyEmailOtp, validated)
      return authPasswordResultSchema.parse(response)
    },
    startPasswordReset: async (input: AuthEmailInput) => {
      const validated = authEmailInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authStartPasswordReset, validated)
      return authActionResultSchema.parse(response)
    },
    confirmPasswordReset: async (input: AuthPasswordResetConfirmInput) => {
      const validated = authPasswordResetConfirmSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authConfirmPasswordReset, validated)
      return authPasswordResultSchema.parse(response)
    },
    changeEmail: async (input: AuthEmailInput) => {
      const validated = authEmailInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.authChangeEmail, validated)
      return authActionResultSchema.parse(response)
    },
    onEvent: (listener: (status: ReturnType<typeof authStatusResultSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = authStatusResultSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.authEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.authEvent, handler)
      }
    }
  }),
  operatorMic: Object.freeze({
    languages: async () => micLanguagesSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.operatorMicLanguages)),
    transcribe: async (input: MicInput) => micResultSchema.parse(
      await ipcRenderer.invoke(IPC_CHANNELS.operatorMicTranscribe, micInputSchema.parse(input))
    )
  }),
  computerUse: Object.freeze({
    getStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseGetStatus)
      return computerUseSnapshotResultSchema.parse(response)
    },
    updateSettings: async (patch: ComputerUseSettingsPatch) => {
      const validated = computerUseSettingsPatchSchema.parse(patch)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseUpdateSettings, validated)
      return computerUseSnapshotResultSchema.parse(response)
    },
    start: async (input: ComputerUseTask) => {
      const validated = computerUseTaskSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseStart, validated)
      return computerUseSnapshotResultSchema.parse(response)
    },
    control: async (input: ComputerUseControl) => {
      const validated = computerUseControlSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseControl, validated)
      return computerUseSnapshotResultSchema.parse(response)
    },
    getView: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseGetView)
      return computerUseViewResultSchema.parse(response)
    },
    previewScreen: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUsePreview)
      return computerUseViewResultSchema.parse(response)
    },
    guide: async (input: ComputerUseGuide) => {
      const validated = computerUseGuideSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseGuide, validated)
      return computerUseGuideResultSchema.parse(response)
    },
    getEngineReport: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseGetEngineReport)
      return computerUseEngineReportResultSchema.parse(response)
    },
    forgetSkill: async (input: ComputerUseForgetSkill) => {
      const validated = computerUseForgetSkillSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.computerUseForgetSkill, validated)
      return computerUseEngineReportResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof computerUseEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = computerUseEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.computerUseEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.computerUseEvent, handler)
      }
    }
  }),
  perf: Object.freeze({
    // Read once, here: the renderer must not be able to turn tracing on itself.
    startupTrace: process.env.OPENASSIST_STARTUP_TRACE === '1',
    reportStartup: async (timeline: unknown) => {
      await ipcRenderer.invoke(IPC_CHANNELS.perfRendererTimeline, timeline)
    }
  }),
  cloud: Object.freeze({
    hostedAgent: async (input: Parameters<DesktopApi['cloud']['hostedAgent']>[0]) =>
      hostedResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.hostedAgent, hostedRequestSchema.parse(input))),
    status: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.cloudStatus)
      return response as Awaited<ReturnType<DesktopApi['cloud']['status']>>
    },
    startPairing: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.cloudStartPairing)
      return response as Awaited<ReturnType<DesktopApi['cloud']['startPairing']>>
    },
    confirmPairing: async (input: CloudPairConfirm) => {
      const validated = cloudPairConfirmSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.cloudConfirmPairing, validated)
      return response as Awaited<ReturnType<DesktopApi['cloud']['confirmPairing']>>
    },
    revoke: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.cloudRevoke)
      return response as Awaited<ReturnType<DesktopApi['cloud']['revoke']>>
    },
    openDesktop: async () => emptyOkResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.cloudOpenDesktop)),
    connect: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.cloudConnect)
      return response as Awaited<ReturnType<DesktopApi['cloud']['connect']>>
    },
    disconnect: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.cloudDisconnect)
      return response as Awaited<ReturnType<DesktopApi['cloud']['disconnect']>>
    }
  }),
  preview: Object.freeze({
    inspect: async (point: PreviewPoint) => {
      const result: unknown = await ipcRenderer.invoke(IPC_CHANNELS.previewInspect, previewPointSchema.parse(point))
      return previewElementSchema.nullable().parse(result)
    },
    start: async (input?: PreviewStartInput) => {
      const validated = previewStartInputSchema.parse(input ?? {})
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.previewStart, validated)
      return response as Awaited<ReturnType<DesktopApi['preview']['start']>>
    },
    stop: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.previewStop)
      return response as Awaited<ReturnType<DesktopApi['preview']['stop']>>
    },
    state: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.previewState)
      return response as Awaited<ReturnType<DesktopApi['preview']['state']>>
    },
    onEvent: (listener: (state: PreviewState) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
        const parsed = previewStateSchema.safeParse(payload)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.previewEvent, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.previewEvent, handler)
    }
  }),
  ide: Object.freeze({
    probeServers: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideProbeServers)
      return ideServersResultSchema.parse(response)
    },
    listSessions: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideListSessions)
      return ideSessionsResultSchema.parse(response)
    },
    openSession: async (input: IdeOpenSessionInput) => {
      const validated = ideOpenSessionInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideOpenSession, validated)
      return ideSessionResultSchema.parse(response)
    },
    closeSession: async (input: IdeSessionId) => {
      const validated = ideSessionIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideCloseSession, validated)
      return emptyOkResultSchema.parse(response)
    },
    /** Push the editor's current text to the server (didChange, full sync). */
    documentChange: async (input: IdeDocumentChangeInput) => {
      const validated = ideDocumentChangeInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideDocumentChange, validated)
      return ideSessionResultSchema.parse(response)
    },
    /** Tell the server the document is no longer open (didClose). */
    documentClose: async (input: IdeSessionId) => {
      const validated = ideSessionIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideDocumentClose, validated)
      return ideSessionResultSchema.parse(response)
    },
    /** Cancel one in-flight editor query (the editor moved on). */
    cancelQuery: async (input: IdeCancelQueryInput) => {
      const validated = ideCancelQueryInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideCancelQuery, validated)
      return emptyOkResultSchema.parse(response)
    },
    signature: async (input: IdePosition) => ideQueryResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.ideSignature, idePositionSchema.parse(input))),
    fixes: async (input: IdePosition) => ideQueryResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.ideFixes, idePositionSchema.parse(input))),
    hover: async (input: IdePosition) => {
      const validated = idePositionSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideHover, validated)
      return ideQueryResultSchema.parse(response)
    },
    definition: async (input: IdePosition) => {
      const validated = idePositionSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideDefinition, validated)
      return ideQueryResultSchema.parse(response)
    },
    references: async (input: IdePosition) => {
      const validated = idePositionSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideReferences, validated)
      return ideQueryResultSchema.parse(response)
    },
    symbols: async (input: IdeSessionId) => {
      const validated = ideSessionIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideSymbols, validated)
      return ideQueryResultSchema.parse(response)
    },
    completion: async (input: IdeCompletionInput) => {
      const validated = ideCompletionInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideCompletion, validated)
      return ideCompletionResultSchema.parse(response)
    },
    projectRefactor: async (input: ProjectRefactorInput) => {
      const validated = projectRefactorInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideProjectRefactor, validated)
      return ideRenamePlanResultSchema.parse(response)
    },
    prepareRename: async (input: IdeRenameInput) => {
      const validated = ideRenameInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.idePrepareRename, validated)
      return ideRenamePlanResultSchema.parse(response)
    },
    renameDiff: async (input: { planId: string; path: string }) => {
      const validated = ideRenameDiffInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideRenameDiff, validated)
      return ideRenameDiffResultSchema.parse(response)
    },
    applyRename: async (input: { planId: string }) => {
      const validated = ideRenamePlanInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ideApplyRename, validated)
      return ideRenameAppliedResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof ideEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = ideEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.ideEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.ideEvent, handler)
      }
    }
  }),
  codefs: Object.freeze({
    getState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGetState)
      return codeStateResultSchema.parse(response)
    },
    openFolder: async (input: CodeOpenFolderInput) => {
      const validated = codeOpenFolderInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeOpenFolder, validated)
      return codeStateResultSchema.parse(response)
    },
    detectProjects: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeProjectsDetect)
      return codeProjectsResultSchema.parse(response)
    },
    closeFolder: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeCloseFolder)
      return codeStateResultSchema.parse(response)
    },
    removeRecent: async (input: CodeWorkspaceId) => {
      const validated = codeWorkspaceIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeRemoveRecent, validated)
      return codeStateResultSchema.parse(response)
    },
    listDir: async (input: CodeFsListInput) => {
      const validated = codeFsListInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeListDir, validated)
      return codeFsListResultSchema.parse(response)
    },
    openCapture: async (input: CodeFsPathInput,replayOnce=false) => buildRevealResultSchema.parse(
      await ipcRenderer.invoke(IPC_CHANNELS.codeOpenCapture, {file:codeFsPathInputSchema.parse(input),replayOnce})
    ),
    inspectFile: async (input: CodeFsPathInput) => codeInspectResultSchema.parse(
      await ipcRenderer.invoke(IPC_CHANNELS.codeInspectFile, codeFsPathInputSchema.parse(input))
    ),
    readFile: async (input: CodeFsPathInput) => {
      const validated = codeFsPathInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeReadFile, validated)
      return codeFsReadResultSchema.parse(response)
    },
    writeFile: async (input: CodeFsWriteInput) => {
      const validated = codeFsWriteInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeWriteFile, validated)
      return codeFsWriteResultSchema.parse(response)
    },
    createEntry: async (input: CodeFsCreateInput) => {
      const validated = codeFsCreateInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeCreateEntry, validated)
      return codeFsEntryMutationResultSchema.parse(response)
    },
    createProject: async (input: CodeFsCreateProjectInput) => {
      const validated = codeFsCreateProjectInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeCreateProject, validated)
      return codeCreateProjectResultSchema.parse(response)
    },
    pendingCreations: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePendingCreations)
      return projectCreationsResultSchema.parse(response)
    },
    resumeCreation: async (input: { id: string }) => {
      const validated = projectCreationIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeResumeCreation, validated)
      return codeCreateProjectResultSchema.parse(response)
    },
    forgetCreation: async (input: { id: string }) => {
      const validated = projectCreationIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeForgetCreation, validated)
      return projectCreationMutationResultSchema.parse(response)
    },
    cloneRepository: async (input: CodeFsCloneInput) => {
      const validated = codeFsCloneInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeCloneRepository, validated)
      return codeCloneResultSchema.parse(response)
    },
    deleteEntry: async (input: CodeFsPathInput) => {
      const validated = codeFsPathInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeDeleteEntry, validated)
      return emptyOkResultSchema.parse(response)
    },
    renameEntry: async (input: CodeFsRenameInput) => {
      const validated = codeFsRenameInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeRenameEntry, validated)
      return codeFsEntryMutationResultSchema.parse(response)
    },
    moveEntry: async (input: CodeFsMoveInput) => {
      const validated = codeFsMoveInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeMoveEntry, validated)
      return codeFsEntryMutationResultSchema.parse(response)
    },
    cancelPanelSearch: async () => emptyOkResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.codeCancelPanelSearch)),
    searchText: async (input: CodeFsSearchInput) => {
      const validated = codeFsSearchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeSearchText, validated)
      return codeSearchResultSchema.parse(response)
    },
    getUiState: async (input: CodeWorkspaceId) => {
      const validated = codeWorkspaceIdSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGetUiState, validated)
      return codeUiStateResultSchema.parse(response)
    },
    setUiState: async (input: CodeUiStateInput) => {
      const validated = codeUiStateInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeSetUiState, validated)
      return emptyOkResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof codeEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = codeEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.codeEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.codeEvent, handler)
      }
    }
  }),
  codeterm: Object.freeze({
    getState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermListState)
      return codeTermStateResultSchema.parse(response)
    },
    remoteWorkspace: async (input:ReturnType<typeof remoteWorkspaceInputSchema.parse>)=>
      (await ipcRenderer.invoke(IPC_CHANNELS.remoteWorkspace,remoteWorkspaceInputSchema.parse(input)))===true,
    remoteLanguage: async (input: ReturnType<typeof remoteLanguageInputSchema.parse>) => remoteLanguageResultSchema.parse(
      await ipcRenderer.invoke(IPC_CHANNELS.remoteLanguage, remoteLanguageInputSchema.parse(input))
    ),
    remoteFiles: async (input:ReturnType<typeof remoteFilesInputSchema.parse>) => remoteFilesResultSchema.parse(
      await ipcRenderer.invoke(IPC_CHANNELS.remoteFiles,remoteFilesInputSchema.parse(input))
    ),
    create: async (input: CodeTermCreateInput) => {
      const validated = codeTermCreateInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermCreate, validated)
      return codeTermSessionResultSchema.parse(response)
    },
    write: async (input: CodeTermWriteInput) => {
      const validated = codeTermWriteInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermWrite, validated)
      return emptyOkResultSchema.parse(response)
    },
    resize: async (input: CodeTermResizeInput) => {
      const validated = codeTermResizeInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermResize, validated)
      return emptyOkResultSchema.parse(response)
    },
    kill: async (input: CodeTermSessionIdInput) => {
      const validated = codeTermSessionIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermKill, validated)
      return emptyOkResultSchema.parse(response)
    },
    restart: async (input: CodeTermSessionIdInput) => {
      const validated = codeTermSessionIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermRestart, validated)
      return codeTermSessionResultSchema.parse(response)
    },
    exec: async (input: CodeTermExecInput & { confirmRisk?: boolean }) => {
      const validated = codeTermExecInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTermExec, {
        ...validated,
        confirmRisk: input.confirmRisk === true
      })
      return codeTermExecOutcomeResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof codeTermEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = codeTermEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.codeTermEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.codeTermEvent, handler)
      }
    }
  }),
  codegit: Object.freeze({
    getStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitGetStatus)
      return codeGitStatusResultSchema.parse(response)
    },
    stage: async (input: CodeGitPathsInput) => {
      const validated = codeGitPathsInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitStage, validated)
      return emptyOkResultSchema.parse(response)
    },
    unstage: async (input: CodeGitPathsInput) => {
      const validated = codeGitPathsInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitUnstage, validated)
      return emptyOkResultSchema.parse(response)
    },
    discard: async (input: CodeGitPathsInput) => {
      const validated = codeGitPathsInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitDiscard, validated)
      return emptyOkResultSchema.parse(response)
    },
    commit: async (input: CodeGitCommitInput) => {
      const validated = codeGitCommitInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitCommit, validated)
      return emptyOkResultSchema.parse(response)
    },
    amendCommit: async (input: CodeGitAmendInput) => {
      const validated = codeGitAmendInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitAmend, validated)
      return emptyOkResultSchema.parse(response)
    },
    reset: async (input: CodeGitResetInput) => {
      const validated = codeGitResetInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitReset, validated)
      return emptyOkResultSchema.parse(response)
    },
    remotes: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRemotes)
      return codeGitRemotesResultSchema.parse(response)
    },
    addRemote: async (input: CodeGitRemoteAddInput) => {
      const validated = codeGitRemoteAddInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRemoteAdd, validated)
      return emptyOkResultSchema.parse(response)
    },
    removeRemote: async (input: CodeGitRemoteRemoveInput) => {
      const validated = codeGitRemoteRemoveInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRemoteRemove, validated)
      return emptyOkResultSchema.parse(response)
    },
    renameRemote: async (input: CodeGitRemoteRenameInput) => {
      const validated = codeGitRemoteRenameInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRemoteRename, validated)
      return emptyOkResultSchema.parse(response)
    },
    setRemoteUrl: async (input: CodeGitRemoteSetUrlInput) => {
      const validated = codeGitRemoteSetUrlInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRemoteSetUrl, validated)
      return emptyOkResultSchema.parse(response)
    },
    setBranchUpstream: async (input: CodeGitBranchSetUpstreamInput) => {
      const validated = codeGitBranchSetUpstreamInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitBranchSetUpstream, validated)
      return emptyOkResultSchema.parse(response)
    },
    discardState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitDiscardState)
      return codeGitDiscardStateResultSchema.parse(response)
    },
    recoverDiscard: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRecoverDiscard)
      return codeGitRecoverDiscardApiResultSchema.parse(response)
    },
    operation: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitOperation)
      return codeGitOperationResultSchema.parse(response)
    },
    abortOperation: async (input: CodeGitAbortOperationInput) => {
      const validated = codeGitAbortOperationInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitAbortOperation, validated)
      return emptyOkResultSchema.parse(response)
    },
    continueOperation: async (input: CodeGitContinueOperationInput) => {
      const validated = codeGitContinueOperationInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitContinueOperation, validated)
      return emptyOkResultSchema.parse(response)
    },
    cherryPick: async (input: CodeGitCherryPickInput) => {
      const validated = codeGitCherryPickInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitCherryPick, validated)
      return emptyOkResultSchema.parse(response)
    },
    diff: async (input: CodeGitDiffInput) => {
      const validated = codeGitDiffInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitDiff, validated)
      return codeGitDiffResultSchema.parse(response)
    },
    log: async (input: CodeGitLogInput) => {
      const validated = codeGitLogInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitLog, validated)
      return codeGitLogResultSchema.parse(response)
    },
    branches: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitBranches)
      return codeGitBranchesResultSchema.parse(response)
    },
    checkout: async (input: CodeGitCheckoutInput) => {
      const validated = codeGitCheckoutInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitCheckout, validated)
      return emptyOkResultSchema.parse(response)
    },
    createBranch: async (input: CodeGitBranchNameInput) => {
      const validated = codeGitBranchNameInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitCreateBranch, validated)
      return emptyOkResultSchema.parse(response)
    },
    deleteBranch: async (input: CodeGitDeleteBranchInput) => {
      const validated = codeGitDeleteBranchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitDeleteBranch, validated)
      return emptyOkResultSchema.parse(response)
    },
    stashSave: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitStashSave)
      return emptyOkResultSchema.parse(response)
    },
    stashList: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitStashList)
      return codeGitStashListResultSchema.parse(response)
    },
    stashDrop: async (input: CodeGitStashDropInput) => {
      const validated = codeGitStashDropInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitStashDrop, validated)
      return emptyOkResultSchema.parse(response)
    },
    stashPop: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitStashPop)
      return emptyOkResultSchema.parse(response)
    },
    renameBranch: async (input: CodeGitRenameBranchInput) => {
      const validated = codeGitRenameBranchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitRenameBranch, validated)
      return emptyOkResultSchema.parse(response)
    },
    push: async (input?: CodeGitPushInput) => {
      const validated = codeGitPushInputSchema.parse(input ?? {})
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitPush, validated)
      return emptyOkResultSchema.parse(response)
    },
    pull: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitPull)
      return emptyOkResultSchema.parse(response)
    },
    fetch: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitFetch)
      return emptyOkResultSchema.parse(response)
    },
    githubAccounts: async () => githubAccountsResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.codeGitGithubAccounts)),
    githubLogin: async () => githubAccountsResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.codeGitGithubLogin)),
    init: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeGitInit)
      return codeGitStatusResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof codeGitEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = codeGitEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.codeGitEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.codeGitEvent, handler)
      }
    }
  }),
  build: Object.freeze({
    start: async (input: { configuration: 'debug' | 'release' }) => {
      const validated = buildStartInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildStart, validated)
      return buildStartResultSchema.parse(response)
    },
    state: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildState)
      return buildStateResultSchema.parse(response)
    },
    cancel: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildCancel)
      return buildCancelResultSchema.parse(response)
    },
    onEvent: (listener: (run: BuildRun) => void) => {
      const handler = (_event: unknown, payload: unknown): void => {
        const parsed = buildRunSchema.safeParse(payload)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.buildEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.buildEvent, handler) }
    },
    profile: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildProfileGet)
      return buildProfileResultSchema.parse(response)
    },
    saveProfile: async (input: unknown) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildProfileSave, input)
      return buildProfileResultSchema.parse(response)
    },
    artifacts: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildArtifacts)
      return buildArtifactsResultSchema.parse(response)
    },
    revealArtifact: async (input: { path: string }) => {
      const validated = buildRevealInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildReveal, validated)
      return buildRevealResultSchema.parse(response)
    }
  }),
  signing: Object.freeze({
    status: async (input: { path: string; credentialRef: string | null }) => {
      const validated = signingStatusInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.signingStatus, validated)
      return signingStatusResultSchema.parse(response)
    },
    sign: async (input: { path: string; approved: boolean; credentialRef: string | null; expectedSha256: string }) => {
      const validated = signingRequestSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.signingSign, validated)
      return signingSignResultSchema.parse(response)
    },
    envStatus: async (input: { refs: string[] }) => {
      const validated = buildEnvStatusInputSchema.safeParse(input)
      if (!validated.success) {
        return buildEnvStatusResultSchema.parse({ ok: false, error: { code: 'E-BUILD-ENV-INVALID', message: 'The environment reference list is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.buildEnvStatus, validated.data)
      return buildEnvStatusResultSchema.parse(response)
    }
  }),

  tests: Object.freeze({
    start: async (input: { suiteIds?: string[] | null }) => {
      const validated = testRunStartInputSchema.safeParse(input)
      if (!validated.success) {
        return testRunStartResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-INVALID', message: 'The test run request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.testsRunStart, validated.data)
      return testRunStartResultSchema.parse(response)
    },
    state: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.testsRunState)
      return testRunStateResultSchema.parse(response)
    },
    cancel: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.testsRunCancel)
      return testRunCancelResultSchema.parse(response)
    },
    cancelSuite: async (input: { suiteId: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.testsCancelSuite, input)
      return testCancelSuiteResultSchema.parse(response)
    },
    concurrency: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.testsConcurrencyGet)
      return testConcurrencyResultSchema.parse(response)
    },
    setConcurrency: async (input: { concurrency: number }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.testsConcurrencySet, input)
      return testConcurrencyResultSchema.parse(response)
    },
    onEvent: (listener: (run: TestRunContract) => void) => {
      const handler = (_event: unknown, payload: unknown): void => {
        const parsed = testRunSchema.safeParse(payload)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.testsRunEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.testsRunEvent, handler) }
    }
  }),
  codetests: Object.freeze({
    suites: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTestSuites)
      return codeTestSuitesResultSchema.parse(response)
    }
  }),
  ctest: Object.freeze({
    discover: async (input: CtestDiscoveryInput = {}) => {
      const validated = ctestDiscoveryInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ctestDiscover, validated)
      return ctestDiscoveryResultSchema.parse(response)
    },
    state: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ctestState)
      return ctestStateResultSchema.parse(response)
    },
    start: async (input: CtestRunInput) => {
      const validated = ctestRunInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ctestStart, validated)
      return ctestRunResultSchema.parse(response)
    },
    cancel: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.ctestCancel)
      return ctestCancelResultSchema.parse(response)
    },
    onEvent: (listener: (run: import('@openassist/shared-contracts').CtestRun) => void) => {
      const handler = (_event: unknown, payload: unknown): void => {
        const parsed = ctestRunSchema.safeParse(payload)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.ctestEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.ctestEvent, handler) }
    }
  }),
  codetasks: Object.freeze({
    desktopLibraries:async(input:ReturnType<typeof desktopLibraryInput.parse>)=>
      desktopLibraryResult.parse(await ipcRenderer.invoke(IPC_CHANNELS.desktopLibraries,desktopLibraryInput.parse(input))),
    controlPreview:async(command:string[])=>{
      const result:unknown=await ipcRenderer.invoke(IPC_CHANNELS.controlPreview,command)
      if(typeof result!=='string'||result.length>2200100)throw Error('Invalid control response.')
      return result
    },
    getState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTasksState)
      return codeTasksStateResultSchema.parse(response)
    },
    detect: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTasksDetect)
      return codeTasksStateResultSchema.parse(response)
    },
    run: async (input: CodeTaskIdInput) => {
      const validated = codeTaskIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTaskRun, validated)
      return codeTaskRunResultSchema.parse(response)
    },
    notebook: async (input: ReturnType<typeof codeNotebookInputSchema.parse>) => {
      const result: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeNotebook, codeNotebookInputSchema.parse(input))
      return codeNotebookResultSchema.parse(result)
    },
    runFile: async (input: CodeRunFileInput) => {
      const validated = codeRunFileInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeRunFile, validated)
      return codeTaskRunResultSchema.parse(response)
    },
    stop: async (input: CodeTaskRunIdInput) => {
      const validated = codeTaskRunIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeTaskStop, validated)
      return emptyOkResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof codeTaskEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = codeTaskEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.codeTaskEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.codeTaskEvent, handler)
      }
    }
  }),
  codeandroid: Object.freeze({
    debug: async (input: AndroidDebugInput) => dapSessionResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.androidDebug, androidDebugInputSchema.parse(input))),
    status: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidStatus)
      return androidStatusResultSchema.parse(response)
    },
    sdkList: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidSdkList)
      return androidSdkListResultSchema.parse(response)
    },
    sdkPlan: async (input: AndroidSdkPlanInput) => {
      const validated = androidSdkPlanInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidSdkPlan, validated)
      return androidSdkPlanResultSchema.parse(response)
    },
    sdkInstall: async (input: AndroidSdkInstallInput) => {
      const validated = androidSdkInstallInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidSdkInstall, validated)
      return androidSdkInstallResultSchema.parse(response)
    },
    sdkCancel: async (input: { planId: string }) => {
      const validated = androidSdkCancelInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidSdkCancel, validated)
      return androidSdkCancelResultSchema.parse(response)
    },
    sdkInstallState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidSdkInstallState)
      return response as { ok: true; data: { planId: string; packages: readonly string[]; tail: string; startedAt: number } | null }
    },
    devices: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidDevices)
      return androidDevicesResultSchema.parse(response)
    },
    buildReadiness: async (input: AndroidBuildReadinessInput) => androidBuildReadinessResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.androidBuildReadiness, androidBuildReadinessInputSchema.parse(input))),
    cancelBuild: async () => androidBuildCancelResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.androidBuildCancel)),
    build: async (input: AndroidBuildInput) => {
      const validated = androidBuildInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidBuild, validated)
      return androidBuildResultSchema.parse(response)
    },
    installApk: async (input: AndroidInstallApkInput) => {
      const validated = androidInstallApkInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidInstallApk, validated)
      return androidInstallApkResultSchema.parse(response)
    },
    launch: async (input: AndroidLaunchInput) => {
      const validated = androidLaunchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidLaunch, validated)
      return androidLaunchResultSchema.parse(response)
    },
    logcat: async (input: AndroidLogcatInput) => {
      const validated = androidLogcatInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidLogcat, validated)
      return androidLogcatResultSchema.parse(response)
    },
    virtualStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidVirtualStatus)
      return androidVirtualStatusResultSchema.parse(response)
    },
    createAvd: async (input: AndroidAvdCreateInput) => {
      const validated = androidAvdCreateInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidAvdCreate, validated)
      return androidAvdCreateResultSchema.parse(response)
    },
    deleteAvd: async (input: AndroidAvdDeleteInput) => {
      const validated = androidAvdDeleteInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidAvdDelete, validated)
      return androidAvdDeleteResultSchema.parse(response)
    },
    startEmulator: async (input: AndroidEmulatorInput) => {
      const validated = androidEmulatorInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidEmulatorStart, validated)
      return androidEmulatorResultSchema.parse(response)
    },
    stopEmulator: async (input: AndroidEmulatorInput) => {
      const validated = androidEmulatorInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidEmulatorStop, validated)
      return androidEmulatorStopResultSchema.parse(response)
    },
    restartEmulator: async (input: AndroidEmulatorInput) => {
      const validated = androidEmulatorInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidEmulatorRestart, validated)
      return androidEmulatorResultSchema.parse(response)
    },
    testPair: async (input: AndroidPairInput) => {
      const result: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidPairTests,androidPairInputSchema.parse(input))
      return androidPairResultSchema.parse(result)
    },
    profile: async (input: AndroidProfileInput) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidProfile, androidProfileInputSchema.parse(input))
      return androidProfileResultSchema.parse(response)
    },
    interact: async (input: AndroidInteractInput) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidInteract, androidInteractInputSchema.parse(input))
      return androidScreenshotResultSchema.parse(response)
    },
    screenshot: async (input: AndroidScreenshotInput) => {
      const validated = androidScreenshotInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidScreenshot, validated)
      return androidScreenshotResultSchema.parse(response)
    },
    flutterStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidFlutterStatus)
      return androidFlutterStatusResultSchema.parse(response)
    },
    flutterState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidFlutterState)
      return androidFlutterStateResultSchema.parse(response)
    },
    flutterRun: async (input: FlutterRunInput) => {
      const validated = flutterRunInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidFlutterRun, validated)
      return androidFlutterRunResultSchema.parse(response)
    },
    flutterCommand: async (input: FlutterCommandInput) => {
      const validated = flutterCommandInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.androidFlutterCommand, validated)
      return androidFlutterCommandResultSchema.parse(response)
    },
    onEmulatorEvent: (listener: (event: ReturnType<typeof managedEmulatorSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = managedEmulatorSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.androidEmulatorEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.androidEmulatorEvent, handler) }
    },
    onFlutterEvent: (listener: (event: ReturnType<typeof flutterRunStateSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = flutterRunStateSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.androidFlutterEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.androidFlutterEvent, handler) }
    }
  }),
  codechat: Object.freeze({
    listSessionsPage: async (input: import('@openassist/shared-contracts').CodeSessionsPageInput = {}) => codeSessionsPageResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.codeChatListSessionsPage, codeSessionsPageInputSchema.parse(input))),
    listMessagesPage: async (input: CodeMessagesPageInput) => codeMessagesPageResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.codeChatListMessagesPage, codeMessagesPageInputSchema.parse(input))),
    listModels: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatListModels)
      return codeChatModelsResultSchema.parse(response)
    },
    listSessions: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatListSessions)
      return codeChatSessionListResultSchema.parse(response)
    },
    createSession: async (input: { title?: string; modelRef?: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatCreateSession, input)
      return codeChatSessionResultSchema.parse(response)
    },
    loadSession: async (input: CodeChatSessionIdInput) => {
      const validated = codeChatSessionIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatLoadSession, validated)
      return codeChatMessageListResultSchema.parse(response)
    },
    deleteSession: async (input: CodeChatSessionIdInput) => {
      const validated = codeChatSessionIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatDeleteSession, validated)
      return emptyOkResultSchema.parse(response)
    },
    send: async (input: CodeChatSendInput) => {
      const validated = codeChatSendInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatSend, validated)
      return codeChatSendResultSchema.parse(response)
    },
    stop: async (input: { turnId: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeChatStop, input)
      return emptyOkResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof codeChatEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = codeChatEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.codeChatEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.codeChatEvent, handler)
      }
    }
  }),
  codecontext: Object.freeze({
    getMap: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeContextGetMap)
      return codeRepoMapResultOkSchema.parse(response)
    },
    refreshMap: async (input: CodeRepoMapRefreshInput) => {
      const validated = codeRepoMapRefreshInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeContextRefreshMap, validated)
      return codeRepoMapResultOkSchema.parse(response)
    },
    buildContext: async (input: CodeBuildContextInput) => {
      const validated = codeBuildContextInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeContextBuild, validated)
      return codeBuildContextResultOkSchema.parse(response)
    }
  }),
  codepatch: Object.freeze({
    preview: async (input: CodePatchInput) => {
      const validated = codePatchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchPreview, validated)
      return codePatchPreviewResultSchema.parse(response)
    },
    review: async (input: CodePatchReviewInput) => {
      const validated = codePatchReviewInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchReview, validated)
      return codePatchPreviewResultSchema.parse(response)
    },
    apply: async (input: CodePatchApplyInput) => {
      const validated = codePatchApplyInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchApply, validated)
      return codePatchApplyResultOkSchema.parse(response)
    },
    reviewHunks: async (input: CodePatchHunkReviewInput) => {
      const validated = codePatchHunkReviewInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchReviewHunks, validated)
      return codePatchHunkReviewResultSchema.parse(response)
    },
    setHunk: async (input: CodePatchHunkDecisionInput) => {
      const validated = codePatchHunkDecisionInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchSetHunk, validated)
      return codePatchHunkReviewResultSchema.parse(response)
    },
    applyHunks: async (input: CodePatchHunkApplyInput) => {
      const validated = codePatchHunkApplyInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchApplyHunks, validated)
      return codePatchApplyResultOkSchema.parse(response)
    },
    reject: async (input: CodePatchIdInput) => {
      const validated = codePatchIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchReject, validated)
      return codePatchGetResultSchema.parse(response)
    },
    rejectFile: async (input: { patchId: string; path: string }) => {
      const validated = codePatchFileInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchRejectFile, validated)
      return codePatchGetResultSchema.parse(response)
    },
    undo: async (input: { patchId: string }) => {
      const validated = codePatchUndoInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchUndo, validated)
      return codePatchUndoResultEnvelopeSchema.parse(response)
    },
    list: async (input: CodePatchListInput) => {
      const validated = codePatchListInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchList, validated)
      return codePatchListResultSchema.parse(response)
    },
    get: async (input: CodePatchIdInput) => {
      const validated = codePatchIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codePatchGet, validated)
      return codePatchGetResultSchema.parse(response)
    }
  }),
  designer: Object.freeze({
    detect: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerDetect)
      return designerCapabilitiesResultSchema.parse(response)
    },
    open: async (input: DesignerOpenInput) => {
      const validated = designerOpenInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerOpen, validated)
      return designerDocumentResultSchema.parse(response)
    },
    edit: async (input: DesignerEditInput) => {
      const validated = designerEditInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerEdit, validated)
      return designerDocumentResultSchema.parse(response)
    },
    undo: async (input: DesignerDocumentIdInput) => {
      const validated = designerDocumentIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerUndo, validated)
      return designerDocumentResultSchema.parse(response)
    },
    redo: async (input: DesignerDocumentIdInput) => {
      const validated = designerDocumentIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerRedo, validated)
      return designerDocumentResultSchema.parse(response)
    },
    save: async (input: DesignerSaveInput) => {
      const validated = designerSaveInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerSave, validated)
      return designerSaveResultSchema.parse(response)
    },
    close: async (input: DesignerCloseInput) => {
      const validated = designerCloseInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.designerClose, validated)
      return designerCloseResultSchema.parse(response)
    }
  }),
  codeai: Object.freeze({
    context: async (input: import('@openassist/shared-contracts').CodeAIContextRequest) => {
      const validated = codeAIContextRequestSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAIContext, validated)
      return codeAIContextResultSchema.parse(response)
    },
    runAction: async (input: import('@openassist/shared-contracts').CodeAIActionInput) => {
      const validated = codeAIActionInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAIAction, validated)
      return codeAIActionResultEnvelopeSchema.parse(response)
    }
  }),
  codeagent: Object.freeze({
    start: async (input: CodeAgentStartInput) => {
      const validated = codeAgentStartInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentStart, validated)
      return codeAgentStartResultOkSchema.parse(response)
    },
    stop: async (input: CodeAgentTurnIdInput) => {
      const validated = codeAgentTurnIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentStop, validated)
      return emptyOkResultSchema.parse(response)
    },
    pause: async (input: CodeAgentTurnIdInput) => {
      const validated = codeAgentTurnIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentPause, validated)
      return emptyOkResultSchema.parse(response)
    },
    resume: async (input: CodeAgentTurnIdInput) => {
      const validated = codeAgentTurnIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentResume, validated)
      return emptyOkResultSchema.parse(response)
    },
    reconnect: async () => codeAgentPermissionResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.codeAgentReconnect)),
    getPermission: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentGetPermission)
      return codeAgentPermissionResultSchema.parse(response)
    },
    setPermission: async (input: CodeAgentSetPermissionInput) => {
      const validated = codeAgentSetPermissionInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentSetPermission, validated)
      return codeAgentPermissionResultSchema.parse(response)
    },
    listAudit: async (input: CodeAgentAuditListInput) => {
      const validated = codeAgentAuditListInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeAgentListAudit, validated)
      return codeAgentAuditResultOkSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof codeAgentEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = codeAgentEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.codeAgentEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.codeAgentEvent, handler)
      }
    }
  }),
  codesettings: Object.freeze({
    get: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeSettingsGet)
      return codeSettingsResultSchema.parse(response)
    },
    update: async (input: CodeSettingsPatch) => {
      const validated = codeSettingsPatchSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeSettingsUpdate, validated)
      return codeSettingsResultSchema.parse(response)
    }
  }),
  dap: Object.freeze({
    launch: async (input: DapLaunchInput) => {
      const validated = dapLaunchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapLaunch, validated)
      return dapSessionResultSchema.parse(response)
    },
    launchConfigs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapLaunchConfigs)
      return debugLaunchConfigsResultSchema.parse(response)
    },
    launchConfig: async (input: DebugLaunchConfigRunInput) => {
      const validated = debugLaunchConfigRunInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapLaunchConfig, validated)
      return dapSessionResultSchema.parse(response)
    },
    attach: async (input: DapAttachInput) => {
      const validated = dapAttachInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapAttach, validated)
      return dapSessionResultSchema.parse(response)
    },
    launchFlutter: async (input: DapFlutterLaunchInput) => {
      const validated = dapFlutterLaunchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapFlutterLaunch, validated)
      return dapSessionResultSchema.parse(response)
    },
    flutterCommand: async (input: DapFlutterCommandInput) => {
      const validated = dapFlutterCommandInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapFlutterCommand, validated)
      return dapSessionResultSchema.parse(response)
    },
    dotnetStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapDotnetStatus)
      return dapDotnetStatusResultSchema.parse(response)
    },
    launchDotnet: async (input: DapDotnetLaunchInput) => {
      const validated = dapDotnetLaunchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapDotnetLaunch, validated)
      return dapSessionResultSchema.parse(response)
    },
    nativeStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapNativeStatus)
      return dapNativeStatusResultSchema.parse(response)
    },
    launchNative: async (input: DapNativeLaunchInput) => {
      const validated = dapNativeLaunchInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapNativeLaunch, validated)
      return dapSessionResultSchema.parse(response)
    },
    listSessions: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapListSessions)
      return dapSessionsResultSchema.parse(response)
    },
    setBreakpoints: async (input: DapSetBreakpointsInput) => {
      const validated = dapSetBreakpointsInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapSetBreakpoints, validated)
      return dapSessionResultSchema.parse(response)
    },
    evaluate: async (input: DapEvaluateInput) => {
      const validated = dapEvaluateInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapEvaluate, validated)
      return dapEvaluateResultSchema.parse(response)
    },
    selectFrame: async (input: DapFrameInput) => {
      const validated = dapFrameInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapSelectFrame, validated)
      return dapSessionResultSchema.parse(response)
    },
    control: async (input: DapControl) => {
      const validated = dapControlSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.dapControl, validated)
      return dapSessionResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof ideEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = ideEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.dapEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.dapEvent, handler)
      }
    }
  }),
  env: Object.freeze({
    saveDevelopmentPreferences: async (input: DevelopmentPreferencesInput) => developmentModelsResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.developmentPreferences, developmentPreferencesInputSchema.parse(input))),
    nativeReadiness: async (input: NativeReadinessRequest) => nativeReadinessResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.nativeReadiness, nativeReadinessRequestSchema.parse(input))),
    cppIntelligence: async (input: CppIntelligenceInput) => cppIntelligenceResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.cppIntelligence, cppIntelligenceInputSchema.parse(input))),
    revealProjectFile: async (input: { path: string }) => emptyOkResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.developmentRevealFile, codeFsPathInputSchema.parse(input))),
    projectHierarchy: async () => projectHierarchyResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.developmentHierarchy)),
    developmentModels: async () => developmentModelsResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.developmentModels)),
    developmentPresets: async (input: CmakePresetsRequest) => cmakePresetsResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.developmentPresets, cmakePresetsInputSchema.parse(input))),
    developmentAction: async (input: DevelopmentActionInput) => codeTaskRunResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.developmentAction, developmentActionInputSchema.parse(input))),
    toolchainSelections: async () => toolchainSelectionResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.envToolchainSelections)),
    languageToolchains: async () => languageToolchainListResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.languageToolchains)),
    installLanguage: async (input: { id: LanguageId }) => languageInstallResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.languageInstall, languageInstallInputSchema.parse(input))),
    cancelLanguageInstall: async (input: { id: LanguageId }) => languageInstallResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.languageCancelInstall, languageInstallInputSchema.parse(input))),
    installMissingLanguages: async () => languageInstallResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.languageInstallMissing)),
    setLanguageAutoInstall: async (input: { enabled: boolean }) => languageAutoInstallResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.languageSetAutoInstall, languageAutoInstallInputSchema.parse(input))),
    openLanguageDownload: async (input: { id: LanguageId }) => emptyOkResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.languageOpenDownload, languageInstallInputSchema.parse(input))),
    onLanguageEvent: (listener: (event: LanguageToolchainEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = languageToolchainEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.languageEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.languageEvent, handler)
      }
    },
    selectToolchain: async (input: ToolchainSelectionInput) => toolchainSelectionResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.envSelectToolchain, toolchainSelectionInputSchema.parse(input))),
    resetToolchain: async (input: ToolchainSelectionInput) => toolchainSelectionResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.envResetToolchain, toolchainSelectionInputSchema.parse(input))),
    revalidateToolchain: async (input: ToolchainSelectionInput) => toolchainSelectionResultSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.envRevalidateToolchain, toolchainSelectionInputSchema.parse(input))),
    getState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envGetState)
      return envStateResultSchema.parse(response)
    },
    ensure: async (input?: { workspaceRoot?: string | null }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envEnsure, input ?? {})
      return envStateResultSchema.parse(response)
    },
    refresh: async (input?: { workspaceRoot?: string | null }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRefresh, input ?? {})
      return envStateResultSchema.parse(response)
    },
    compose: async (input?: { workspaceRoot?: string | null }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envCompose, input ?? {})
      return envStateResultSchema.parse(response)
    },
    previewPin: async (input: EnvPinPreviewInput) => {
      const validated = envPinPreviewInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envPinPreview, validated)
      return envPinPreviewResultSchema.parse(response)
    },
    applyPin: async (input: EnvPinApplyInput) => {
      const validated = envPinApplyInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envPinApply, validated)
      return envPinApplyResultSchema.parse(response)
    },
    setDefaultRuntime: async (input: EnvDefaultRuntimeInput) => {
      const validated = envDefaultRuntimeInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envSetDefaultRuntime, validated)
      return envSetDefaultRuntimeResultSchema.parse(response)
    },
    verify: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envVerify)
      return envVerifyResultSchema.parse(response)
    },
    exposureStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envExposureStatus)
      return envExposureStatusSchema.parse(response)
    },
    previewExposure: async (input: { action: 'enable' | 'disable' }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envExposurePreview, input)
      return envExposurePreviewResultSchema.parse(response)
    },
    applyExposure: async (input: EnvExposureApplyInput) => {
      const validated = envExposureApplyInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envExposureApply, validated)
      return envExposureApplyResultSchema.parse(response)
    },
    scanRepairs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRepairScan)
      return envRepairReportResultSchema.parse(response)
    },
    applyRepair: async (input: EnvRepairApplyInput) => {
      const validated = envRepairApplyInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRepairApply, validated)
      return envRepairApplyResultSchema.parse(response)
    },
    applyAllRepairs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRepairApplyAll)
      return envRepairApplyAllResultSchema.parse(response)
    },
    repairHistory: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRepairHistory)
      return envRepairHistoryResultSchema.parse(response)
    },
    listRunConfigs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRunConfigsList)
      return envRunConfigsResultSchema.parse(response)
    },
    saveRunConfig: async (input: EnvRunConfigDraft) => {
      const validated = envRunConfigDraftSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRunConfigsSave, validated)
      return envRunConfigResultSchema.parse(response)
    },
    deleteRunConfig: async (input: EnvRunConfigIdInput) => {
      const validated = envRunConfigIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRunConfigsDelete, validated)
      return emptyOkResultSchema.parse(response)
    },
    runRunConfig: async (input: EnvRunConfigIdInput) => {
      const validated = envRunConfigIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envRunConfigRun, validated)
      return codeTaskRunResultSchema.parse(response)
    },
    catalogStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envCatalogStatus)
      return envCatalogStatusResultSchema.parse(response)
    },
    catalogRefresh: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envCatalogRefresh)
      return envCatalogStatusResultSchema.parse(response)
    },
    install: async (input: EnvInstallInput) => {
      const validated = envInstallInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envInstall, validated)
      return envInstallJobResultSchema.parse(response)
    },
    installJobs: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envInstallJobs)
      return envInstallJobsResultSchema.parse(response)
    },
    cancelInstall: async (input: { jobId: string }) => {
      const validated = envInstallJobIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envInstallCancel, validated)
      return envInstallJobResultSchema.parse(response)
    },
    retryInstall: async (input: { jobId: string }) => {
      const validated = envInstallJobIdInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envInstallRetry, validated)
      return envInstallJobResultSchema.parse(response)
    },
    retryBundledSetup: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.envBundledSetupRetry)
      return envInstallJobsResultSchema.parse(response)
    },
    onEvent: (listener: (event: ReturnType<typeof envEventSchema.parse>) => void) => {
      const handler = (_event: IpcRendererEvent, payload: unknown): void => {
        const validated = envEventSchema.safeParse(payload)
        if (validated.success) listener(validated.data)
      }
      ipcRenderer.on(IPC_CHANNELS.envEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.envEvent, handler)
      }
    }
  }),
  linting: Object.freeze({
    file: async (input: { path: string; content: string }) => {
      const validated = codeLintInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeLintFile, validated)
      return codeLintResultSchema.parse(response)
    },
    cancel: async (input: { path: string }) => {
      const validated = codeLintCancelInputSchema.parse(input)
      await ipcRenderer.invoke(IPC_CHANNELS.codeLintCancel, validated)
      return { ok: true }
    }
  }),
  formatting: Object.freeze({
    document: async (input: { path: string; content: string }) => {
      const validated = codeFormatInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeFormatDocument, validated)
      return codeFormatResultSchema.parse(response)
    }
  }),
  system: Object.freeze({
    diagnostics: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.systemDiagnostics)
      return systemDiagnosticsResultSchema.parse(response)
    },
    cleanupDisposable: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.systemCleanup)
      return systemCleanupResultSchema.parse(response)
    }
  }),
  inlineCompletion: Object.freeze({
    complete: async (input: { modelRef: string; language: string; prefix: string; suffix: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.codeInlineComplete, input)
      return codeInlineCompletionResultSchema.parse(response)
    }
  }),
  // A25 §25 — Tier 2 extensions. Inputs are validated here and responses are parsed,
  // like every other capability; the renderer never sees raw filesystem data.
  extensions: Object.freeze({
    onDocumentRequest: (listener: (request: ExtensionDocumentRequest) => void) => {
      const handler = (_event: unknown, input: unknown): void => {
        const parsed = extensionDocumentRequestSchema.safeParse(input)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.extDocumentRequest, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extDocumentRequest, handler) }
    },
    respondDocument: async (input: ExtensionDocumentResponse): Promise<void> => {
      await ipcRenderer.invoke(IPC_CHANNELS.extDocumentRespond, extensionDocumentResponseSchema.parse(input))
    },
    publishDocument: async (input: ExtensionDocumentEvent): Promise<void> => {
      await ipcRenderer.invoke(IPC_CHANNELS.extDocumentPublish, extensionDocumentEventSchema.parse(input))
    },
    state: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extState)
      return extensionsStateResultSchema.parse(response)
    },
    tool: (input: Parameters<import('@openassist/shared-contracts').DesktopApi['extensions']['tool']>[0]) => ipcRenderer.invoke(IPC_CHANNELS.extOpenWorkbench, input),
    search: async (input: import('@openassist/shared-contracts').ExtensionSearchInput) => {
      const validated = extensionSearchInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionSearchResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The catalog query is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extSearch, validated.data)
      return extensionSearchResultSchema.parse(response)
    },
    catalogDetail: async (input: import('@openassist/shared-contracts').ExtensionCatalogDetailInput) => {
      const validated = extensionCatalogDetailInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionCatalogDetailResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The catalog request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extCatalogDetail, validated.data)
      return extensionCatalogDetailResultSchema.parse(response)
    },
    installFromVsix: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extInstallVsix)
      return extensionInstallResultSchema.parse(response)
    },
    installFromRegistry: async (input: { namespace: string; name: string; version: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extInstallRegistry, input)
      return extensionInstallResultSchema.parse(response)
    },
    reviewRegistryInstall: async (input: { namespace: string; name: string; version: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extReviewRegistry, input)
      return extensionInstallReviewResultSchema.parse(response)
    },
    installReviewed: async (input: { token: string }) => {
      const validated = extensionInstallReviewedInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The installation review is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extInstallReviewed, validated.data)
      return extensionInstallResultSchema.parse(response)
    },
    setEnabled: async (input: { id: string; enabled: boolean }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extSetEnabled, input)
      return extensionMutationResultSchema.parse(response)
    },
    uninstall: async (input: { id: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extUninstall, input)
      return extensionMutationResultSchema.parse(response)
    },
    checkForUpdates: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extCheckUpdates)
      return extensionUpdatesResultSchema.parse(response)
    },
    update: async (input: { id: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extUpdate, input)
      return extensionInstallResultSchema.parse(response)
    },
    reviewUpdate: async (input: { id: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extReviewUpdate, input)
      return extensionInstallReviewResultSchema.parse(response)
    },
    rollbackUpdate: async (input: { id: string }) => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extRollbackUpdate, input)
      return extensionInstallResultSchema.parse(response)
    },
    readGrammar: async (input: { id: string; scopeName: string }) => {
      const validated = extensionGrammarInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionGrammarResultSchema.parse({
          ok: false,
          error: { code: 'E-EXT-INPUT', message: 'The grammar request is invalid.' }
        })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extReadGrammar, validated.data)
      return extensionGrammarResultSchema.parse(response)
    },
    hostStatus: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extHostStatus)
      return extensionHostStatusResultSchema.parse(response)
    },
    setPermissions: async (input: { id: string; permissions: string[] }) => {
      const validated = extensionPermissionsInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionHostStatusResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The permission request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extPermissions, validated.data)
      return extensionHostStatusResultSchema.parse(response)
    },
    activateHost: async (input: { id: string; reason?: string | undefined }) => {
      const validated = extensionHostActionInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionHostStatusResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The activation request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extHostActivate, validated.data)
      return extensionHostStatusResultSchema.parse(response)
    },
    deactivateHost: async (input?: { id?: string | undefined }) => {
      const validated = extensionHostStopInputSchema.safeParse(input ?? {})
      if (!validated.success) {
        return extensionHostStatusResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The stop request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extHostDeactivate, validated.data)
      return extensionHostStatusResultSchema.parse(response)
    },
    runCommand: async (input: { id?: string | undefined; command: string; args?: unknown[] | undefined }) => {
      const validated = extensionHostCommandInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionHostCommandResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The command request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extHostCommand, validated.data)
      return extensionHostCommandResultSchema.parse(response)
    },
    onHostEvent: (listener: (status: import('@openassist/shared-contracts').ExtensionHostStatus) => void) => {
      const handler = (_event: unknown, status: unknown): void => {
        const parsed = extensionHostStatusSchema.safeParse(status)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.extHostEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extHostEvent, handler) }
    },
    outputState: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extOutputState)
      return extensionOutputStateResultSchema.parse(response)
    },
    onOutputEvent: (listener: (event: import('@openassist/shared-contracts').ExtensionOutputEvent) => void) => {
      const handler = (_event: unknown, value: unknown): void => {
        const parsed = extensionOutputEventSchema.safeParse(value)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.extOutputEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extOutputEvent, handler) }
    },
    onUiRequest: (listener: (request: import('@openassist/shared-contracts').ExtensionUiRequest) => void) => {
      const handler = (_event: unknown, value: unknown): void => {
        const parsed = extensionUiRequestSchema.safeParse(value)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.extUiRequest, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extUiRequest, handler) }
    },
    onUiCancel: (listener: (requestId: string) => void) => {
      const handler = (_event: unknown, value: unknown): void => {
        const parsed = extensionUiCanceledSchema.safeParse(value)
        if (parsed.success) listener(parsed.data.requestId)
      }
      ipcRenderer.on(IPC_CHANNELS.extUiCancel, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extUiCancel, handler) }
    },
    respondUi: async (input: import('@openassist/shared-contracts').ExtensionUiResponseInput) => {
      const validated = extensionUiResponseInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The prompt answer is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extUiRespond, validated.data)
      return extensionMutationResultSchema.parse(response)
    },
    validateUiInput: async (input: import('@openassist/shared-contracts').ExtensionUiValidationInput) => {
      const validated = extensionUiValidationInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionUiValidationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The validation request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extUiValidate, validated.data)
      return extensionUiValidationResultSchema.parse(response)
    },
    openWebview: async (input: import('@openassist/shared-contracts').ExtensionWebviewInput) => {
      const validated = extensionWebviewInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionWebviewOpenResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The webview request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extWebviewOpen, validated.data)
      return extensionWebviewOpenResultSchema.parse(response)
    },
    closeWebview: async (input: import('@openassist/shared-contracts').ExtensionWebviewInput) => {
      const validated = extensionWebviewInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The webview request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extWebviewClose, validated.data)
      return extensionMutationResultSchema.parse(response)
    },
    postWebviewMessage: async (input: import('@openassist/shared-contracts').ExtensionWebviewMessageInput) => {
      const validated = extensionWebviewMessageInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The webview message is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extWebviewMessage, validated.data)
      return extensionMutationResultSchema.parse(response)
    },
    onWebviewEvent: (listener: (event: import('@openassist/shared-contracts').ExtensionWebviewEvent) => void) => {
      const handler = (_event: unknown, value: unknown): void => {
        const parsed = extensionWebviewEventSchema.safeParse(value)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.extWebviewEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extWebviewEvent, handler) }
    },
    readAsset: async (input: { id: string; path: string }) => {
      const validated = extensionAssetInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionAssetResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The asset request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extReadAsset, validated.data)
      return extensionAssetResultSchema.parse(response)
    },
    getTree: async (input: { id: string; viewId: string; parentHandle?: number | null | undefined }) => {
      const validated = extensionTreeInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionTreeResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The tree request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extTreeGet, validated.data)
      return extensionTreeResultSchema.parse(response)
    },
    onTreeEvent: (listener: (event: import('@openassist/shared-contracts').ExtensionTreeEvent) => void) => {
      const handler = (_event: unknown, event: unknown): void => {
        const parsed = extensionTreeEventSchema.safeParse(event)
        if (parsed.success) listener(parsed.data)
      }
      ipcRenderer.on(IPC_CHANNELS.extTreeEvent, handler)
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.extTreeEvent, handler) }
    },
    getConfiguration: async (input: { id: string; workspaceId?: string | null | undefined }) => {
      const validated = extensionConfigurationInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The configuration request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extConfigGet, validated.data)
      return extensionConfigurationResultSchema.parse(response)
    },
    setConfiguration: async (input: { id: string; key: string; value: string | number | boolean | null; workspaceId?: string | null | undefined }) => {
      const validated = extensionConfigurationSetInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The configuration request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extConfigSet, validated.data)
      return extensionConfigurationResultSchema.parse(response)
    },
    resetConfiguration: async (input: { id: string; key: string; workspaceId?: string | null | undefined }) => {
      const validated = extensionConfigurationResetInputSchema.safeParse(input)
      if (!validated.success) {
        return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The configuration request is invalid.' } })
      }
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.extConfigReset, validated.data)
      return extensionConfigurationResultSchema.parse(response)
    }
  }),
  phase11: Object.freeze({
    listHosts: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.phase11ListHosts)
      return adobeReportsResultSchema.parse(response)
    },
    probeAdobe: async (input: AdobeProbeInput) => {
      const validated = adobeProbeInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.phase11ProbeAdobe, validated)
      return adobeReportsResultSchema.parse(response)
    },
    resolveStatus: async (input: ResolveProbeInput) => {
      const validated = resolveProbeInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.phase11ResolveStatus, validated)
      return resolveStatusResultSchema.parse(response)
    },
    resolveRun: async (input: ResolveRunInput) => {
      const validated = resolveRunInputSchema.parse(input)
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.phase11ResolveRun, validated)
      return resolveRunResultSchema.parse(response)
    },
    runSpikes: async () => {
      const response: unknown = await ipcRenderer.invoke(IPC_CHANNELS.phase11RunSpikes)
      return spikeReportResultSchema.parse(response)
    }
  })
})

contextBridge.exposeInMainWorld('desktopApi', desktopApi)
