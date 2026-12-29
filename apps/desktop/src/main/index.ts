import { withAndroidPackages } from './android-apk-set'
import { SshLanguages } from './ssh-language'
import { sshFiles } from './ssh-files'
import { OperatorStartup } from './operator-startup'
import { makeVisionChallenge } from './vision-challenge'
import { projectHierarchyResultSchema, nativeReadinessRequestSchema, nativeReadinessResultSchema, cppIntelligenceInputSchema, cppIntelligenceResultSchema } from '@openassist/shared-contracts'
import { extensionDocumentResponseSchema, extensionDocumentEventSchema } from '@openassist/shared-contracts'
import { loadPackagedRenderer, rendererLocation, shouldRegisterAuthProtocol } from './packaged-startup'
import { ProjectSetupService, type ProjectSetupScope } from './project-setup-service'
import { setupDecisionTarget } from './setup-decision-target'
import { cachedProviderModels, providerModelSettings, providerReasoningCapabilities, visibleModels } from './provider-model-settings'
import { ProviderAccess } from './provider-access'
import { ProviderRegistryService, ProviderRegistryError } from './provider-registry-service'
import { environmentToolRecords } from './environment-tool-records'
import { runAndroidLicenseReview, type AndroidLicenseText } from './android-license-review'
import { sanitiseEnv } from './process-utils'
import { prepareAndroidDebugEndpoint } from './android-debug'
import { androidDebugInputSchema } from '@openassist/shared-contracts'
import {
  PROJECT_SETUP_CHANNELS, projectSetupPlanInputSchema, projectSetupApproveInputSchema, projectSetupIdInputSchema, projectSetupResultSchema,
  projectPendingResultSchema, projectSetupDeferSchema, projectPendingRemoveSchema,
  historyPageInputSchema, sessionsPageInputSchema, messagesPageInputSchema, codeMessagesPageInputSchema,
  sessionsPageResultSchema, messagesPageResultSchema, codeSessionsPageResultSchema, codeMessagesPageResultSchema
} from '@openassist/shared-contracts'
import { allowedPreviewNavigation, assertIpcSender, canRequestMicrophone, externalBrowserLink, isRendererDocument, rendererDocumentUrl } from './renderer-security'
import { nativeReadiness } from './native-readiness'
import { probeNativeAdapter } from './native-adapter-probe'
import { prepareClangdConfiguration, cppIntelligenceStatus, CppConfigurationError } from './cpp-intelligence'
import { CompilationDatabaseError } from './compilation-database'
import { configureRefactorWorker } from './refactor-client'
import { configureExampleWorker } from './code-examples'
import { configureSolutionWorker, indexSolutions } from './solution-index'
import { developmentModels, developmentCommand, DevelopmentWorkspaceError, confinedPath } from './development-workspace'
import { CtestError, CtestService } from './ctest-service'
import { readDotnetRestoreState, resolveDotnetSdk } from './dotnet-sdk'
import { confirmProjectRestore } from './project-restore-consent'
import { validateNativeDebugTarget, NativeDebugValidationError } from './native-debug-validation'
import { readDevelopmentPreferences, saveDevelopmentPreferences } from './development-preferences'
import { prepareCmakeQuery, readCmakeFileModel, cmakeTargetArtifact, cmakeBuildDirectory, CmakeModelError } from './cmake-file-api'
import {
  CmakePresetError, cmakePresetKitConflict, parseCmakeListPresets, planCmakePresetExecution,
  publicCmakePresetCatalog, readCmakePresets, selectedBuildPreset, selectedConfigurePreset,
  selectedTestPreset, verifyConfiguredPreset
} from './cmake-presets'
import { developmentActionInputSchema, developmentModelsResultSchema, developmentPreferencesInputSchema, cmakePresetsInputSchema, cmakePresetsResultSchema } from '@openassist/shared-contracts'
import {
  ctestCancelResultSchema, ctestDiscoveryInputSchema, ctestDiscoveryResultSchema,
  ctestRunInputSchema, ctestRunResultSchema, ctestRunSchema, ctestStateResultSchema
} from '@openassist/shared-contracts'
import { SDK_ROLES, ToolchainSelectionError } from './toolchain-selections'
import { toolchainSelectionInputSchema, toolchainSelectionResultSchema, toolchainExecutableKey } from '@openassist/shared-contracts'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { inspectToolbox, exportToolbox } from './toolbox-reader'
import { searchVisualStudio, extensionUrl, marketplaceUrl, vsixInstaller, launchVsixInstaller, installedManifests, addSxToolkit, validateDesignerForm, openStudioDesigner, validateDesignerProject, vendorDesignerHost, launchStudioFile } from './library-catalog'
import { exportDriver, replayExport } from './rdc-import'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  MessageChannelMain,
  Notification,
  powerMonitor,
  safeStorage,
  screen,
  session,
  shell,
  utilityProcess
} from 'electron'
import {
  openDatabase,
  type OpenAssistDatabase,
  type ProviderRecord,
  type WindowBounds
} from '@openassist/database'
import type { ProviderKind } from '@openassist/shared-contracts'
import {
  AdapterError,
  describeAdapterError,
  AnthropicAdapter,
  GoogleGeminiAdapter,
  OpenAICompatibleAdapter,
  verifyModelGeneration,
  type ModelAdapter
} from '@openassist/providers'
import {
  createSecretReference,
  EncryptedFileSecretStore,
  type EncryptionCodec
} from '@openassist/secure-storage'
import { BrowserWorker } from '@openassist/browser'
import { MemoryService } from '@openassist/memory'
import { MemoryControlsService } from './memory-controls-service'

import {
  assertSafeUrl,
  createDefaultToolRegistry,
  createSearchBackend,
  type ToolSearchBackend
} from '@openassist/tools'
import {
  appInfoResultSchema,
  authCredentialsSchema,
  authEmailInputSchema,
  authOtpVerifySchema,
  authPasswordResetConfirmSchema,
  authStatusResultSchema,
  chatEventSchema,
  codeEventSchema,
  remoteWorkspaceInputSchema,
  remoteLanguageInputSchema,
  remoteLanguageResultSchema,
  remoteFilesInputSchema,
  remoteFilesResultSchema,
  codeTermCreateInputSchema,
  codeTermEventSchema,
  codeTermExecInputSchema,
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
  envPinApplyInputSchema,
  envPinApplyResultSchema,
  envPinPreviewInputSchema,
  envPinPreviewResultSchema,
  envDefaultRuntimeInputSchema,
  envSetDefaultRuntimeResultSchema,
  envExposurePreviewResultSchema,
  envExposureApplyResultSchema,
  envRepairApplyAllResultSchema,
  envRepairApplyInputSchema,
  envRepairApplyResultSchema,
  envRepairHistoryResultSchema,
  envRepairReportResultSchema,
  envRunConfigsResultSchema,
  envRunConfigResultSchema,
  envRunConfigDraftSchema,
  envRunConfigIdInputSchema,
  envVerifyResultSchema,
  envCatalogStatusResultSchema,
  languageToolchainListResultSchema,
  languageInstallResultSchema,
  languageInstallInputSchema,
  languageIdSchema,
  languageAutoInstallInputSchema,
  languageAutoInstallResultSchema,
  languageToolchainEventSchema,
  envInstallInputSchema,
  envInstallJobResultSchema,
  envInstallJobsResultSchema,
  envInstallJobIdInputSchema,
  systemDiagnosticsResultSchema,
  codeFormatInputSchema,
  codeFormatResultSchema,
  codeLintInputSchema,
  codeLintCancelInputSchema,
  codeLintResultSchema,
  systemCleanupResultSchema,
  extensionsStateResultSchema,
  extensionGrammarInputSchema,
  extensionGrammarResultSchema,
  extensionHostStatusResultSchema,
  extensionHostCommandResultSchema,
  extensionHostActionInputSchema,
  extensionHostStopInputSchema,
  extensionPermissionsInputSchema,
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
  extensionOutputStateResultSchema,
  extensionOutputEventSchema,
  extensionUiRequestSchema,
  extensionUiResponseInputSchema,
  extensionUiValidationInputSchema,
  extensionUiValidationResultSchema,
  extensionWebviewInputSchema,
  extensionWebviewMessageInputSchema,
  extensionWebviewOpenResultSchema,
  extensionWebviewEventSchema,
  extensionSearchResultSchema,
  extensionSearchInputSchema,
  extensionCatalogDetailInputSchema,
  extensionCatalogDetailResultSchema,
  extensionInstallResultSchema,
  extensionInstallReviewedInputSchema,
  extensionInstallReviewResultSchema,
  extensionMutationResultSchema,
  extensionUpdatesResultSchema,
  extensionRegistryInstallInputSchema,
  extensionEnabledInputSchema,
  extensionIdInputSchema,
  envStateResultSchema,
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
  desktopLibraryInput, desktopLibraryResult,
  codeTasksStateResultSchema,
  codeTaskRunResultSchema,
  codeTaskIdInputSchema,
  codeRunFileInputSchema,
  codeNotebookInputSchema,
  codeNotebookResultSchema,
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
  androidPairInputSchema, androidPairResultSchema,
  androidProfileInputSchema, androidProfileResultSchema,
  androidInteractInputSchema,
  androidScreenshotInputSchema,
  androidScreenshotResultSchema,
  androidFlutterStatusResultSchema,
  androidFlutterStateResultSchema,
  flutterRunInputSchema,
  androidFlutterRunResultSchema,
  flutterCommandInputSchema,
  androidFlutterCommandResultSchema,
  codeInlineCompletionInputSchema,
  codeInlineCompletionResultSchema,
  codeTaskRunIdInputSchema,
  codeTaskEventSchema,
  codeChatModelsResultSchema,
  codeChatSessionResultSchema,
  codeChatSessionListResultSchema,
  codeChatMessageListResultSchema,
  codeChatSendResultSchema,
  codeChatSendInputSchema,
  codeChatSessionIdInputSchema,
  codeChatEventSchema,
  codeRepoMapResultOkSchema,
  codeBuildContextResultOkSchema,
  codeBuildContextInputSchema,
  codeRepoMapRefreshInputSchema,
  codePatchInputSchema,
  codePatchApplyInputSchema,
  codePatchIdInputSchema,
  codePatchReviewInputSchema,
  codePatchListInputSchema,
  codePatchPreviewResultSchema,
  designerCapabilitiesResultSchema,
  designerDocumentResultSchema,
  designerSaveResultSchema,
  designerCloseResultSchema,
  designerOpenInputSchema,
  designerEditInputSchema,
  designerDocumentIdInputSchema,
  designerSaveInputSchema,
  designerCloseInputSchema,
  codePatchApplyResultOkSchema,
  codePatchListResultSchema,
  codePatchGetResultSchema,
  codePatchFileInputSchema,
  codePatchHunkReviewInputSchema,
  codePatchHunkDecisionInputSchema,
  codePatchHunkApplyInputSchema,
  codePatchHunkReviewResultSchema,
  codePatchUndoInputSchema,
  codePatchUndoResultEnvelopeSchema,
  codeAIContextRequestSchema,
  codeAIContextResultSchema,
  codeAIActionInputSchema,
  codeAIActionResultEnvelopeSchema,
  codeAgentEventSchema,
  codeAgentStartInputSchema,
  codeAgentStartResultOkSchema,
  codeAgentTurnIdInputSchema,
  codeAgentSetPermissionInputSchema,
  codeAgentPermissionResultSchema,
  codeAgentAuditListInputSchema,
  codeAgentAuditResultOkSchema,
  codeTermExecOutcomeResultSchema,
  codeTermResizeInputSchema,
  codeTermSessionIdInputSchema,
  codeTermSessionResultSchema,
  codeTermStateResultSchema,
  codeTermWriteInputSchema,
  codeFsCreateInputSchema,
  codeCreateProjectResultSchema,
  projectCreationsResultSchema,
  codeTestSuitesResultSchema,
  projectCreationIdInputSchema,
  projectCreationMutationResultSchema,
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
  createProviderSchema,
  isProviderAddress,
  providerAddressMessage,
  defaultAppSettings,
  defaultShellPreferences,
  IPC_CHANNELS,
  platformSchema,
  providerDeleteResultSchema,
  providerIdSchema,
  providerModelSelectionSchema,
  providerModelsResultSchema,
  previewProviderSchema,
  providerVerificationResultSchema,
  providerResultSchema,
  providersResultSchema,
  providerSchema,
  updateProviderSchema,
  shellPreferencesPatchSchema,
  shellPreferencesResultSchema,
  shellPreferencesSchema,
  shellPreferencesLegacyMeetingsSchema,
  type AppInfoResult,
  type AppSettingsResult,
  type ChatAbortResult,
  type ChatEvent,
  type CodeEvent,
  type CodeAgentEvent,
  type CodeTermEvent,
  type CodeGitEvent,
  type CodeTaskEvent,
  type CodeChatEvent,
  type ChatExportApiResult,
  type ChatSearchResult,
  type ChatStartResult,
  type EmptyOkResult,
  type LogsExportApiResult,
  type MessagesResult,
  type SessionMutationResult,
  type SessionResult,
  type UpdateCheckResult,
  type CheckpointCleanupPreviewResult,
  type Provider,
  type ProviderDeleteResult,
  type ProviderModelsResult,
  type ProviderVerificationResult,
  type ProviderResult,
  type ProvidersResult,
  type SessionsResult,
  type ShellPreferencesResult,
  type ToolsResult,
  type Workspace,
  type WorkspaceResult,
  type WorkspaceTrustResult,
  type RunListResult,
  type RunTasksResult,
  type RunTaskResult,
  type RunDetailResult,
  type RunActionResult,
  runActionResultSchema,
  type CheckpointReviewResult,
  type CheckpointRevertResult,
  type RunExportResult,
  approvalResponseResultSchema,
  permissionGrantsListInputSchema,
  permissionGrantRevokeInputSchema,
  permissionDecisionsListInputSchema,
  permissionGrantsResultSchema,
  permissionDecisionsResultSchema,
  type PermissionGrantsResult,
  type PermissionDecisionsResult,
  toolsResultSchema,
  workspaceChangedPayloadSchema,
  workspaceResultSchema,
  workspaceTrustResultSchema,
  workspaceTrustSetInputSchema,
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
  workspaceStateSchema,
  windowEventSchema,
  windowInfoSchema,
  windowListResultSchema,
  windowOpenInputSchema,
  windowOpenResultEnvelopeSchema,
  windowFocusInputSchema,
  windowRevealInputSchema,
  windowMutationResultSchema,
  windowCloseStateInputSchema,
  windowSaveAllResultInputSchema,
  type WindowInfo,
  type WindowSaveAllResultInput,
  type ApprovalResponseResult,
  type ConfirmationRequest,
  memoryAppendDailySchema,
  memoryDailyResultSchema,
  memoryFileResultSchema,
  memoryFilesResultSchema,
  memorySearchQuerySchema,
  memorySearchResultSchema,
  memoryStatusResultSchema,
  memoryManageResultSchema,
  memoryUndoSchema,
  memoryWriteSchema,
  redactionRulesResultSchema,
  redactionRulesSchema,
  tutorialCompletionSchema,
  tutorialStateResultSchema,
  type MemoryDailyResult,
  type MemoryFileResult,
  type MemoryFilesResult,
  type MemorySearchResult,
  type MemoryStatusResult,
  type RedactionRulesResult,
  type TutorialStateResult,
  browserStatusResultSchema,
  searchProviderConfigSchema,
  searchProviderKindSchema,
  searchProviderResultSchema,
  type BrowserStatusResult,
  type SearchProviderKind,
  type SearchProviderResult,
  skillAgentSelectionSchema,
  skillCancelSchema,
  skillInstallSchema,
  skillMutationResultSchema,
  skillResultSchema,
  skillRunApiResultSchema,
  skillRunRequestSchema,
  skillSearchSchema,
  skillSecretSchema,
  skillsResultSchema,
  skillToggleSchema,
  skillUninstallSchema,
  type SkillMutationResult,
  type SkillResult,
  type SkillRunApiResult,
  type SkillsResult,
  channelControlResultSchema,
  channelControlSchema,
  channelsResultSchema,
  cronPreviewRequestSchema,
  cronPreviewResultSchema,
  gatewayEventSchema,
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
  type ChannelControlResult,
  type ChannelsResult,
  type GatewayEvent,
  type GatewayHealth,
  type GatewayHealthResult,
  type HeartbeatResult,
  type Schedule,
  type ScheduleDraft,
  type ScheduleMutationResult,
  type ScheduleResult,
  type ScheduleRunsResult,
  type SchedulesResult,
  type TelegramStatusResult,
  type AuthStatusResult,
  type AuthActionResult,
  type AuthPasswordResult,
  type UserProfileResult,
  computerUseControlSchema,
  computerUseEngineReportResultSchema,
  computerUseEventSchema,
  computerUseForgetSkillSchema,
  computerUseSettingsPatchSchema,
  computerUseSnapshotResultSchema,
  computerUseViewResultSchema,
  computerUseGuideResultSchema,
  computerUseTaskSchema,
  type ComputerUseEvent,
  type ComputerUseSnapshotResult,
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
  dapFlutterLaunchInputSchema,
  dapFlutterCommandInputSchema,
  dapSessionIdSchema,
  dapSessionResultSchema,
  dapSessionsResultSchema,
  dapSetBreakpointsInputSchema,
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
  buildStartInputSchema,
  buildStartResultSchema,
  buildStateResultSchema,
  buildCancelResultSchema,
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
  testRunStartResultSchema,
  testRunStateResultSchema,
  testRunCancelResultSchema,
  testRunStartInputSchema,
  testCancelSuiteInputSchema,
  testCancelSuiteResultSchema,
  testConcurrencyResultSchema,
  ideServersResultSchema,
  ideSessionIdSchema,
  cloudPairConfirmSchema,
  previewStartInputSchema,
  previewPointSchema, previewElementSchema,
  previewStateSchema,
  type PreviewState,
  ideCancelQueryInputSchema,
  ideDocumentChangeInputSchema,
  ideSessionResultSchema,
  ideSessionsResultSchema,
  apiErrorSchema,
  emptyOkResultSchema,
  inQuietHours,
  adobeProbeInputSchema,
  adobeReportsResultSchema,
  providerKindSchema,
  resolveProbeInputSchema,
  resolveRunInputSchema,
  resolveRunResultSchema,
  resolveStatusResultSchema,
  spikeReportResultSchema,
  type AdobeProbeInput,
  type EnvExposureApplyInput,
  type EnvSpawnConsumer,
  type ResolveProbeInput,
  type ResolveRunInput,
  type IdeEvent,
  type IdePosition,
  type IdeQueryData,
  type CodeTaskRun
} from '@openassist/shared-contracts'
import { z } from 'zod'
import { ApprovalGateway } from './approval-gateway'
import { AppSettingsService } from './app-settings-service'
import { WindowsReleaseUpdates } from './windows-release-updates'
import { AuthService } from './auth-service'
import { AuthLoopbackServer, type AuthLoopbackDelivery, type AuthLoopbackOutcome } from './auth-loopback'
import { LanguageToolchainService, languageDownloadUrl, detectWorkspaceToolchains, LANGUAGE_CATALOG } from './language-toolchains'
import { ProfileService } from './profile-service'
import { ChatService } from './chat-service'
import { ComputerUseService } from './computer-use-service'
import { LocalOperatorSpeech } from './operator-mic'
import { computerProjectTasks } from './computer-project-tasks'
import { EnvironmentService, analyzeWorkspaceRequirements } from './environment-service'
import { verifyEnvironmentPlan, type SpawnEnvironmentProviders } from './environment-verification'
import { ProvisioningService } from './provisioning-service'
import { ExtensionError, ExtensionService } from './extension-service'
import { bindSshIdentity } from './ssh-session-identity'
import { readSshVsix } from './ssh-workbench'
import { closeExtensionDock, openExtensionWorkspace, extensionTool, installRuntimePackage, runtimeVersion, runtimePackages, uninstallRuntimePackage } from './full-extension-workbench'
import { parseVscodeLaunch } from './vscode-launch'
import { ExtensionRuntimeStateService } from './extension-runtime-state'
import { ExtensionAuthService } from './extension-auth-service'
import { CodeInlineCompletionService } from './code-inline-completion-service'
import { DiagnosticsService } from './diagnostics-service'
import { CodeFormatService } from './format-service'
import { LintService } from './lint-service'
import { loadCatalogConfig } from './catalog-config'
import { bundledResourcesDir } from './bundled-runtimes'
import { fetchSignedCatalog, detectProjects, buildProjectGraph, discoverTestSuites } from '@openassist/environment'
import { createExposureAdapter, SystemExposureService } from './system-exposure'
import { EnvironmentRepairService, RepairError } from './environment-repair'
import { IdeService, IdeServiceError, type IdeLanguageServiceRecorder } from './ide-service'
import { PreviewSession } from './preview-session'
import { WebDesignerService } from './designer-service'
import { spawn, spawnSync } from 'node:child_process'
import { CloudService, CloudServiceError } from './cloud-service'
import { hostedAgent } from './hosted-agent'
import { BuildScheduler, BuildSchedulerError, type BuildRunnerResult } from './build-scheduler'
import { planBuilds, selectedBuildPlan, type BuildConfiguration } from './build-plan'
import { BuildProfileError, BuildProfileService, envReferenceStatus, overridesForNode, redactSecretValues, type NodeOverrides } from './build-profile'
import { discoverProjectArtifacts } from './artifact-discovery'
import { TestRunService } from './test-orchestrator'
import { TestConcurrencyService } from './test-concurrency'
import {
  DOTNET_DEBUG_LANGUAGE,
  NETCOREDBG_ADAPTER_ID,
  buildOutputLines,
  findDotnetBuildTask,
  inspectDotnetTools,
  logpointBreakpoints,
  probeDotnetEnvironment,
  readDotnetProjects,
  resolveDotnetArtifacts,
  type DotnetCommandRunner
} from './dotnet-debug'
import {
  NATIVE_LANGUAGE,
  findNativeBuildTask,
  inspectNativeTools,
  nativeLogpointLines,
  normalizeProjectDirectory,
  probeNativeEnvironment,
  readNativeProjects,
  resolveNativeArtifact
} from './native-debug'
import { findServerSpec, resolveExecutable } from '@openassist/computer-use'
import { findJdk, findAndroidSdkRoot, probeAndroidToolchain, scanAndroidSdk, type AndroidToolchain } from './android-toolchain'
import { discoverAndroidProjects, readAndroidProject, summarizeAndroidProject } from './android-project'
import { readFlutterProject } from './flutter-project'
import { AndroidBuildSession } from './android-build-session'
import { androidBuildReadinessInputSchema, androidBuildReadinessResultSchema, androidBuildCancelResultSchema } from '@openassist/shared-contracts'
import { AndroidDeviceService } from './android-device'
import { getAndroidSdkService, verifyInstalledSdkPackages, type AndroidSdkService } from './android-sdk'
import { androidCommandLineEnvironment, AndroidToolError, spawnTool } from './android-process'
import { AndroidVirtualManager } from './android-virtual-manager'
import { measureFreeBytes } from './android-host'
import { FLUTTER_ADAPTER_ID } from './flutter-debug'
import { SigningError, SigningService } from './signing'
import { lstatSync } from 'node:fs'
import type { CodeTaskOverrides } from './code-task-service'
import { ExtensionHostManager, type WorkspaceContext } from './extension-host-manager'
import { CodeServiceError, CodeWorkspaceService } from './code-workspace-service'
import { BuildPerformanceLedger, toolInventory } from './capability-closure'
import { bindContainerContext } from './remote-runtime'
import { devContainerConfig, upDevContainer } from './dev-container'
import { CodeTerminalError, CodeTerminalService } from './code-terminal-service'
import { CodeGitError, CodeGitService } from './code-git-service'
import { CodeTaskError, CodeTaskService } from './code-task-service'
import { CodeChatError, CodeChatService } from './code-chat-service'
import { CodeContextError, CodeContextService } from './code-context-service'
import { CodePatchError, CodePatchService } from './code-patch-service'
import { CodeAIService, CodeAIError } from './code-ai-service'
import { CodeAgentError, CodeAgentService } from './code-agent-service'
import { CodeSettingsService } from './code-settings-service'
import { Phase11Service, Phase11ServiceError } from './phase11-service'
import { cronValidationIssue, previewCronSchedule } from '@openassist/gateway'
import { AppScheduleExecutor } from './schedule-executor'
import { GatewayProcessController } from './gateway-process-controller'
import { SkillManager } from './skill-manager'
import { IntegrationHub, HubError, type HubLookup } from './integration-hub'
import { integrationResultSchema, type IntegrationResult } from '@openassist/shared-contracts'

const hubs = new Map<string, IntegrationHub>()
function closeHub(id: string) {
  const hub = hubs.get(id)
  hubs.delete(id)
  void hub?.dispose().catch(() => undefined)
}
import { BUILTIN_SKILLS } from './builtin-skills'
import { ToolRunner } from './tool-runner'
import { PermissionService } from './permission-service'
import { buildTutorialState, isTutorialItem } from './tutorial-catalog'
import { JsonlLogger, StartupLogger } from './startup-logger'
import { TELEGRAM_CHANNEL_ID } from './telegram-connector'
import { TelegramChannelService } from './telegram-channel-service'
import { appendLedgerEvent, beginLedgerRun, ledgerWorkspaceId, subscribeRunLedger } from './run-ledger'
import { currentWindowScope, currentWindowWorkspace, runWithWindowScope, type WindowWorkspaceScope } from './window-context'
import { assertIpcPayload } from './ipc-payload'
import { TaskRunLedger } from './task-run-ledger'
import { CheckpointStore } from './checkpoint-store'

const currentDirectory = dirname(fileURLToPath(import.meta.url))
configureRefactorWorker(join(currentDirectory, 'refactor-worker.js'))
configureExampleWorker(join(currentDirectory, 'code-example-worker.js'))
configureSolutionWorker(join(currentDirectory, 'solution-worker.js'))
const RENDERER_RECOVERY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SXCLAW recovery</title>
  <style>
    :root { color-scheme: dark; font-family: system-ui, sans-serif; background: #090b10; color: #eef2ff; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; }
    main { width: min(32rem, calc(100% - 3rem)); padding: 2rem; border: 1px solid #293147; border-radius: 1rem; background: #111722; }
    h1 { margin: 0 0 0.75rem; font-size: 1.5rem; }
    p { margin: 0.5rem 0; color: #b8c0d9; line-height: 1.55; }
    code { color: #d9e4ff; }
  </style>
</head>
<body><main role="alert"><h1>SXCLAW could not load the interface</h1><p>Your local data is unchanged. Close the app, restart it, and review <code>logs/startup.jsonl</code> in the SXCLAW data folder if the problem continues.</p><p style="margin-top:1.25rem;color:#8b93ad;font-size:0.85rem">Made with ❤️ by Siddharth</p></main></body>
</html>`
let startupLogger: StartupLogger | undefined

const logStartup = (
  level: 'info' | 'warn' | 'error',
  event: string,
  details: Readonly<Record<string, unknown>> = {},
  error?: unknown
): void => {
  // Process-relative milestones survive guest clock changes and include
  // the time spent loading Electron and the main bundle before app_ready.
  const timed = { ...details, sinceStartMs: Math.round(process.uptime() * 1_000) }
  if (level === 'error') startupLogger?.error(event, error, timed)
  else startupLogger?.[level](event, timed)
}

// Runtime diagnostics channel (main.jsonl), separate from startup.jsonl so a
// crash after launch does not get lost among startup milestones. Same redacted,
// rotated, mode-0600 writer; never throws. Used for process-level faults below
// and available to any future runtime event worth a durable, local, redacted
// record.
let mainLogger: JsonlLogger | undefined

const logMain = (
  level: 'info' | 'warn' | 'error',
  event: string,
  details: Readonly<Record<string, unknown>> = {},
  error?: unknown
): void => {
  if (level === 'error') mainLogger?.error(event, error, details)
  else mainLogger?.[level](event, details)
}

const SHELL_PREFERENCES_KEY = 'shell.preferences'
const WORKSPACE_STATE_KEY = 'workspace.state'
const WORKSPACE_TRUST_KEY = 'workspace.trust'
const workspaceTrustStateSchema = z.object({ path: z.string().min(1), trust: z.enum(['untrusted', 'trusted']) }).strict()
/** Per-project trust map. Multi-window sessions can therefore be trusted independently. */
const WORKSPACE_TRUST_MAP_KEY = 'workspace.trust.map.v1'
const workspaceTrustMapSchema = z.object({
  version: z.literal(1),
  entries: z.record(z.string().min(1).max(4_096), z.enum(['untrusted', 'trusted']))
}).strict()
const REDACTION_RULES_KEY = 'memory.redactions'
const SEARCH_PROVIDER_KEY = 'search.provider'
const SEARCH_SECRET_REFERENCE = 'search-provider'

/**
 * Auth-only Supabase config, sourced from environment variables (never
 * hardcoded). electron-vite statically injects `import.meta.env.MAIN_VITE_*`
 * from `.env` at build time; `.env` is gitignored and `.env.example` documents
 * the shape. See those files.
 *
 * The publishable key is a PUBLIC, RLS-scoped client key by design (Supabase's
 * own docs treat it as safe to ship in client apps) — it is not a secret. No
 * service-role / secret key or Google OAuth client secret is ever read here or
 * embedded anywhere in the app; those live only in the Supabase dashboard.
 *
 * If the variables are absent (e.g. a checkout without a `.env`), the values
 * are empty strings and auth wiring is skipped rather than crashing startup —
 * the local-first app still runs. `isSupabaseConfigured` gates that.
 */
const SUPABASE_URL = import.meta.env.MAIN_VITE_SUPABASE_URL ?? ''
const releaseUpdates = new WindowsReleaseUpdates()
const SUPABASE_ANON_KEY = import.meta.env.MAIN_VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
// E2E runs offline and never touches Supabase: forcing "not configured" at
// runtime makes getStatus report the offline path (below) so the deterministic
// journey suite enters the app through the real "Continue offline" control,
// with no network and no credentials. process.env is read at runtime (unlike
// the build-time-inlined import.meta.env above), so a normal build is unaffected.
const isE2E = process.env.OPENASSIST_E2E === '1'
const isSupabaseConfigured = SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0 && !isE2E
const AUTH_PROTOCOL = 'axiom'
const AUTH_REDIRECT_URI = 'axiom://auth-callback'
// This is also the only web origin allowed to post a callback. A legacy
// build environment must never add a second origin to the receiver.
const GOOGLE_RETURN_ORIGIN = 'https://www.sxclawai.com'

const searchProviderStateSchema = z.object({ kind: searchProviderKindSchema })

/**
 * Holds the BYOK search provider. The key lives in encrypted storage and is only ever handed to
 * the backend that talks to that one vendor.
 */
class SearchProviderManager {
  readonly #database: OpenAssistDatabase
  readonly #secretStore: EncryptedFileSecretStore
  #backend: ToolSearchBackend | undefined
  #kind: SearchProviderKind | null = null

  constructor(database: OpenAssistDatabase, secretStore: EncryptedFileSecretStore) {
    this.#database = database
    this.#secretStore = secretStore
  }

  get kind(): SearchProviderKind | null {
    return this.#kind
  }

  get backend(): ToolSearchBackend | undefined {
    return this.#backend
  }

  async load(): Promise<void> {
    const state = this.#database.settings.get(SEARCH_PROVIDER_KEY, searchProviderStateSchema)
    if (state === undefined) return

    try {
      const apiKey = await this.#secretStore.get(createSecretReference(SEARCH_SECRET_REFERENCE))
      if (apiKey === undefined) return
      this.#kind = state.kind
      this.#backend = createSearchBackend(state.kind, { apiKey })
    } catch {
      this.#kind = null
      this.#backend = undefined
    }
  }

  async set(kind: SearchProviderKind, apiKey: string): Promise<void> {
    await this.#secretStore.set(createSecretReference(SEARCH_SECRET_REFERENCE), apiKey)
    this.#database.settings.set(SEARCH_PROVIDER_KEY, { kind })
    this.#kind = kind
    this.#backend = createSearchBackend(kind, { apiKey })
  }

  async clear(): Promise<void> {
    await this.#secretStore.delete(createSecretReference(SEARCH_SECRET_REFERENCE)).catch(() => undefined)
    this.#database.settings.set(SEARCH_PROVIDER_KEY, null)
    this.#kind = null
    this.#backend = undefined
  }
}

function readTutorialState(database: OpenAssistDatabase): TutorialStateResult {
  try {
    const completions = new Map(
      database.attribution
        .listTutorialCompletions()
        .map((completion) => [completion.itemId, completion.completedAt] as const)
    )
    return tutorialStateResultSchema.parse({ ok: true, data: buildTutorialState(completions) })
  } catch {
    return {
      ok: false,
      error: { code: 'E-TUTORIAL-READ', message: 'Tutorial progress could not be loaded.' }
    }
  }
}

/** A workspace that no longer exists is reported as absent rather than silently trusted. */
function readWorkspace(database: OpenAssistDatabase): Workspace | null {
  const scoped = currentWindowWorkspace()
  try {
    if (scoped !== undefined) {
      if (scoped === null) return null
      return statSync(scoped.path).isDirectory() ? scoped : null
    }
    const state = database.settings.get(WORKSPACE_STATE_KEY, workspaceStateSchema)
    const workspace = state?.workspace ?? null
    if (workspace === null) return null
    return statSync(workspace.path).isDirectory() ? workspace : null
  } catch {
    return null
  }
}

function readWorkspaceTrustForPath(database: OpenAssistDatabase, workspacePath: string | null): 'untrusted' | 'trusted' {
  if (workspacePath === null) return 'untrusted'
  try {
    const map = database.settings.get(WORKSPACE_TRUST_MAP_KEY, workspaceTrustMapSchema)
    const scoped = map?.entries[workspacePath]
    if (scoped !== undefined) return scoped
    const legacy = database.settings.get(WORKSPACE_TRUST_KEY, workspaceTrustStateSchema)
    return legacy?.path === workspacePath ? legacy.trust : 'untrusted'
  } catch {
    return 'untrusted'
  }
}

function readWorkspaceTrust(database: OpenAssistDatabase): 'untrusted' | 'trusted' {
  return readWorkspaceTrustForPath(database, readWorkspace(database)?.path ?? null)
}

/** True when this folder already has an explicit trust decision (either value). */
function hasWorkspaceTrustDecision(database: OpenAssistDatabase, workspacePath: string): boolean {
  try {
    const map = database.settings.get(WORKSPACE_TRUST_MAP_KEY, workspaceTrustMapSchema)
    if (map?.entries[workspacePath] !== undefined) return true
    const legacy = database.settings.get(WORKSPACE_TRUST_KEY, workspaceTrustStateSchema)
    return legacy?.path === workspacePath
  } catch {
    return false
  }
}

/** Records one folder's decision. Bounded so trust never becomes an unbounded log. */
function writeTrustForPath(database: OpenAssistDatabase, workspacePath: string, trust: 'untrusted' | 'trusted'): boolean {
  try {
    const map = database.settings.get(WORKSPACE_TRUST_MAP_KEY, workspaceTrustMapSchema) ?? { version: 1 as const, entries: {} }
    const entries = { ...map.entries, [workspacePath]: trust }
    const keys = Object.keys(entries)
    for (const stale of keys.slice(0, Math.max(0, keys.length - 500))) delete entries[stale]
    database.settings.set(WORKSPACE_TRUST_MAP_KEY, { version: 1, entries })
    return true
  } catch {
    return false
  }
}

function writeWorkspaceTrust(database: OpenAssistDatabase, trust: 'untrusted' | 'trusted'): WorkspaceTrustResult {
  const workspace = readWorkspace(database)
  if (workspace === null) return { ok: false, error: { code: 'E-WORKSPACE-TRUST-NO-WORKSPACE', message: 'Open a workspace before changing its trust.' } }
  if (!writeTrustForPath(database, workspace.path, trust)) {
    return { ok: false, error: { code: 'E-WORKSPACE-TRUST-SAVE', message: 'The workspace trust decision could not be saved.' } }
  }
  return { ok: true, data: { trust, workspaceAvailable: true } }
}

function writeWorkspace(database: OpenAssistDatabase, workspace: Workspace | null): WorkspaceResult {
  try {
    const state = workspaceStateSchema.parse({ workspace })
    database.settings.set(WORKSPACE_STATE_KEY, state)
    return workspaceResultSchema.parse({ ok: true, data: state })
  } catch {
    return {
      ok: false,
      error: { code: 'E-WORKSPACE-SAVE', message: 'The workspace folder could not be saved.' }
    }
  }
}

function getShellPreferences(database: OpenAssistDatabase): ShellPreferencesResult {
  try {
    let preferences = database.settings.get(SHELL_PREFERENCES_KEY, shellPreferencesSchema)
    if (preferences === undefined) {
      // The Meetings section was removed from the shell. A preference blob saved by an
      // older build may still carry primarySection 'meetings'; the strict enum would
      // reject the WHOLE blob (theme, language, panel sizes with it). Migrate that one
      // field to 'agent' and write the normalized blob back so this runs only once.
      const legacy = database.settings.get(SHELL_PREFERENCES_KEY, shellPreferencesLegacyMeetingsSchema)
      if (legacy !== undefined) {
        preferences = { ...legacy, primarySection: legacy.primarySection === 'meetings' ? 'agent' : legacy.primarySection }
        database.settings.set(SHELL_PREFERENCES_KEY, preferences)
      }
    }
    return shellPreferencesResultSchema.parse({
      ok: true,
      data: preferences ?? defaultShellPreferences
    })
  } catch {
    return {
      ok: false,
      error: {
        code: 'E-PREFERENCES-READ',
        message: 'Shell preferences could not be loaded.'
      }
    }
  }
}

function toProvider(record: ProviderRecord, database?: OpenAssistDatabase): Provider {
  const reasoningCapabilities = database === undefined ? undefined : providerReasoningCapabilities(database, record.id)
  return providerSchema.parse({
    id: record.id,
    kind: record.kind,
    label: record.label,
    ...(record.baseUrl === null || !isProviderAddress(record.baseUrl) ? {} : { baseUrl: record.baseUrl }),
    enabled: record.enabled,
    ...(record.defaultModel === null ? {} : { defaultModel: record.defaultModel }),
    ...(record.verification === undefined ? {} : { verification: record.verification }),
    configured:
      record.kind === 'ollama' || record.kind === 'local' || record.keyRef !== null,
    // The discovery cache rides along so the setup dialog's model dropdown exists
    // on reopen — without it, closing the dialog stranded setup half-done.
    models: cachedProviderModels(record),
    visibleModels: database ? visibleModels(database, record.id) : [],
    ...(reasoningCapabilities === undefined ? {} : { reasoningCapabilities }),
    createdAt: record.createdAt
  })
}

/**
 * Build an adapter from raw connection fields. Shared by every caller so an
 * unsaved "Test connection" uses the SAME adapter, defaults and validation as a
 * saved provider — a preview that behaved differently would be a false promise.
 */
function adapterFromFields(fields: {
  kind: ProviderKind
  label?: string
  baseUrl?: string
  apiKey?: string
}): ModelAdapter {
  if (fields.baseUrl && !isProviderAddress(fields.baseUrl)) throw new AdapterError('CONFIGURATION_ERROR', providerAddressMessage)
  if (fields.kind === 'anthropic') {
    if (fields.apiKey === undefined) throw new Error('Anthropic key is missing')
    return new AnthropicAdapter({
      apiKey: fields.apiKey,
      label: fields.label ?? fields.kind,
      ...(fields.baseUrl === undefined ? {} : { baseUrl: fields.baseUrl })
    })
  }
  if (fields.kind === 'google') {
    if (fields.apiKey === undefined) throw new Error('Google key is missing')
    return new GoogleGeminiAdapter({
      apiKey: fields.apiKey,
      label: fields.label ?? fields.kind,
      ...(fields.baseUrl === undefined ? {} : { baseUrl: fields.baseUrl })
    })
  }

  return new OpenAICompatibleAdapter({
    provider: fields.kind,
    label: fields.label ?? fields.kind,
    ...(fields.apiKey === undefined ? {} : { apiKey: fields.apiKey }),
    ...(fields.baseUrl === undefined ? {} : { baseUrl: fields.baseUrl })
  })
}

const providerAccess = new ProviderAccess()

async function createModelAdapter(
  record: ProviderRecord,
  secretStore: EncryptedFileSecretStore,
  database: OpenAssistDatabase
): Promise<ModelAdapter> {
  if (record.baseUrl !== null && !isProviderAddress(record.baseUrl)) {
    throw new AdapterError('CONFIGURATION_ERROR', providerAddressMessage)
  }
  const provider = toProvider(record)
  const apiKey = record.keyRef === null
    ? undefined
    : await secretStore.get(createSecretReference(record.keyRef))
  return providerAccess.bind(record.id, adapterFromFields({
    kind: provider.kind,
    label: provider.label,
    ...(provider.baseUrl === undefined ? {} : { baseUrl: provider.baseUrl }),
    ...(apiKey === undefined ? {} : { apiKey })
  }), () => {
    const current = database.providers.get(record.id)
    return current?.enabled === true && current.baseUrl === record.baseUrl && current.keyRef === record.keyRef
  })
}

function createChatEventSink(sender: Electron.WebContents): (event: ChatEvent) => void {
  return (event) => {
    if (sender.isDestroyed()) return
    const validated = chatEventSchema.safeParse(event)
    if (validated.success) sender.send(IPC_CHANNELS.chatEvent, validated.data)
  }
}

/**
 * The E2 spawn providers, registered by the window bootstrap when each service is
 * constructed. The IPC verification handler and the bootstrap live in different
 * closures, so the registry is module-level in main. An empty registry is honest:
 * verification reports `unavailable` for consumers that were never wired.
 */
const spawnEnvironmentProviders: SpawnEnvironmentProviders = {}

/**
 * The directory holding the installer's bundled runtime payload. Packaged builds
 * always use `resources/bundled`; a dev/E2E run opts in explicitly through
 * OPENASSIST_BUNDLED_DIR. Shared by first-run hydration and the retry IPC so both
 * read exactly the same source.
 */
const bundledSetupDirectory = (): string =>
  bundledResourcesDir({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: app.getAppPath(),
    override: process.env.OPENASSIST_BUNDLED_DIR ?? null
  })

/** Preserve a typed extension error code; anything else gets the caller's fallback. */
const extensionFailure = (error: unknown, fallback: string): { code: string; message: string } => ({
  code: typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : fallback,
  message: error instanceof Error ? error.message : String(error)
})

/**
 * Session H — every workspace-sensitive service that can hold live state
 * (watchers, task runs, PTYs, LSP/DAP children, extension hosts, AI turns) is
 * owned by ONE native window. A second project window can therefore build,
 * test, debug, chat and run extensions without replacing or observing the
 * first window's state.
 */
interface WorkspaceServices {
  readonly code: CodeWorkspaceService
  readonly codeTerm: CodeTerminalService
  readonly codeGit: CodeGitService
  readonly codeTasks: CodeTaskService
  readonly ide: IdeService
  readonly formatting: CodeFormatService
  readonly linting: LintService
  readonly codeChat: CodeChatService
  readonly codeContext: CodeContextService
  readonly codePatch: CodePatchService
  readonly codeAgent: CodeAgentService
  readonly codeAI: CodeAIService
  readonly buildScheduler: BuildScheduler
  readonly buildTimings: BuildPerformanceLedger
  readonly testRuns: TestRunService
  readonly ctest: CtestService
  readonly androidBuild: AndroidBuildSession
  readonly extensionHost: ExtensionHostManager
  readonly preview: PreviewSession
  readonly webDesigner: WebDesignerService
}

interface ManagedWindowState {
  readonly id: string
  readonly window: BrowserWindow
  /** Retain the identity before Electron destroys the native WebContents. */
  readonly webContentsId: number
  readonly scope: WindowWorkspaceScope
  readonly createdAt: number
  lastActiveAt: number
  persisted: boolean
  services: WorkspaceServices | null
  /** Set for the duration of one build/test run in THIS window. */
  buildOverrides: Map<string, NodeOverrides>
  buildSecretValues: string[]
  testSecretValues: string[]
  /** Close handshake state; sender/request id are bound together in main. */
  closeRequestId: string | null
  allowClose: boolean
  lastCloseDirtyCount: number | null
}

interface WorkspaceRuntime {
  current(): ManagedWindowState | undefined
  fromSender(sender: Electron.WebContents): ManagedWindowState | undefined
  attach(window: BrowserWindow, id: string, createdAt: number, workspace: Workspace | null, persisted: boolean): ManagedWindowState
  detach(id: string): ManagedWindowState | undefined
  list(): ManagedWindowState[]
  byWorkspace(path: string): ManagedWindowState | undefined
  focus(id: string): boolean
  broadcast(): void
  activeTaskCount(): number
  disposeWindow(state: ManagedWindowState): Promise<void>
  shutdownAll(): Promise<void>
}

/**
 * Per-workspace AI briefs: what toolchains this folder really has. Held at module
 * scope because each window owns its services but the workspace path is the key.
 */
const projectBriefs = new Map<string, string>()
let projectBriefRefresh: ((root: string) => Promise<void>) | null = null

/** The brief for a workspace, computing it in the background on first use. */
function projectBriefFor(root: string | null): string | null {
  if (root === null) return null
  const cached = projectBriefs.get(root)
  if (cached !== undefined) return cached
  void projectBriefRefresh?.(root)
  return null
}

let activeWorkspaceRuntime: WorkspaceRuntime | null = null
let onSetupIdentityChange: (() => void) | null = null
let cleanupAndroidOwner: ((windowId: string, workspace: string | null) => Promise<void>) | null = null
const managedWindows = new Map<string, ManagedWindowState>()
const managedByWebContents = new Map<number, ManagedWindowState>()

/**
 * Every IPC handler runs inside the native window that sent it. This makes
 * `readWorkspace`, trust, and the service proxies below resolve THIS window's
 * project; no handler can authenticate itself by passing a window id.
 */
function handle(
  channel: string,
  listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown
): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    const state = activeWorkspaceRuntime?.fromSender(event.sender)
    assertIpcSender(event.sender, event.senderFrame, state !== undefined, rendererDocumentUrl(
      rendererLocation({ isPackaged: app.isPackaged, directory: currentDirectory, environment: process.env })
    ))
    if (state === undefined) throw new Error('E-IPC-SENDER: The application window is unavailable.')
    // Bound admitted requests before channel schemas allocate parsed values.
    assertIpcPayload(args)
    return runWithWindowScope(state.scope, () => listener(event, ...args))
  })
}

const windowInfo = (state: ManagedWindowState): WindowInfo => windowInfoSchema.parse({
  id: state.id,
  workspace: state.scope.workspace,
  title: (state.window.isDestroyed() ? 'SXCLAW' : state.window.getTitle()).slice(0, 255) || 'SXCLAW',
  focused: !state.window.isDestroyed() && state.window.isFocused(),
  createdAt: state.createdAt,
  lastActiveAt: state.lastActiveAt
})

/**
 * Resolve a service for the window that owns the current IPC call. Every method
 * is bound to its real instance; a missing session is a programming error and
 * fails loudly rather than silently touching another project.
 */
function workspaceService<K extends keyof WorkspaceServices>(key: K): WorkspaceServices[K] {
  return new Proxy({} as WorkspaceServices[K], {
    get: (_target, property) => {
      const services = activeWorkspaceRuntime?.current()?.services
      if (services === null || services === undefined) {
        throw new Error('No workspace session is active for this request.')
      }
      const value = services[key] as unknown as Record<PropertyKey, unknown>
      const member = value[property]
      return typeof member === 'function' ? member.bind(services[key]) : member
    }
  })
}

function registerIpcHandlers(
  database: OpenAssistDatabase,
  checkpointStore: CheckpointStore,
  taskRunLedger: TaskRunLedger,
  secretStore: EncryptedFileSecretStore,
  chat: ChatService,
  tools: ToolRunner,
  approvals: ApprovalGateway,
  permissions: PermissionService,
  memory: MemoryService,
  memoryControls: MemoryControlsService,
  search: SearchProviderManager,
  browser: BrowserWorker,
  skills: SkillManager,
  integrationFor: HubLookup,
  gateway: GatewayProcessController,
  appSettings: AppSettingsService,
  telegram: TelegramChannelService,
  auth: AuthService,
  profile: ProfileService,
  computerUse: ComputerUseService,
  phase11: Phase11Service,
  environment: EnvironmentService,
  languageToolchains: LanguageToolchainService,
  systemExposure: SystemExposureService,
  environmentRepair: EnvironmentRepairService,
  provisioning: ProvisioningService,
  extensions: ExtensionService,
  extensionRuntimeState: ExtensionRuntimeStateService,
  extensionAuth: ExtensionAuthService,
  inlineCompletion: CodeInlineCompletionService,
  diagnostics: DiagnosticsService,
  ripgrepPath: string,
  /** The composed child environment, so tool probes resolve the SAME binaries the debugger spawns. */
  getChildEnv: () => Record<string, string> | undefined
): WorkspaceRuntime {
  const providerRegistry = new ProviderRegistryService({
    database,
    secrets: secretStore,
    loadModels: async (provider, signal) => (await createModelAdapter(provider, secretStore, database)).listModels(signal),
    onChanged: () => {
      for (const owner of managedWindows.values()) {
        if (!owner.window.isDestroyed() && !owner.window.webContents.isDestroyed()) {
          owner.window.webContents.send(IPC_CHANNELS.providersChanged)
        }
      }
    }
  })
  providerRegistry.normalizeLabels()
  void providerRegistry.recover().catch(() => undefined)
  const setupScope = (ownerId: string): ProjectSetupScope | null => {
    const owner = managedWindows.get(ownerId)
    const workspacePath = owner?.scope.workspace?.path
    if (owner === undefined || owner.window.isDestroyed() || workspacePath === undefined) return null
    return { workspacePath, ownerId, userId: auth.currentUserId() ?? 'local', trusted: readWorkspaceTrustForPath(database, workspacePath) === 'trusted' }
  }
  const projectSetup = new ProjectSetupService({
    settings: database.settings,
    requirements: analyzeWorkspaceRequirements,
    storeRoot: join(app.getPath('userData'), 'store'),
    provisioning,
    currentScope: setupScope,
    recordDecision: ({ scope, planId, approved, entryIds, licenseIds }) => database.permissions.recordDecision({
      runId: null,
      category: 'runtime.install',
      target: setupDecisionTarget({ workspace: scope.workspacePath, ownerId: scope.ownerId, userId: scope.userId, planId, entryIds, licenseIds }),
      tier: 'medium',
      ruleId: 'project-setup:reviewed-plan',
      outcome: approved ? 'confirmed' : 'denied',
      decidedBy: 'user',
      grantScope: null,
      expiresAt: null,
      now: Date.now()
    }).id
  })
  environment.setProjectTools((workspaceRoot) => {
    const current = activeWorkspaceRuntime?.current()
    const owner = current?.scope.workspace?.path === workspaceRoot ? current : activeWorkspaceRuntime?.byWorkspace(workspaceRoot)
    const scope = owner === undefined ? null : setupScope(owner.id)
    return scope === null ? { toolchains: [], env: {} } : { toolchains: projectSetup.toolchainsSnapshot(scope), env: projectSetup.environmentSnapshot(scope) }
  })
  const requireSetupScope = (sender: Electron.WebContents): ProjectSetupScope => {
    const owner = managedByWebContents.get(sender.id)
    const scope = owner === undefined ? null : setupScope(owner.id)
    if (scope === null) throw new Error('Open a workspace before reviewing project setup.')
    return scope
  }
  for (const action of ['plan', 'approve', 'status', 'cancel'] as const) {
    handle(PROJECT_SETUP_CHANNELS[action], async (event, input: unknown) => {
      try {
        const scope = requireSetupScope(event.sender)
        const data = action === 'plan'
          ? await projectSetup.plan(scope, projectSetupPlanInputSchema.parse(input))
          : action === 'approve'
            ? await projectSetup.approve(scope, projectSetupApproveInputSchema.parse(input))
            : action === 'cancel'
              ? await projectSetup.cancel(scope, projectSetupIdInputSchema.parse(input))
              : await projectSetup.status(scope, projectSetupIdInputSchema.parse(input))
        if (data.state === 'completed') {
          environment.compose(scope.workspacePath)
          void projectBriefRefresh?.(scope.workspacePath)
        }
        return projectSetupResultSchema.parse({ ok: true, data })
      } catch (error) {
        return projectSetupResultSchema.parse({ ok: false, error: {
          code: error instanceof Error && 'code' in error ? String(error.code) : 'E-SETUP-REQUEST',
          message: error instanceof Error ? error.message : 'Project setup could not be completed.'
        } })
      }
    })
  }
  for (const action of ['pending', 'defer', 'removePending'] as const) {
    handle(PROJECT_SETUP_CHANNELS[action], async (event, input: unknown) => {
      try {
        const scope = requireSetupScope(event.sender)
        const data = action === 'pending' ? await projectSetup.pending(scope, projectSetupPlanInputSchema.parse(input))
          : action === 'defer' ? await projectSetup.defer(scope, projectSetupDeferSchema.parse(input))
            : await projectSetup.removePending(scope, projectPendingRemoveSchema.parse(input))
        return projectPendingResultSchema.parse({ ok: true, data })
      } catch (error) {
        return projectPendingResultSchema.parse({ ok: false, error: {
          code: error instanceof Error && 'code' in error ? String(error.code) : 'E-SETUP-PENDING',
          message: error instanceof Error ? error.message : 'Pending dependencies could not be updated.'
        } })
      }
    })
  }
  const codeBrowsers = new Map<string, { identity: string; worker: BrowserWorker }>()
  const closeCodeBrowser = (ownerId: string): void => {
    const entry = codeBrowsers.get(ownerId)
    codeBrowsers.delete(ownerId)
    if (entry !== undefined) void entry.worker.close().catch(() => undefined)
  }
  let setupUser = auth.currentUserId()
  const cancelChangedSetupUser = (): void => {
    const current = auth.currentUserId()
    if (current === setupUser) return
    chat.abortAll()
    computerUse.revokeScreenAccess('Account changed.')
    void browser.close().catch(() => undefined)
    for (const [ownerId, owner] of managedWindows) {
      projectSetup.cancelOwner(ownerId)
      owner.services?.codeChat.shutdown()
      owner.services?.codeAgent.shutdown()
      approvals.cancelOwner(ownerId)
      closeCodeBrowser(ownerId)
      void cleanupAndroidOwner?.(ownerId, owner.scope.workspace?.path ?? null)
    }
    setupUser = current
  }
  onSetupIdentityChange = cancelChangedSetupUser
  app.once('will-quit', () => { onSetupIdentityChange = null })
  const codeSettings = new CodeSettingsService(database)
  // E2E-only VSIX picker seam: a semicolon-separated queue lets one journey install
  // several real fixtures through the production extraction/validation path.
  let e2eVsixQueue: string[] | null = null
  const installReviewOwners = new Map<string, {sender: number; root?: string}>()
  const toolchainIdForPath = (executablePath: string): string | null => {
    const normalize = (value: string): string => {
      const absolute = resolve(value)
      return process.platform === 'win32' ? absolute.toLowerCase() : absolute
    }
    const target = normalize(executablePath)
    return environment.toolchains.find((candidate) => normalize(candidate.path) === target)?.id ?? null
  }
  const buildProfiles = new BuildProfileService({
    get: (key) => database.settings.get(key, { parse: (value) => value }),
    set: (key, value) => { database.settings.set(key, value) }
  })
  // One concurrency POLICY for the whole app; each window's TestRunService asks
  // this shared service for the limit and enforces it with a scoped task lease.
  const testConcurrency = new TestConcurrencyService({
    get: (key) => database.settings.get(key, { parse: (value) => value }),
    set: (key, value) => { database.settings.set(key, value) }
  })
  const ide = workspaceService('ide')
  const code = workspaceService('code')
  const codeTerm = workspaceService('codeTerm')
  const codeGit = workspaceService('codeGit')
  const codeTasks = workspaceService('codeTasks')
  const androidBuild = workspaceService('androidBuild')
  const codeChat = workspaceService('codeChat')
  const codeContext = workspaceService('codeContext')
  const codePatch = workspaceService('codePatch')
  const codeAgent = workspaceService('codeAgent')
  const codeAI = workspaceService('codeAI')
  const buildScheduler = workspaceService('buildScheduler')
  const testRuns = workspaceService('testRuns')
  const ctest = workspaceService('ctest')
  const extensionHost = workspaceService('extensionHost')
  const formatting = workspaceService('formatting')
  const linting = workspaceService('linting')
  const preview = workspaceService('preview')
  const webDesigner = workspaceService('webDesigner')
  subscribeRunLedger((event) => {
    const validated = runLedgerPublishedEventSchema.safeParse(event)
    if (!validated.success) return
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.runsEvent, validated.data)
    }
  })

  const gatewayFailure = (code: string, message: string) => ({
    ok: false as const,
    error: { code, message }
  })

  handle(IPC_CHANNELS.gatewayHealth, (): GatewayHealthResult =>
    gatewayHealthResultSchema.parse({ ok: true, data: gateway.health })
  )

  handle(IPC_CHANNELS.gatewayRestart, async (): Promise<GatewayHealthResult> => {
    try {
      return gatewayHealthResultSchema.parse({ ok: true, data: await gateway.restart() })
    } catch {
      return gatewayFailure('E-GATEWAY-RESTART', 'The gateway could not be restarted.')
    }
  })

  handle(IPC_CHANNELS.channelsList, async (): Promise<ChannelsResult> => {
    const telegramSnapshots = telegram.snapshots()
    try {
      const channels = await gateway.request({ command: 'list_channels' })
      const parsed = channelsResultSchema.safeParse({ ok: true, data: channels })
      const gatewayChannels = parsed.success && parsed.data.ok ? parsed.data.data : []
      const merged = [
        ...telegramSnapshots,
        ...gatewayChannels.filter((snapshot) => snapshot.id !== TELEGRAM_CHANNEL_ID)
      ]
      return channelsResultSchema.parse({ ok: true, data: merged })
    } catch {
      return channelsResultSchema.parse({ ok: true, data: telegramSnapshots })
    }
  })

  const controlChannel = async (
    command: 'start_channel' | 'stop_channel' | 'restart_channel',
    input: unknown
  ): Promise<ChannelControlResult> => {
    const parsed = channelControlSchema.safeParse(input)
    if (!parsed.success) {
      return gatewayFailure('E-CHANNEL-INVALID', 'The channel control request is invalid.')
    }
    const channelId = parsed.data.channelId
    if (channelId === TELEGRAM_CHANNEL_ID) {
      const changed = command === 'start_channel'
        ? await telegram.start()
        : command === 'stop_channel'
          ? await telegram.stop()
          : await telegram.restart()
      const snapshot = telegram.snapshots().find((item) => item.id === TELEGRAM_CHANNEL_ID)
      return snapshot === undefined || !changed
        ? gatewayFailure('E-CHANNEL-NOT-FOUND', 'The Telegram channel lifecycle did not change.')
        : channelControlResultSchema.parse({ ok: true, data: snapshot })
    }

    try {
      const changed = await gateway.request<boolean>({ command, input: parsed.data })
      if (!changed) {
        return gatewayFailure('E-CHANNEL-NOT-FOUND', 'The channel was not found or its lifecycle did not change.')
      }
      const channelsResult = await gateway.request<unknown>({ command: 'list_channels' })
      const parsedChannels = channelsResultSchema.safeParse(channelsResult)
      if (!parsedChannels.success) {
        return gatewayFailure('E-CHANNEL-GATEWAY', 'The channel lifecycle snapshot response is invalid.')
      }
      const channelSnapshotResult = parsedChannels.data
      if (!channelSnapshotResult.ok || !("data" in channelSnapshotResult)) {
        return gatewayFailure('E-CHANNEL-GATEWAY', 'The channel lifecycle snapshot response is invalid.')
      }
      const channel = channelSnapshotResult.data.find((snapshot) => snapshot.id === channelId)
      return channel === undefined
        ? gatewayFailure('E-CHANNEL-NOT-FOUND', 'The channel lifecycle snapshot is unavailable.')
        : channelControlResultSchema.parse({ ok: true, data: channel })
    } catch (error) {
      return gatewayFailure(
        'E-CHANNEL-GATEWAY',
        error instanceof Error ? error.message : 'The gateway could not apply the channel lifecycle control.'
      )
    }
  }

  handle(
    IPC_CHANNELS.channelsStart,
    (_event, input: unknown): Promise<ChannelControlResult> => controlChannel('start_channel', input)
  )
  handle(
    IPC_CHANNELS.channelsStop,
    (_event, input: unknown): Promise<ChannelControlResult> => controlChannel('stop_channel', input)
  )
  handle(
    IPC_CHANNELS.channelsRestart,
    (_event, input: unknown): Promise<ChannelControlResult> => controlChannel('restart_channel', input)
  )

  handle(IPC_CHANNELS.schedulesList, async (): Promise<SchedulesResult> => {
    try {
      const schedules = await gateway.request<readonly Schedule[]>({ command: 'list_schedules' })
      return schedulesResultSchema.parse({ ok: true, data: schedules })
    } catch {
      return gatewayFailure('E-SCHEDULE-LIST', 'Scheduled tasks could not be loaded.')
    }
  })

  handle(IPC_CHANNELS.schedulesPreviewCron, (_event, input: unknown) => {
    const parsed = cronPreviewRequestSchema.safeParse(input)
    if (!parsed.success) {
      return cronPreviewResultSchema.parse({
        ok: false,
        error: {
          code: 'INVALID_CRON_EXPRESSION',
          path: 'cronExpression',
          message: 'The cron preview request is invalid.'
        }
      })
    }
    try {
      return cronPreviewResultSchema.parse({
        ok: true,
        data: previewCronSchedule(
          parsed.data.cronExpression,
          parsed.data.timezone,
          parsed.data.after ?? Date.now(),
          5
        )
      })
    } catch (error) {
      return cronPreviewResultSchema.parse({ ok: false, error: cronValidationIssue(error) })
    }
  })

  handle(IPC_CHANNELS.schedulesCreate, async (_event, input: unknown): Promise<ScheduleResult> => {
    const parsed = scheduleDraftSchema.safeParse(input)
    if (!parsed.success) {
      return gatewayFailure('E-SCHEDULE-INVALID', 'The scheduled task is invalid.')
    }
    try {
      const schedule = await gateway.request<Schedule>({
        command: 'create_schedule',
        input: parsed.data
      })
      return scheduleResultSchema.parse({ ok: true, data: schedule })
    } catch (error) {
      return gatewayFailure(
        'E-SCHEDULE-CREATE',
        error instanceof Error ? error.message : 'The scheduled task could not be created.'
      )
    }
  })

  handle(IPC_CHANNELS.schedulesUpdate, async (_event, input: unknown): Promise<ScheduleResult> => {
    const parsed = scheduleUpdateSchema.safeParse(input)
    if (!parsed.success) {
      return gatewayFailure('E-SCHEDULE-INVALID', 'The scheduled task update is invalid.')
    }
    try {
      const updated = await gateway.request<Schedule | undefined>({
        command: 'update_schedule',
        input: parsed.data
      })
      return updated === undefined
        ? gatewayFailure('E-SCHEDULE-CONFLICT', 'The scheduled task changed or no longer exists.')
        : scheduleResultSchema.parse({ ok: true, data: updated })
    } catch (error) {
      return gatewayFailure(
        'E-SCHEDULE-UPDATE',
        error instanceof Error ? error.message : 'The scheduled task could not be updated.'
      )
    }
  })

  handle(IPC_CHANNELS.schedulesDelete, async (_event, input: unknown): Promise<ScheduleMutationResult> => {
    const parsed = scheduleIdSchema.safeParse(input)
    if (!parsed.success) return gatewayFailure('E-SCHEDULE-INVALID', 'The schedule identifier is invalid.')
    try {
      const deleted = await gateway.request<boolean>({ command: 'delete_schedule', input: parsed.data })
      return deleted
        ? scheduleMutationResultSchema.parse({ ok: true, data: { id: parsed.data.id } })
        : gatewayFailure('E-SCHEDULE-NOT-FOUND', 'The scheduled task was not found.')
    } catch {
      return gatewayFailure('E-SCHEDULE-DELETE', 'The scheduled task could not be deleted.')
    }
  })

  handle(IPC_CHANNELS.schedulesRunNow, async (_event, input: unknown): Promise<ScheduleResult> => {
    const parsed = scheduleIdSchema.safeParse(input)
    if (!parsed.success) return gatewayFailure('E-SCHEDULE-INVALID', 'The schedule identifier is invalid.')
    try {
      const schedule = await gateway.request<Schedule | undefined>({ command: 'run_now', input: parsed.data })
      return schedule === undefined
        ? gatewayFailure('E-SCHEDULE-NOT-FOUND', 'The scheduled task was not found.')
        : scheduleResultSchema.parse({ ok: true, data: schedule })
    } catch (error) {
      return gatewayFailure(
        'E-SCHEDULE-RUN',
        error instanceof Error ? error.message : 'The scheduled task could not be started.'
      )
    }
  })

  handle(IPC_CHANNELS.schedulesListRuns, async (_event, input: unknown): Promise<ScheduleRunsResult> => {
    const parsed = scheduleIdSchema.safeParse(input)
    if (!parsed.success) return gatewayFailure('E-SCHEDULE-INVALID', 'The schedule identifier is invalid.')
    try {
      const runs = await gateway.request<ScheduleRunsResult extends { ok: true; data: infer T } ? T : never>({
        command: 'list_runs',
        input: parsed.data
      })
      return scheduleRunsResultSchema.parse({ ok: true, data: runs })
    } catch {
      return gatewayFailure('E-SCHEDULE-HISTORY', 'Schedule history could not be loaded.')
    }
  })

  handle(IPC_CHANNELS.schedulesCancelRun, async (_event, input: unknown): Promise<ScheduleMutationResult> => {
    const parsed = scheduleCancelSchema.safeParse(input)
    if (!parsed.success) return gatewayFailure('E-SCHEDULE-INVALID', 'The cancellation request is invalid.')
    try {
      const cancelled = await gateway.request<boolean>({ command: 'cancel_run', input: parsed.data })
      return cancelled
        ? scheduleMutationResultSchema.parse({ ok: true, data: { id: parsed.data.runId } })
        : gatewayFailure('E-SCHEDULE-RUN-NOT-FOUND', 'The scheduled run was not found.')
    } catch {
      return gatewayFailure('E-SCHEDULE-CANCEL', 'The scheduled run could not be cancelled.')
    }
  })

  handle(IPC_CHANNELS.heartbeatGet, async (): Promise<HeartbeatResult> => {
    try {
      const heartbeat = await gateway.request({ command: 'get_heartbeat' })
      return heartbeatResultSchema.parse({ ok: true, data: heartbeat })
    } catch {
      return gatewayFailure('E-HEARTBEAT-LOAD', 'The heartbeat state could not be loaded.')
    }
  })

  handle(IPC_CHANNELS.heartbeatSetEnabled, async (_event, input: unknown): Promise<HeartbeatResult> => {
    const parsed = z.boolean().safeParse(input)
    if (!parsed.success) return gatewayFailure('E-HEARTBEAT-INVALID', 'The heartbeat setting is invalid.')
    try {
      const heartbeat = await gateway.request({
        command: 'set_heartbeat_enabled',
        enabled: parsed.data
      })
      return heartbeatResultSchema.parse({ ok: true, data: heartbeat })
    } catch {
      return gatewayFailure('E-HEARTBEAT-SAVE', 'The heartbeat setting could not be saved.')
    }
  })

  const searchState = (): SearchProviderResult =>
    searchProviderResultSchema.parse({
      ok: true,
      data: { kind: search.kind, configured: search.backend !== undefined }
    })

  const browserState = (): BrowserStatusResult =>
    browserStatusResultSchema.parse({
      ok: true,
      data: {
        engineInstalled: true,
        engineLabel: 'Chromium (Playwright)',
        sessionOpen: browser.isOpen,
        currentUrl: browser.currentUrl
      }
    })

  handle(IPC_CHANNELS.searchProviderGet, (): SearchProviderResult => searchState())

  handle(
    IPC_CHANNELS.searchProviderSet,
    async (_event, input: unknown): Promise<SearchProviderResult> => {
      const parsed = searchProviderConfigSchema.safeParse(input)
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'E-SEARCH-INVALID', message: 'The search provider settings are invalid.' }
        }
      }

      try {
        await search.set(parsed.data.kind, parsed.data.apiKey)
        return searchState()
      } catch {
        return {
          ok: false,
          error: { code: 'E-SEARCH-SAVE', message: 'The search key could not be stored securely.' }
        }
      }
    }
  )

  handle(IPC_CHANNELS.searchProviderClear, async (): Promise<SearchProviderResult> => {
    await search.clear()
    return searchState()
  })

  handle(IPC_CHANNELS.browserStatus, (): BrowserStatusResult => browserState())

  handle(IPC_CHANNELS.browserClose, async (): Promise<BrowserStatusResult> => {
    await browser.close()
    return browserState()
  })

  const skillFailure = (error: unknown) => ({
    ok: false as const,
    error: {
      code: typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'E-SKILL-FAILED',
      message: error instanceof Error ? error.message : 'The skill operation failed.'
    }
  })

  handle(IPC_CHANNELS.skillsList, async (): Promise<SkillsResult> => {
    try {
      return skillsResultSchema.parse({ ok: true, data: await skills.list() })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsSearch, async (_event, input: unknown): Promise<SkillsResult> => {
    const parsed = skillSearchSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The skill search request is invalid.'))
    try {
      return skillsResultSchema.parse({ ok: true, data: await skills.search(parsed.data) })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsInstall, async (_event, input: unknown): Promise<SkillResult> => {
    const parsed = skillInstallSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The skill installation request is invalid.'))
    try {
      return skillResultSchema.parse({ ok: true, data: await skills.install(parsed.data) })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsUninstall, async (_event, input: unknown): Promise<SkillMutationResult> => {
    const parsed = skillUninstallSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The skill removal request is invalid.'))
    try {
      await skills.uninstall(parsed.data)
      return skillMutationResultSchema.parse({ ok: true, data: { id: parsed.data.id } })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsToggle, async (_event, input: unknown): Promise<SkillResult> => {
    const parsed = skillToggleSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The skill toggle request is invalid.'))
    try {
      return skillResultSchema.parse({ ok: true, data: await skills.toggle(parsed.data) })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsConfigureEnv, async (_event, input: unknown): Promise<SkillResult> => {
    const parsed = skillSecretSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The skill configuration request is invalid.'))
    try {
      return skillResultSchema.parse({ ok: true, data: await skills.configureEnvironment(parsed.data) })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsSelectAgent, async (_event, input: unknown): Promise<SkillResult> => {
    const parsed = skillAgentSelectionSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The agent selection request is invalid.'))
    try {
      return skillResultSchema.parse({ ok: true, data: await skills.selectAgent(parsed.data) })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsRun, async (_event, input: unknown): Promise<SkillRunApiResult> => {
    const parsed = skillRunRequestSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The skill run request is invalid.'))
    try {
      return skillRunApiResultSchema.parse({ ok: true, data: await skills.run(parsed.data) })
    } catch (error) {
      return skillFailure(error)
    }
  })

  handle(IPC_CHANNELS.skillsCancel, (_event, input: unknown): SkillMutationResult => {
    const parsed = skillCancelSchema.safeParse(input)
    if (!parsed.success) return skillFailure(new Error('The cancellation request is invalid.'))
    if (!skills.cancel(parsed.data.runId)) return skillFailure(new Error('The skill run was not found.'))
    return skillMutationResultSchema.parse({ ok: true, data: { id: parsed.data.runId } })
  })

  const memoryFailure = (code: string, message: string) => ({ ok: false as const, error: { code, message } })

  handle(IPC_CHANNELS.memoryManage, async (event, input: unknown) => {
    const result = memoryManageResultSchema.parse(memoryControls.manage(input))
    if (!result.ok || result.data.exportJson === undefined) return result
    try {
      const path = await saveTextFile(event, 'sxclaw-memory.json', result.data.exportJson)
      if (path === undefined) return memoryFailure('E-MEMORY-EXPORT-CANCELLED', 'Memory export was cancelled.')
      const { exportJson: _contents, ...data } = result.data
      return memoryManageResultSchema.parse({ ok: true, data: { ...data, exportPath: path } })
    } catch { return memoryFailure('E-MEMORY-EXPORT', 'Memory export could not be saved. Choose another location and retry.') }
  })

  handle(IPC_CHANNELS.memoryList, async (): Promise<MemoryFilesResult> => {
    try {
      return memoryFilesResultSchema.parse({ ok: true, data: await memory.listFiles() })
    } catch {
      return memoryFailure('E-MEMORY-READ', 'Memory files could not be loaded.')
    }
  })

  handle(IPC_CHANNELS.memoryWrite, async (_event, input: unknown): Promise<MemoryFileResult> => {
    const parsed = memoryWriteSchema.safeParse(input)
    if (!parsed.success) return memoryFailure('E-MEMORY-INVALID', 'The memory update is invalid.')

    try {
      return memoryFileResultSchema.parse({ ok: true, data: await memory.writeFile(parsed.data) })
    } catch {
      return memoryFailure('E-MEMORY-WRITE', 'The memory file could not be saved.')
    }
  })

  handle(IPC_CHANNELS.memoryUndo, async (_event, input: unknown): Promise<MemoryFileResult> => {
    const parsed = memoryUndoSchema.safeParse(input)
    if (!parsed.success) return memoryFailure('E-MEMORY-INVALID', 'The undo request is invalid.')

    try {
      return memoryFileResultSchema.parse({ ok: true, data: await memory.undoFile(parsed.data) })
    } catch {
      return memoryFailure('E-MEMORY-UNDO', 'There is nothing left to undo for this file.')
    }
  })

  handle(IPC_CHANNELS.memorySearch, async (_event, input: unknown): Promise<MemorySearchResult> => {
    const parsed = memorySearchQuerySchema.safeParse(input)
    if (!parsed.success) return memoryFailure('E-MEMORY-QUERY', 'The search query is invalid.')

    try {
      return memorySearchResultSchema.parse({ ok: true, data: await memory.search(parsed.data) })
    } catch {
      return memoryFailure('E-MEMORY-SEARCH', 'Memory search failed.')
    }
  })

  handle(IPC_CHANNELS.memoryStatus, async (): Promise<MemoryStatusResult> => {
    try {
      return memoryStatusResultSchema.parse({ ok: true, data: await memory.status() })
    } catch {
      return memoryFailure('E-MEMORY-STATUS', 'Memory status could not be read.')
    }
  })

  handle(IPC_CHANNELS.memoryDailyToday, async (): Promise<MemoryDailyResult> => {
    try {
      return memoryDailyResultSchema.parse({ ok: true, data: await memory.today() })
    } catch {
      return memoryFailure('E-MEMORY-DAILY', 'Today\'s note could not be read.')
    }
  })

  handle(IPC_CHANNELS.memoryAppendDaily, async (_event, input: unknown): Promise<MemoryDailyResult> => {
    const parsed = memoryAppendDailySchema.safeParse(input)
    if (!parsed.success) return memoryFailure('E-MEMORY-INVALID', 'The note is invalid.')

    try {
      return memoryDailyResultSchema.parse({ ok: true, data: await memory.appendDaily(parsed.data) })
    } catch {
      return memoryFailure('E-MEMORY-DAILY-WRITE', 'The note could not be saved.')
    }
  })

  handle(IPC_CHANNELS.memoryGetRedactions, (): RedactionRulesResult => {
    try {
      return redactionRulesResultSchema.parse({ ok: true, data: memory.getRedactions() })
    } catch {
      return memoryFailure('E-MEMORY-REDACTION', 'The redaction list could not be read.')
    }
  })

  handle(IPC_CHANNELS.memorySetRedactions, (_event, input: unknown): RedactionRulesResult => {
    const parsed = redactionRulesSchema.safeParse(input)
    if (!parsed.success) return memoryFailure('E-MEMORY-REDACTION-INVALID', 'The redaction list is invalid.')

    try {
      const saved = memory.setRedactions(parsed.data)
      database.settings.set(REDACTION_RULES_KEY, saved)
      return redactionRulesResultSchema.parse({ ok: true, data: saved })
    } catch {
      return memoryFailure('E-MEMORY-REDACTION-SAVE', 'The redaction list could not be saved.')
    }
  })

  handle(IPC_CHANNELS.tutorialGet, (): TutorialStateResult => readTutorialState(database))

  handle(IPC_CHANNELS.tutorialSetCompletion, (_event, input: unknown): TutorialStateResult => {
    const parsed = tutorialCompletionSchema.safeParse(input)
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'E-TUTORIAL-INVALID', message: 'The tutorial update is invalid.' }
      }
    }
    if (!isTutorialItem(parsed.data.itemId)) {
      return {
        ok: false,
        error: { code: 'E-TUTORIAL-UNKNOWN', message: 'That tutorial step does not exist.' }
      }
    }

    try {
      database.attribution.setTutorialCompletion(
        parsed.data.itemId,
        parsed.data.completed ? Date.now() : null
      )
      return readTutorialState(database)
    } catch {
      return {
        ok: false,
        error: { code: 'E-TUTORIAL-SAVE', message: 'Tutorial progress could not be saved.' }
      }
    }
  })
  handle(IPC_CHANNELS.workspaceTrustGet, (): WorkspaceTrustResult => {
    const workspace = readWorkspace(database)
    return { ok: true, data: { trust: readWorkspaceTrust(database), workspaceAvailable: workspace !== null } }
  })
  handle(IPC_CHANNELS.workspaceTrustSet, (_event, input: unknown): WorkspaceTrustResult => {
    const parsed = workspaceTrustSetInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-WORKSPACE-TRUST-INVALID', message: 'The workspace trust choice is invalid.' } }
    const result = writeWorkspaceTrust(database, parsed.data.trust)
    if (parsed.data.trust !== 'trusted') for (const id of hubs.keys()) closeHub(id)
    if (result.ok && parsed.data.trust === 'untrusted') {
      const owner = activeWorkspaceRuntime?.current()
      if (owner !== undefined) {
        projectSetup.cancelOwner(owner.id)
        approvals.cancelOwner(owner.id)
        closeCodeBrowser(owner.id)
        owner.services?.codeTasks.stopNotebook()
        void cleanupAndroidOwner?.(owner.id, owner.scope.workspace?.path ?? null)
      }
    }
    return result
  })

  handle(IPC_CHANNELS.workspaceGet, (): WorkspaceResult =>
    workspaceResultSchema.parse({ ok: true, data: { workspace: readWorkspace(database) } })
  )

  /**
   * Ask for a trust decision the first time a folder is opened, and remember it.
   *
   * Workspace trust already gated tasks, devices and debug launches, but nothing
   * ever ASKED: a freshly opened folder was silently untrusted and the only hint
   * was a small label in the trust bar, so build/run actions failed with
   * "trust this workspace" and no obvious way to do it. This is the missing
   * prompt. The safe answer is the default, and an explicit "do not trust" is
   * persisted so the question is asked exactly once.
   *
   * The E2E seam is skipped on purpose: Playwright cannot drive a native modal,
   * and its fixtures assert the untrusted default.
   */
  /**
   * Ask the first-open trust question. Never awaited by the open handlers: a native
   * message box must not gate the folder from opening, and a caller that awaited it
   * would hang whenever the question cannot be answered — exactly what an unattended
   * packaged acceptance run did. At most one question is on screen at a time, and the
   * answer is persisted so each folder is asked about once.
   */
  let trustPromptOpen = false
  const askWorkspaceTrust = async (event: Electron.IpcMainInvokeEvent, folderPath: string): Promise<void> => {
    if (hasWorkspaceTrustDecision(database, folderPath)) return
    if (process.env.OPENASSIST_E2E === '1') return
    if (trustPromptOpen) return
    trustPromptOpen = true
    try {
      const window = BrowserWindow.fromWebContents(event.sender)
      const options: Electron.MessageBoxOptions = {
      type: 'question',
      buttons: ['Trust this folder', 'Do not trust'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'Workspace trust',
      message: 'Do you trust the authors of the files in this folder?',
      detail: `${folderPath}\n\nTrusting lets SXCLAW run this project's build, test and format tasks, its language servers, its debuggers and AI agents that act on the folder. An untrusted folder stays readable — nothing from it is executed. You can change this any time from the trust bar.`
    }
      const answer = window === null ? await dialog.showMessageBox(options) : await dialog.showMessageBox(window, options)
      writeTrustForPath(database, folderPath, answer.response === 0 ? 'trusted' : 'untrusted')
    } finally {
      trustPromptOpen = false
    }
  }

  handle(IPC_CHANNELS.workspaceChoose, async (event): Promise<WorkspaceResult> => {
    // E2E seam (same pattern as OPENASSIST_E2E_RENDERER_PATH): a native dialog
    // cannot be driven by Playwright, so an E2E run may pin the workspace by
    // path. Guarded by the offline E2E flag; a real build never sets these.
    const e2eWorkspace = process.env.OPENASSIST_E2E === '1' ? process.env.OPENASSIST_E2E_WORKSPACE : undefined
    let selectedPath: string | undefined
    if (e2eWorkspace !== undefined && e2eWorkspace.length > 0 && existsSync(e2eWorkspace)) {
      selectedPath = e2eWorkspace
    } else {
      const window = BrowserWindow.fromWebContents(event.sender)
      const selection = window === null
        ? await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
        : await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] })
      if (selection.canceled) {
        return workspaceResultSchema.parse({ ok: true, data: { workspace: readWorkspace(database) } })
      }
      selectedPath = selection.filePaths[0]
    }
    if (selectedPath === undefined) {
      return {
        ok: false,
        error: { code: 'E-WORKSPACE-INVALID', message: 'No folder was selected.' }
      }
    }
    try {
      const state = await code.openFolder({ path: selectedPath })
      // Ask once per folder: trust is what lets the project's own tools run. The
      // question is raised alongside the open, never in front of it.
      void askWorkspaceTrust(event, selectedPath)
      // Then make sure the project's compiler/interpreter exists. Runs in the
      // background; the banner and the Languages surface report real progress.
      // Opening a project only discovers requirements; setup downloads need a reviewed plan.
      void projectBriefRefresh?.(selectedPath)
      return workspaceResultSchema.parse({ ok: true, data: { workspace: state.workspace } })
    } catch (error) {
      return {
        ok: false,
        error: {
          code: error instanceof CodeServiceError ? error.code : 'E-WORKSPACE-SAVE',
          message: error instanceof Error ? error.message : 'The workspace folder could not be opened.'
        }
      }
    }
  })

  handle(IPC_CHANNELS.workspaceClear, (): WorkspaceResult => {
    const state = code.closeFolder()
    return workspaceResultSchema.parse({ ok: true, data: { workspace: state.workspace } })
  })

  // ── Durable Run Ledger (arreui §§26, 34–36) ────────────────────────────────
  // Actions re-enter ChatService; the renderer cannot write ledger events or
  // supply execution source pointers. Unsupported historical runs stay unavailable.
  handle(IPC_CHANNELS.runsAction, async (event, input: unknown): Promise<RunActionResult> =>
    runActionResultSchema.parse(await chat.runAction(input, createChatEventSink(event.sender)))
  )
  handle(IPC_CHANNELS.runsListTasks, (_event, input: unknown): RunTasksResult => {
    const parsed = runTasksListInputSchema.safeParse(input ?? {})
    if (!parsed.success) return { ok: false, error: { code: 'E-RUNS-INVALID', message: 'The task list request is invalid.' } }
    try {
      return runTasksResultSchema.parse({ ok: true, data: database.runs.listTasks(parsed.data) })
    } catch {
      return { ok: false, error: { code: 'E-RUNS-READ', message: 'Tasks could not be read from the local ledger.' } }
    }
  })

  handle(IPC_CHANNELS.runsRenameTask, (_event, input: unknown): RunTaskResult => {
    const parsed = runTaskRenameInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-RUNS-INVALID', message: 'The task rename request is invalid.' } }
    try {
      const task = database.runs.renameTask(parsed.data.id, parsed.data.title)
      if (task === undefined) return { ok: false, error: { code: 'E-RUNS-NOT-FOUND', message: 'That task no longer exists.' } }
      return runTaskResultSchema.parse({ ok: true, data: task })
    } catch {
      return { ok: false, error: { code: 'E-RUNS-WRITE', message: 'The task title could not be saved.' } }
    }
  })

  handle(IPC_CHANNELS.runsArchiveTask, (_event, input: unknown): RunTaskResult => {
    const parsed = runTaskArchiveInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-RUNS-INVALID', message: 'The task archive request is invalid.' } }
    try {
      const task = database.runs.setTaskArchived(parsed.data.id, parsed.data.archived)
      if (task === undefined) return { ok: false, error: { code: 'E-RUNS-NOT-FOUND', message: 'That task no longer exists.' } }
      return runTaskResultSchema.parse({ ok: true, data: task })
    } catch {
      return { ok: false, error: { code: 'E-RUNS-WRITE', message: 'The task could not be archived.' } }
    }
  })

  handle(IPC_CHANNELS.runsDeleteTask, (_event, input: unknown) => {
    const parsed = runTaskDeleteInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-RUNS-INVALID', message: 'The task delete request is invalid.' }
      })
    }
    try {
      // The typed title must match the task we are about to delete — a guard so a stale UI can
      // never wipe the wrong task's whole run history (§16).
      const task = database.runs.listTasks({ includeArchived: true }).find((entry) => entry.id === parsed.data.id)
      if (task === undefined) {
        return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-RUNS-NOT-FOUND', message: 'That task no longer exists.' } })
      }
      if (task.title !== parsed.data.expectedTitle) {
        return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-RUNS-MISMATCH', message: 'The task title does not match.' } })
      }
      // Deletes the task and, via ON DELETE CASCADE, its runs/events/checkpoints — never a
      // workspace file.
      if (!database.runs.deleteTask(parsed.data.id)) {
        return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-RUNS-NOT-FOUND', message: 'That task no longer exists.' } })
      }
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-RUNS-WRITE', message: 'The task could not be deleted.' } })
    }
  })

  handle(IPC_CHANNELS.runsList, (_event, input: unknown): RunListResult => {
    const parsed = runListInputSchema.safeParse(input ?? {})
    if (!parsed.success) return { ok: false, error: { code: 'E-RUNS-INVALID', message: 'The run list request is invalid.' } }
    try {
      return runListResultSchema.parse({ ok: true, data: database.runs.listRuns(parsed.data) })
    } catch {
      return { ok: false, error: { code: 'E-RUNS-READ', message: 'Runs could not be read from the local ledger.' } }
    }
  })

  handle(IPC_CHANNELS.runsGet, (_event, input: unknown): RunDetailResult => {
    const parsed = runIdInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-RUNS-INVALID', message: 'The run detail request is invalid.' } }
    try {
      const detail = database.runs.getRun(parsed.data.id)
      return detail === undefined
        ? { ok: false, error: { code: 'E-RUN-NOT-FOUND', message: 'That run is not present in the local ledger.' } }
        : runDetailResultSchema.parse({ ok: true, data: { ...detail,
          availableActions: detail.run.profileId === 'chat' && ['completed', 'failed', 'stopped', 'interrupted'].includes(detail.run.status) && database.runs.getChatSource(detail.run.id) !== undefined
            ? ['retry', 'continue', 'duplicate'] : []
        } })
    } catch {
      return { ok: false, error: { code: 'E-RUNS-READ', message: 'Run details could not be read from the local ledger.' } }
    }
  })

  handle(IPC_CHANNELS.runsReviewCheckpoint, async (_event, input: unknown): Promise<CheckpointReviewResult> => {
    const parsed = checkpointReviewInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-CHECKPOINT-INVALID', message: 'The checkpoint review request is invalid.' } }
    const workspace = readWorkspace(database)
    if (workspace === null) return { ok: false, error: { code: 'E-CHECKPOINT-NO-WORKSPACE', message: 'Open the original workspace before reviewing this checkpoint.' } }
    try {
      const review = await checkpointStore.review({
        runId: parsed.data.runId,
        checkpointId: parsed.data.checkpointId,
        workspaceRoot: workspace.path,
        ...(parsed.data.paths === undefined ? {} : { paths: parsed.data.paths })
      })
      return checkpointReviewResultSchema.parse({ ok: true, data: review })
    } catch (error) {
      return { ok: false, error: { code: 'E-CHECKPOINT-REVIEW', message: error instanceof Error ? error.message : 'The checkpoint could not be reviewed.' } }
    }
  })

  handle(IPC_CHANNELS.runsRevertCheckpoint, async (_event, input: unknown): Promise<CheckpointRevertResult> => {
    const parsed = checkpointRevertInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-CHECKPOINT-INVALID', message: 'The checkpoint revert request is invalid.' } }
    if (parsed.data.reviewToken === undefined) return { ok: false, error: { code: 'E-CHECKPOINT-REVIEW-REQUIRED', message: 'Review this checkpoint before reverting it.' } }
    const workspace = readWorkspace(database)
    if (workspace === null) return { ok: false, error: { code: 'E-CHECKPOINT-NO-WORKSPACE', message: 'Open the original workspace before reverting this checkpoint.' } }
    try {
      const paths = await checkpointStore.revert({
        runId: parsed.data.runId,
        checkpointId: parsed.data.checkpointId,
        workspaceRoot: workspace.path,
        reviewToken: parsed.data.reviewToken,
        paths: parsed.data.paths
      })
      return checkpointRevertResultSchema.parse({ ok: true, data: { runId: parsed.data.runId, checkpointId: parsed.data.checkpointId, paths } })
    } catch (error) {
      return { ok: false, error: { code: 'E-CHECKPOINT-REVERT', message: error instanceof Error ? error.message : 'The checkpoint could not be reverted.' } }
    }
  })

  handle(IPC_CHANNELS.runsExport, async (event, input: unknown): Promise<RunExportResult> => {
    const parsed = runExportInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-RUN-EXPORT-INVALID', message: 'The run export request is invalid.' } }
    const detail = database.runs.getRun(parsed.data.runId)
    if (detail === undefined) return { ok: false, error: { code: 'E-RUN-NOT-FOUND', message: 'That run is not present in the local ledger.' } }
    const contents = parsed.data.format === 'json'
      ? `${JSON.stringify(detail, null, 2)}\n`
      : [
          `# ${detail.run.id}`,
          '',
          `- Status: ${detail.run.status}`,
          `- Mode: ${detail.run.mode}`,
          `- Model: ${detail.run.modelId}`,
          `- Started: ${new Date(detail.run.startedAt).toISOString()}`,
          '',
          '## Events',
          ...detail.events.map((item) => `- ${new Date(item.at).toISOString()} · ${item.type}${item.checkpointId === null ? '' : ` · checkpoint ${item.checkpointId}`}`),
          '',
          '## Checkpoints',
          ...detail.checkpoints.map((item) => `- ${item.id} · ${item.files.length} file(s)`)
        ].join('\n') + '\n'
    const path = await saveTextFile(event, `sxclaw-run-${parsed.data.runId}.${parsed.data.format === 'json' ? 'json' : 'md'}`, contents)
    return path === undefined
      ? { ok: false, error: { code: 'E-RUN-EXPORT-CANCELLED', message: 'Run export was cancelled.' } }
      : runExportResultSchema.parse({ ok: true, data: { path, format: parsed.data.format } })
  })

  // ── Code workspace (PRDIDE PHASE 2) ────────────────────────────────────────
  // One error mapper for the whole surface: CodeServiceError already carries a
  // stable code and a message that names the real cause, so it passes through;
  // anything else is unexpected and gets a generic code with its message kept.

  const codeError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeServiceError) return { code: error.code, message: error.message }
    return {
      code: 'E-CODE-UNEXPECTED',
      message: error instanceof Error ? error.message : 'The operation failed.'
    }
  }

  handle(IPC_CHANNELS.codeGetState, () =>
    codeStateResultSchema.parse({ ok: true, data: code.getState() })
  )

  // Adaptive IDE (master prompt phase 2): project detection for the Languages panel.
  // Reads manifests only; it never executes a project script or installs anything.
  handle(IPC_CHANNELS.codeProjectsDetect, () => {
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return codeProjectsResultSchema.parse({ ok: true, data: { projects: [], languages: [], graph: { nodes: [], edges: [], cycles: [], startups: [] } } })
    }
    try {
      const detected = detectProjects(root)
      return codeProjectsResultSchema.parse({
        ok: true,
        data: {
          projects: detected.projects,
          languages: detected.languages,
          graph: buildProjectGraph(root, detected.projects)
        }
      })
    } catch (error) {
      return codeProjectsResultSchema.parse({
        ok: false,
        error: { code: 'E-PROJECTS-DETECT', message: error instanceof Error ? error.message : String(error) }
      })
    }
  })

  handle(IPC_CHANNELS.codeOpenFolder, async (event, input: unknown) => {
    const parsed = codeOpenFolderInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeStateResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The open request is invalid.' }
      })
    }
    try {
      const state = await code.openFolder(parsed.data)
      // Same first-open trust question as the workspace picker, so a project opened
      // from inside the IDE is never silently untrusted.
      // The IDE's WorkspaceTrustFlow is the sole trust prompt for this path.
      // A second native dialog could race and apply a stale decision.
      // The project setup dialog owns explicit installation consent.
      if (state.workspace !== null) void projectBriefRefresh?.(state.workspace.path)
      return codeStateResultSchema.parse({ ok: true, data: state })
    } catch (error) {
      return codeStateResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeCloseFolder, () => {
    try {
      return codeStateResultSchema.parse({ ok: true, data: code.closeFolder() })
    } catch (error) {
      return codeStateResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeRemoveRecent, (_event, input: unknown) => {
    const parsed = codeWorkspaceIdSchema.safeParse(input)
    if (!parsed.success) {
      return codeStateResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The workspace id is invalid.' }
      })
    }
    try {
      return codeStateResultSchema.parse({ ok: true, data: code.removeRecent(parsed.data) })
    } catch (error) {
      return codeStateResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGetUiState, (_event, input: unknown) => {
    const parsed = codeWorkspaceIdSchema.safeParse(input)
    if (!parsed.success) {
      return codeUiStateResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The workspace id is invalid.' }
      })
    }
    if (!ownsConfigurationWorkspace(parsed.data.workspaceId)) {
      return codeUiStateResultSchema.parse({ ok: false, error: { code: 'E-CODE-WORKSPACE', message: 'That layout belongs to another project window.' } })
    }
    try {
      return codeUiStateResultSchema.parse({ ok: true, data: code.getUiState(parsed.data) })
    } catch (error) {
      return codeUiStateResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeSetUiState, (_event, input: unknown) => {
    const parsed = codeUiStateInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The layout state is invalid.' }
      })
    }
    if (!ownsConfigurationWorkspace(parsed.data.workspaceId)) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-CODE-WORKSPACE', message: 'That layout belongs to another project window.' } })
    }
    try {
      code.setUiState(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeListDir, async (_event, input: unknown) => {
    const parsed = codeFsListInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFsListResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The directory request is invalid.' }
      })
    }
    try {
      return codeFsListResultSchema.parse({ ok: true, data: await code.listDir(parsed.data) })
    } catch (error) {
      return codeFsListResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  let replayBusy=false
  handle(IPC_CHANNELS.codeOpenCapture, async (event, input: unknown) => {
    try {
      const request=input as {file?:unknown;replayOnce?:unknown}
      const replayOnce=request?.replayOnce===true
      const file=codeFsPathInputSchema.parse(request?.file)
      const root=readWorkspace(database)?.path
      const window=BrowserWindow.fromWebContents(event.sender)
      const exported=replayOnce && /\.zip\.xml$/iu.test(file.path)
      if (!root || !window || (!exported && !/\.rdc$/iu.test(file.path)) || readWorkspaceTrust(database)!=='trusted')
        throw Error('Select a capture in a trusted workspace.')
      const absolute=resolve(root,file.path)
      const verify=async()=>{
        const info=await code.inspectWorkspaceFile(file)
        let companion=''
        if(exported){
          const path=file.path.slice(0,-4)
          const zip=await code.inspectWorkspaceFile({...file,path})
          if(realpathSync(resolve(root,path)).toLowerCase()!==resolve(root,path).toLowerCase() ||
            info.size>64*1024*1024 || zip.size>1024*1024*1024 || !zip.sample.startsWith('00000000  50 4b 03 04'))
            throw Error('Choose a RenderDoc XML file up to 64 MB with a matching ZIP up to 1 GB.')
          exportDriver(info.sample)
          companion=zip.size+':'+zip.modifiedAt
        }
        if((!exported && !info.gpuCapture) || realpathSync(absolute).toLowerCase()!==absolute.toLowerCase() ||
          readWorkspace(database)?.path!==root || readWorkspaceTrust(database)!=='trusted' || window.isDestroyed())
          throw Error('Capture or workspace changed. Reopen the file.')
        return {...info,companion}
      }
      const original=await verify()
      const viewer=join(process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files','RenderDoc',replayOnce?'renderdoccmd.exe':'qrenderdoc.exe')
      if(process.platform!=='win32' || !existsSync(viewer) || realpathSync(viewer).toLowerCase()!==viewer.toLowerCase())
        throw Error('Install RenderDoc in Program Files to replay this capture.')
      const choice=await dialog.showMessageBox(window,{
        type:'warning',title:'Open GPU capture',message:replayOnce?'Replay this frame once on the local GPU?':'Open this file in RenderDoc?',
        detail:absolute+(exported?'\nConvert with '+absolute.slice(0,-4)+' in a temporary folder.':'')+'\n\nReplay can run captured GPU commands. Only open captures from sources you trust.',
        buttons:['Cancel',replayOnce?'Replay once':'Open in RenderDoc'],defaultId:0,cancelId:0
      })
      if(choice.response!==1)throw Error('GPU replay cancelled.')
      const current=await verify()
      if(original.companion!==current.companion || original.size!==current.size || original.modifiedAt!==current.modifiedAt)throw Error('Capture changed. Reopen it first.')
      if(replayOnce){
        if(replayBusy)throw Error('Wait for the current frame replay to finish.')
        replayBusy=true
        try{
          const replay=(capture:string)=>new Promise<void>((ok,fail)=>{
            const proc=spawn(viewer,['replay','--loops','1','--width','512','--height','320',capture],
              {cwd:dirname(viewer),stdio:['ignore','pipe','pipe'],windowsHide:true,shell:false})
            let tail='',timedOut=false
            const track=(data:Buffer)=>{tail=(tail+data.toString('utf8')).slice(-1500)}
            proc.stdout.on('data',track)
            proc.stderr.on('data',track)
            const limit=setTimeout(()=>{timedOut=true;proc.kill()},90000)
            const cancel=()=>{proc.kill()}
            window.once('closed',cancel)
            proc.once('error',fail)
            proc.once('close',code=>{
              clearTimeout(limit)
              window.off('closed',cancel)
              if(timedOut)fail(Error('RenderDoc stopped after 90 seconds. Check the graphics driver.'))
              else if(code!==0 || /failed|fatal|unsupported|error:/i.test(tail) || !tail.includes('Replaying '))fail(Error('RenderDoc did not confirm replay. '+tail.trim().slice(-280)))
              else ok()
            })
          })
          if(exported){
            const controller=new AbortController()
            const cancel=()=>controller.abort()
            window.once('closed',cancel)
            try{
              await replayExport(viewer,absolute,async()=>{
                const check=await verify()
                if(original.companion!==check.companion || original.size!==check.size || original.modifiedAt!==check.modifiedAt)
                  throw Error('Capture changed. Reopen it first.')
              },replay,controller.signal)
            }finally{window.off('closed',cancel)}
          }else await replay(absolute)
        }finally{replayBusy=false}
        return buildRevealResultSchema.parse({ok:true,data:{}})
      }
      await new Promise<void>((ok,fail)=>{
        const viewerProcess=spawn(viewer,[absolute],{cwd:dirname(viewer),stdio:'ignore',shell:false})
        viewerProcess.once('error',fail)
        viewerProcess.once('spawn',()=>{viewerProcess.unref();ok()})
      })
      return buildRevealResultSchema.parse({ok:true,data:{}})
    } catch(e) {
      return buildRevealResultSchema.parse({ok:false,error:{code:'E-GPU-REPLAY',message:e instanceof Error?e.message.slice(0,400):'Cannot open capture.'}})
    }
  })
  handle(IPC_CHANNELS.codeInspectFile, async (_event, input: unknown) => {
    try {
      const path = codeFsPathInputSchema.parse(input)
      return codeInspectResultSchema.parse({ ok: true, data: await code.inspectWorkspaceFile(path) })
    } catch (error) {
      return codeInspectResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })
  handle(IPC_CHANNELS.codeReadFile, async (_event, input: unknown) => {
    const parsed = codeFsPathInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFsReadResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The file path is invalid.' }
      })
    }
    try {
      return codeFsReadResultSchema.parse({ ok: true, data: await code.readWorkspaceFile(parsed.data) })
    } catch (error) {
      return codeFsReadResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeWriteFile, async (_event, input: unknown) => {
    const parsed = codeFsWriteInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFsWriteResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The write request is invalid.' }
      })
    }
    try {
      return codeFsWriteResultSchema.parse({ ok: true, data: await code.writeWorkspaceFile(parsed.data) })
    } catch (error) {
      return codeFsWriteResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeCreateEntry, async (_event, input: unknown) => {
    const parsed = codeFsCreateInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFsEntryMutationResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The create request is invalid.' }
      })
    }
    try {
      return codeFsEntryMutationResultSchema.parse({ ok: true, data: await code.createEntry(parsed.data) })
    } catch (error) {
      return codeFsEntryMutationResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeCreateProject, async (_event, input: unknown) => {
    const parsed = codeFsCreateProjectInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeCreateProjectResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The new-project request is invalid.' }
      })
    }
    try {
      const created = await code.createProject(parsed.data)
      // A new project should not be a dead end: install whatever its template
      // needs to build, in the background, with visible progress.
      // Creation does not authorize toolchain installation. Project setup reviews it separately.
      if (created.created && created.projectPath !== null) {
        // The FIRST agent turn in a brand-new project must already carry the
        // toolchain brief — kick the refresh now instead of racing the first turn.
        void projectBriefRefresh?.(created.projectPath)
      }
      if (created.created && parsed.data.openInNewWindow && created.projectPath !== null) {
        await createMainWindow({ workspacePath: created.projectPath })
      }
      return codeCreateProjectResultSchema.parse({ ok: true, data: created })
    } catch (error) {
      return codeCreateProjectResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codePendingCreations, () => {
    try {
      return projectCreationsResultSchema.parse({ ok: true, data: { creations: code.pendingProjectCreations() } })
    } catch (error) {
      return projectCreationsResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })
  handle(IPC_CHANNELS.codeResumeCreation, async (_event, input: unknown) => {
    const parsed = projectCreationIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeCreateProjectResultSchema.parse({ ok: false, error: { code: 'E-CODE-INVALID', message: 'The resume request is invalid.' } })
    }
    try {
      return codeCreateProjectResultSchema.parse({ ok: true, data: await code.resumeProjectCreation(parsed.data.id) })
    } catch (error) {
      return codeCreateProjectResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })
  handle(IPC_CHANNELS.codeForgetCreation, (_event, input: unknown) => {
    const parsed = projectCreationIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return projectCreationMutationResultSchema.parse({ ok: false, error: { code: 'E-CODE-INVALID', message: 'The request is invalid.' } })
    }
    try {
      code.forgetProjectCreation(parsed.data.id)
      return projectCreationMutationResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return projectCreationMutationResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeCloneRepository, async (_event, input: unknown) => {
    const parsed = codeFsCloneInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeCloneResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The clone request is invalid.' }
      })
    }
    try {
      return codeCloneResultSchema.parse({ ok: true, data: await code.cloneRepository(parsed.data) })
    } catch (error) {
      return codeCloneResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeDeleteEntry, async (_event, input: unknown) => {
    const parsed = codeFsPathInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The delete request is invalid.' }
      })
    }
    try {
      await code.deleteEntry(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeRenameEntry, async (_event, input: unknown) => {
    const parsed = codeFsRenameInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFsEntryMutationResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The rename request is invalid.' }
      })
    }
    try {
      return codeFsEntryMutationResultSchema.parse({ ok: true, data: await code.renameEntry(parsed.data) })
    } catch (error) {
      return codeFsEntryMutationResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeMoveEntry, async (_event, input: unknown) => {
    const parsed = codeFsMoveInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFsEntryMutationResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The move request is invalid.' }
      })
    }
    try {
      return codeFsEntryMutationResultSchema.parse({ ok: true, data: await code.moveEntry(parsed.data) })
    } catch (error) {
      return codeFsEntryMutationResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  handle(IPC_CHANNELS.codeCancelPanelSearch, () => {
    code.cancelPanelSearch()
    return emptyOkResultSchema.parse({ ok: true, data: {} })
  })

  handle(IPC_CHANNELS.codeSearchText, async (_event, input: unknown) => {
    const parsed = codeFsSearchInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeSearchResultSchema.parse({
        ok: false,
        error: { code: 'E-CODE-INVALID', message: 'The search request is invalid.' }
      })
    }
    try {
      return codeSearchResultSchema.parse({ ok: true, data: await code.searchText(parsed.data) })
    } catch (error) {
      return codeSearchResultSchema.parse({ ok: false, error: codeError(error) })
    }
  })

  // ── Code git (PRDIDE PHASE 7) ──────────────────────────────────────────────
  // git's stderr (trimmed) becomes the user-visible message; a command that
  // failed is reported as failed with git's own words, never a generic shrug.

  const codeGitError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeGitError) return { code: error.code, message: error.message }
    return {
      code: 'E-GIT-UNEXPECTED',
      message: error instanceof Error ? error.message : 'The git operation failed.'
    }
  }

  handle(IPC_CHANNELS.codeGitGetStatus, async () => {
    try {
      return codeGitStatusResultSchema.parse({ ok: true, data: await codeGit.getStatus() })
    } catch (error) {
      return codeGitStatusResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  const codeGitVoid = (run: (paths: readonly string[]) => Promise<void>) =>
    async (_event: Electron.IpcMainInvokeEvent, input: unknown) => {
      const parsed = codeGitPathsInputSchema.safeParse(input)
      if (!parsed.success) {
        return emptyOkResultSchema.parse({
          ok: false,
          error: { code: 'E-GIT-INVALID', message: 'The git request is invalid.' }
        })
      }
      try {
        await run(parsed.data.paths)
        return emptyOkResultSchema.parse({ ok: true, data: {} })
      } catch (error) {
        return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
      }
    }

  handle(IPC_CHANNELS.codeGitStage, codeGitVoid((paths) => codeGit.stage(paths)))
  handle(IPC_CHANNELS.codeGitUnstage, codeGitVoid((paths) => codeGit.unstage(paths)))
  handle(IPC_CHANNELS.codeGitDiscard, codeGitVoid((paths) => codeGit.discard(paths)))

  handle(IPC_CHANNELS.codeGitCommit, async (_event, input: unknown) => {
    const parsed = codeGitCommitInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The commit request is invalid.' }
      })
    }
    try {
      await codeGit.commit(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitAmend, async (_event, input: unknown) => {
    const parsed = codeGitAmendInputSchema.safeParse(input ?? {})
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The amend request is invalid.' }
      })
    }
    try {
      await codeGit.amendCommit(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitCherryPick, async (_event, input: unknown) => {
    const parsed = codeGitCherryPickInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The cherry-pick request is invalid.' } })
    }
    try {
      await codeGit.cherryPick(parsed.data.hash)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRemoteRename, async (_event, input: unknown) => {
    const parsed = codeGitRemoteRenameInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The remote name is invalid.' } })
    }
    try {
      await codeGit.renameRemote(parsed.data.from, parsed.data.to)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRemoteSetUrl, async (_event, input: unknown) => {
    const parsed = codeGitRemoteSetUrlInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The remote URL is invalid.' } })
    }
    try {
      await codeGit.setRemoteUrl(parsed.data.name, parsed.data.url)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitBranchSetUpstream, async (_event, input: unknown) => {
    const parsed = codeGitBranchSetUpstreamInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The upstream request is invalid.' } })
    }
    try {
      await codeGit.setBranchUpstream(parsed.data.branch, parsed.data.upstream)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitDiscardState, async () => {
    try {
      return codeGitDiscardStateResultSchema.parse({ ok: true, data: await codeGit.discardState() })
    } catch (error) {
      return codeGitDiscardStateResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRecoverDiscard, async () => {
    try {
      return codeGitRecoverDiscardApiResultSchema.parse({ ok: true, data: await codeGit.recoverDiscard() })
    } catch (error) {
      return codeGitRecoverDiscardApiResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitOperation, async () => {
    try {
      return codeGitOperationResultSchema.parse({ ok: true, data: await codeGit.operation() })
    } catch (error) {
      return codeGitOperationResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitAbortOperation, async (_event, input: unknown) => {
    const parsed = codeGitAbortOperationInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The abort request is invalid.' } })
    }
    try {
      await codeGit.abortOperation(parsed.data.kind)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitContinueOperation, async (_event, input: unknown) => {
    const parsed = codeGitContinueOperationInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The continue request is invalid.' } })
    }
    try {
      await codeGit.continueOperation(parsed.data.kind)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitReset, async (_event, input: unknown) => {
    const parsed = codeGitResetInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The reset request is invalid.' }
      })
    }
    try {
      await codeGit.reset(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRemotes, async () => {
    try {
      return codeGitRemotesResultSchema.parse({ ok: true, data: await codeGit.remotes() })
    } catch (error) {
      return codeGitRemotesResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRemoteAdd, async (_event, input: unknown) => {
    const parsed = codeGitRemoteAddInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The remote is invalid.' } })
    }
    try {
      await codeGit.addRemote(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRemoteRemove, async (_event, input: unknown) => {
    const parsed = codeGitRemoteRemoveInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The remote request is invalid.' } })
    }
    try {
      await codeGit.removeRemote(parsed.data.name)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitDiff, async (_event, input: unknown) => {
    const parsed = codeGitDiffInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeGitDiffResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The diff request is invalid.' }
      })
    }
    try {
      return codeGitDiffResultSchema.parse({ ok: true, data: await codeGit.diff(parsed.data) })
    } catch (error) {
      return codeGitDiffResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitLog, async (_event, input: unknown) => {
    const parsed = codeGitLogInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeGitLogResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The log request is invalid.' }
      })
    }
    try {
      return codeGitLogResultSchema.parse({ ok: true, data: await codeGit.log(parsed.data) })
    } catch (error) {
      return codeGitLogResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitBranches, async () => {
    try {
      return codeGitBranchesResultSchema.parse({ ok: true, data: await codeGit.branches() })
    } catch (error) {
      return codeGitBranchesResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitCheckout, async (_event, input: unknown) => {
    const parsed = codeGitCheckoutInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The branch name is invalid.' }
      })
    }
    try {
      await codeGit.checkout(parsed.data.name, parsed.data.stash)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitCreateBranch, async (_event, input: unknown) => {
    const parsed = codeGitBranchNameInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The branch name is invalid.' }
      })
    }
    try {
      await codeGit.createBranch(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitDeleteBranch, async (_event, input: unknown) => {
    const parsed = codeGitDeleteBranchInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The branch name is invalid.' }
      })
    }
    try {
      await codeGit.deleteBranch(parsed.data.name, parsed.data.force)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitStashSave, async () => {
    try {
      await codeGit.stashSave()
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitStashDrop, async (_event, input: unknown) => {
    const parsed = codeGitStashDropInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The stash index is invalid.' } })
    }
    try {
      await codeGit.stashDrop(parsed.data.index)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitStashList, async () => {
    try {
      const data = await codeGit.stashList()
      return codeGitStashListResultSchema.parse({ ok: true, data })
    } catch (error) {
      return codeGitStashListResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitStashPop, async () => {
    try {
      await codeGit.stashPop()
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  handle(IPC_CHANNELS.codeGitRenameBranch, async (_event, input: unknown) => {
    const parsed = codeGitRenameBranchInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-GIT-INVALID', message: 'The branch name is invalid.' }
      })
    }
    try {
      await codeGit.renameBranch(parsed.data.from, parsed.data.to)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  const codeGitNetwork = (run: () => Promise<void>) => async () => {
    try {
      await run()
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  }

  handle(IPC_CHANNELS.codeGitPush, async (_event, input: unknown) => {
    const parsed = codeGitPushInputSchema.safeParse(input ?? {})
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-GIT-INVALID', message: 'The push request is invalid.' } })
    }
    try {
      await codeGit.push(parsed.data.setUpstream)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })
  handle(IPC_CHANNELS.codeGitPull, codeGitNetwork(() => codeGit.pull()))
  handle(IPC_CHANNELS.codeGitFetch, codeGitNetwork(() => codeGit.fetch()))

  for (const [channel, login] of [[IPC_CHANNELS.codeGitGithubAccounts, false], [IPC_CHANNELS.codeGitGithubLogin, true]] as const) {
    handle(channel, async () => {
      try {
        return githubAccountsResultSchema.parse({ ok: true, data: await codeGit.githubAccounts(login) })
      } catch (error) {
        return githubAccountsResultSchema.parse({ ok: false, error: codeGitError(error) })
      }
    })
  }
  handle(IPC_CHANNELS.codeGitInit, async () => {
    try {
      return codeGitStatusResultSchema.parse({ ok: true, data: await codeGit.init() })
    } catch (error) {
      return codeGitStatusResultSchema.parse({ ok: false, error: codeGitError(error) })
    }
  })

  // ── Code tasks (PRDIDE PHASE 6) ────────────────────────────────────────────

  /**
   * Task errors carry their own E-TASK-* codes. The terminal's mapper only knows
   * terminal errors, so using it here silently replaced every task code with
   * E-TERM-UNEXPECTED.
   */
  const codeTaskError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeTaskError) return { code: error.code, message: error.message }
    return {
      code: 'E-TASK-UNEXPECTED',
      message: error instanceof Error ? error.message : 'The task operation failed.'
    }
  }

  // Dependency-aware build orchestration (PRD BLD). One run at a time per WINDOW;
  // every node is a REAL managed task run, and the state stream carries the actual
  // exit codes/output. The scheduler instance is created with each workspace session.
  const buildFailure = (error: unknown): { code: string; message: string } =>
    error instanceof BuildSchedulerError
      ? { code: error.code, message: error.message }
      : { code: 'E-BUILD', message: error instanceof Error ? error.message : 'The build could not start.' }

  handle(IPC_CHANNELS.buildState, () => {
    try {
      return buildStateResultSchema.parse({ ok: true, data: { run: buildScheduler.state(), history: buildScheduler.history() } })
    } catch (error) {
      return buildStateResultSchema.parse({ ok: false, error: buildFailure(error) })
    }
  })
  handle(IPC_CHANNELS.buildCancel, () => {
    buildScheduler.cancel()
    return buildCancelResultSchema.parse({ ok: true, data: {} })
  })
  handle(IPC_CHANNELS.buildStart, async (_event, input: unknown) => {
    const parsed = buildStartInputSchema.safeParse(input)
    if (!parsed.success) {
      return buildStartResultSchema.parse({ ok: false, error: { code: 'E-BUILD-INVALID', message: 'The build configuration is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return buildStartResultSchema.parse({ ok: false, error: { code: 'E-BUILD-NO-WORKSPACE', message: 'Open a workspace before building.' } })
    }
    try {
      const profile = { ...buildProfiles.get(root), configuration: parsed.data.configuration }
      const session = activeWorkspaceRuntime?.current()
      const tasks = (await codeTasks.detect()).tasks
      if (session !== activeWorkspaceRuntime?.current() || readWorkspace(database)?.path !== root) {
        throw new Error('The active workspace changed. Check the project and start the build again.')
      }
      const detected = detectProjects(root)
      const plan = selectedBuildPlan(planBuilds(detected.projects, buildProjectGraph(root, detected.projects),
        tasks, profile.configuration), parsed.data.selection)
      // Validate args/target for EVERY node before anything runs; a target on a provider
      // that cannot use one is refused here rather than silently ignored.
      const overrides = new Map<string, NodeOverrides>()
      for (const node of plan) {
        if (node.taskId === null) continue
        overrides.set(node.taskId, overridesForNode(profile, { id: node.id, kind: node.projectKind }))
      }
      if (session === null || session === undefined) {
        return buildStartResultSchema.parse({ ok: false, error: { code: 'E-BUILD-NO-WINDOW', message: 'The build must start from an IDE window.' } })
      }
      // A second request must not overwrite or clear the first build's arguments and redaction list.
      if (buildScheduler.isBusy()) throw new BuildSchedulerError('E-BUILD-BUSY', 'A build is already running.')
      session.buildOverrides = overrides
      session.buildSecretValues = []
      try {
        return buildStartResultSchema.parse({ ok: true, data: await buildScheduler.start(plan, profile.configuration) })
      } finally {
        session.buildOverrides = new Map()
        session.buildSecretValues = []
      }
    } catch (error) {
      logMain('warn', 'build_start_failed', {})
      return buildStartResultSchema.parse({ ok: false, error: buildFailure(error) })
    }
  })
  // Artifact discovery (PKG-001): only declared provider roots, only after a real build,
  // only inside the workspace, and only for nodes that actually PASSED.
  handle(IPC_CHANNELS.buildArtifacts, () => {
    const root = readWorkspace(database)?.path ?? null
    const run = buildScheduler.state()
    if (root === null || run === null || run.state === 'running') {
      return buildArtifactsResultSchema.parse({ ok: false, error: { code: 'E-ARTIFACTS-NO-BUILD', message: 'Run a build first; artifacts are discovered from a completed run.' } })
    }
    try {
      const profile = buildProfiles.get(root)
      const nodes = new Map(run.nodes.map((node) => [node.id, node]))
      const projects = detectProjects(root).projects.flatMap((project) => {
        const id = project.root.length === 0 ? '.' : project.root
        const node = nodes.get(id)
        if (node === undefined || node.state !== 'passed') return []
        return [discoverProjectArtifacts(
          root,
          { id, label: node.label, root: project.root, kind: project.kind, buildSystems: project.buildSystems },
          profile.configuration,
          node.startedAt
        )]
      })
      return buildArtifactsResultSchema.parse({ ok: true, data: { projects, discoveredAt: Date.now() } })
    } catch (error) {
      return buildArtifactsResultSchema.parse({ ok: false, error: { code: 'E-ARTIFACTS-FAILED', message: error instanceof Error ? error.message : 'Artifact discovery failed.' } })
    }
  })
  // Signing foundation: real tool probes only, main-process identity checks, explicit
  // per-artifact approval. No provider executes in this build (see signing.ts).
  const signing = new SigningService({
    workspaceRoot: () => readWorkspace(database)?.path ?? null,
    secret: async (reference) => secretStore.get(createSecretReference(reference)).catch(() => null),
    probe: async (tool, args) => {
      const result = spawnSync(tool, [...args], { encoding: 'utf8', timeout: 5_000, windowsHide: true })
      return { ok: result.error === undefined && result.status !== null, output: `${result.stdout ?? ''}${result.stderr ?? ''}` }
    }
  })
  const signingFailure = (error: unknown): { code: string; message: string } =>
    error instanceof SigningError
      ? { code: error.code, message: error.message }
      : { code: 'E-SIGN', message: 'The signing request failed.' }
  // Existence-only env-reference status for the profile editor. Values are resolved and
  // discarded in main; only available/missing/invalid crosses IPC.
  handle(IPC_CHANNELS.buildEnvStatus, async (_event, input: unknown) => {
    const parsed = buildEnvStatusInputSchema.safeParse(input)
    if (!parsed.success) {
      return buildEnvStatusResultSchema.parse({ ok: false, error: { code: 'E-BUILD-ENV-INVALID', message: 'The environment reference list is invalid.' } })
    }
    try {
      const statuses = await envReferenceStatus(parsed.data.refs, (reference) => secretStore.get(createSecretReference(reference)).catch(() => null))
      return buildEnvStatusResultSchema.parse({ ok: true, data: { statuses } })
    } catch {
      return buildEnvStatusResultSchema.parse({ ok: false, error: { code: 'E-BUILD-ENV-STATUS', message: 'The environment references could not be checked.' } })
    }
  })

  handle(IPC_CHANNELS.signingStatus, async (_event, input: unknown) => {
    const parsed = signingStatusInputSchema.safeParse(input)
    if (!parsed.success) {
      return signingStatusResultSchema.parse({ ok: false, error: { code: 'E-SIGN-INVALID', message: 'The artifact request is invalid.' } })
    }
    try {
      const described = await signing.describe(parsed.data.path, parsed.data.credentialRef)
      return signingStatusResultSchema.parse({
        ok: true,
        data: {
          format: described.format,
          provider: described.capability?.provider ?? null,
          tool: described.capability?.tool ?? null,
          version: described.capability?.version ?? null,
          credential: described.credential,
          state: described.state,
          reason: described.reason,
          identity: described.identity
        }
      })
    } catch (error) {
      return signingStatusResultSchema.parse({ ok: false, error: signingFailure(error) })
    }
  })
  handle(IPC_CHANNELS.signingSign, async (_event, input: unknown) => {
    const parsed = signingRequestSchema.safeParse(input)
    if (!parsed.success) {
      return signingSignResultSchema.parse({ ok: false, error: { code: 'E-SIGN-INVALID', message: 'The signing request is invalid.' } })
    }
    try {
      const result = await signing.sign(parsed.data)
      return signingSignResultSchema.parse({ ok: true, data: result })
    } catch (error) {
      logMain('warn', 'signing_failed', {})
      return signingSignResultSchema.parse({ ok: false, error: signingFailure(error) })
    }
  })

  handle(IPC_CHANNELS.buildReveal, (_event, input: unknown) => {
    const parsed = buildRevealInputSchema.safeParse(input)
    const root = readWorkspace(database)?.path ?? null
    if (!parsed.success || root === null) {
      return buildRevealResultSchema.parse({ ok: false, error: { code: 'E-ARTIFACTS-INVALID', message: 'There is no workspace artifact to reveal.' } })
    }
    const absolute = resolve(root, ...parsed.data.path.split('/'))
    const rel = relative(resolve(root), absolute)
    if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) {
      return buildRevealResultSchema.parse({ ok: false, error: { code: 'E-ARTIFACTS-OUTSIDE', message: 'That path is outside the workspace.' } })
    }
    try {
      const info = lstatSync(absolute)
      if (!info.isFile() || info.isSymbolicLink()) {
        return buildRevealResultSchema.parse({ ok: false, error: { code: 'E-ARTIFACTS-NOT-FILE', message: 'Only a discovered regular file can be revealed.' } })
      }
    } catch {
      return buildRevealResultSchema.parse({ ok: false, error: { code: 'E-ARTIFACTS-MISSING', message: 'The artifact no longer exists on disk.' } })
    }
    shell.showItemInFolder(absolute)
    return buildRevealResultSchema.parse({ ok: true, data: {} })
  })

  handle(IPC_CHANNELS.buildProfileGet, () => {
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return buildProfileResultSchema.parse({ ok: false, error: { code: 'E-BUILD-NO-WORKSPACE', message: 'Open a workspace to use a build profile.' } })
    }
    return buildProfileResultSchema.parse({ ok: true, data: buildProfiles.get(root) })
  })
  handle(IPC_CHANNELS.buildProfileSave, (_event, input: unknown) => {
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return buildProfileResultSchema.parse({ ok: false, error: { code: 'E-BUILD-NO-WORKSPACE', message: 'Open a workspace to use a build profile.' } })
    }
    try {
      return buildProfileResultSchema.parse({ ok: true, data: buildProfiles.save(root, input) })
    } catch (error) {
      return buildProfileResultSchema.parse({
        ok: false,
        error: error instanceof BuildProfileError
          ? { code: error.code, message: error.message }
          : { code: 'E-BUILD-PROFILE-INVALID', message: 'The build profile could not be saved.' }
      })
    }
  })

  // Run-all test orchestration (TST-002): reuses the build scheduler's safety rules;
  // the runner is the managed task service. Each window owns its run/history so two
  // projects can test concurrently without replacing one another.
  handle(IPC_CHANNELS.testsRunState, () => {
    try {
      return testRunStateResultSchema.parse({ ok: true, data: { run: testRuns.state(), history: testRuns.history() } })
    } catch (error) {
      return testRunStateResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-STATE', message: error instanceof Error ? error.message : 'The test run state could not be read.' } })
    }
  })
  handle(IPC_CHANNELS.testsRunCancel, () => {
    testRuns.cancel()
    return testRunCancelResultSchema.parse({ ok: true, data: {} })
  })
  handle(IPC_CHANNELS.testsConcurrencyGet, () => testConcurrencyResultSchema.parse({ ok: true, data: { concurrency: testConcurrency.get() } }))
  handle(IPC_CHANNELS.testsConcurrencySet, (_event, input: unknown) => {
    try {
      const requested = typeof input === 'object' && input !== null && 'concurrency' in input ? (input as { concurrency: unknown }).concurrency : undefined
      return testConcurrencyResultSchema.parse({ ok: true, data: { concurrency: testConcurrency.set(requested) } })
    } catch {
      return testConcurrencyResultSchema.parse({ ok: false, error: { code: 'E-TEST-CONCURRENCY', message: 'The concurrency policy could not be saved.' } })
    }
  })
  handle(IPC_CHANNELS.testsCancelSuite, (_event, input: unknown) => {
    const parsed = testCancelSuiteInputSchema.safeParse(input)
    if (!parsed.success) {
      return testCancelSuiteResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-INVALID', message: 'The suite id is invalid.' } })
    }
    try {
      return testCancelSuiteResultSchema.parse({ ok: true, data: { cancelled: testRuns.cancelSuite(parsed.data.suiteId) } })
    } catch {
      return testCancelSuiteResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-CANCEL', message: 'The suite could not be cancelled.' } })
    }
  })
  handle(IPC_CHANNELS.testsRunStart, async (_event, input: unknown) => {
    const parsed = testRunStartInputSchema.safeParse(input)
    if (!parsed.success) {
      return testRunStartResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-INVALID', message: 'The test run request is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return testRunStartResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-NO-WORKSPACE', message: 'Open a workspace before running tests.' } })
    }
    try {
      const session = activeWorkspaceRuntime?.current()
      if (session === null || session === undefined) {
        return testRunStartResultSchema.parse({ ok: false, error: { code: 'E-TEST-RUN-NO-WINDOW', message: 'Tests must start from an IDE window.' } })
      }
      const profile = buildProfiles.get(root)
      session.testSecretValues = []
      for (const reference of new Set(Object.values(profile.envRefs))) {
        const value = await secretStore.get(createSecretReference(reference)).catch(() => null)
        if (value !== null) session.testSecretValues.push(value)
      }
      const detected = detectProjects(root)
      const tasks = (await codeTasks.detect()).tasks
      const suites = discoverTestSuites(root, detected.projects, tasks)
      const references = buildProjectGraph(root, detected.projects).nodes.map((node) => ({ root: node.root, references: node.references }))
      const run = await testRuns.start(suites, references, parsed.data.suiteIds, testConcurrency.get())
      return testRunStartResultSchema.parse({ ok: true, data: run })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The test run could not start.'
      const busy = /already active/u.test(message)
      return testRunStartResultSchema.parse({
        ok: false,
        error: { code: busy ? 'E-TEST-RUN-BUSY' : 'E-TEST-RUN-PLAN', message }
      })
    }
  })

  // Real CTest Explorer (Session V). Discovery and execution are main-owned and
  // trust-gated; the renderer supplies only a project and previously discovered ids.
  const ctestFailure = (error: unknown) => ({
    code: error instanceof CtestError ? error.code : 'E-CTEST',
    message: error instanceof Error ? error.message.slice(0, 2_000) : 'The CTest operation failed.'
  })
  handle(IPC_CHANNELS.ctestDiscover, async (_event, input: unknown) => {
    const parsed = ctestDiscoveryInputSchema.safeParse(input ?? {})
    if (!parsed.success) {
      return ctestDiscoveryResultSchema.parse({ ok: false, error: { code: 'E-CTEST-INPUT', message: 'The CTest discovery request is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return ctestDiscoveryResultSchema.parse({ ok: false, error: { code: 'E-CTEST-NO-WORKSPACE', message: 'Open a workspace before discovering CTest tests.' } })
    }
    if (readWorkspaceTrust(database) !== 'trusted') {
      // Passive CMake project detection spawns nothing. An untrusted non-C++ workspace
      // therefore gets an honest empty CTest list instead of an unrelated trust banner.
      const native = await readNativeProjects(root).catch(() => [])
      if (native.length === 0) return ctestDiscoveryResultSchema.parse({ ok: true, data: { projects: [] } })
      return ctestDiscoveryResultSchema.parse({ ok: false, error: { code: 'E-CTEST-TRUST', message: 'Trust this workspace before asking CTest to read its configured test definitions.' } })
    }
    try {
      const projects = await ctest.discover(parsed.data.project)
      if ((readWorkspace(database)?.path ?? null) !== root) {
        return ctestDiscoveryResultSchema.parse({ ok: false, error: { code: 'E-CTEST-WORKSPACE', message: 'The workspace changed during CTest discovery.' } })
      }
      return ctestDiscoveryResultSchema.parse({ ok: true, data: { projects: [...projects] } })
    } catch (error) {
      return ctestDiscoveryResultSchema.parse({ ok: false, error: ctestFailure(error) })
    }
  })
  handle(IPC_CHANNELS.ctestState, () => {
    try {
      return ctestStateResultSchema.parse({ ok: true, data: { runs: [...ctest.state()] } })
    } catch (error) {
      return ctestStateResultSchema.parse({ ok: false, error: ctestFailure(error) })
    }
  })
  handle(IPC_CHANNELS.ctestCancel, () => {
    try {
      return ctestCancelResultSchema.parse({ ok: true, data: { cancelled: ctest.cancel() } })
    } catch (error) {
      return ctestCancelResultSchema.parse({ ok: false, error: ctestFailure(error) })
    }
  })
  handle(IPC_CHANNELS.ctestStart, async (_event, input: unknown) => {
    const parsed = ctestRunInputSchema.safeParse(input)
    if (!parsed.success) {
      return ctestRunResultSchema.parse({ ok: false, error: { code: 'E-CTEST-INPUT', message: 'The CTest run request is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return ctestRunResultSchema.parse({ ok: false, error: { code: 'E-CTEST-NO-WORKSPACE', message: 'Open a workspace before running CTest tests.' } })
    }
    if (readWorkspaceTrust(database) !== 'trusted') {
      return ctestRunResultSchema.parse({ ok: false, error: { code: 'E-CTEST-TRUST', message: 'Trust this workspace before running its CTest tests.' } })
    }
    const session = activeWorkspaceRuntime?.current()
    if (session === null || session === undefined) {
      return ctestRunResultSchema.parse({ ok: false, error: { code: 'E-CTEST-NO-WINDOW', message: 'CTest must start from an IDE window.' } })
    }
    try {
      const profile = buildProfiles.get(root)
      session.testSecretValues = []
      for (const reference of new Set(Object.values(profile.envRefs))) {
        const value = await secretStore.get(createSecretReference(reference)).catch(() => null)
        if (value !== null) session.testSecretValues.push(value)
      }
      if ((readWorkspace(database)?.path ?? null) !== root) {
        return ctestRunResultSchema.parse({ ok: false, error: { code: 'E-CTEST-WORKSPACE', message: 'The workspace changed before the CTest run started; nothing was launched.' } })
      }
      const run = await ctest.start(parsed.data.project, parsed.data.testIds)
      return ctestRunResultSchema.parse({ ok: true, data: run })
    } catch (error) {
      return ctestRunResultSchema.parse({ ok: false, error: ctestFailure(error) })
    }
  })

  // Test Explorer discovery (PRD TST): detected projects + the REAL task list. A suite is
  // only runnable when a managed task exists; otherwise the note says so.
  handle(IPC_CHANNELS.codeTestSuites, async () => {
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return codeTestSuitesResultSchema.parse({ ok: true, data: { suites: [] } })
    }
    try {
      // Discovery must see the CURRENT task list. `detect()` re-reads manifests, exactly as
      // opening the Tasks panel does, so a suite is never offered for a task that no longer
      // exists (and a fresh workspace does not report "no test task" it has not looked for).
      const tasks = (await codeTasks.detect()).tasks
      const detected = detectProjects(root)
      const suites = discoverTestSuites(root, detected.projects, tasks)
      return codeTestSuitesResultSchema.parse({ ok: true, data: { suites } })
    } catch (error) {
      return codeTestSuitesResultSchema.parse({
        ok: false,
        error: { code: 'E-TESTS-DISCOVERY', message: error instanceof Error ? error.message : 'Test discovery failed.' }
      })
    }
  })

  handle(IPC_CHANNELS.codeTasksState, () =>
    codeTasksStateResultSchema.parse({ ok: true, data: codeTasks.getState() })
  )

  handle(IPC_CHANNELS.controlPreview,async(_event,command:unknown)=>codeTasks.controlPreview(command))
  handle(IPC_CHANNELS.desktopLibraries,async(event,raw:unknown)=>{
    try{
      const req=desktopLibraryInput.parse(raw)
      const window=BrowserWindow.fromWebContents(event.sender)
      if(!window || process.platform!=='win32')throw Error('Open a Windows desktop project.')
      switch(req.action){
        case 'search': return desktopLibraryResult.parse(await codeTasks.searchLibraries(req.query,req.page))
        case 'review': return desktopLibraryResult.parse(await codeTasks.reviewLibrary(req.token,req.project))
        case 'gallery':return desktopLibraryResult.parse(await searchVisualStudio(req.query,req.page))
        case 'listing':
          await shell.openExternal(extensionUrl(req.id))
          return {message:'Opened the extension listing in your browser.'}
        case 'marketplace':
          await shell.openExternal(marketplaceUrl(req.query))
          return {message:'Opened Visual Studio Marketplace in your browser.'}
        case 'inventory':return {installed:await installedManifests(await vsixInstaller())}
        case 'addSxToolkit':{
          const root=readWorkspace(database)?.path
          const owns=()=>readWorkspace(database)?.path===root && readWorkspaceTrust(database)==='trusted' && !window.isDestroyed()
          if(!root||!owns())throw Error('Trust this workspace before adding the toolkit.')
          const choice=await dialog.showOpenDialog(window,{title:'Choose the C# project containing this form',
            defaultPath:root,properties:['openFile'],filters:[{name:'Windows Forms project',extensions:['csproj']}]})
          const project=choice.filePaths[0]
          if(choice.canceled||!project)return {message:'Cancelled.'}
          const message=await addSxToolkit(root,project,owns,async file=>{
            const answer=await dialog.showMessageBox(window,{title:'SXCLAW UI Toolkit',type:'question',
              message:'Add the free Windows Forms toolkit to this project?',
              detail:project+'\n\nCreate '+file+'\n\nIncludes 40 controls under the MIT licence. Keep the licence notice when sharing. No download or package restore.',
              buttons:['Cancel','Add toolkit'],defaultId:0,cancelId:0})
            return answer.response===1
          })
          return {message}
        }
        case 'inspectControls':{
          const root=readWorkspace(database)?.path
          const owns=()=>root && readWorkspace(database)?.path===root && readWorkspaceTrust(database)==='trusted' && !window.isDestroyed()
          if(!owns())throw Error('Open a trusted project to inspect control libraries.')
          const choice=await dialog.showOpenDialog(window,{title:'Find WinForms controls',properties:['openFile','multiSelections'],
            filters:[{name:'WinForms controls',extensions:['dll','vsix','nupkg']}]})
          const path=choice.filePaths[0]
          if(choice.canceled||!path)return {message:'Cancelled.'}
          const bundle=await inspectToolbox(path,async targets=>{
            // Keep native dialogs readable even for multi-target vendor packages.
            for(let start=0;start<targets.length;start+=5){
              if(!owns())throw Error('Workspace changed.')
              const page=targets.slice(start,start+5)
              const answer=await dialog.showMessageBox(window,{type:'question',title:'WinForms toolbox',
                message:'Which runtime matches your project?',detail:'Read control metadata only. No installation or license acceptance.',
                buttons:['Cancel',...page,...(start+5<targets.length?['More…']:[])],cancelId:0,defaultId:0})
              if(answer.response===0)throw Error('Cancelled.')
              if(answer.response<=page.length)return page[answer.response-1]!
            }
            throw Error('No target selected.')
          },choice.filePaths.slice(1))
          let exported=0
          for(const item of bundle.files){
            if(!owns())throw Error('Workspace changed.')
            const answer=await dialog.showMessageBox(window,{type:'warning',title:'WinForms toolbox',
              message:'Save '+item.name+'.dll from this VSIX?',
              detail:path+'\nPackage SHA-256 '+bundle.digest+'\n\nOnly save libraries from a trusted publisher. This copies the declared assembly without installing the extension. Check its license and dependencies before referencing it in your project.',
              buttons:['Skip','Save a copy…'],defaultId:0,cancelId:0})
            if(answer.response!==1)continue
            const target=await dialog.showSaveDialog(window,{defaultPath:item.name+'.dll',filters:[{name:'Assembly',extensions:['dll']}]})
            if(!target.canceled && target.filePath && owns()){
              await exportToolbox(target.filePath,item.bytes)
              exported++
            }
          }
          if(!owns())throw Error('Workspace changed.')
          return desktopLibraryResult.parse({controlTypes:bundle.names,message:
            bundle.names.length+(bundle.names.length===1?' control found. ':' controls found. ')+(exported?exported+(exported===1?' DLL saved. ':' DLLs saved. '):'')+(bundle.notes||'Reference the library in your project before building.')})
        }
        case 'openVendorForm':
        case 'openVendorHost':{
          const designer=req.action==='openVendorForm'
          const root=readWorkspace(database)?.path
          const owns=()=>root && readWorkspace(database)?.path===root && readWorkspaceTrust(database)==='trusted' && !window.isDestroyed()
          if(!root||!owns())throw Error('Open a trusted workspace first.')
          const exe=await vendorDesignerHost()
          if(!owns())throw Error('Workspace changed.')
          const choice=await dialog.showOpenDialog(window,{title:'Open in Visual Studio',defaultPath:root,properties:['openFile'],
            filters:designer?[{name:'Windows Forms projects',extensions:['csproj','vbproj']}]:[{name:'Solutions and projects',extensions:['sln','slnx','csproj','vbproj','vcxproj']}]})
          const file=choice.filePaths[0]
          if(choice.canceled||!file)return {message:'Cancelled.'}
          await validateDesignerProject(root,file)
          if(!owns())throw Error('Workspace changed.')
          let form:string|undefined
          if(designer){
            const language=/\.(cs|vb)proj$/iu.exec(file)?.[1]
            if(!language)throw Error('Choose a C# or Visual Basic project.')
            const pick=await dialog.showOpenDialog(window,{title:'Choose the main form source',defaultPath:dirname(file),properties:['openFile'],
              filters:[{name:'Form source',extensions:[language]}]})
            form=pick.filePaths[0]
            if(pick.canceled||!form)return {message:'Cancelled.'}
            await validateDesignerForm(root,file,form)
            if(!owns())throw Error('Workspace changed.')
          }
          const answer=await dialog.showMessageBox(window,{type:'warning',title:'Vendor design tools',
            message:form?'Open the form in the Visual Studio designer?':'Open the saved project in Visual Studio?',
            detail:file+(form?'\n'+form+'\nThe designer may execute control code.':'')+'\n\nOpening a project can run build targets and installed plugins. Save your edits first. Close the designer before editing the same files in SXCLAW.\n\n'+exe,
            buttons:['Cancel','Open in Visual Studio'],defaultId:0,cancelId:0})
          if(answer.response!==1)return {message:'Cancelled.'}
          await validateDesignerProject(root,file)
          if(!owns())throw Error('Workspace changed.')
          if(form){
            await openStudioDesigner(root,exe,file,form,()=>Boolean(owns()))
            return {message:'Designer view opened in Visual Studio. Check the form there for component or licence errors. Save there before reloading in SXCLAW.'}
          }
          await launchStudioFile(exe,file)
          return {message:'Sent to Visual Studio. Select your form and choose View Designer. Save there, then reopen the file in SXCLAW.'}
        }
        case 'installVsix':{
          const installer=await vsixInstaller()
          const choice=await dialog.showOpenDialog(window,{title:'Choose a Visual Studio extension',properties:['openFile'],filters:[{name:'Visual Studio extension',extensions:['vsix']}]})
          const file=choice.filePaths[0]
          if(choice.canceled || !file)return {message:'Cancelled.'}
          const answer=await dialog.showMessageBox(window,{type:'warning',title:'Visual Studio extension',
            message:'Review this extension in the Visual Studio installer?',
            detail:file+'\n\nThe publisher’s code can run inside Visual Studio. Install only extensions you trust. This opens Microsoft’s installer for Visual Studio.',
            buttons:['Cancel','Open installer'],defaultId:0,cancelId:0})
          if(answer.response!==1)return {message:'Cancelled.'}
          await launchVsixInstaller(installer,file)
          return {message:'Review compatibility and publisher in the Visual Studio installer.'}
        }
      }
    }catch(e){return {error:(e instanceof Error?e.message:'Could not open libraries.').slice(0,500)}}
  })
  handle(IPC_CHANNELS.codeTasksDetect, async () => {
    try {
      return codeTasksStateResultSchema.parse({ ok: true, data: await codeTasks.detect() })
    } catch (error) {
      return codeTasksStateResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTaskRun, async (_event, input: unknown) => {
    const parsed = codeTaskIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeTaskRunResultSchema.parse({
        ok: false,
        error: { code: 'E-TASK-INVALID', message: 'The task id is invalid.' }
      })
    }
    try {
      return codeTaskRunResultSchema.parse({
        ok: true,
        data: await codeTasks.run(parsed.data.taskId, {
          allowShell: parsed.data.allowShell === true,
          allowNetwork: parsed.data.allowNetwork === true
        })
      })
    } catch (error) {
      return codeTaskRunResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  // ---------------------------------------------------------------------------
  // Android SDK, Gradle and device control (AND-001..020; VAVD prerequisites).
  // Every call is a REAL probe or a REAL official-tool invocation. SDK installs
  // need a server-side plan plus explicit approval; a Gradle build runs only in
  // a TRUSTED workspace; files are confined to the open workspace.
  // ---------------------------------------------------------------------------
  const androidEnvironment = (): Record<string, string | undefined> => {
    const composed = getChildEnv()
    if (composed === undefined) throw new AndroidToolError('E-ANDROID-ENVIRONMENT', 'Project toolchain composition failed; no host environment fallback was used.')
    return composed
  }
  const androidStringEnvironment = (): Record<string, string> => {
    const environment: Record<string, string> = {}
    for (const [key, value] of Object.entries(androidEnvironment())) if (value !== undefined) environment[key] = value
    return environment
  }
  const androidResolver = (command: string): string | null => {
    const found = resolveExecutable(command, { env: androidStringEnvironment() })
    if (found === null) return null
    try {
      const canonical = realpathSync(found)
      const root = readWorkspace(database)?.path
      if (root !== undefined) {
        const rel = relative(realpathSync(root), canonical)
        if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\')) return null
      }
      return canonical
    } catch { return null }
  }
  const androidComposedEnvironment = (): Record<string, string> => {
    const environment = androidStringEnvironment()
    const layout = androidLayout()
    if (layout !== null && environment.ANDROID_HOME === undefined && environment.ANDROID_SDK_ROOT === undefined) {
      environment.ANDROID_HOME = layout.root
    }
    if (environment.JAVA_HOME === undefined) {
      const jdk = findJdk({ env: environment, userHome: homedir(), resolve: androidResolver })
      if (jdk.home !== null) environment.JAVA_HOME = jdk.home
    }
    return environment
  }
  const androidLayout = () => {
    const root = findAndroidSdkRoot({
      workspaceRoot: readWorkspace(database)?.path ?? null,
      env: androidEnvironment(),
      userHome: homedir()
    })
    if (root === null) return null
    const workspace = readWorkspace(database)?.path
    if (workspace !== undefined) {
      const rel = relative(realpathSync(workspace), realpathSync(root))
      if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\')) throw new AndroidToolError('E-ANDROID-SDK-PATH', 'SDK tools inside workspace content are not authorized installations. Select an existing external SDK in Environment.')
    }
    return scanAndroidSdk(root)
  }
  const androidProbe = async (root: string | null): Promise<AndroidToolchain> => {
    const env = androidStringEnvironment()
    const trusted = readWorkspaceTrust(database) === 'trusted'
    return await probeAndroidToolchain({ workspaceRoot: root, env, resolve: androidResolver,
      run: async (file, args, timeoutMs) => {
        if (!trusted) return { stdout: '', stderr: 'Executable probe requires workspace trust.', exitCode: null }
        if (root !== null) {
          const rel = relative(realpathSync(root), realpathSync(file))
          if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\')) return { stdout: '', stderr: 'Workspace tools are not authorized installations.', exitCode: null }
        }
        return await spawnTool(file, args, timeoutMs, env)
      }
    })
  }
  const androidSdkCaches = new Map<string, { key: string; manager: AndroidSdkService }>()
  const androidSdkWrites = new Set<string>()
  const androidSdkManager = (): AndroidSdkService => {
    const scope = currentWindowScope()
    if (scope === undefined || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-TRUST', 'SDK operations require a trusted project window and explicit action.')
    const layout = androidLayout()
    const env = androidCommandLineEnvironment(androidComposedEnvironment())
    const cacheKey = `${scope.windowId}:${scope.workspace?.path ?? ''}`
    const sdkmanager = layout?.sdkmanagerPath ?? null
    const key = `${sdkmanager ?? ''}|${JSON.stringify(env)}`
    const sdkOwnerId = scope.windowId
    const sdkScopeKey = (): string => {
      const current = setupScope(sdkOwnerId)
      if (current === null || !current.trusted) return ''
      return JSON.stringify([current.ownerId, current.userId, current.workspacePath, sdkmanager])
    }
    const licenseReview = async (signal: AbortSignal, assertCurrent: () => void, accepted?: readonly AndroidLicenseText[], declined: readonly AndroidLicenseText[] = []) => {
      if (!sdkmanager) throw new AndroidToolError('E-ANDROID-SDKMANAGER-MISSING', 'Install command-line tools first.')
      const { mkdtemp, rm } = await import('node:fs/promises')
      const scratch = await mkdtemp(join(app.getPath('temp'), 'sxclaw-license-'))
      try {
        const clean = sanitiseEnv(env)
        for (const name of ['JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS', 'CLASSPATH', 'JAVA_OPTS', 'GRADLE_OPTS']) delete clean[name]
        return await runAndroidLicenseReview({ file: sdkmanager, environment: clean, cwd: scratch, signal, assertCurrent, ...(accepted === undefined ? {} : { accepted, declined }) })
      } finally { await rm(scratch, { recursive: true, force: true }) }
    }
    return getAndroidSdkService(androidSdkCaches, cacheKey, key, {
      sdkmanagerPath: sdkmanager,
      reviewLicenses: (signal, assertCurrent) => licenseReview(signal, assertCurrent),
      acceptLicenses: async (licenses, signal, assertCurrent, declined) => { await licenseReview(signal, assertCurrent, licenses, declined) },
      verifyInstalled: async (packages, signal) => {
        if (!sdkmanager) throw new AndroidToolError('E-ANDROID-SDKMANAGER-MISSING', 'The SDK manager is unavailable.')
        // The first inventory scan starts a new JVM and reads freshly unpacked packages.
        const result = await spawnTool(sdkmanager, ['--list_installed'], 180_000, env, signal)
        verifyInstalledSdkPackages(result, packages)
      },
      scopeKey: sdkScopeKey,
      authorizeInstall: async (plan, acceptedLicenseIds) => {
        const owner = setupScope(sdkOwnerId)
        if (owner === null || !owner.trusted || !sdkScopeKey()) throw new AndroidToolError('E-ANDROID-TRUST', 'Project trust changed before package installation.')
        return database.permissions.recordDecision({ runId: null, category: 'runtime.install', target: setupDecisionTarget({ planId: plan.id, packages: plan.packages, acceptedLicenseIds, ownerId: owner.ownerId, userId: owner.userId, workspace: owner.workspacePath }), tier: 'medium', ruleId: 'android-sdk:reviewed-packages', outcome: 'confirmed', decidedBy: 'user', grantScope: null, expiresAt: null, now: Date.now() }).id
      },
      run: async (file, args, timeoutMs) => await spawnTool(file, args, timeoutMs, env),
      installEnvironment: env,
      ...(layout === null ? {} : { installCwd: layout.root }),
      freeBytes: () => measureFreeBytes(layout?.root ?? homedir()),
      licenseFiles: () => layout?.licenses ?? []
    })
  }
  app.on('before-quit', () => { for (const entry of androidSdkCaches.values()) entry.manager.shutdown() })
  const androidDevices = (): AndroidDeviceService => {
    const env = androidStringEnvironment()
    return new AndroidDeviceService({ adbPath: androidLayout()?.adbPath ?? androidResolver('adb'), run: async (file, args, timeoutMs) => await spawnTool(file, args, timeoutMs, env) })
  }
  const androidError = (error: unknown): { code: string; message: string } =>
    error instanceof AndroidToolError
      ? { code: error.code, message: error.message }
      : { code: 'E-ANDROID', message: error instanceof Error ? error.message : 'The Android operation failed.' }
  const androidProjectSummaries = (root: string) =>
    discoverAndroidProjects(root, 10).flatMap((path) => {
      const project = readAndroidProject(root, path)
      return project === null ? [] : [summarizeAndroidProject(project)]
    })
  const confineAndroidFile = (root: string, relativePath: string, suffix: string): string => {
    const segments = relativePath.replaceAll('\\', '/').split('/')
    if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..') || relativePath.startsWith('/')) {
      throw new AndroidToolError('E-ANDROID-PATH', 'Select a workspace-relative file.')
    }
    let real: string
    let realRoot: string
    try {
      real = realpathSync(resolve(root, ...segments))
      realRoot = realpathSync(root)
    } catch {
      throw new AndroidToolError('E-ANDROID-PATH', 'The selected file does not exist in the open workspace.')
    }
    const fold = (value: string): string => (process.platform === 'win32' ? value.toLowerCase() : value)
    const separator = process.platform === 'win32' ? '\\' : '/'
    if (!fold(real).startsWith(fold(realRoot) + separator)) {
      throw new AndroidToolError('E-ANDROID-PATH', 'The selected file is outside the open workspace.')
    }
    if (!fold(real).endsWith(suffix)) throw new AndroidToolError('E-ANDROID-PATH', `Choose a ${suffix} file.`)
    if (!statSync(real).isFile()) throw new AndroidToolError('E-ANDROID-PATH', 'The selected path is not a file.')
    return real
  }
  const confineAndroidDirectory = (root: string, relativePath: string): string => {
    if (relativePath.length === 0) return realpathSync(root)
    const segments = relativePath.replaceAll('\\', '/').split('/')
    if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..') || relativePath.startsWith('/')) {
      throw new AndroidToolError('E-ANDROID-PATH', 'Select a workspace-relative directory.')
    }
    let real: string
    let realRoot: string
    try {
      real = realpathSync(resolve(root, ...segments))
      realRoot = realpathSync(root)
    } catch {
      throw new AndroidToolError('E-ANDROID-PATH', 'The selected directory does not exist in the open workspace.')
    }
    const fold = (value: string): string => (process.platform === 'win32' ? value.toLowerCase() : value)
    const separator = process.platform === 'win32' ? '\\' : '/'
    if (!fold(real).startsWith(fold(realRoot) + separator) && fold(real) !== fold(realRoot)) {
      throw new AndroidToolError('E-ANDROID-PATH', 'The selected directory is outside the open workspace.')
    }
    if (!statSync(real).isDirectory()) throw new AndroidToolError('E-ANDROID-PATH', 'The selected path is not a directory.')
    return real
  }
  const confineFlutterTarget = (projectDir: string, target: string): string => {
    const normalized = target.replaceAll('\\', '/')
    const segments = normalized.split('/')
    if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..') || normalized.startsWith('/') || !normalized.endsWith('.dart')) {
      throw new AndroidToolError('E-ANDROID-PATH', 'Choose a project-relative .dart entry point (for example lib/main.dart).')
    }
    let real: string
    try {
      real = realpathSync(resolve(projectDir, ...segments))
    } catch {
      throw new AndroidToolError('E-FLUTTER-TARGET', 'The Flutter entry point does not exist in this project.')
    }
    const fold = (value: string): string => (process.platform === 'win32' ? value.toLowerCase() : value)
    const separator = process.platform === 'win32' ? '\\' : '/'
    if (!fold(real).startsWith(fold(projectDir) + separator)) {
      throw new AndroidToolError('E-ANDROID-PATH', 'The Flutter entry point is outside the project.')
    }
    if (!statSync(real).isFile()) throw new AndroidToolError('E-FLUTTER-TARGET', 'The Flutter entry point is not a file.')
    return real
  }

  /**
   * The Virtual Android Phone manager owns AVD creation and every emulator child.
   * It is constructed once; its layout getter re-reads the SDK so an install made
   * in this session is picked up when no emulator is active.
   */
  const emulatorOwners = new Map<string, { windowId: string; workspace: string; scope: WindowWorkspaceScope; cancelRequested: boolean }>()
  const createdAvds = new Map<string, string>()
  const requireAndroidOwner = () => {
    const scope = currentWindowScope()
    if (scope?.workspace === null || scope?.workspace === undefined || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-TRUST', 'This device operation requires its trusted project window.')
    return { windowId: scope.windowId, workspace: scope.workspace.path, scope }
  }
  let flutterOwner: { windowId: string; browserWindowId: number; workspace: string } | null = null
  const ownsFlutter = (): boolean => {
    const scope = currentWindowScope()
    return flutterOwner !== null && scope?.windowId === flutterOwner.windowId && (scope.workspace?.path ?? null) === flutterOwner.workspace
  }
  const androidVirtual = new AndroidVirtualManager({
    getLayout: androidLayout,
    getEnvironment: androidStringEnvironment,
    onEmulatorEvent: (record) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.androidEmulatorEvent, record)
      }
    },
    onFlutterEvent: (state) => {
      const target = flutterOwner === null ? undefined : managedWindows.get(flutterOwner.windowId)
      if (target !== undefined && !target.window.isDestroyed() && target.scope.workspace?.path === flutterOwner?.workspace) {
        target.window.webContents.send(IPC_CHANNELS.androidFlutterEvent, state)
      }
    }
  })
  cleanupAndroidOwner = async (windowId, workspace) => {
    const prefix = `${windowId}:${workspace ?? ''}`
    const sdk = androidSdkCaches.get(prefix)
    if (sdk !== undefined) { sdk.manager.shutdown(); androidSdkCaches.delete(prefix) }
    const owned = [...emulatorOwners.entries()].filter(([, owner]) => owner.windowId === windowId && owner.workspace === workspace)
    await Promise.allSettled(owned.map(async ([name, owner]) => {
      owner.cancelRequested = true
      await androidVirtual.stopOwnedEmulator(name)
      if (emulatorOwners.get(name) === owner) emulatorOwners.delete(name)
    }))
  }
  app.on('browser-window-created', (_event, window) => {
    window.on('closed', () => {
      if (flutterOwner?.browserWindowId !== window.id) return
      const owner = flutterOwner
      void androidVirtual.flutterCommand('stop').catch(() => undefined).finally(() => { if (flutterOwner === owner) flutterOwner = null })
    })
  })
  // `before-quit` cannot await; `will-quit` is delayed once so every owned
  // emulator/Flutter process tree is killed before the process exits.
  let vavdQuitGuard = false
  app.on('will-quit', (event) => {
    if (vavdQuitGuard) return
    event.preventDefault()
    vavdQuitGuard = true
    const timeout = new Promise<void>((resolve) => { const timer = setTimeout(resolve, 8_000); timer.unref?.() })
    void Promise.race([androidVirtual.shutdown(), timeout]).catch(() => undefined).finally(() => app.quit())
  })

  handle(IPC_CHANNELS.androidStatus, async () => {
    try {
      const root = readWorkspace(database)?.path ?? null
      const environment = await androidProbe(root)
      if (root !== (readWorkspace(database)?.path ?? null)) throw new AndroidToolError('E-ANDROID-WORKSPACE', 'Workspace changed during Android inspection.')
      const projects = root === null ? [] : androidProjectSummaries(root)
      return androidStatusResultSchema.parse({ ok: true, data: { environment, projects } })
    } catch (error) {
      return androidStatusResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidSdkList, async () => {
    try {
      const layout = androidLayout()
      const list = await androidSdkManager().listPackages()
      return androidSdkListResultSchema.parse({
        ok: true,
        data: { sdkRoot: layout?.root ?? null, packages: [...list.installed, ...list.available].slice(0, 500) }
      })
    } catch (error) {
      return androidSdkListResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidSdkPlan, async (_event, input: unknown) => {
    const parsed = androidSdkPlanInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidSdkPlanResultSchema.parse({
        ok: false,
        error: { code: 'E-ANDROID-SDK-PLAN', message: 'Choose between one and ten SDK package ids.' }
      })
    }
    try {
      const plan = await androidSdkManager().reviewPlan(parsed.data.packages)
      return androidSdkPlanResultSchema.parse({
        ok: true,
        data: {
          planId: plan.id,
          packages: plan.packages,
          commandPreview: plan.commandPreview,
          licenseNote: plan.licenseNote,
          ...(plan.licenseReview === undefined ? {} : { licenseReview: plan.licenseReview }),
          freeDiskBytes: plan.freeDiskBytes,
          licenseFiles: [...plan.licenseFiles],
          sizeNote: plan.sizeNote,
          createdAt: plan.createdAt
        }
      })
    } catch (error) {
      return androidSdkPlanResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidSdkInstall, async (_event, input: unknown) => {
    const parsed = androidSdkInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      // `approved === true` is part of the schema: an unchecked checkbox cannot install.
      return androidSdkInstallResultSchema.parse({
        ok: false,
        error: { code: 'E-ANDROID-SDK-CONSENT', message: 'No packages were installed because the plan was not explicitly approved.' }
      })
    }
    try {
      const manager = androidSdkManager()
      const sdkRoot = androidLayout()?.root
      if (sdkRoot === undefined) throw new AndroidToolError('E-ANDROID-SDK-MISSING', 'No SDK installation is selected.')
      const key = realpathSync(sdkRoot).toLowerCase()
      if (androidSdkWrites.has(key)) throw new AndroidToolError('E-ANDROID-SDK-BUSY', 'Another window is modifying this SDK. Wait for its operation to finish.')
      androidSdkWrites.add(key)
      let result: Awaited<ReturnType<AndroidSdkService['install']>>
      try { result = await manager.install(parsed.data.planId, parsed.data.approved, parsed.data.acceptedLicenseIds) }
      finally { androidSdkWrites.delete(key) }
      return androidSdkInstallResultSchema.parse({
        ok: true,
        data: { installed: [...result.packages], output: result.output }
      })
    } catch (error) {
      return androidSdkInstallResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidSdkInstallState, () => {
    try {
      const scope = currentWindowScope()
      const manager = scope === undefined ? undefined : androidSdkCaches.get(`${scope.windowId}:${scope.workspace?.path ?? ''}`)?.manager
      const state = manager?.installState() ?? null
      return { ok: true as const, data: state === null ? null : { planId: state.planId, packages: state.packages, tail: state.tail, startedAt: state.startedAt } }
    } catch {
      return { ok: true as const, data: null }
    }
  })
  handle(IPC_CHANNELS.androidSdkCancel, async (_event, input: unknown) => {
    const parsed = androidSdkCancelInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidSdkCancelResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-SDK-PLAN', message: 'The install plan id is invalid.' } })
    }
    try {
      const scope = currentWindowScope()
      const manager = scope === undefined ? undefined : androidSdkCaches.get(`${scope.windowId}:${scope.workspace?.path ?? ''}`)?.manager
      return androidSdkCancelResultSchema.parse({ ok: true, data: { cancelled: manager?.cancel(parsed.data.planId) ?? false } })
    } catch (error) {
      return androidSdkCancelResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidDevices, async () => {
    try {
      const root = readWorkspace(database)?.path ?? null
      if (readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-TRUST', 'Trust this workspace before discovering devices; ADB may start its server.')
      const devices = await androidDevices().listDevices()
      if (root !== (readWorkspace(database)?.path ?? null)) throw new AndroidToolError('E-ANDROID-WORKSPACE', 'Workspace changed while ADB listed devices.')
      return androidDevicesResultSchema.parse({ ok: true, data: { devices } })
    } catch (error) {
      return androidDevicesResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidBuildReadiness, async (_event, input: unknown) => {
    try { return androidBuildReadinessResultSchema.parse({ ok: true, data: await androidBuild.readiness(androidBuildReadinessInputSchema.parse(input)) }) }
    catch (error) { return androidBuildReadinessResultSchema.parse({ ok: false, error: androidError(error) }) }
  })
  handle(IPC_CHANNELS.androidBuildCancel, () => {
    try { return androidBuildCancelResultSchema.parse({ ok: true, data: { cancelled: androidBuild.cancel() } }) }
    catch (error) { return androidBuildCancelResultSchema.parse({ ok: false, error: androidError(error) }) }
  })
  handle(IPC_CHANNELS.androidBuild, async (event, input: unknown) => {
    try {
      const parsed = androidBuildInputSchema.parse(input)
      if (parsed.allowNetwork === true) {
        const owner = activeWorkspaceRuntime?.current()
        const identity = owner === undefined ? null : JSON.stringify([owner.id, auth.currentUserId(), owner.scope.workspace?.path])
        const window = BrowserWindow.fromWebContents(event.sender)
        if (!window || !owner || !identity || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-TRUST', 'Online Gradle sync requires the trusted owning project window.')
        const choice = await dialog.showMessageBox(window, { type: 'warning', title: 'Allow Gradle dependency sync and build?', message: `Resolve dependencies and build ${parsed.module || parsed.project || 'the selected project'}?`, detail: 'This executes project Gradle code and may download dependencies from its configured repositories. SDK licence/install approval does not authorize this action. SDK and JDK auto-download remain disabled.', buttons: ['Cancel', 'Sync and build'], defaultId: 0, cancelId: 0 })
        if (choice.response !== 1) throw new AndroidToolError('E-ANDROID-CONSENT', 'Online Gradle sync was not approved.')
        if (window.isDestroyed() || identity !== JSON.stringify([owner.id, auth.currentUserId(), owner.scope.workspace?.path]) || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-WORKSPACE', 'The project changed while approval was pending.')
        database.permissions.recordDecision({ runId: null, category: 'system_change', target: setupDecisionTarget({ project: parsed.project, module: parsed.module, variant: parsed.variant, action: parsed.action ?? 'assemble', allowNetwork: true, identity }), tier: 'high', ruleId: 'android-gradle:online-build', outcome: 'confirmed', decidedBy: 'user', grantScope: null, expiresAt: null, now: Date.now() })
      }
      return androidBuildResultSchema.parse({ ok: true, data: await androidBuild.build(parsed) })
    } catch (error) { return androidBuildResultSchema.parse({ ok: false, error: androidError(error) }) }
  })

  handle(IPC_CHANNELS.androidInstallApk, async (_event, input: unknown) => {
    const parsed = androidInstallApkInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidInstallApkResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-INVALID', message: 'The install request is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return androidInstallApkResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-NO-WORKSPACE', message: 'Open the workspace that contains the APK first.' } })
    }
    if (readWorkspaceTrust(database) !== 'trusted') {
      return androidInstallApkResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-TRUST', message: 'Trust this workspace before installing an APK built from it.' } })
    }
    try {
      const receiptOwner = activeWorkspaceRuntime?.current()?.services?.androidBuild
      const window = BrowserWindow.fromWebContents(_event.sender)
      if (receiptOwner === undefined || window === null) throw new AndroidToolError('E-ANDROID-WINDOW', 'The owning Android window has closed.')
      const reservation = await receiptOwner.reserveDeployment(parsed.data.apk)
      let prepared: Awaited<ReturnType<AndroidBuildSession['prepareDeployment']>> | null = null
      const assertOwner = (): void => {
        if (window.isDestroyed() || root !== (readWorkspace(database)?.path ?? null) || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-WORKSPACE', 'Workspace or trust changed before deployment.')
      }
      try {
        const receipt = reservation.artifact
        const deviceService = androidDevices()
        if (!receipt.apk.packageName) throw new AndroidToolError('E-ANDROID-PACKAGE', 'The verified APK has no inspected package identity.')
        await deviceService.requireOnline(parsed.data.serial, receipt.minSdk)
        await deviceService.requirePackageAbsent(parsed.data.serial, receipt.apk.packageName)
        assertOwner(); await reservation.assertCurrent()
        const choice = await dialog.showMessageBox(window, { type: 'question', title: 'Install Android application?', message: `Install ${receipt.apk.packageName} on ${parsed.data.serial}?`, detail: 'This installs a new package only. Existing packages and their data will not be replaced. APK package metadata was inspected; signature trust is not certified. No other device will be selected.', buttons: ['Cancel', 'Install'], defaultId: 0, cancelId: 0 })
        if (choice.response !== 1) throw new AndroidToolError('E-ANDROID-CONSENT', 'APK installation was not approved; nothing was installed.')
        assertOwner(); await reservation.assertCurrent()
        prepared = await receiptOwner.prepareDeployment(receipt)
        await deviceService.requireOnline(parsed.data.serial, receipt.minSdk)
        assertOwner(); await reservation.assertCurrent(); await prepared.assertCurrent(); assertOwner()
        const output = await deviceService.installApk(parsed.data.serial, prepared.path, receipt.apk.packageName)
        assertOwner(); await reservation.assertCurrent(); await prepared.assertCurrent()
        receiptOwner.installed(parsed.data.serial, receipt)
        return androidInstallApkResultSchema.parse({ ok: true, data: { output } })
      } finally { try { await prepared?.cleanup() } finally { reservation.release() } }
    } catch (error) {
      return androidInstallApkResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidLaunch, async (_event, input: unknown) => {
    const parsed = androidLaunchInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidLaunchResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-INVALID', message: 'The launch request is invalid.' } })
    }
    if (readWorkspace(database) === null) {
      return androidLaunchResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-NO-WORKSPACE', message: 'Open the workspace for this Android project first.' } })
    }
    if (readWorkspaceTrust(database) !== 'trusted') {
      return androidLaunchResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-TRUST', message: 'Trust this workspace before launching its app on a device.' } })
    }
    try {
      const owner = activeWorkspaceRuntime?.current()?.services?.androidBuild
      if (owner === undefined) throw new AndroidToolError('E-ANDROID-WINDOW', 'The project window has closed.')
      const reservation = await owner.reserveLaunch(parsed.data.serial, parsed.data.packageName)
      try {
        const target = reservation.target
        const deviceService = androidDevices()
        await deviceService.requireOnline(parsed.data.serial)
        await reservation.assertCurrent(); requireAndroidOwner()
        const output = parsed.data.diagnostic
          ? await deviceService.checkApp(target.serial, target.packageName, parsed.data.diagnostic, async () => {
            await reservation.assertCurrent()
            requireAndroidOwner()
            if (owner !== activeWorkspaceRuntime?.current()?.services?.androidBuild) throw new AndroidToolError('E-ANDROID-WINDOW', 'The active Android project changed.')
          }, async component => {
            const window = BrowserWindow.fromWebContents(_event.sender)
            if (!window || window.isDestroyed()) return false
            const response = await dialog.showMessageBox(window, {
              type: 'warning', title: 'Run installed Android tests?',
              message: 'Run ' + component + ' on ' + target.serial + '?',
              detail: (parsed.data.testClass ? 'Test class: ' + parsed.data.testClass : 'All installed tests') + '\n\nThis executes the installed test APK against ' + target.packageName + '. Tests may modify app data or use the network. Only run tests you trust.',
              buttons: ['Cancel', 'Run tests'], defaultId: 0, cancelId: 0
            })
            return response.response === 1
          }, parsed.data.testClass)
          : await deviceService.launch(target.serial, target.packageName, target.activity)
        await reservation.assertCurrent()
        return androidLaunchResultSchema.parse({ ok: true, data: { output } })
      } finally { reservation.release() }
    } catch (error) {
      return androidLaunchResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidDebug, async (event, input: unknown) => {
    let endpoint: Awaited<ReturnType<typeof prepareAndroidDebugEndpoint>> | null = null
    try {
      const parsed = androidDebugInputSchema.parse(input)
      const owner = activeWorkspaceRuntime?.current()
      const root = owner?.scope.workspace?.path
      const services = owner?.services
      const window = BrowserWindow.fromWebContents(event.sender)
      if (!owner || !root || !services || !window || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-TRUST', 'Open the trusted owning Android project before debugging.')
      const identity = JSON.stringify([owner.id, auth.currentUserId(), root])
      const project = readAndroidProject(root, parsed.project)
      const module = project?.modules.find(module => module.path === parsed.module || module.id === parsed.module)
      const source = module?.sourceSets.flatMap(set => set.sourceFiles).find(path => /\.(?:java|kt)$/u.test(path))
      if (!project || !module || !source) throw new AndroidToolError('E-ANDROID-DEBUG-SOURCE', 'Select an Android module with Java/Kotlin source for source debugging.')
      const reservation = await services.androidBuild.reserveLaunch(parsed.serial, parsed.packageName)
      try {
        const target = reservation.target
        if (!target.activity) throw new AndroidToolError('E-ANDROID-DEBUG-ACTIVITY', 'The inspected APK has no resolved launcher activity.')
        const choice = await dialog.showMessageBox(window, { type: 'question', title: 'Debug Android application?', message: `Debug ${parsed.packageName} on ${parsed.serial}?`, detail: 'Launches this installed debuggable app waiting for JDI, creates one temporary local ADB forward, and reads stack/locals. Existing running apps are not force-stopped. No launch.json is required.', buttons: ['Cancel', 'Debug'], defaultId: 0, cancelId: 0 })
        if (choice.response !== 1) throw new AndroidToolError('E-ANDROID-CONSENT', 'Android debugging was not approved.')
        const assertCurrent = async (): Promise<void> => {
          if (window.isDestroyed() || identity !== JSON.stringify([owner.id, auth.currentUserId(), owner.scope.workspace?.path]) || readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-WORKSPACE', 'Android debug ownership changed.')
          await reservation.assertCurrent()
        }
        await assertCurrent()
        const adb = androidLayout()?.adbPath
        if (!adb) throw new AndroidToolError('E-ANDROID-ADB-MISSING', 'Android platform-tools are required for debugging.')
        await androidDevices().requireOnline(parsed.serial)
        const env = androidStringEnvironment()
        endpoint = await prepareAndroidDebugEndpoint({ adb, serial: parsed.serial, packageName: target.packageName, activity: target.activity, run: (file, args, timeout) => spawnTool(file, args, timeout, env), assertCurrent })
        await assertCurrent()
        const ownedEndpoint = endpoint
        const session = await services.ide.launchDap({ adapterId: 'jvm-jdi', program: source, args: [], stopOnEntry: false, breakpoints: parsed.breakpoints }, {
          languageId: source.endsWith('.kt') ? 'kotlin' : 'java', strictAdapterId: true, environmentSnapshot: env,
          jvmAttachPort: ownedEndpoint.port, jvmSourcePaths: module.sourceSets.flatMap(set => [...set.javaRoots, ...set.kotlinRoots]).map(path => join(root, path)),
          onDebugDispose: ownedEndpoint.cleanup
        })
        endpoint = null
        return dapSessionResultSchema.parse({ ok: true, data: session })
      } finally { reservation.release() }
    } catch (error) {
      await endpoint?.cleanup()
      return dapSessionResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidLogcat, async (_event, input: unknown) => {
    const parsed = androidLogcatInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidLogcatResultSchema.parse({ ok: false, error: { code: 'E-ANDROID-INVALID', message: 'The logcat request is invalid.' } })
    }
    try {
      requireAndroidOwner()
      return androidLogcatResultSchema.parse({
        ok: true,
        data: { output: await androidDevices().logcat(parsed.data.serial, parsed.data.lines) }
      })
    } catch (error) {
      return androidLogcatResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  // ---------------------------------------------------------------------------
  // Virtual Android Phone (VAVD-001..012). Host facts, AVD registration, the
  // owned emulator lifecycle, screenshots and Flutter's machine session.
  // ---------------------------------------------------------------------------
  handle(IPC_CHANNELS.androidVirtualStatus, async () => {
    try {
      const root = readWorkspace(database)?.path ?? null
      if (readWorkspaceTrust(database) !== 'trusted') throw new AndroidToolError('E-ANDROID-TRUST', 'Trust this workspace before official AVD/host tool probes.')
      const data = await androidVirtual.status()
      if (root !== (readWorkspace(database)?.path ?? null)) throw new AndroidToolError('E-ANDROID-WORKSPACE', 'Workspace changed during AVD inspection.')
      return androidVirtualStatusResultSchema.parse({ ok: true, data })
    } catch (error) {
      return androidVirtualStatusResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidAvdCreate, async (_event, input: unknown) => {
    const parsed = androidAvdCreateInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidAvdCreateResultSchema.parse({
        ok: false,
        error: { code: 'E-AVD-CONSENT', message: 'No AVD was created without a reviewed name, image, profile and explicit approval.' }
      })
    }
    try {
      const owner = requireAndroidOwner()
      const avd = await androidVirtual.createAvd(parsed.data)
      createdAvds.set(avd.name, `${owner.windowId}:${owner.workspace}`)
      return androidAvdCreateResultSchema.parse({ ok: true, data: { avd } })
    } catch (error) {
      return androidAvdCreateResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidAvdDelete, async (_event, input: unknown) => {
    const parsed = androidAvdDeleteInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidAvdDeleteResultSchema.parse({
        ok: false,
        error: { code: 'E-AVD-DELETE-CONSENT', message: 'The AVD was not deleted without an explicit confirmation.' }
      })
    }
    try {
      const owner = requireAndroidOwner()
      if (createdAvds.get(parsed.data.name) !== `${owner.windowId}:${owner.workspace}`) throw new AndroidToolError('E-AVD-OWNERSHIP', 'Only an AVD created in this project session may be deleted here. External AVDs remain untouched.')
      const window = BrowserWindow.fromWebContents(_event.sender)
      if (window === null) throw new AndroidToolError('E-ANDROID-WINDOW', 'The project window closed.')
      const response = await dialog.showMessageBox(window, { type: 'warning', title: 'Delete owned AVD?', message: `Delete ${parsed.data.name} and its data?`, buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0 })
      if (response.response !== 1 || requireAndroidOwner().workspace !== owner.workspace) throw new AndroidToolError('E-AVD-CONSENT', 'AVD deletion was not confirmed for this workspace.')
      const online = await androidDevices().listDevices()
      // Only a LIVE transport blocks deletion. A killed emulator leaves a stale
      // `offline` registration in adb for a while — that is a dead entry, not an
      // owned emulator, and must not keep an owned AVD undeletable.
      if (online.some((device) => device.serial.startsWith('emulator-') && device.state === 'device')) throw new AndroidToolError('E-AVD-RUNNING', 'Stop all emulator transports before deleting an AVD; external emulator ownership is not assumed.')
      return androidAvdDeleteResultSchema.parse({ ok: true, data: await androidVirtual.deleteAvd(parsed.data) })
    } catch (error) {
      return androidAvdDeleteResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidEmulatorStart, async (_event, input: unknown) => {
    const parsed = androidEmulatorInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidEmulatorResultSchema.parse({ ok: false, error: { code: 'E-EMULATOR-AVD-NAME', message: 'The AVD name is invalid.' } })
    }
    try {
      const context = requireAndroidOwner()
      const key = parsed.data.avd
      if (emulatorOwners.has(key)) throw new AndroidToolError('E-EMULATOR-BUSY', 'This AVD is already owned by a project session.')
      const owner = { ...context, cancelRequested: false }
      emulatorOwners.set(key, owner)
      try {
        const host = await androidVirtual.host()
        if (!host.hypervisor.verified || !host.memory.sufficient || host.disk.sufficient !== true) {
          const reasons = [
            !host.hypervisor.verified && (host.graphics.accelCheck || host.hypervisor.detail),
            !host.memory.sufficient && 'At least 4 GiB of host memory is required.',
            host.disk.sufficient !== true && 'Check the AVD storage location and free at least 8 GiB.'
          ].filter(Boolean)
          throw new AndroidToolError('E-EMULATOR-HOST', reasons.join(' '))
        }
        if (owner.cancelRequested || requireAndroidOwner().workspace !== owner.workspace) throw new AndroidToolError('E-ANDROID-WORKSPACE', 'The owning workspace closed before emulator start.')
        const data = await androidVirtual.emulatorStart(key,parsed.data.embedded)
        if (owner.cancelRequested || requireAndroidOwner().workspace !== owner.workspace) { await androidVirtual.stopOwnedEmulator(key); throw new AndroidToolError('E-ANDROID-WORKSPACE', 'The owning workspace closed while starting the emulator.') }
        return androidEmulatorResultSchema.parse({ ok: true, data })
      } catch (error) { if (emulatorOwners.get(key) === owner) emulatorOwners.delete(key); throw error }
    } catch (error) {
      return androidEmulatorResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidEmulatorStop, async (_event, input: unknown) => {
    const parsed = androidEmulatorInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidEmulatorStopResultSchema.parse({ ok: false, error: { code: 'E-EMULATOR-AVD-NAME', message: 'The AVD name is invalid.' } })
    }
    try {
      const scope = currentWindowScope(); const owner = emulatorOwners.get(parsed.data.avd)
      if (scope?.windowId !== owner?.windowId || scope?.workspace?.path !== owner?.workspace || owner === undefined) throw new AndroidToolError('E-EMULATOR-OWNER', 'Only the project window that started this emulator may stop it.')
      owner.cancelRequested = true
      const data = await androidVirtual.stopOwnedEmulator(parsed.data.avd)
      if (data.stopped) emulatorOwners.delete(parsed.data.avd)
      return androidEmulatorStopResultSchema.parse({ ok: true, data })
    } catch (error) {
      return androidEmulatorStopResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidEmulatorRestart, async (_event, input: unknown) => {
    const parsed = androidEmulatorInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidEmulatorResultSchema.parse({ ok: false, error: { code: 'E-EMULATOR-AVD-NAME', message: 'The AVD name is invalid.' } })
    }
    try {
      const context = requireAndroidOwner(); const owner = emulatorOwners.get(parsed.data.avd)
      if (owner === undefined || owner.windowId !== context.windowId || owner.workspace !== context.workspace) throw new AndroidToolError('E-EMULATOR-OWNER', 'Only the project window that started this emulator may restart it.')
      return androidEmulatorResultSchema.parse({ ok: true, data: await androidVirtual.emulatorRestart(parsed.data.avd) })
    } catch (error) {
      return androidEmulatorResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  const activeTests = new Set<string>()
  handle(IPC_CHANNELS.androidPairTests, async (event, input: unknown) => {
    try {
      const request = androidPairInputSchema.parse(input)
      const owner = requireAndroidOwner()
      const win = BrowserWindow.fromWebContents(event.sender)
      const verify = () => {
        const now = requireAndroidOwner()
        if (!win || win.isDestroyed() || now.workspace !== owner.workspace || now.windowId !== owner.windowId)
          throw new AndroidToolError('E-ANDROID-TRUST','Project changed during the test run.')
      }
      verify()
      const devices = [request.serial,request.comparison]
      if (devices.some(d=>activeTests.has(d))) throw new AndroidToolError('E-ANDROID-BUSY','A test run is already using this emulator.')
      devices.forEach(d=>activeTests.add(d))
      try {
        const data = await androidDevices().testPair(request,verify,async targets=>{
          verify()
          if (!win) return false
          const choice = await dialog.showMessageBox(win,{
            type:'warning',title:'Run installed tests?',message:'Run Android tests for '+request.packageName+'?',
            detail:targets.map(t=>t.serial+' · '+t.runner).join('\n')+'\n\n'+(request.testClass || 'All installed tests')+
              '\nOnly listed emulators will run tests. Installed test APKs can change app data and use the network. Run only tests you trust.',
            buttons:['Cancel','Run tests'],defaultId:0,cancelId:0
          })
          return choice.response===1
        })
        return androidPairResultSchema.parse({ok:true,data})
      } finally { devices.forEach(d=>activeTests.delete(d)) }
    } catch (error) {
      return androidPairResultSchema.parse({ok:false,error:androidError(error)})
    }
  })

  const profiling = new Set<string>()
  handle(IPC_CHANNELS.androidProfile, async (event, input: unknown) => {
    try {
      const request = androidProfileInputSchema.parse(input)
      const owner = requireAndroidOwner()
      if (profiling.size >= 2 || profiling.has(request.serial))
        throw new AndroidToolError('E-ANDROID-BUSY','Wait for the current device sample to finish.')
      const verify = () => {
        const now = requireAndroidOwner()
        if (now.workspace !== owner.workspace || now.windowId !== owner.windowId)
          throw new AndroidToolError('E-ANDROID-TRUST','Workspace changed during profiling.')
      }
      profiling.add(request.serial)
      try {
        if (!/^emulator-\d{4,5}$/u.test(request.serial)) {
          const win = BrowserWindow.fromWebContents(event.sender)
          if (!win || win.isDestroyed()) throw new AndroidToolError('E-ANDROID-TRUST','Reopen the project to measure this device.')
          const choice = await dialog.showMessageBox(win,{
            type:'question',title:'Measure connected device?',message:'Read performance counters for '+request.packageName+'?',
            detail:'Selected device: '+request.serial+'\nRead CPU, memory, frames and battery estimates locally. No app will be installed or started.',
            buttons:['Cancel','Measure'],defaultId:0,cancelId:0
          })
          if (choice.response!==1) throw new AndroidToolError('E-ANDROID-DEVICE','Measurement canceled.')
          verify()
        }
        const data = await androidDevices().profile(request,verify)
        verify()
        return androidProfileResultSchema.parse({ok:true,data})
      } finally { profiling.delete(request.serial) }
    } catch (error) {
      return androidProfileResultSchema.parse({ok:false,error:androidError(error)})
    }
  })

  handle(IPC_CHANNELS.androidInteract, async (_event, input: unknown) => {
    try {
      const parsed = androidInteractInputSchema.parse(input)
      const owner = requireAndroidOwner()
      const verify = () => {
        const now = requireAndroidOwner()
        if (now.workspace !== owner.workspace || now.windowId !== owner.windowId) throw new AndroidToolError('E-ANDROID-TRUST','Workspace changed.')
      }
      const selected = parsed.action==='phone'||parsed.action==='touch'||parsed.action==='layout' ? emulatorOwners.get(parsed.avd) : undefined
      const check = () => {
        verify()
        if ((parsed.action==='phone'||parsed.action==='touch'||parsed.action==='layout') && (!selected || selected.cancelRequested ||
          selected.windowId!==owner.windowId || selected.workspace!==owner.workspace || emulatorOwners.get(parsed.avd)!==selected))
          throw new AndroidToolError('E-EMULATOR-OWNER','Only the project that opened this phone can control it.')
      }
      check()
      let files:string[]=[]
      if (parsed.action === 'layout') {
        const win = BrowserWindow.fromWebContents(_event.sender)
        if (!win) throw new AndroidToolError('E-ANDROID-WINDOW','The project window closed.')
        const compiled = parsed.compiled
        if (compiled) {
          const choice = await dialog.showOpenDialog(win,{
            title:'Select the project’s debug build', defaultPath:owner.workspace,
            filters:[{name:'Debug APK',extensions:['apk']}],properties:['openFile']
          })
          check()
          const selectedApk = choice.filePaths[0]
          if (choice.canceled || !selectedApk) throw new AndroidToolError('E-ANDROID-CANCEL','Preview cancelled.')
          const {realpath,lstat} = await import('node:fs/promises')
          const file = await realpath(selectedApk)
          const rel = relative(await realpath(owner.workspace),file)
          if (!rel || isAbsolute(rel) || /^\.\.(?:[\\/]|$)/u.test(rel) || !/\.apk$/iu.test(file) ||
            !(await lstat(selectedApk)).isFile() || resolve(selectedApk).toLowerCase()!==file.toLowerCase())
            throw new AndroidToolError('E-ANDROID-APK','Choose a regular debug APK inside the trusted project.')
          files=[file]
          check()
        }
        const choice = await dialog.showMessageBox(win, {
          type: 'question', title: 'Android layout', message: 'Render this layout on ' + parsed.avd + '?',
          detail: compiled
            ? 'Run custom view code from this debug APK in a temporary app on the emulator?\n\n' + files[0] +
              '\n\nLayout: ' + compiled.layout + (compiled.theme ? ' · Theme: ' + compiled.theme : '') +
              (compiled.native ? '\nRun matching native (.so) libraries and their dependencies on the emulator.' : '\nNative libraries are excluded.') +
              (compiled.useBuffer ? '\nThe editor XML replaces this layout in the temporary preview only. Rebuild when adding resources or changing code.' : '\nThe preview uses the XML and resources in the APK.') +
              '\nOnly use your own trusted build.'
            : 'SXCLAW uses local SDK tools to install and remove a temporary preview app on this emulator. Only the current XML is included. Project code and build scripts stay idle.',
          buttons: ['Cancel', compiled ? 'Run project preview' : 'Render layout'], cancelId: 0, defaultId: compiled ? 0 : 1
        })
        if (choice.response !== 1) throw new AndroidToolError('E-ANDROID-CANCEL','Preview cancelled.')
        check()
      }
      if (parsed.action==='phone' && parsed.command==='install') {
        const win=BrowserWindow.fromWebContents(_event.sender)
        if(!win) throw new AndroidToolError('E-ANDROID-WINDOW','The project window closed.')
        const choice=await dialog.showOpenDialog(win,{title:'Choose APKs or one device-specific APK archive',filters:[{name:'Android packages',extensions:['apk','apks','xapk']}],properties:['openFile','multiSelections']})
        check()
        if(choice.canceled) throw new AndroidToolError('E-ANDROID-CANCEL','Installation cancelled.')
        files=choice.filePaths
        const {lstat}=await import('node:fs/promises')
        if(!files.length || files.length>64) throw new AndroidToolError('E-ANDROID-APK','Select up to 64 files for a single app.')
        for(const file of files) {
          if(!isAbsolute(file) || !/\.(?:apk|apks|xapk)$/iu.test(file) || !(await lstat(file)).isFile())
            throw new AndroidToolError('E-ANDROID-APK','Choose regular APK, APKS or XAPK files only.')
        }
        const review=await dialog.showMessageBox(win,{type:'question',title:'Install Android application',
          message:'Install on '+parsed.avd+' ('+parsed.serial+')?',detail:files.map(path=>basename(path)).join('\n')+'\n\nAn archive installs all included APKs as one set. Only use apps from sources you trust. Android checks the package signature. Existing apps will not be replaced.',
          buttons:['Cancel','Install'],cancelId:0,defaultId:0})
        if(review.response!==1) throw new AndroidToolError('E-ANDROID-CANCEL','Installation cancelled.')
        check()
      }
      const shot = await withAndroidPackages(files,check,packages=>androidVirtual.interact(parsed,check,packages))
      verify()
      return androidScreenshotResultSchema.parse({ ok:true, data:{ mime:'image/png', ...shot } })
    } catch (error) {
      return androidScreenshotResultSchema.parse({ ok:false, error:androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidScreenshot, async (_event, input: unknown) => {
    const parsed = androidScreenshotInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidScreenshotResultSchema.parse({ ok: false, error: { code: 'E-EMULATOR-SERIAL', message: 'The device serial is invalid.' } })
    }
    try {
      requireAndroidOwner()
      const shot = await androidVirtual.screenshot(parsed.data.serial)
      return androidScreenshotResultSchema.parse({ ok: true, data: { mime: 'image/png', ...shot } })
    } catch (error) {
      return androidScreenshotResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidFlutterStatus, async () => {
    try {
      return androidFlutterStatusResultSchema.parse({ ok: true, data: await androidVirtual.flutterStatus() })
    } catch (error) {
      return androidFlutterStatusResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidFlutterState, async () => {
    try {
      return androidFlutterStateResultSchema.parse({ ok: true, data: ownsFlutter() ? androidVirtual.flutterState() : null })
    } catch (error) {
      return androidFlutterStateResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidFlutterRun, async (_event, input: unknown) => {
    const parsed = flutterRunInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidFlutterRunResultSchema.parse({ ok: false, error: { code: 'E-FLUTTER-INPUT', message: 'The Flutter run request is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    const fail = (code: string, message: string) => androidFlutterRunResultSchema.parse({ ok: false, error: { code, message } })
    if (root === null) return fail('E-ANDROID-NO-WORKSPACE', 'Open the Flutter project workspace first.')
    if (readWorkspaceTrust(database) !== 'trusted') {
      return fail('E-ANDROID-TRUST', 'Trust this workspace before running Flutter. The tool executes project code.')
    }
    // One Flutter app at a time: a debugger already owns its own `flutter run`.
    if (ide.listDapSessions().some((session) => session.adapterId === 'flutter' && ['starting', 'launching', 'running', 'stopped'].includes(session.state))) {
      return fail('E-FLUTTER-DEBUG-ACTIVE', 'A Flutter debug session is active. Disconnect it before starting a plain Flutter run.')
    }
    try {
      const projectDir = confineAndroidDirectory(root, parsed.data.project)
      const flutter = readFlutterProject(root, parsed.data.project)
      if (flutter === null || flutter.kind !== 'flutter-application') {
        return fail('E-FLUTTER-PROJECT', 'The selected project is not a bounded Flutter application with a lib entry point.')
      }
      if (!flutter.packageConfig.present || !flutter.packageConfig.parsed || flutter.packageConfig.missingPackages.length > 0 || flutter.packageConfig.unavailableRoots > 0) {
        return fail('E-FLUTTER-PACKAGES', 'Resolve package dependencies explicitly before Flutter run; SXCLAW never starts Pub resolution automatically.')
      }
      if (!flutter.entryCandidates.includes(parsed.data.target)) {
        return fail('E-FLUTTER-TARGET', 'Choose an entry point from the selected Flutter application; arbitrary targets are refused.')
      }
      const targetAbs = confineFlutterTarget(projectDir, parsed.data.target)
      const status = await androidVirtual.flutterStatus()
      if (!status.available) return fail('E-FLUTTER-MISSING', status.message ?? 'Flutter is not available.')
      const device = status.devices.find((candidate) => candidate.id === parsed.data.deviceId)
      if (device === undefined || !device.supported) {
        return fail('E-FLUTTER-DEVICE', 'That device is not in Flutter\'s live device list. Refresh the devices and choose one that is connected.')
      }
      if (device.targetPlatform?.startsWith('android') === true) {
        const adbDevices = await new AndroidDeviceService({ adbPath: androidLayout()?.adbPath ?? androidResolver('adb'), run: async (file, args, timeoutMs) => await spawnTool(file, args, timeoutMs, androidStringEnvironment()) }).listDevices()
        if (adbDevices.find((entry) => entry.serial === parsed.data.deviceId && entry.state === 'device') === undefined) {
          return fail('E-FLUTTER-DEVICE', 'The selected Android target is not online in ADB; it will not be substituted or auto-started.')
        }
      }
      const scope = currentWindowScope()
      if (scope === undefined || scope.workspace?.path !== root) return fail('E-FLUTTER-WINDOW', 'The project window changed before Flutter launch.')
      const active = androidVirtual.flutterState()
      if (active !== null && ['starting', 'started', 'stopping'].includes(active.phase)) return fail('E-FLUTTER-BUSY', 'Another Flutter run is active; only its owning project window can stop it.')
      flutterOwner = { windowId: scope.windowId, browserWindowId: managedWindows.get(scope.windowId)!.window.id, workspace: root }
      return androidFlutterRunResultSchema.parse({
        ok: true,
        data: await androidVirtual.flutterRun({
          project: projectDir,
          target: relative(projectDir, targetAbs).replaceAll('\\', '/'),
          deviceId: parsed.data.deviceId
        })
      })
    } catch (error) {
      return androidFlutterRunResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  handle(IPC_CHANNELS.androidFlutterCommand, async (_event, input: unknown) => {
    const parsed = flutterCommandInputSchema.safeParse(input)
    if (!parsed.success) {
      return androidFlutterCommandResultSchema.parse({ ok: false, error: { code: 'E-FLUTTER-INPUT', message: 'The Flutter command is invalid.' } })
    }
    try {
      if (!ownsFlutter()) throw new AndroidToolError('E-FLUTTER-OWNER', 'Only the project window that started Flutter can control it.')
      return androidFlutterCommandResultSchema.parse({ ok: true, data: await androidVirtual.flutterCommand(parsed.data.command) })
    } catch (error) {
      return androidFlutterCommandResultSchema.parse({ ok: false, error: androidError(error) })
    }
  })

  // E14.1 "Run current file": the renderer sends the active editor path; the service
  // re-validates it inside the workspace and launches through the same managed child
  // lifecycle as a detected task (trust gate, composed env, bounded output, timeout).
  // Performance & storage diagnostics. The snapshot is a fresh measurement per call;
  // cleanup deletes ONLY downloaded archives and stale installer work directories.
  handle(IPC_CHANNELS.systemDiagnostics, async () => {
    try {
      const timings = activeWorkspaceRuntime?.current()?.services?.buildTimings
      const tools = toolInventory()
      return systemDiagnosticsResultSchema.parse({ ok: true, data: {
        ...await diagnostics.snapshot(), tools, builds: timings?.summaries() ?? []
      } })
    } catch (error) {
      return systemDiagnosticsResultSchema.parse({
        ok: false,
        error: { code: 'E-SYSTEM-DIAGNOSTICS', message: error instanceof Error ? error.message : String(error) }
      })
    }
  })
  handle(IPC_CHANNELS.systemCleanup, async () => {
    try {
      return systemCleanupResultSchema.parse({ ok: true, data: await diagnostics.cleanupDisposable() })
    } catch (error) {
      return systemCleanupResultSchema.parse({
        ok: false,
        error: { code: 'E-SYSTEM-CLEANUP', message: error instanceof Error ? error.message : String(error) }
      })
    }
  })

  // Priority 1: lint the current buffer with the project's real ESLint. Findings
  // (exit 1) are a successful run; malformed/config/missing states are typed errors.
  handle(IPC_CHANNELS.codeLintFile, async (_event, input: unknown) => {
    const parsed = codeLintInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeLintResultSchema.parse({ ok: false, error: { code: 'E-LINT-INPUT', message: 'The lint request is invalid.' } })
    }
    try {
      return codeLintResultSchema.parse({ ok: true, data: await linting.lint(parsed.data) })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-LINT-FAILED'
      return codeLintResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : String(error) }
      })
    }
  })
  handle(IPC_CHANNELS.codeLintCancel, (_event, input: unknown) => {
    const parsed = codeLintCancelInputSchema.safeParse(input)
    if (parsed.success) linting.cancel(parsed.data.path)
    return { ok: true }
  })

  // Priority B: format the current buffer in memory. The formatter is resolved from
  // the project (trusted only) then PATH; missing/refusing formatters are typed errors.
  handle(IPC_CHANNELS.codeFormatDocument, async (_event, input: unknown) => {
    const parsed = codeFormatInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeFormatResultSchema.parse({ ok: false, error: { code: 'E-FORMAT-INPUT', message: 'The format request is invalid.' } })
    }
    try {
      return codeFormatResultSchema.parse({ ok: true, data: await formatting.format(parsed.data) })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-FORMAT-FAILED'
      return codeFormatResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : String(error) }
      })
    }
  })

  // AI10: one bounded completion request. Failures are typed errors; the renderer
  // maps every failure to "no suggestion" so typing is never interrupted.
  handle(IPC_CHANNELS.codeInlineComplete, async (_event, input: unknown) => {
    const parsed = codeInlineCompletionInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeInlineCompletionResultSchema.parse({
        ok: false,
        error: { code: 'E-INLINE-MODEL-REF', message: 'The completion request is invalid.' }
      })
    }
    try {
      const inline = parsed.data
      if (!codeSettings.current().ai.relatedSuggestions || readWorkspaceTrust(database) !== 'trusted') delete inline.relatedSymbols
      return codeInlineCompletionResultSchema.parse({ ok: true, data: await inlineCompletion.complete(inline) })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-INLINE-PROVIDER'
      return codeInlineCompletionResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : String(error) }
      })
    }
  })

  handle(IPC_CHANNELS.codeNotebook, async (_event, input: unknown) => {
    const request = codeNotebookInputSchema.safeParse(input)
    if (!request.success) return {ok:false,error:{code:'E-NOTEBOOK-INPUT',message:'Select a saved notebook cell.'}}
    try {
      const data = await codeTasks.notebook(request.data, path => code.readWorkspaceFile({path}))
      return codeNotebookResultSchema.parse({ok:true,data})
    } catch (error) {
      return {ok:false,error:codeTaskError(error)}
    }
  })

  handle(IPC_CHANNELS.codeRunFile, async (_event, input: unknown) => {
    const parsed = codeRunFileInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeTaskRunResultSchema.parse({
        ok: false,
        error: { code: 'E-TASK-FILE-PATH', message: 'The file path is invalid.' }
      })
    }
    try {
      return codeTaskRunResultSchema.parse({ ok: true, data: await codeTasks.runFile(parsed.data.path) })
    } catch (error) {
      return codeTaskRunResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTaskStop, (_event, input: unknown) => {
    const parsed = codeTaskRunIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-TASK-INVALID', message: 'The run id is invalid.' }
      })
    }
    try {
      codeTasks.stop(parsed.data.runId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  // ── Saved run configurations (E14.1 / E23 run_configs) ────────────────────

  handle(IPC_CHANNELS.envRunConfigsList, () => {
    try {
      return envRunConfigsResultSchema.parse({ ok: true, data: { configs: codeTasks.listRunConfigs() } })
    } catch (error) {
      return envRunConfigsResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  handle(IPC_CHANNELS.envRunConfigsSave, (_event, input: unknown) => {
    const parsed = envRunConfigDraftSchema.safeParse(input)
    if (!parsed.success) {
      return envRunConfigResultSchema.parse({
        ok: false,
        error: { code: 'E-TASK-CONFIG-INVALID', message: 'The run configuration is invalid.' }
      })
    }
    try {
      return envRunConfigResultSchema.parse({ ok: true, data: codeTasks.saveRunConfig(parsed.data) })
    } catch (error) {
      return envRunConfigResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  handle(IPC_CHANNELS.envRunConfigsDelete, (_event, input: unknown) => {
    const parsed = envRunConfigIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-TASK-CONFIG-INVALID', message: 'The configuration id is invalid.' }
      })
    }
    try {
      codeTasks.deleteRunConfig(parsed.data.id)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  handle(IPC_CHANNELS.envRunConfigRun, async (_event, input: unknown) => {
    const parsed = envRunConfigIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeTaskRunResultSchema.parse({
        ok: false,
        error: { code: 'E-TASK-CONFIG-INVALID', message: 'The configuration id is invalid.' }
      })
    }
    try {
      return codeTaskRunResultSchema.parse({ ok: true, data: await codeTasks.runRunConfig(parsed.data.id) })
    } catch (error) {
      return codeTaskRunResultSchema.parse({ ok: false, error: codeTaskError(error) })
    }
  })

  // ── Code AI chat (PRDIDE PHASE 8) ──────────────────────────────────────────

  const codeChatError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeChatError) return { code: error.code, message: error.message }
    return {
      code: 'E-CHAT-UNEXPECTED',
      message: error instanceof Error ? error.message : 'The chat operation failed.'
    }
  }

  handle(IPC_CHANNELS.codeChatListModels, async () => {
    try {
      return codeChatModelsResultSchema.parse({ ok: true, data: await codeChat.listModels() })
    } catch (error) {
      return codeChatModelsResultSchema.parse({ ok: false, error: codeChatError(error) })
    }
  })

  handle(IPC_CHANNELS.codeChatListSessionsPage, (_event, input: unknown) => codeChat.listSessionsPage(input))
  handle(IPC_CHANNELS.codeChatListMessagesPage, (_event, input: unknown) => codeChat.listMessagesPage(input))
  handle(IPC_CHANNELS.codeChatListSessions, () => {
    try {
      return codeChatSessionListResultSchema.parse({ ok: true, data: { sessions: codeChat.listSessions() } })
    } catch (error) {
      return codeChatSessionListResultSchema.parse({ ok: false, error: codeChatError(error) })
    }
  })

  handle(IPC_CHANNELS.codeChatCreateSession, (_event, input: unknown) => {
    const raw = typeof input === 'object' && input !== null ? input as Record<string, unknown> : {}
    const title = typeof raw.title === 'string' && raw.title.trim().length > 0 ? raw.title.trim().slice(0, 200) : 'New session'
    const modelRef = typeof raw.modelRef === 'string' && raw.modelRef.length > 0 ? raw.modelRef.slice(0, 600) : null
    try {
      return codeChatSessionResultSchema.parse({ ok: true, data: codeChat.createSession(title, modelRef) })
    } catch (error) {
      return codeChatSessionResultSchema.parse({ ok: false, error: codeChatError(error) })
    }
  })

  handle(IPC_CHANNELS.codeChatLoadSession, (_event, input: unknown) => {
    const parsed = codeChatSessionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeChatMessageListResultSchema.parse({
        ok: false,
        error: { code: 'E-CHAT-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      const { messages } = codeChat.loadSession(parsed.data.sessionId)
      return codeChatMessageListResultSchema.parse({ ok: true, data: { messages } })
    } catch (error) {
      return codeChatMessageListResultSchema.parse({ ok: false, error: codeChatError(error) })
    }
  })

  handle(IPC_CHANNELS.codeChatDeleteSession, (_event, input: unknown) => {
    const parsed = codeChatSessionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-CHAT-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      codeChat.deleteSession(parsed.data.sessionId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeChatError(error) })
    }
  })

  handle(IPC_CHANNELS.codeChatSend, async (_event, input: unknown) => {
    const parsed = codeChatSendInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeChatSendResultSchema.parse({
        ok: false,
        error: { code: 'E-CHAT-INVALID', message: 'The message request is invalid.' }
      })
    }
    try {
      return codeChatSendResultSchema.parse({ ok: true, data: await codeChat.send(parsed.data) })
    } catch (error) {
      return codeChatSendResultSchema.parse({ ok: false, error: codeChatError(error) })
    }
  })

  handle(IPC_CHANNELS.codeChatStop, (_event, input: unknown) => {
    const turnId = typeof input === 'object' && input !== null && typeof (input as { turnId?: unknown }).turnId === 'string'
      ? (input as { turnId: string }).turnId
      : null
    if (turnId === null || turnId.length === 0) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-CHAT-INVALID', message: 'The turn id is invalid.' }
      })
    }
    codeChat.stop(turnId)
    return emptyOkResultSchema.parse({ ok: true, data: {} })
  })

  const codeContextError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeContextError) return { code: error.code, message: error.message }
    return { code: 'E-CTX-UNKNOWN', message: 'The context engine hit an unexpected error.' }
  }

  handle(IPC_CHANNELS.codeContextGetMap, async () => {
    try {
      const cached = codeContext.getCachedMap()
      // A cached map returns instantly; a first request builds it once and caches.
      const map = cached ?? await codeContext.getMap(false)
      return codeRepoMapResultOkSchema.parse({ ok: true, data: { map, summary: codeContext.summarize(map) } })
    } catch (error) {
      return codeRepoMapResultOkSchema.parse({ ok: false, error: codeContextError(error) })
    }
  })

  handle(IPC_CHANNELS.codeContextRefreshMap, async (_event, input: unknown) => {
    const parsed = codeRepoMapRefreshInputSchema.safeParse(input)
    const force = parsed.success ? parsed.data.force : true
    try {
      const map = await codeContext.getMap(force)
      return codeRepoMapResultOkSchema.parse({ ok: true, data: { map, summary: codeContext.summarize(map) } })
    } catch (error) {
      return codeRepoMapResultOkSchema.parse({ ok: false, error: codeContextError(error) })
    }
  })

  handle(IPC_CHANNELS.codeContextBuild, (_event, input: unknown) => {
    const parsed = codeBuildContextInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeBuildContextResultOkSchema.parse({
        ok: false,
        error: { code: 'E-CTX-INVALID', message: 'The context build request is invalid.' }
      })
    }
    try {
      return codeBuildContextResultOkSchema.parse({ ok: true, data: codeContext.buildContext(parsed.data) })
    } catch (error) {
      return codeBuildContextResultOkSchema.parse({ ok: false, error: codeContextError(error) })
    }
  })

  const codePatchError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodePatchError) return { code: error.code, message: error.message }
    return { code: 'E-PATCH-UNKNOWN', message: 'The patch engine hit an unexpected error.' }
  }

  const designerError = (error: unknown): { code: string; message: string } => ({
    code: typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-DESIGNER',
    message: error instanceof Error ? error.message : 'The designer request failed.'
  })
  handle(IPC_CHANNELS.designerDetect, async () => {
    try {
      return designerCapabilitiesResultSchema.parse({ ok: true, data: await webDesigner.detect() })
    } catch (error) {
      return designerCapabilitiesResultSchema.parse({ ok: false, error: designerError(error) })
    }
  })
  handle(IPC_CHANNELS.designerOpen, async (_event, input: unknown) => {
    const parsed = designerOpenInputSchema.safeParse(input)
    if (!parsed.success) return designerDocumentResultSchema.parse({ ok: false, error: { code: 'E-DESIGNER-INPUT', message: 'The document path is invalid.' } })
    try {
      return designerDocumentResultSchema.parse({ ok: true, data: await webDesigner.open(parsed.data.path) })
    } catch (error) {
      return designerDocumentResultSchema.parse({ ok: false, error: designerError(error) })
    }
  })
  handle(IPC_CHANNELS.designerEdit, (_event, input: unknown) => {
    const parsed = designerEditInputSchema.safeParse(input)
    if (!parsed.success) return designerDocumentResultSchema.parse({ ok: false, error: { code: 'E-DESIGNER-INPUT', message: 'The designer edit is invalid.' } })
    try {
      return designerDocumentResultSchema.parse({ ok: true, data: webDesigner.edit(parsed.data.documentId, parsed.data.baseRevision, parsed.data.operation) })
    } catch (error) {
      return designerDocumentResultSchema.parse({ ok: false, error: designerError(error) })
    }
  })
  handle(IPC_CHANNELS.designerUndo, (_event, input: unknown) => {
    const parsed = designerDocumentIdInputSchema.safeParse(input)
    if (!parsed.success) return designerDocumentResultSchema.parse({ ok: false, error: { code: 'E-DESIGNER-INPUT', message: 'The document revision is invalid.' } })
    try {
      return designerDocumentResultSchema.parse({ ok: true, data: webDesigner.undo(parsed.data.documentId, parsed.data.baseRevision) })
    } catch (error) {
      return designerDocumentResultSchema.parse({ ok: false, error: designerError(error) })
    }
  })
  handle(IPC_CHANNELS.designerRedo, (_event, input: unknown) => {
    const parsed = designerDocumentIdInputSchema.safeParse(input)
    if (!parsed.success) return designerDocumentResultSchema.parse({ ok: false, error: { code: 'E-DESIGNER-INPUT', message: 'The document revision is invalid.' } })
    try {
      return designerDocumentResultSchema.parse({ ok: true, data: webDesigner.redo(parsed.data.documentId, parsed.data.baseRevision) })
    } catch (error) {
      return designerDocumentResultSchema.parse({ ok: false, error: designerError(error) })
    }
  })
  handle(IPC_CHANNELS.designerSave, async (_event, input: unknown) => {
    const parsed = designerSaveInputSchema.safeParse(input)
    if (!parsed.success) return designerSaveResultSchema.parse({ ok: false, error: { code: 'E-DESIGNER-INPUT', message: 'The save request is invalid.' } })
    try {
      return designerSaveResultSchema.parse({ ok: true, data: await webDesigner.save(parsed.data.documentId, parsed.data.expectedRevision, parsed.data.dirtyPaths) })
    } catch (error) {
      return designerSaveResultSchema.parse({ ok: false, error: designerError(error) })
    }
  })
  handle(IPC_CHANNELS.designerClose, (_event, input: unknown) => {
    const parsed = designerCloseInputSchema.safeParse(input)
    if (!parsed.success) return designerCloseResultSchema.parse({ ok: false, error: { code: 'E-DESIGNER-INPUT', message: 'The document id is invalid.' } })
    return designerCloseResultSchema.parse({ ok: true, data: { closed: webDesigner.close(parsed.data.documentId) } })
  })

  handle(IPC_CHANNELS.codePatchPreview, async (_event, input: unknown) => {
    const parsed = codePatchInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchPreviewResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The patch is invalid.' } })
    }
    try {
      return codePatchPreviewResultSchema.parse({ ok: true, data: await codePatch.preview(parsed.data) })
    } catch (error) {
      return codePatchPreviewResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchReview, async (_event, input: unknown) => {
    const parsed = codePatchReviewInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchPreviewResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The patch id is invalid.' } })
    }
    try {
      const data = parsed.data.checkTypes
        ? await codeAgent.reviewTypes(parsed.data.patchId)
        : await codePatch.reviewExisting(parsed.data.patchId)
      return codePatchPreviewResultSchema.parse({ ok: true, data })
    } catch (error) {
      return codePatchPreviewResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchApply, async (_event, input: unknown) => {
    const parsed = codePatchApplyInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchApplyResultOkSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The apply request is invalid.' } })
    }
    try {
      return codePatchApplyResultOkSchema.parse({ ok: true, data: await codePatch.apply(parsed.data) })
    } catch (error) {
      return codePatchApplyResultOkSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchReviewHunks, async (_event, input: unknown) => {
    const parsed = codePatchHunkReviewInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchHunkReviewResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The hunk review request is invalid.' } })
    }
    try {
      return codePatchHunkReviewResultSchema.parse({ ok: true, data: await codePatch.reviewHunks(parsed.data) })
    } catch (error) {
      return codePatchHunkReviewResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })
  handle(IPC_CHANNELS.codePatchSetHunk, async (_event, input: unknown) => {
    const parsed = codePatchHunkDecisionInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchHunkReviewResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The hunk decision is invalid.' } })
    }
    try {
      return codePatchHunkReviewResultSchema.parse({ ok: true, data: await codePatch.setHunkDecision(parsed.data) })
    } catch (error) {
      return codePatchHunkReviewResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })
  handle(IPC_CHANNELS.codePatchApplyHunks, async (_event, input: unknown) => {
    const parsed = codePatchHunkApplyInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchApplyResultOkSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The hunk apply request is invalid.' } })
    }
    try {
      return codePatchApplyResultOkSchema.parse({ ok: true, data: await codePatch.applyHunkDecisions(parsed.data) })
    } catch (error) {
      return codePatchApplyResultOkSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchReject, (_event, input: unknown) => {
    const parsed = codePatchIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchGetResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The reject request is invalid.' } })
    }
    try {
      return codePatchGetResultSchema.parse({ ok: true, data: codePatch.reject(parsed.data.patchId) })
    } catch (error) {
      return codePatchGetResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchList, (_event, input: unknown) => {
    const parsed = codePatchListInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchListResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The list request is invalid.' } })
    }
    try {
      return codePatchListResultSchema.parse({ ok: true, data: codePatch.list(parsed.data) })
    } catch (error) {
      return codePatchListResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchGet, (_event, input: unknown) => {
    const parsed = codePatchIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchGetResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The get request is invalid.' } })
    }
    try {
      return codePatchGetResultSchema.parse({ ok: true, data: codePatch.get(parsed.data.patchId) })
    } catch (error) {
      return codePatchGetResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchRejectFile, (_event, input: unknown) => {
    const parsed = codePatchFileInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchGetResultSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The file reject request is invalid.' } })
    }
    try {
      return codePatchGetResultSchema.parse({ ok: true, data: codePatch.rejectFile(parsed.data) })
    } catch (error) {
      return codePatchGetResultSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  handle(IPC_CHANNELS.codePatchUndo, async (_event, input: unknown) => {
    const parsed = codePatchUndoInputSchema.safeParse(input)
    if (!parsed.success) {
      return codePatchUndoResultEnvelopeSchema.parse({ ok: false, error: { code: 'E-PATCH-INVALID', message: 'The undo request is invalid.' } })
    }
    try {
      return codePatchUndoResultEnvelopeSchema.parse({ ok: true, data: await codePatch.undo(parsed.data) })
    } catch (error) {
      return codePatchUndoResultEnvelopeSchema.parse({ ok: false, error: codePatchError(error) })
    }
  })

  const codeAIError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeAIError) return { code: error.code, message: error.message }
    if (error instanceof Error) return { code: 'E-AI-FAILED', message: error.message.slice(0, 1_000) }
    return { code: 'E-AI-FAILED', message: 'The AI action failed.' }
  }

  handle(IPC_CHANNELS.codeAIContext, async (_event, input: unknown) => {
    const parsed = codeAIContextRequestSchema.safeParse(input)
    if (!parsed.success) {
      return codeAIContextResultSchema.parse({ ok: false, error: { code: 'E-AI-INPUT', message: 'The context request is invalid.' } })
    }
    try {
      return codeAIContextResultSchema.parse({ ok: true, data: await codeAI.buildContext(parsed.data, parsed.data.modelRef ?? null) })
    } catch (error) {
      return codeAIContextResultSchema.parse({ ok: false, error: codeAIError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAIAction, async (_event, input: unknown) => {
    const parsed = codeAIActionInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeAIActionResultEnvelopeSchema.parse({ ok: false, error: { code: 'E-AI-INPUT', message: 'The AI action request is invalid.' } })
    }
    try {
      return codeAIActionResultEnvelopeSchema.parse({ ok: true, data: await codeAI.runAction(parsed.data) })
    } catch (error) {
      return codeAIActionResultEnvelopeSchema.parse({ ok: false, error: codeAIError(error) })
    }
  })

  // ── Coding agent (PRDIDE PHASE 11, §7) ─────────────────────────────────────
  const codeAgentError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeAgentError) return { code: error.code, message: error.message }
    return { code: 'E-AGENT-UNKNOWN', message: 'The coding agent hit an unexpected error.' }
  }

  handle(IPC_CHANNELS.codeAgentStart, (_event, input: unknown) => {
    const parsed = codeAgentStartInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeAgentStartResultOkSchema.parse({ ok: false, error: { code: 'E-AGENT-INVALID', message: 'The start request is invalid.' } })
    }
    try {
      return codeAgentStartResultOkSchema.parse({ ok: true, data: codeAgent.start(parsed.data, {
        ...(parsed.data.profile === undefined ? {} : { profile: parsed.data.profile }),
        ...(parsed.data.reasoning === undefined ? {} : { reasoning: parsed.data.reasoning })
      }) })
    } catch (error) {
      return codeAgentStartResultOkSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAgentStop, (_event, input: unknown) => {
    const parsed = codeAgentTurnIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-AGENT-INVALID', message: 'The stop request is invalid.' } })
    }
    try {
      codeAgent.stop(parsed.data.turnId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAgentPause, (_event, input: unknown) => {
    const parsed = codeAgentTurnIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-AGENT-INVALID', message: 'The pause request is invalid.' } })
    }
    try {
      codeAgent.pause(parsed.data.turnId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAgentResume, (_event, input: unknown) => {
    const parsed = codeAgentTurnIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-AGENT-INVALID', message: 'The resume request is invalid.' } })
    }
    try {
      codeAgent.resume(parsed.data.turnId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAgentReconnect, () => {
    try { return codeAgentPermissionResultSchema.parse({ ok: true, data: codeAgent.reconnect() }) }
    catch (error) { return codeAgentPermissionResultSchema.parse({ ok: false, error: codeAgentError(error) }) }
  })
  handle(IPC_CHANNELS.codeAgentGetPermission, () => {
    try {
      return codeAgentPermissionResultSchema.parse({ ok: true, data: codeAgent.getPermission() })
    } catch (error) {
      return codeAgentPermissionResultSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAgentSetPermission, (_event, input: unknown) => {
    const parsed = codeAgentSetPermissionInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeAgentPermissionResultSchema.parse({ ok: false, error: { code: 'E-AGENT-INVALID', message: 'The permission request is invalid.' } })
    }
    try {
      return codeAgentPermissionResultSchema.parse({ ok: true, data: codeAgent.setPermission(parsed.data.level) })
    } catch (error) {
      return codeAgentPermissionResultSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeAgentListAudit, (_event, input: unknown) => {
    const parsed = codeAgentAuditListInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeAgentAuditResultOkSchema.parse({ ok: false, error: { code: 'E-AGENT-INVALID', message: 'The audit request is invalid.' } })
    }
    try {
      return codeAgentAuditResultOkSchema.parse({ ok: true, data: codeAgent.listAudit(parsed.data.sessionId) })
    } catch (error) {
      return codeAgentAuditResultOkSchema.parse({ ok: false, error: codeAgentError(error) })
    }
  })

  handle(IPC_CHANNELS.codeSettingsGet, () => {
    return codeSettings.get()
  })

  handle(IPC_CHANNELS.codeSettingsUpdate, (_event, input: unknown) => {
    return codeSettings.update(input)
  })

  handle(IPC_CHANNELS.toolsList, (): ToolsResult => {
    try {
      return toolsResultSchema.parse({ ok: true, data: tools.descriptors() })
    } catch {
      return {
        ok: false,
        error: { code: 'E-TOOLS-LIST', message: 'The tool list could not be loaded.' }
      }
    }
  })

  // ── Code terminal (PRDIDE PHASE 5) ─────────────────────────────────────────
  // Same error discipline as the workspace surface: CodeTerminalError codes
  // are part of the contract; anything else is reported generically.

  const codeTermError = (error: unknown): { code: string; message: string } => {
    if (error instanceof CodeTerminalError) return { code: error.code, message: error.message }
    return {
      code: 'E-TERM-UNEXPECTED',
      message: error instanceof Error ? error.message : 'The terminal operation failed.'
    }
  }

  handle(IPC_CHANNELS.codeTermListState, () =>
    codeTermStateResultSchema.parse({ ok: true, data: codeTerm.getState() })
  )

  const sshLanguages = new SshLanguages()
  handle(IPC_CHANNELS.remoteLanguage, async (_event, raw:unknown) => {
    const input = remoteLanguageInputSchema.parse(raw)
    const root = readWorkspace(database)?.path ?? null
    const current = () => root && readWorkspace(database)?.path === root && readWorkspaceTrustForPath(database,root) === 'trusted'
      ? codeTerm.getState().sessions.find(item => item.id === input.sessionId && item.createdBy === 'user' && item.state === 'running')?.remote
      : undefined
    const remote = current()
    if (!remote || remote.kind === 'sftp') return {kind:'error', message:'Open a trusted workspace and connect an SSH, WSL or container terminal first.'}
    const result = await sshLanguages.request(remote,input,join(app.getPath('userData'),'ssh_known_hosts'),()=>current()===remote)
    if (current() !== remote) return {kind:'error',message:'Remote session changed.'}
    return remoteLanguageResultSchema.parse(result)
  })

  handle(IPC_CHANNELS.remoteFiles, async (_event, raw:unknown) => {
    const input = remoteFilesInputSchema.parse(raw)
    const root = readWorkspace(database)?.path ?? null
    const current = () => root && readWorkspace(database)?.path === root && readWorkspaceTrustForPath(database,root) === 'trusted'
      ? codeTerm.getState().sessions.find(item => item.id === input.sessionId && item.createdBy === 'user' && item.state === 'running')?.remote
      : undefined
    const remote = current()
    if (!remote || remote.kind === 'sftp') return {kind:'error', message:'Open a trusted workspace and connect an SSH, WSL or container terminal first.'}
    const result = await sshFiles(remote, input, join(app.getPath('userData'),'ssh_known_hosts'), () => current() === remote)
    return remoteFilesResultSchema.parse(result)
  })

  handle(IPC_CHANNELS.codeTermCreate, async (event, input: unknown) => {
    const parsed = codeTermCreateInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeTermSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-TERM-INVALID', message: 'The terminal request is invalid.' }
      })
    }
    try {
      if (parsed.data.devContainer) {
        const owner=BrowserWindow.fromWebContents(event.sender)
        const scope=activeWorkspaceRuntime?.fromSender(event.sender)?.scope
        const root=scope?.workspace?.path
        if(!owner||!root||parsed.data.remote)throw Error('Open a single trusted project first.')
        const current=()=>!event.sender.isDestroyed() && scope?.workspace?.path===root &&
          readWorkspaceTrustForPath(database,root)==='trusted'
        if(!current())throw Error('Trust the workspace before starting a dev container.')
        const config=devContainerConfig(root)
        if(!config)throw Error('Add .devcontainer/devcontainer.json or .devcontainer.json to this project first.')
        const distribution=parsed.data.devContainer===true?undefined:parsed.data.devContainer.distribution
        const choice=await dialog.showMessageBox(owner,{
          type:'warning',title:'Dev Container',message:'Build and start this project in Docker'+(distribution?' inside '+distribution:'')+'?',
          detail:join(root,config)+'\n\nThe Dev Container CLI can run project commands on this PC, download images, mount files and start services. Only continue if you trust this configuration. Closing the terminal leaves the container running.',
          buttons:['Cancel','Build and connect'],defaultId:0,cancelId:0
        })
        if(choice.response!==1 || !current())throw Error('Dev container startup cancelled.')
        const details=await upDevContainer(root,config,current,distribution)
        if(!current())throw Error('Workspace changed. Reconnect to the running container.')
        parsed.data.remote={kind:'docker',target:details.target,...(distribution?{distribution}:{})}
        bindContainerContext(parsed.data.remote,details)
      }
      const remote = parsed.data.remote
      if (remote && 'chooseKey' in remote && remote.chooseKey) {
        const owner = BrowserWindow.fromWebContents(event.sender)
        const scope = activeWorkspaceRuntime?.fromSender(event.sender)?.scope
        const root = scope?.workspace?.path
        const trusted = () => root && scope?.workspace?.path === root &&
          readWorkspaceTrustForPath(database, root) === 'trusted' && !event.sender.isDestroyed()
        if (!owner || !trusted()) throw Error('Trust this workspace before selecting an SSH key.')
        const pick = await dialog.showOpenDialog(owner, {
          title: 'Choose SSH identity for ' + remote.target,
          properties: ['openFile'],
          buttonLabel: 'Use for this session'
        })
        if (pick.canceled || !pick.filePaths[0]) throw Error('SSH connection cancelled.')
        if (!trusted()) throw Error('Workspace changed. Reconnect to choose a key.')
        bindSshIdentity(remote, pick.filePaths[0])
      }
      return codeTermSessionResultSchema.parse({ ok: true, data: codeTerm.create(parsed.data) })
    } catch (error) {
      return codeTermSessionResultSchema.parse({ ok: false, error: codeTermError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTermWrite, (_event, input: unknown) => {
    const parsed = codeTermWriteInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-TERM-INVALID', message: 'The write request is invalid.' }
      })
    }
    try {
      codeTerm.write(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeTermError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTermResize, (_event, input: unknown) => {
    const parsed = codeTermResizeInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-TERM-INVALID', message: 'The resize request is invalid.' }
      })
    }
    try {
      codeTerm.resize(parsed.data)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeTermError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTermKill, (_event, input: unknown) => {
    const parsed = codeTermSessionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-TERM-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      codeTerm.kill(parsed.data.sessionId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: codeTermError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTermRestart, (_event, input: unknown) => {
    const parsed = codeTermSessionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return codeTermSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-TERM-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      return codeTermSessionResultSchema.parse({ ok: true, data: codeTerm.restart(parsed.data.sessionId) })
    } catch (error) {
      return codeTermSessionResultSchema.parse({ ok: false, error: codeTermError(error) })
    }
  })

  handle(IPC_CHANNELS.codeTermExec, async (_event, input: unknown) => {
    const parsed = codeTermExecInputSchema
      .extend({ confirmRisk: z.boolean().optional() })
      .safeParse(input)
    if (!parsed.success) {
      return codeTermExecOutcomeResultSchema.parse({
        ok: false,
        error: { code: 'E-TERM-INVALID', message: 'The execution request is invalid.' }
      })
    }
    try {
      return codeTermExecOutcomeResultSchema.parse({ ok: true, data: await codeTerm.exec(parsed.data) })
    } catch (error) {
      return codeTermExecOutcomeResultSchema.parse({ ok: false, error: codeTermError(error) })
    }
  })

  handle(
    IPC_CHANNELS.approvalRespond,
    (event, input: unknown): ApprovalResponseResult =>
      approvalResponseResultSchema.parse(approvals.respond(input, activeWorkspaceRuntime?.fromSender(event.sender)?.id))
  )
  handle(
    IPC_CHANNELS.approvalBatchRespond,
    (event, input: unknown): ApprovalResponseResult =>
      approvalResponseResultSchema.parse(approvals.respondBatch(input, activeWorkspaceRuntime?.fromSender(event.sender)?.id))
  )

  const permissionsInvalid = (): { ok: false; error: { code: string; message: string } } => ({
    ok: false,
    error: { code: 'E-PERMISSIONS-INVALID', message: 'The permission request is invalid.' }
  })
  handle(
    IPC_CHANNELS.permissionsListGrants,
    (_event, input: unknown): PermissionGrantsResult => {
      const parsed = permissionGrantsListInputSchema.safeParse(input ?? {})
      if (!parsed.success) return permissionGrantsResultSchema.parse(permissionsInvalid())
      return permissionGrantsResultSchema.parse({
        ok: true,
        data: { grants: permissions.listGrants(parsed.data) }
      })
    }
  )
  handle(
    IPC_CHANNELS.permissionsRevokeGrant,
    (_event, input: unknown): PermissionGrantsResult => {
      const parsed = permissionGrantRevokeInputSchema.safeParse(input)
      if (!parsed.success) return permissionGrantsResultSchema.parse(permissionsInvalid())
      return permissionGrantsResultSchema.parse({
        ok: true,
        data: { grants: permissions.revokeGrant(parsed.data).grants }
      })
    }
  )
  handle(
    IPC_CHANNELS.permissionsListDecisions,
    (_event, input: unknown): PermissionDecisionsResult => {
      const parsed = permissionDecisionsListInputSchema.safeParse(input)
      if (!parsed.success) return permissionDecisionsResultSchema.parse(permissionsInvalid())
      return permissionDecisionsResultSchema.parse({
        ok: true,
        data: { decisions: permissions.listDecisions(parsed.data) }
      })
    }
  )
  handle(IPC_CHANNELS.chatListSessions, (): SessionsResult => chat.listSessions())
  handle(IPC_CHANNELS.chatListSessionsPage, (_event, input: unknown) => chat.listSessionsPage(input))
  handle(IPC_CHANNELS.chatListMessagesPage, (_event, input: unknown) => chat.listMessagesPage(input))

  handle(
    IPC_CHANNELS.chatListArchivedSessions,
    (): SessionsResult => chat.listArchivedSessions()
  )

  handle(
    IPC_CHANNELS.chatListMessages,
    (_event, input: unknown): MessagesResult => chat.listMessages(input)
  )

  handle(
    IPC_CHANNELS.chatSend,
    async (event, input: unknown): Promise<ChatStartResult> =>
      chat.send(input, createChatEventSink(event.sender))
  )

  handle(
    IPC_CHANNELS.chatAbort,
    (_event, input: unknown): ChatAbortResult => chat.abort(input)
  )

  handle(
    IPC_CHANNELS.chatRenameSession,
    (_event, input: unknown): SessionResult => chat.renameSession(input)
  )
  handle(
    IPC_CHANNELS.chatDeleteSession,
    (_event, input: unknown): SessionMutationResult => chat.deleteSession(input)
  )
  handle(
    IPC_CHANNELS.chatArchiveSession,
    (_event, input: unknown): SessionResult => chat.archiveSession(input)
  )
  handle(
    IPC_CHANNELS.chatSearch,
    (_event, input: unknown): ChatSearchResult => chat.search(input)
  )
  handle(
    IPC_CHANNELS.chatExport,
    async (event, input: unknown): Promise<ChatExportApiResult> =>
      chat.exportSession(input, (suggestedName, contents) => saveTextFile(event, suggestedName, contents))
  )
  handle(
    IPC_CHANNELS.chatRegenerate,
    async (event, input: unknown): Promise<ChatStartResult> =>
      chat.regenerate(input, createChatEventSink(event.sender))
  )
  handle(
    IPC_CHANNELS.chatEdit,
    async (event, input: unknown): Promise<ChatStartResult> =>
      chat.editMessage(input, createChatEventSink(event.sender))
  )
  handle(
    IPC_CHANNELS.chatSelectBranch,
    (_event, input: unknown): MessagesResult => chat.selectBranch(input)
  )
  handle(
    IPC_CHANNELS.chatAppendNotice,
    (_event, input: unknown): MessagesResult => chat.appendNotice(input)
  )

  handle(IPC_CHANNELS.appSettingsGet, (): AppSettingsResult => appSettings.get())
  handle(
    IPC_CHANNELS.appSettingsUpdate,
    (_event, input: unknown): AppSettingsResult => appSettings.update(input)
  )
  handle(IPC_CHANNELS.appCheckUpdates, (_event, action: unknown): Promise<UpdateCheckResult> => releaseUpdates.run(action))
  handle(IPC_CHANNELS.appOpenLogs, (): EmptyOkResult => appSettings.openLogs())
  handle(
    IPC_CHANNELS.appExportLogs,
    async (event): Promise<LogsExportApiResult> => {
      const window = BrowserWindow.fromWebContents(event.sender)
      const selection = window === null
        ? await dialog.showSaveDialog({ defaultPath: 'SXCLAW-startup-' + Date.now() + '.jsonl' })
        : await dialog.showSaveDialog(window, { defaultPath: 'SXCLAW-startup-' + Date.now() + '.jsonl' })
      return appSettings.exportLogs(selection.canceled ? undefined : selection.filePath)
    }
  )
  handle(
    IPC_CHANNELS.appReset,
    (_event, input: unknown): Promise<EmptyOkResult> => appSettings.reset(input, () => auth.signOut(true), async id => {
      providerAccess.revoke(id)
      await providerRegistry.delete(id, true)
    })
  )
  // §17.4: a dry-run preview ("what WOULD be removed") + an explicit user-triggered cleanup.
  const retentionPolicy = (): { maxAgeMs: number; maxBytes: number } => {
    const settings = appSettings.get()
    const days = settings.ok ? settings.data.checkpointRetentionDays : 14
    const mb = settings.ok ? settings.data.checkpointRetentionMb : 2_048
    return { maxAgeMs: days * 86_400_000, maxBytes: mb * 1_048_576 }
  }
  handle(IPC_CHANNELS.appCheckpointCleanupPreview, async (): Promise<CheckpointCleanupPreviewResult> => {
    try {
      const plan = await checkpointStore.collectGarbage({ ...retentionPolicy(), dryRun: true })
      return { ok: true, data: { candidates: plan.remove.length, freeableBytes: plan.freedBytes } }
    } catch {
      return { ok: false, error: { code: 'E-BLOBS-PREVIEW', message: 'The cleanup preview could not be computed.' } }
    }
  })
  handle(IPC_CHANNELS.appCheckpointCleanup, async (): Promise<EmptyOkResult> => {
    try {
      await checkpointStore.collectGarbage(retentionPolicy())
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch {
      return { ok: false, error: { code: 'E-BLOBS-CLEANUP', message: 'The cleanup could not be run.' } }
    }
  })
  handle(
    IPC_CHANNELS.appOpenExternal,
    async (_event, input: unknown): Promise<EmptyOkResult> => {
      const parsed = z.string().url().safeParse(input)
      if (!parsed.success) {
        return { ok: false, error: { code: 'E-LINK-INVALID', message: 'That link is invalid.' } }
      }
      try {
        const url = await assertSafeUrl(parsed.data)
        await shell.openExternal(url.toString())
        return { ok: true, data: {} }
      } catch {
        return { ok: false, error: { code: 'E-LINK-BLOCKED', message: 'That link cannot be opened.' } }
      }
    }
  )


  handle(IPC_CHANNELS.telegramGetStatus, (): TelegramStatusResult => telegram.status())
  handle(
    IPC_CHANNELS.telegramConfigure,
    (_event, input: unknown): Promise<TelegramStatusResult> => telegram.configure(input)
  )
  handle(IPC_CHANNELS.telegramStartPairing, (): TelegramStatusResult => telegram.startPairing())
  handle(IPC_CHANNELS.telegramDisconnect, (): Promise<TelegramStatusResult> => telegram.disconnect())
  handle(
    IPC_CHANNELS.telegramAddAllowlist,
    (_event, input: unknown): TelegramStatusResult => telegram.addAllowlist(input)
  )
  handle(
    IPC_CHANNELS.telegramRemoveAllowlist,
    (_event, input: unknown): TelegramStatusResult => telegram.removeAllowlist(input)
  )

  const operatorSpeech = new LocalOperatorSpeech()
  handle(IPC_CHANNELS.operatorMicLanguages, () => operatorSpeech.languages())
  handle(IPC_CHANNELS.operatorMicTranscribe, (event, input: unknown) => {
    if (!event.sender.isFocused()) return {ok:false, code:'unavailable'}
    return operatorSpeech.transcribe(input)
  })
  // Bind a live session to its native origin. A renderer cannot supply a
  // window id or read, guide or dequeue work from another workspace.
  const operatorWindow = (event: Electron.IpcMainInvokeEvent) =>
    managedByWebContents.get(event.sender.id)?.id
  const foreignOperator = {
    ok: false,
    error: { code: 'E-CU-BUSY', message: 'Computer Use is active in another SXCLAW window.' }
  } as const
  handle(IPC_CHANNELS.computerUseGetStatus, (event): ComputerUseSnapshotResult =>
    !computerUse.canUseWindow(operatorWindow(event)) ? foreignOperator :
    computerUseSnapshotResultSchema.parse(computerUse.status(operatorWindow(event)))
  )
  handle(
    IPC_CHANNELS.computerUseUpdateSettings,
    (event, input: unknown): ComputerUseSnapshotResult => {
      if (!computerUse.canUseWindow(operatorWindow(event))) return foreignOperator
      const parsed = computerUseSettingsPatchSchema.safeParse(input)
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'E-CU-INVALID', message: 'The Computer Use settings update is invalid.' }
        }
      }
      return computerUseSnapshotResultSchema.parse(computerUse.updateSettings(parsed.data, operatorWindow(event)))
    }
  )
  handle(
    IPC_CHANNELS.computerUseStart,
    (event, input: unknown): Promise<ComputerUseSnapshotResult> => {
      const windowId = operatorWindow(event)
      if (!windowId || !computerUse.canUseWindow(windowId)) return Promise.resolve(foreignOperator)
      const parsed = computerUseTaskSchema.safeParse(input)
      if (!parsed.success) {
        return Promise.resolve({
          ok: false,
          error: { code: 'E-CU-INVALID', message: 'The Computer Use task is invalid.' }
        })
      }
      return computerUse.start(parsed.data, {
        windowId,
        ...(parsed.data.maxDurationMs === undefined ? {} : { maxDurationMs: parsed.data.maxDurationMs }),
        ...(parsed.data.maxSteps === undefined ? {} : { maxSteps: parsed.data.maxSteps })
      }).then((result) => computerUseSnapshotResultSchema.parse(result))
    }
  )
  handle(
    IPC_CHANNELS.computerUseControl,
    (event, input: unknown): ComputerUseSnapshotResult => {
      const windowId = operatorWindow(event)
      if (!windowId || !computerUse.canUseWindow(windowId)) return foreignOperator
      const parsed = computerUseControlSchema.safeParse(input)
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'E-CU-INVALID', message: 'The Computer Use control request is invalid.' }
        }
      }
      return computerUseSnapshotResultSchema.parse(computerUse.control(parsed.data, windowId))
    }
  )
  handle(IPC_CHANNELS.computerUseGetView, (event) => {
    const id = operatorWindow(event)
    return id && computerUse.canUseWindow(id) ? computerUseViewResultSchema.parse(computerUse.view(id)) : foreignOperator
  })
  handle(IPC_CHANNELS.computerUsePreview, async (event) => {
    const id = operatorWindow(event)
    return id && computerUse.canUseWindow(id) ? computerUseViewResultSchema.parse(await computerUse.previewScreen(id)) : foreignOperator
  })
  handle(IPC_CHANNELS.computerUseGuide, (event, input: unknown) => computerUse.canUseWindow(operatorWindow(event))
    ? computerUseGuideResultSchema.parse(computerUse.guide(input)) : foreignOperator)

  /**
   * What the engine can reach, what is locked, and what it has learned.
   *
   * A capability probe shells out to the machine (Adobe installs, ffmpeg), so a
   * failure here is reported as a structured error rather than a rejected
   * promise — the Settings panel must be able to say "could not determine"
   * instead of rendering nothing.
   */
  handle(IPC_CHANNELS.computerUseGetEngineReport, async () => {
    try {
      return computerUseEngineReportResultSchema.parse({ ok: true, data: await computerUse.engineReport() })
    } catch (error) {
      return computerUseEngineReportResultSchema.parse({
        ok: false,
        error: {
          code: 'E-CU-REPORT',
          message: error instanceof Error ? error.message : 'The engine report could not be produced.'
        }
      })
    }
  })
  handle(IPC_CHANNELS.computerUseForgetSkill, async (_event, input: unknown) => {
    const parsed = computerUseForgetSkillSchema.safeParse(input)
    if (!parsed.success) {
      return computerUseEngineReportResultSchema.parse({
        ok: false,
        error: { code: 'E-CU-FORGET-INVALID', message: 'The skill reference is invalid.' }
      })
    }
    try {
      computerUse.forgetSkill(parsed.data.skillId)
      return computerUseEngineReportResultSchema.parse({ ok: true, data: await computerUse.engineReport() })
    } catch (error) {
      return computerUseEngineReportResultSchema.parse({
        ok: false,
        error: {
          code: 'E-CU-FORGET',
          message: error instanceof Error ? error.message : 'The skill could not be forgotten.'
        }
      })
    }
  })

  /**
   * Map an IDE failure onto the IPC error shape.
   *
   * `IdeServiceError` already carries a stable code and a message naming the
   * real cause — including the install command when a server is absent — so it
   * is passed through rather than flattened into a generic failure, which
   * would leave the user with nothing to act on.
   */
  const ideError = (error: unknown): { code: string; message: string } => {
    if (error instanceof IdeServiceError || error instanceof NativeDebugValidationError || error instanceof CmakeModelError || error instanceof ToolchainSelectionError || error instanceof DevelopmentWorkspaceError || error instanceof CppConfigurationError || error instanceof CompilationDatabaseError) return { code: error.code, message: error.message }
    return {
      code: 'E-IDE-UNKNOWN',
      message: error instanceof Error ? error.message : 'The IDE request failed.'
    }
  }

  handle(IPC_CHANNELS.ideProbeServers, () => {
    try {
      return ideServersResultSchema.parse({ ok: true, data: ide.probeServers() })
    } catch (error) {
      return ideServersResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.ideListSessions, () => {
    try {
      return ideSessionsResultSchema.parse({ ok: true, data: { sessions: ide.listLspSessions() } })
    } catch (error) {
      return ideSessionsResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.ideOpenSession, async (_event, input: unknown) => {
    const parsed = ideOpenSessionInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The session request is invalid.' }
      })
    }
    try {
      return ideSessionResultSchema.parse({ ok: true, data: await ide.openLspSession(parsed.data) })
    } catch (error) {
      return ideSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.ideCloseSession, async (_event, input: unknown) => {
    const parsed = ideSessionIdSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      await ide.closeLspSession(parsed.data.sessionId)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return emptyOkResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  // Editor → language-server document sync. Both return the fresh session so the
  // renderer's Problems view reflects the server's state without a second poll.
  handle(IPC_CHANNELS.ideDocumentChange, (_event, input: unknown) => {
    const parsed = ideDocumentChangeInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The document change is invalid.' }
      })
    }
    try {
      return ideSessionResultSchema.parse({ ok: true, data: ide.sendDocumentChange(parsed.data) })
    } catch (error) {
      return ideSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.ideCancelQuery, (_event, input: unknown) => {
    const parsed = ideCancelQueryInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The cancel request is invalid.' }
      })
    }
    ide.cancelQuery(parsed.data)
    return emptyOkResultSchema.parse({ ok: true, data: {} })
  })

  handle(IPC_CHANNELS.ideDocumentClose, (_event, input: unknown) => {
    const parsed = ideSessionIdSchema.safeParse(input)
    if (!parsed.success) {
      return ideSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      return ideSessionResultSchema.parse({ ok: true, data: ide.closeDocument(parsed.data) })
    } catch (error) {
      return ideSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  // hover, definition, references and symbols share one request shape, so they
  // share one handler body rather than four near-identical copies.
  const ideQueryHandler = (
    run: (input: IdePosition) => Promise<IdeQueryData>
  ) => async (_event: Electron.IpcMainInvokeEvent, input: unknown) => {
    const parsed = idePositionSchema.safeParse(input)
    if (!parsed.success) {
      return ideQueryResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The position is invalid.' }
      })
    }
    try {
      return ideQueryResultSchema.parse({ ok: true, data: await run(parsed.data) })
    } catch (error) {
      return ideQueryResultSchema.parse({ ok: false, error: ideError(error) })
    }
  }

  handle(IPC_CHANNELS.ideSignature, ideQueryHandler((input) => ide.editorHelp(input, 'signatureHelp')))
  handle(IPC_CHANNELS.ideFixes, ideQueryHandler((input) => ide.editorHelp(input, 'codeAction')))
  handle(IPC_CHANNELS.ideHover, ideQueryHandler((input) => ide.hover(input)))

  // LANG-002/006 — completion and the two-step rename (preview → apply). Both use the
  // same session/cancel/typed-error path as hover; rename never writes during preview.
  handle(IPC_CHANNELS.ideCompletion, async (_event, input: unknown) => {
    const parsed = ideCompletionInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideCompletionResultSchema.parse({ ok: false, error: { code: 'E-IDE-INVALID', message: 'The completion position is invalid.' } })
    }
    try {
      return ideCompletionResultSchema.parse({ ok: true, data: await ide.completion(parsed.data) })
    } catch (error) {
      return ideCompletionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })
  handle(IPC_CHANNELS.ideProjectRefactor, async (_event, input: unknown) => {
    const parsed = projectRefactorInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideRenamePlanResultSchema.parse({ ok: false, error: { code: 'E-IDE-INVALID', message: 'The refactoring request is invalid.' } })
    }
    try {
      return ideRenamePlanResultSchema.parse({ ok: true, data: await ide.projectRefactor(parsed.data) })
    } catch (error) {
      return ideRenamePlanResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })
  handle(IPC_CHANNELS.idePrepareRename, async (_event, input: unknown) => {
    const parsed = ideRenameInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideRenamePlanResultSchema.parse({ ok: false, error: { code: 'E-IDE-INVALID', message: 'The rename request is invalid (a non-empty name is required).' } })
    }
    try {
      return ideRenamePlanResultSchema.parse({ ok: true, data: await ide.prepareRename(parsed.data) })
    } catch (error) {
      return ideRenamePlanResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })
  handle(IPC_CHANNELS.ideRenameDiff, async (_event, input: unknown) => {
    const parsed = ideRenameDiffInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideRenameDiffResultSchema.parse({ ok: false, error: { code: 'E-IDE-INVALID', message: 'Invalid rename preview request.' } })
    }
    try {
      return ideRenameDiffResultSchema.parse({ ok: true, data: await ide.renameDiff(parsed.data.planId, parsed.data.path) })
    } catch (error) {
      return ideRenameDiffResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })
  handle(IPC_CHANNELS.ideApplyRename, async (_event, input: unknown) => {
    const parsed = ideRenamePlanInputSchema.safeParse(input)
    if (!parsed.success) {
      return ideRenameAppliedResultSchema.parse({ ok: false, error: { code: 'E-IDE-INVALID', message: 'The rename plan id is invalid.' } })
    }
    try {
      return ideRenameAppliedResultSchema.parse({ ok: true, data: await ide.applyRename(parsed.data.planId) })
    } catch (error) {
      return ideRenameAppliedResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })
  handle(IPC_CHANNELS.ideDefinition, ideQueryHandler((input) => ide.definition(input)))
  handle(IPC_CHANNELS.ideReferences, ideQueryHandler((input) => ide.references(input)))

  handle(IPC_CHANNELS.ideSymbols, async (_event, input: unknown) => {
    const parsed = ideSessionIdSchema.safeParse(input)
    if (!parsed.success) {
      return ideQueryResultSchema.parse({
        ok: false,
        error: { code: 'E-IDE-INVALID', message: 'The session id is invalid.' }
      })
    }
    try {
      return ideQueryResultSchema.parse({ ok: true, data: await ide.symbols(parsed.data.sessionId) })
    } catch (error) {
      return ideQueryResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapLaunch, async (_event, input: unknown) => {
    const parsed = dapLaunchInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DAP-INVALID', message: 'The launch request is invalid.' }
      })
    }
    try {
      return dapSessionResultSchema.parse({ ok: true, data: await ide.launchDap(parsed.data) })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  const readLaunchJson = (): { root: string; result: ReturnType<typeof parseVscodeLaunch> } => {
    const workspace = readWorkspace(database)
    if (workspace === null) throw new Error('Open a workspace folder before using launch.json.')
    const path = join(workspace.path, '.vscode', 'launch.json')
    const info = statSync(path, { throwIfNoEntry: false })
    if (info === undefined || !info.isFile()) throw new Error('This workspace has no .vscode/launch.json.')
    if (info.size > 512 * 1024) throw new Error('The launch.json file is larger than 512 KB.')
    return { root: workspace.path, result: parseVscodeLaunch(readFileSync(path, 'utf8'), workspace.path) }
  }

  handle(IPC_CHANNELS.dapLaunchConfigs, async () => {
    try {
      const { result } = readLaunchJson()
      return debugLaunchConfigsResultSchema.parse({
        ok: true,
        data: {
          configs: result.configs.map((config) => ({
            name: config.name,
            type: config.type,
            request: config.request,
            language: config.language,
            program: config.program,
            preLaunchTask: config.preLaunchTask,
            detail: config.request === 'attach'
              ? `attach ${config.port === null ? config.url ?? '' : `127.0.0.1:${config.port}`}`
              : config.language === 'python'
                ? `python${config.pythonPath === null ? '' : ` · ${basename(config.pythonPath)}`}`
                : null
          })),
          skipped: result.skipped.map((entry) => ({ name: entry.name, reason: entry.reason }))
        }
      })
    } catch (error) {
      return debugLaunchConfigsResultSchema.parse({
        ok: false,
        error: { code: 'E-DEBUG-LAUNCH-CONFIG', message: error instanceof Error ? error.message : String(error) }
      })
    }
  })

  handle(IPC_CHANNELS.dapLaunchConfig, async (_event, input: unknown) => {
    const parsed = debugLaunchConfigRunInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({ ok: false, error: { code: 'E-DAP-INVALID', message: 'The launch configuration name is invalid.' } })
    }
    try {
      const { root, result } = readLaunchJson()
      if (result.skipped.some((entry) => entry.name === parsed.data.name)) {
        const skipped = result.skipped.find((entry) => entry.name === parsed.data.name)
        return dapSessionResultSchema.parse({
          ok: false,
          error: { code: 'E-DEBUG-LAUNCH-UNSUPPORTED', message: skipped?.reason ?? 'That launch configuration is not supported.' }
        })
      }
      const config = result.configs.find((entry) => entry.name === parsed.data.name)
      if (readWorkspaceTrust(database) !== 'trusted') throw new IdeServiceError('IDE_WORKSPACE_UNTRUSTED', 'Trust this workspace before starting a launch configuration.')
      const ownerIde = activeWorkspaceRuntime?.current()?.services?.ide
      const ownerTasks = activeWorkspaceRuntime?.current()?.services?.codeTasks
      if (ownerIde === undefined || ownerTasks === undefined) throw new IdeServiceError('E-IDE-WINDOW', 'The project window is no longer active.')
      const launchEnvironment = { ...(getChildEnv() ?? {}) }
      if (config === undefined) {
        return dapSessionResultSchema.parse({ ok: false, error: { code: 'E-DEBUG-LAUNCH-MISSING', message: 'No supported launch configuration has that name.' } })
      }
      if (config.preLaunchTask !== null) {
        await ownerTasks.detect()
        const task = ownerTasks.resolveTaskReference(config.preLaunchTask)
        if (task === null) {
          return dapSessionResultSchema.parse({
            ok: false,
            error: { code: 'E-DEBUG-PRELAUNCH-MISSING', message: `preLaunchTask "${config.preLaunchTask}" was not found in the detected tasks.` }
          })
        }
        const completed = await ownerTasks.runToCompletion(task.id, undefined, { env: launchEnvironment })
        if (completed.run.state !== 'passed') {
          return dapSessionResultSchema.parse({
            ok: false,
            error: {
              code: 'E-DEBUG-PRELAUNCH',
              message: `preLaunchTask "${config.preLaunchTask}" ${completed.run.state}${completed.run.exitCode === null ? '' : ` (exit ${completed.run.exitCode})`}; the debugger was not started.`
            }
          })
        }
      }
      if ((readWorkspace(database)?.path ?? null) !== root) throw new IdeServiceError('E-IDE-WORKSPACE-CHANGED', 'The workspace changed before the debugger started.')
      if (config.language === 'native') {
        const resolver = inspectNativeTools({ workspaceRoot: root, env: launchEnvironment })
        const adapterId = config.type === 'gdb' ? 'gdb' : 'lldb-dap'
        const adapterPath = resolver(adapterId)
        if (adapterPath === null) throw new IdeServiceError('E-NATIVE-ADAPTER-MISSING', `The configured ${adapterId} adapter is not installed. Select an existing compatible adapter in Environment; no fallback was used.`)
        const adapterProbe = await probeNativeAdapter(adapterId, adapterPath, launchEnvironment)
        if (!adapterProbe.identityValid || !adapterProbe.transportVerified) throw new IdeServiceError(adapterProbe.code ?? 'E-NATIVE-TRANSPORT-UNSUPPORTED', adapterProbe.note)
        const target = validateNativeDebugTarget(root, config.program, { adapterId, adapterPath })
        const unsupported = nativeLogpointLines(parsed.data.breakpoints)
        if (unsupported.length > 0) throw new IdeServiceError('E-NATIVE-LOGPOINT-UNSUPPORTED', 'Remove native logpoints before launching; this integration does not support them.')
        launchEnvironment[toolchainExecutableKey(adapterId)] = adapterPath
        return dapSessionResultSchema.parse({ ok: true, data: await ownerIde.launchDap({ adapterId, program: target.executable, args: [...config.args], stopOnEntry: config.stopOnEntry, breakpoints: parsed.data.breakpoints }, {
          languageId: 'cpp', cwd: config.cwd ?? dirname(target.executable), env: config.env, environmentSnapshot: launchEnvironment, strictAdapterId: true,
          initialOutput: target.notes.map((text) => ({ category: 'stderr' as const, text }))
        }) })
      }
      if (config.request === 'attach') {
        return dapSessionResultSchema.parse({
          ok: true,
          data: await ownerIde.attachDap({
            adapterId: config.language === 'python' ? 'debugpy' : 'node-inspector',
            port: config.port,
            url: config.url,
            breakpoints: [...parsed.data.breakpoints]
          })
        })
      }
      const env = Object.keys(config.env).length === 0 ? undefined : { ...config.env }
      return dapSessionResultSchema.parse({
        ok: true,
        data: await ownerIde.launchDap(
          {
            adapterId: config.language === 'python' ? 'debugpy' : 'node-inspector',
            program: config.program,
            args: [...config.args],
            stopOnEntry: config.stopOnEntry,
            breakpoints: [...parsed.data.breakpoints]
          },
          {
            cwd: config.cwd ?? root,
            ...(config.language === 'python' ? { languageId: 'python' } : {}),
            ...(env === undefined ? {} : { env }),
            ...(config.pythonPath === null ? {} : { pythonPath: config.pythonPath }),
            justMyCode: config.justMyCode
          }
        )
      })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapAttach, async (_event, input: unknown) => {
    const parsed = dapAttachInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DAP-INVALID', message: 'The attach request is invalid. Enter an inspector port or the full ws:// loopback URL.' }
      })
    }
    try {
      return dapSessionResultSchema.parse({ ok: true, data: await ide.attachDap(parsed.data) })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  /**
   * .NET managed debugging readiness (DOT-006).
   *
   * Runs the REAL launcher (`--version`, `--list-sdks`, `--list-runtimes`) and
   * resolves `netcoredbg` from the composed PATH. Read-only: nothing is installed,
   * downloaded or modified. It separates launcher/runtime/SDK/adapter so a
   * `dotnet.exe` on PATH is never reported as "debugger ready".
   */
  const runToolCommand: DotnetCommandRunner = async (file, args, timeoutMs) => {
    return await new Promise((resolvePromise) => {
      let stdout = ''
      let stderr = ''
      let settled = false
      let child: ReturnType<typeof spawn> | null = null
      const timer = setTimeout(() => {
        try { child?.kill() } catch { /* already gone */ }
        finish(null)
      }, timeoutMs)
      timer.unref?.()
      const finish = (exitCode: number | null): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolvePromise({ stdout: stdout.slice(0, 64_000), stderr: stderr.slice(0, 16_000), exitCode })
      }
      try {
        child = spawn(file, [...args], {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          env: getChildEnv() ?? process.env
        })
      } catch {
        finish(null)
        return
      }
      child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8') })
      child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8') })
      child.once('error', () => finish(null))
      child.once('close', (code) => finish(code))
    })
  }

  const dotnetTail = (output: string): string => {
    const trimmed = output.trim()
    if (trimmed.length === 0) return ''
    return `\n${trimmed.length > 1_800 ? `…${trimmed.slice(-1_800)}` : trimmed}`
  }

  handle(IPC_CHANNELS.dapDotnetStatus, async () => {
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return dapDotnetStatusResultSchema.parse({
        ok: false,
        error: { code: 'E-DOTNET-NO-WORKSPACE', message: 'Open a workspace to inspect the .NET toolchain.' }
      })
    }
    try {
      const env = getChildEnv()
      const tools = inspectDotnetTools({ workspaceRoot: root, ...(env === undefined ? {} : { env }) })
      const environment = await probeDotnetEnvironment({ ...tools, run: runToolCommand })
      const resolveFor = (project: string) => resolveDotnetSdk({
        workspaceRoot: root,
        project,
        dotnetPath: environment.dotnetPath,
        launcherVersion: environment.launcherVersion,
        installedSdks: environment.sdkInstallations,
        runtimeCount: environment.runtimes.length
      })
      const workspaceResolution = resolveFor('')
      const projects = (await readDotnetProjects(root)).map((project) => {
        const resolution = resolveFor(project.path)
        return {
          ...project,
          globalJsonPath: resolution.globalJson?.file ?? null,
          requestedSdkVersion: resolution.requestedVersion,
          selectedSdkVersion: resolution.selectedSdk?.version ?? null,
          sdkState: resolution.state,
          sdkReason: resolution.reason,
          buildReady: resolution.buildReady,
          runReady: resolution.runReady
        }
      })
      return dapDotnetStatusResultSchema.parse({
        ok: true,
        data: {
          ...environment,
          sdkState: workspaceResolution.state,
          selectedSdkVersion: workspaceResolution.selectedSdk?.version ?? null,
          requestedSdkVersion: workspaceResolution.requestedVersion,
          globalJsonPath: workspaceResolution.globalJson?.file ?? null,
          sdkReason: workspaceResolution.reason,
          buildReady: workspaceResolution.buildReady,
          runReady: workspaceResolution.runReady,
          sdkNotes: [...workspaceResolution.notes],
          projects
        }
      })
    } catch (error) {
      return dapDotnetStatusResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapDotnetLaunch, async (_event, input: unknown) => {
    const parsed = dapDotnetLaunchInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DOTNET-INVALID', message: 'The .NET debug request is invalid. Choose a workspace-relative .csproj path.' }
      })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DOTNET-NO-WORKSPACE', message: 'Open a workspace before debugging a .NET project.' }
      })
    }
    const fail = (code: string, message: string) => dapSessionResultSchema.parse({ ok: false, error: { code, message } })
    try {
      const env = getChildEnv()
      const tools = inspectDotnetTools({ workspaceRoot: root, ...(env === undefined ? {} : { env }) })
      const environment = await probeDotnetEnvironment({ ...tools, run: runToolCommand })
      if (parsed.data.portableJit && !parsed.data.mixed)return fail('E-DOTNET-MIXED-OPTIONS','Select mixed mode for LLDB JIT debugging.')
      if (parsed.data.mixed && (parsed.data.stopOnEntry || (!parsed.data.portableJit && parsed.data.configuration!=='Debug'))) {
        return fail('E-DOTNET-MIXED-OPTIONS',parsed.data.stopOnEntry ? 'Set a breakpoint for mixed mode. Stop on entry is unavailable.' : 'Select Debug for this mixed engine or choose .NET JIT + C++ for Release.')
      }
      if (!parsed.data.mixed && !environment.adapterAvailable) {
        return fail('E-DOTNET-ADAPTER-MISSING', `The .NET managed debug adapter (NetCoreDbg) is not installed. ${environment.adapterInstallHint}`)
      }
      if (parsed.data.build) {
        const selected = resolveDotnetSdk({
          workspaceRoot: root,
          project: parsed.data.project,
          dotnetPath: environment.dotnetPath,
          launcherVersion: environment.launcherVersion,
          installedSdks: environment.sdkInstallations,
          runtimeCount: environment.runtimes.length
        })
        if (!selected.buildReady) return fail('E-DOTNET-SDK-STATE', selected.reason)
        const restore = readDotnetRestoreState(root, parsed.data.project)
        if (!restore.assetsPresent) {
          return fail('E-DOTNET-RESTORE-REQUIRED', 'The project has no obj/project.assets.json. Run an explicit Restore packages action first; the debugger will not trigger an implicit NuGet restore.')
        }
      }
      const logpoints = logpointBreakpoints(parsed.data.breakpoints)
      if (logpoints.length > 0) {
        const shown = logpoints.slice(0, 5).join(', ')
        return fail('E-DOTNET-LOGPOINT-UNSUPPORTED', `The .NET adapter does not support logpoints, so nothing was launched. Remove the log message from ${shown}${logpoints.length > 5 ? ` and ${logpoints.length - 5} more` : ''}.`)
      }
      let buildOutput = ''
      if (parsed.data.build) {
        const tasks = (await codeTasks.detect()).tasks
        const task = findDotnetBuildTask(tasks, parsed.data.project, parsed.data.configuration)
        if (task === null) {
          return fail('E-DOTNET-NO-BUILD-TASK', `No managed dotnet build task was detected for ${parsed.data.project}. Open the project in this workspace first; detection reads .csproj files.`)
        }
        const { run, output } = await codeTasks.runToCompletion(task.id)
        buildOutput = output
        if (run.state === 'stopped') {
          return fail('E-DOTNET-BUILD-CANCELLED', `The ${parsed.data.configuration} build was stopped before the debugger started.${dotnetTail(output)}`)
        }
        if (run.state !== 'passed') {
          return fail('E-DOTNET-BUILD', `The ${parsed.data.configuration} build failed (${run.exitCode === null ? 'no exit code' : `exit ${run.exitCode}`}).${dotnetTail(output)}`)
        }
      }
      const resolution = await resolveDotnetArtifacts({
        workspaceRoot: root,
        project: parsed.data.project,
        configuration: parsed.data.configuration
      })
      if (!resolution.ok) return fail(resolution.code, resolution.message)
      if (!parsed.data.build && resolution.artifact.stale) {
        return fail('E-DOTNET-STALE', `The built ${resolution.artifact.dll} is older than its sources. Build it again, or enable Build first.`)
      }
      if (resolution.artifact.pdb === null) {
        return fail('E-DOTNET-NO-SYMBOLS', `No portable PDB was found next to ${resolution.artifact.dll}. Build in ${parsed.data.configuration} with symbols enabled (<DebugType>portable</DebugType>) so breakpoints can bind.`)
      }
      const session = await ide.launchDap({
        adapterId: NETCOREDBG_ADAPTER_ID,
        program: resolution.artifact.dll,
        args: parsed.data.args,
        stopOnEntry: parsed.data.stopOnEntry,
        breakpoints: parsed.data.breakpoints
      }, {
        mixed: parsed.data.mixed===true,
        portableJit: parsed.data.portableJit===true,
        languageId: DOTNET_DEBUG_LANGUAGE,
        cwd: resolve(root, resolution.artifact.projectDirectory),
        initialOutput: buildOutputLines(buildOutput)
      })
      return dapSessionResultSchema.parse({ ok: true, data: session })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  /**
   * C / C++ native debugging readiness (CPP-005).
   *
   * Real compiler/build-system/adapter probes with versions. GDB is only usable
   * as a DAP adapter from version 14; LLDB-DAP is preferred. Nothing is
   * installed or downloaded. A missing toolchain is reported, never simulated.
   */
  handle(IPC_CHANNELS.dapNativeStatus, async () => {
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return dapNativeStatusResultSchema.parse({
        ok: false,
        error: { code: 'E-NATIVE-NO-WORKSPACE', message: 'Open a workspace to inspect the C/C++ toolchain.' }
      })
    }
    try {
      const env = { ...(getChildEnv() ?? {}) }
      const resolveTool = inspectNativeTools({ workspaceRoot: root, env })
      const trusted = readWorkspaceTrust(database) === 'trusted'
      const environment = await probeNativeEnvironment({ resolve: resolveTool, run: async (file, args, timeout) => trusted ? await spawnTool(file, args, timeout, env) : { stdout: '', stderr: '', exitCode: null }, ...(trusted ? { validateAdapter: (id: 'lldb-dap' | 'gdb', path: string) => probeNativeAdapter(id, path, env) } : {}) })
      const projects = (await developmentModels(root, (kind, project) => readDevelopmentPreferences(database.settings, root, kind, project))).filter((model) => model.kind === 'cmake').slice(0, 20).map((model) => {
        const preferences = readDevelopmentPreferences(database.settings, root, 'cmake', model.project)
        let configured = false
        try { configured = readCmakeFileModel(root, model.project, preferences, presetBuildDirectory(root, model.project, preferences)).configured } catch { configured = false }
        return { path: model.project, name: model.name, targets: model.targets.slice(0, 20), configured }
      })
      return dapNativeStatusResultSchema.parse({ ok: true, data: { ...environment, projects } })
    } catch (error) {
      return dapNativeStatusResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapNativeLaunch, async (_event, input: unknown) => {
    const parsed = dapNativeLaunchInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-NATIVE-INVALID', message: 'The native debug request is invalid. Choose exactly one CMake project or executable.' }
      })
    }
    const root = readWorkspace(database)?.path ?? null
    if (root === null) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-NATIVE-NO-WORKSPACE', message: 'Open a workspace before debugging a native program.' }
      })
    }
    const fail = (code: string, message: string) => dapSessionResultSchema.parse({ ok: false, error: { code, message } })
    try {
      if (readWorkspaceTrust(database) !== 'trusted') return fail('IDE_WORKSPACE_UNTRUSTED', 'Trust this workspace before native debugging or building.')
      const ownerIde = activeWorkspaceRuntime?.current()?.services?.ide
      const ownerTasks = activeWorkspaceRuntime?.current()?.services?.codeTasks
      if (ownerIde === undefined || ownerTasks === undefined) return fail('E-NATIVE-WINDOW', 'The project window is unavailable.')
      const env = { ...(getChildEnv() ?? {}) }
      const resolveTool = inspectNativeTools({ workspaceRoot: root, env })
      const adapterId = parsed.data.adapterId ?? (resolveTool('lldb-dap') !== null ? 'lldb-dap' : resolveTool('gdb') !== null ? 'gdb' : null)
      const adapterPath = adapterId === null ? null : resolveTool(adapterId)
      if (adapterId === null || adapterPath === null) return fail('E-NATIVE-ADAPTER-MISSING', 'No native DAP adapter is installed/selected. Choose an existing approved LLDB-DAP or GDB 14+ DAP build in Environment.')
      const adapter = await probeNativeAdapter(adapterId, adapterPath, env)
      if (!adapter.identityValid || !adapter.transportVerified) return fail(adapter.code ?? 'E-NATIVE-TRANSPORT-UNSUPPORTED', adapter.note)
      env[toolchainExecutableKey(adapterId)] = adapter.path
      let executable: string
      let cwd: string
      let buildOutput = ''
      if (parsed.data.project !== null) {
        const project = normalizeProjectDirectory(parsed.data.project)
        if (project === null) return fail('E-NATIVE-PROJECT', 'Choose a confined CMake project directory.')
        const saved = readDevelopmentPreferences(database.settings, root, 'cmake', project)
        const preferences = { ...saved, configuration: parsed.data.configuration ?? saved.configuration, generator: parsed.data.generator ?? saved.generator, target: parsed.data.target ?? saved.target }
        const presetBuild = presetBuildDirectory(root, project, preferences)
        if (!parsed.data.build) {
          const latest = ownerTasks.latestDevelopmentBuild(resolve(root, project), presetBuild ?? cmakeBuildDirectory('', preferences), preferences.configuration)
          if (latest !== null && latest.state !== 'passed') return fail('E-NATIVE-BUILD', `The latest build is ${latest.state}; no old executable was launched. Rebuild successfully before debugging.`)
        }
        if (preferences.configuration !== 'Debug') return fail('E-NATIVE-DEBUG-CONFIGURATION', 'Select the Debug configuration before native debugging.')
        if (preferences.kit !== 'auto') {
          const selected = environment.selections?.state(root).entries.find((entry) => entry.role === preferences.kit)?.selection
          const command = preferences.kit === 'msvc' ? 'cl' : preferences.kit === 'clang' ? 'clang++' : 'g++'
          if (selected == null || selected.state === 'invalid' || selected.executables[command] !== env.CXX) return fail('E-CMAKE-KIT-CONFLICT', 'The saved compiler kit no longer matches the composed environment. Revalidate the kit; no compiler was substituted.')
        }
        if (parsed.data.build) {
          const command = await developmentCommand(root, {
            kind: 'cmake', project, action: 'build', configuration: preferences.configuration,
            generator: preferences.generator, kit: preferences.kit, ...(preferences.target ? { target: preferences.target } : {}),
            configurePreset: preferences.configurePreset, buildPreset: preferences.buildPreset, testPreset: preferences.testPreset
          }, env)
          const result = await ownerTasks.runDevelopmentToCompletion({ ...command, env, configuration: preferences.configuration })
          buildOutput = result.output
          if (result.run.state !== 'passed') return fail('E-NATIVE-BUILD', `Native build ${result.run.state}; no old executable was launched.${dotnetTail(result.output)}`)
        }
        if ((readWorkspace(database)?.path ?? null) !== root) return fail('E-NATIVE-WORKSPACE-CHANGED', 'The project changed while preparing the debugger.')
        const model = readCmakeFileModel(root, project, preferences, presetBuild)
        if (presetBuild !== undefined) {
          if (!model.configured) return fail('E-NATIVE-NOT-CONFIGURED', 'Configure the selected CMake preset before debugging it.')
          const presetCatalog = readCmakePresets(root, project)
          const configure = selectedConfigurePreset(root, presetCatalog, preferences)
          if (configure === null) return fail('E-CMAKE-PRESET-CONFIGURATION', 'The selected preset does not resolve to a configure preset.')
          verifyConfiguredPreset(root, configure, preferences, env, presetCatalog.sourcePath)
        }
        if (model.targets.length > 0) executable = cmakeTargetArtifact(root, model, preferences.target).executable
        else {
          if (preferences.generator !== 'auto' || presetBuild !== undefined) return fail('E-CMAKE-METADATA', 'Configure to generate CMake target artifact metadata.')
          const result = await resolveNativeArtifact({ workspaceRoot: root, project, target: preferences.target || null })
          if (!result.ok) return fail(result.code, result.message)
          if (result.artifact.stale) return fail('E-NATIVE-STALE', 'The target is older than its source. Rebuild before debugging.')
          executable = result.artifact.executable
        }
        cwd = model.source
      } else {
        executable = parsed.data.executable!
        cwd = root
      }
      const logpoints = nativeLogpointLines(parsed.data.breakpoints)
      if (logpoints.length > 0) return fail('E-NATIVE-LOGPOINT-UNSUPPORTED', 'Native logpoints are not supported by this integration.')
      const target = validateNativeDebugTarget(root, executable, { adapterId, adapterPath: adapter.path })
      if ((readWorkspace(database)?.path ?? null) !== root) return fail('E-NATIVE-WORKSPACE-CHANGED', 'The workspace changed before native launch.')
      const session = await ownerIde.launchDap({ adapterId, program: target.executable, args: parsed.data.args, stopOnEntry: parsed.data.stopOnEntry, breakpoints: parsed.data.breakpoints }, {
        languageId: NATIVE_LANGUAGE, cwd, environmentSnapshot: env, strictAdapterId: true,
        initialOutput: [...buildOutputLines(buildOutput), ...target.notes.map((text) => ({ category: 'stderr' as const, text }))]
      })
      return dapSessionResultSchema.parse({ ok: true, data: session })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapFlutterLaunch, async (_event, input: unknown) => {
    const parsed = dapFlutterLaunchInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({ ok: false, error: { code: 'E-FLUTTER-INPUT', message: 'The Flutter debug request is invalid.' } })
    }
    const root = readWorkspace(database)?.path ?? null
    const fail = (code: string, message: string) => dapSessionResultSchema.parse({ ok: false, error: { code, message } })
    if (root === null) return fail('E-FLUTTER-NO-WORKSPACE', 'Open the Flutter project workspace first.')
    if (readWorkspaceTrust(database) !== 'trusted') {
      return fail('E-FLUTTER-TRUST', 'Trust this workspace before debugging Flutter. The adapter runs project code.')
    }
    const runState = androidVirtual.flutterState()
    if (runState !== null && (runState.phase === 'starting' || runState.phase === 'started' || runState.phase === 'stopping')) {
      return fail('E-FLUTTER-RUN-ACTIVE', 'A plain Flutter run is active. Stop it before starting a debug session.')
    }
    try {
      const projectDir = confineAndroidDirectory(root, parsed.data.project)
      const flutter = readFlutterProject(root, parsed.data.project)
      if (flutter === null || flutter.kind !== 'flutter-application') {
        return fail('E-FLUTTER-PROJECT', 'The selected project is not a bounded Flutter application with a lib entry point.')
      }
      if (!flutter.packageConfig.present || !flutter.packageConfig.parsed || flutter.packageConfig.missingPackages.length > 0 || flutter.packageConfig.unavailableRoots > 0) {
        return fail('E-FLUTTER-PACKAGES', 'Resolve package dependencies explicitly before Flutter debugging; SXCLAW never starts Pub resolution automatically.')
      }
      if (!flutter.entryCandidates.includes(parsed.data.target)) {
        return fail('E-FLUTTER-TARGET', 'Choose an entry point from the selected Flutter application; arbitrary targets are refused.')
      }
      const targetAbs = confineFlutterTarget(projectDir, parsed.data.target)
      const status = await androidVirtual.flutterStatus()
      if (!status.available) return fail('E-FLUTTER-MISSING', status.message ?? 'Flutter is not available.')
      const device = status.devices.find((candidate) => candidate.id === parsed.data.deviceId)
      if (device === undefined || !device.supported) {
        return fail('E-FLUTTER-DEVICE', 'That device is not in Flutter\'s live device list. Refresh the devices and choose one that is connected.')
      }
      if (device.targetPlatform?.startsWith('android') === true) {
        const adbDevices = await new AndroidDeviceService({ adbPath: androidLayout()?.adbPath ?? androidResolver('adb'), run: async (file, args, timeoutMs) => await spawnTool(file, args, timeoutMs, androidStringEnvironment()) }).listDevices()
        if (adbDevices.find((entry) => entry.serial === parsed.data.deviceId && entry.state === 'device') === undefined) {
          return fail('E-FLUTTER-DEVICE', 'The selected Android target is not online in ADB; it will not be substituted or auto-started.')
        }
      }
      const session = await ide.launchDap({
        adapterId: FLUTTER_ADAPTER_ID,
        program: targetAbs,
        args: parsed.data.args,
        stopOnEntry: parsed.data.stopOnEntry,
        breakpoints: parsed.data.breakpoints
      }, {
        languageId: 'dart',
        cwd: projectDir,
        flutterDeviceId: device.id
      })
      return dapSessionResultSchema.parse({ ok: true, data: session })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapFlutterCommand, async (_event, input: unknown) => {
    const parsed = dapFlutterCommandInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({ ok: false, error: { code: 'E-FLUTTER-INPUT', message: 'The Flutter debug command is invalid.' } })
    }
    try {
      return dapSessionResultSchema.parse({ ok: true, data: await ide.flutterCommand(parsed.data.sessionId, parsed.data.command) })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapSetBreakpoints, async (_event, input: unknown) => {
    const parsed = dapSetBreakpointsInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DAP-INVALID', message: 'The breakpoint request is invalid.' }
      })
    }
    try {
      return dapSessionResultSchema.parse({ ok: true, data: await ide.setDapBreakpoints(parsed.data) })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapEvaluate, async (_event, input: unknown) => {
    const parsed = dapEvaluateInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapEvaluateResultSchema.parse({
        ok: false,
        error: { code: 'E-DAP-INVALID', message: 'The expression is invalid.' }
      })
    }
    try {
      return dapEvaluateResultSchema.parse({ ok: true, data: await ide.evaluateDap(parsed.data) })
    } catch (error) {
      return dapEvaluateResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapListSessions, () => {
    try {
      return dapSessionsResultSchema.parse({ ok: true, data: { sessions: ide.listDapSessions() } })
    } catch (error) {
      return dapSessionsResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapSelectFrame, async (_event, input: unknown) => {
    const parsed = dapFrameInputSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DAP-INVALID', message: 'The frame request is invalid.' }
      })
    }
    try {
      return dapSessionResultSchema.parse({ ok: true, data: await ide.selectFrame(parsed.data) })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  handle(IPC_CHANNELS.dapControl, async (_event, input: unknown) => {
    const parsed = dapControlSchema.safeParse(input)
    if (!parsed.success) {
      return dapSessionResultSchema.parse({
        ok: false,
        error: { code: 'E-DAP-INVALID', message: 'The debug control request is invalid.' }
      })
    }
    try {
      return dapSessionResultSchema.parse({ ok: true, data: await ide.controlDap(parsed.data) })
    } catch (error) {
      return dapSessionResultSchema.parse({ ok: false, error: ideError(error) })
    }
  })

  /**
   * Phase 11 host adapters. `Phase11ServiceError` already carries a stable code
   * and a message written for the user (it names the preference to change or the
   * install to add), so it is passed through verbatim rather than flattened into
   * a generic failure.
   */
  const phase11Error = (error: unknown): { code: string; message: string } => {
    if (error instanceof Phase11ServiceError) return { code: error.code, message: error.message }
    return {
      code: 'E-PHASE11-FAILED',
      message: error instanceof Error ? error.message : 'The host-adapter request failed.'
    }
  }

  handle(IPC_CHANNELS.phase11ListHosts, async () => {
    try {
      return adobeReportsResultSchema.parse({ ok: true, data: await phase11.listHosts() })
    } catch (error) {
      return adobeReportsResultSchema.parse({ ok: false, error: phase11Error(error) })
    }
  })

  handle(IPC_CHANNELS.phase11ProbeAdobe, async (_event, input: unknown) => {
    const parsed = adobeProbeInputSchema.safeParse(input)
    if (!parsed.success) {
      return adobeReportsResultSchema.parse({
        ok: false,
        error: { code: 'E-PHASE11-INVALID', message: 'The Adobe probe request is invalid.' }
      })
    }
    try {
      return adobeReportsResultSchema.parse({ ok: true, data: await phase11.listHosts(parsed.data) })
    } catch (error) {
      return adobeReportsResultSchema.parse({ ok: false, error: phase11Error(error) })
    }
  })

  handle(IPC_CHANNELS.phase11ResolveStatus, async (_event, input: unknown) => {
    // `probeConnection` is the opt-in that launches Python; when the renderer
    // sends nothing at all the default is the safe one, not an implicit probe.
    const parsed = resolveProbeInputSchema.safeParse(input ?? {})
    if (!parsed.success) {
      return resolveStatusResultSchema.parse({
        ok: false,
        error: { code: 'E-PHASE11-INVALID', message: 'The Resolve status request is invalid.' }
      })
    }
    try {
      return resolveStatusResultSchema.parse({ ok: true, data: await phase11.resolveStatus(parsed.data) })
    } catch (error) {
      return resolveStatusResultSchema.parse({ ok: false, error: phase11Error(error) })
    }
  })

  handle(IPC_CHANNELS.phase11ResolveRun, async (_event, input: unknown) => {
    const parsed = resolveRunInputSchema.safeParse(input)
    if (!parsed.success) {
      return resolveRunResultSchema.parse({
        ok: false,
        error: { code: 'E-PHASE11-INVALID', message: 'The Resolve script request is invalid.' }
      })
    }
    try {
      return resolveRunResultSchema.parse({ ok: true, data: await phase11.resolveRun(parsed.data) })
    } catch (error) {
      return resolveRunResultSchema.parse({ ok: false, error: phase11Error(error) })
    }
  })

  handle(IPC_CHANNELS.phase11RunSpikes, async () => {
    try {
      return spikeReportResultSchema.parse({ ok: true, data: await phase11.runSpikes() })
    } catch (error) {
      return spikeReportResultSchema.parse({ ok: false, error: phase11Error(error) })
    }
  })

  handle(IPC_CHANNELS.developmentRevealFile, (_event, input: unknown) => {
    try {
      const parsed = codeFsPathInputSchema.parse(input)
      const root = readWorkspace(database)?.path ?? null
      if (root === null) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'Open a workspace before revealing a project file.')
      const file = confinedPath(root, parsed.path)
      if (!statSync(file).isFile()) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PATH', 'The selected project file no longer exists.')
      shell.showItemInFolder(file)
      return emptyOkResultSchema.parse({ ok: true })
    } catch (error) { return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-DEVELOPMENT-PATH', message: error instanceof Error ? error.message : 'The file could not be revealed.' } }) }
  })
  handle(IPC_CHANNELS.nativeReadiness, async (_event, input: unknown) => {
    try {
      const parsed = nativeReadinessRequestSchema.parse(input)
      const root = readWorkspace(database)?.path ?? null
      if (root === null) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'Open a workspace to inspect native readiness.')
      const owner = activeWorkspaceRuntime?.current()
      const preferences = readDevelopmentPreferences(database.settings, root, 'cmake', parsed.project)
      const latestBuild = owner?.services?.codeTasks.latestDevelopmentBuild(resolve(root, parsed.project), cmakeBuildDirectory('', preferences), preferences.configuration) ?? null
      const data = await nativeReadiness(parsed, { workspaceRoot: root, preferences, latestBuild, environment: { ...(getChildEnv() ?? {}) }, trusted: readWorkspaceTrust(database) === 'trusted' })
      if (owner?.window.isDestroyed() || (readWorkspace(database)?.path ?? null) !== root) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-WORKSPACE', 'The workspace changed during native validation.')
      return nativeReadinessResultSchema.parse({ ok: true, data })
    } catch (error) { return nativeReadinessResultSchema.parse({ ok: false, error: ideError(error) }) }
  })
  handle(IPC_CHANNELS.cppIntelligence, (_event, input: unknown) => {
    try {
      const parsed = cppIntelligenceInputSchema.parse(input)
      const root = readWorkspace(database)?.path ?? null
      if (root === null) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'Open a workspace to inspect C++ intelligence.')
      return cppIntelligenceResultSchema.parse({ ok: true, data: cppIntelligenceStatus({ workspaceRoot: root, project: parsed.project, ...(parsed.file === undefined ? {} : { file: parsed.file }), preferences: readDevelopmentPreferences(database.settings, root, 'cmake', parsed.project), environment: { ...(getChildEnv() ?? {}) }, sessions: ide.cppSessions(parsed.project) }) })
    } catch (error) { return cppIntelligenceResultSchema.parse({ ok: false, error: ideError(error) }) }
  })
  handle(IPC_CHANNELS.developmentHierarchy, async () => {
    try {
      const root = readWorkspace(database)?.path ?? null
      const data = root === null ? [] : await indexSolutions(root)
      if ((readWorkspace(database)?.path ?? null) !== root) throw new Error('Workspace changed during discovery.')
      return projectHierarchyResultSchema.parse({ ok: true, data })
    } catch (error) { return projectHierarchyResultSchema.parse({ ok: false, error: { code: 'E-PROJECT-HIERARCHY', message: error instanceof Error ? error.message : 'Project hierarchy could not be read.' } }) }
  })
  const readDevelopmentModels = (root: string) => developmentModels(root, (kind, project) => readDevelopmentPreferences(database.settings, root, kind, project))
  const presetBuildDirectory = (root: string, project: string, preferences: ReturnType<typeof readDevelopmentPreferences>): string | undefined => {
    if (preferences.configurePreset === '' && preferences.buildPreset === '' && preferences.testPreset === '') return undefined
    const catalog = readCmakePresets(root, project)
    const configure = selectedConfigurePreset(root, catalog, preferences)
    if (configure === null) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', 'The selected build/test preset does not resolve to a configure preset.')
    return configure.buildDirectoryRel
  }
  const projectPreferencesFor = (root: string, project: string) => {
    const preferences = readDevelopmentPreferences(database.settings, root, 'cmake', project)
    const buildDirectory = presetBuildDirectory(root, project, preferences)
    return buildDirectory === undefined ? preferences : { ...preferences, generator: 'auto' as const, buildDirectory }
  }
  handle(IPC_CHANNELS.developmentPresets, async (_event, input: unknown) => {
    try {
      const parsed = cmakePresetsInputSchema.parse(input)
      const root = readWorkspace(database)?.path ?? null
      if (root === null) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'Open a workspace before reading CMake presets.')
      const catalog = publicCmakePresetCatalog(readCmakePresets(root, parsed.project))
      if (!parsed.refresh) return cmakePresetsResultSchema.parse({ ok: true, data: catalog })
      if (readWorkspaceTrust(database) !== 'trusted') throw new DevelopmentWorkspaceError('E-CMAKE-PRESET-TRUST', 'Trust this workspace before asking CMake to evaluate its preset files.')
      if (catalog.files.length === 0) return cmakePresetsResultSchema.parse({ ok: true, data: { ...catalog, refreshError: 'No CMakePresets.json or CMakeUserPresets.json exists at the project root.' } })
      const projectDir = confinedPath(root, parsed.project || '.')
      if (!existsSync(join(projectDir, 'CMakeLists.txt'))) throw new DevelopmentWorkspaceError('E-CMAKE-PRESET-PROJECT', 'CMakeLists.txt is missing from this project directory.')
      const env = { ...(getChildEnv() ?? {}) }
      const cmake = resolveExecutable('cmake', { workspaceRoot: root, env })
      if (cmake === null) throw new DevelopmentWorkspaceError('E-CMAKE-MISSING', 'CMake is not available in the composed environment. Select the installed CMake in Environment.')
      const available: { configure: string[] | null; build: string[] | null; test: string[] | null } = { configure: null, build: null, test: null }
      const failures: string[] = []
      for (const kind of ['configure', 'build', 'test'] as const) {
        try {
          const result = await spawnTool(cmake, [`--list-presets=${kind}`], 20_000, env)
          if (result.exitCode !== 0) { failures.push(`${kind}: ${(result.stderr.trim() || result.stdout.trim() || 'CMake returned a nonzero exit').slice(0, 400)}`); continue }
          available[kind] = parseCmakeListPresets(kind, result.stdout)
        } catch (error) { failures.push(`${kind}: ${error instanceof Error ? error.message.slice(0, 400) : 'CMake preset listing failed.'}`) }
      }
      if ((readWorkspace(database)?.path ?? null) !== root) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-WORKSPACE', 'The workspace changed while CMake listed presets.')
      return cmakePresetsResultSchema.parse({ ok: true, data: { ...catalog, available, refreshError: failures.length === 0 ? null : failures.join(' · ').slice(0, 1_600), notes: [...catalog.notes, 'Selectable names were confirmed by the installed CMake CLI. Hidden presets are excluded by CMake.'] } })
    } catch (error) { return cmakePresetsResultSchema.parse({ ok: false, error: { code: error instanceof CmakePresetError || error instanceof DevelopmentWorkspaceError ? error.code : 'E-CMAKE-PRESET', message: error instanceof Error ? error.message : 'CMake presets could not be read.' } }) }
  })
  handle(IPC_CHANNELS.developmentPreferences, async (_event, input: unknown) => {
    try {
      const parsed = developmentPreferencesInputSchema.parse(input)
      const root = readWorkspace(database)?.path ?? null
      if (root === null) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'Open a project workspace first.')
      const models = await readDevelopmentModels(root)
      const model = models.find((entry) => entry.kind === parsed.kind && entry.project === parsed.project)
      if (model === undefined) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-PROJECT', 'The project is not in this workspace.')
      if (parsed.preferences.target && !model.targets.includes(parsed.preferences.target)) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-TARGET', 'The selected target is no longer present in the project metadata.')
      if (parsed.preferences.kit !== 'auto') {
        const selected = environment.selections?.state(root).entries.find((entry) => entry.role === parsed.preferences.kit)?.selection
        if (selected == null || selected.state === 'invalid') throw new DevelopmentWorkspaceError('E-CMAKE-KIT', 'Select and validate this compiler in Environment before choosing the kit.')
      }
      const preferences = { ...parsed.preferences }
      if (parsed.kind === 'cmake') {
        const catalog = readCmakePresets(root, parsed.project)
        if (preferences.buildPreset !== '') {
          const build = selectedBuildPreset(root, catalog, preferences)
          if (build === null || build.configurePreset === null) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', `Build preset "${preferences.buildPreset}" does not declare a configure preset.`)
          if (preferences.configurePreset !== '' && preferences.configurePreset !== build.configurePreset) throw new CmakePresetError('E-CMAKE-PRESET-CONFLICT', `Build preset "${build.name}" belongs to configure preset "${build.configurePreset}", not "${preferences.configurePreset}".`)
          preferences.configurePreset = build.configurePreset
        }
        if (preferences.testPreset !== '') {
          const test = selectedTestPreset(root, catalog, preferences)
          if (test === null || test.configurePreset === null) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', `Test preset "${preferences.testPreset}" does not declare a configure preset.`)
          if (preferences.configurePreset !== '' && preferences.configurePreset !== test.configurePreset) throw new CmakePresetError('E-CMAKE-PRESET-CONFLICT', `Test preset "${test.name}" belongs to configure preset "${test.configurePreset}", not "${preferences.configurePreset}".`)
          preferences.configurePreset = test.configurePreset
        }
        if (preferences.configurePreset !== '') {
          const configure = selectedConfigurePreset(root, catalog, preferences)
          if (configure === null) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', 'The selected preset does not resolve to a configure preset.')
          const conflict = cmakePresetKitConflict(configure, preferences, { ...(getChildEnv() ?? {}) }, catalog.sourcePath)
          if (conflict !== null) throw new CmakePresetError('E-CMAKE-PRESET-KIT', conflict)
          if (configure.configuration !== null && configure.configuration !== preferences.configuration) throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', `Preset "${configure.name}" configures ${configure.configuration}; select the matching project configuration.`)
          // The preset owns the generator; a stale manual generator must not be presented as effective.
          preferences.generator = 'auto'
        }
      }
      if ((readWorkspace(database)?.path ?? null) !== root) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-WORKSPACE', 'The workspace changed before saving the configuration.')
      saveDevelopmentPreferences(database.settings, root, { ...parsed, preferences })
      if (parsed.kind === 'cmake') void ide.invalidateLspConfiguration('clangd', 'The selected CMake configuration or target changed.')
      return developmentModelsResultSchema.parse({ ok: true, data: await readDevelopmentModels(root) })
    } catch (error) { return developmentModelsResultSchema.parse({ ok: false, error: { code: error instanceof DevelopmentWorkspaceError || error instanceof CmakePresetError ? error.code : 'E-DEVELOPMENT-PREFERENCES', message: error instanceof Error ? error.message : 'Project configuration could not be saved.' } }) }
  })
  handle(IPC_CHANNELS.developmentModels, async () => {
    try {
      const root = readWorkspace(database)?.path ?? null
      return developmentModelsResultSchema.parse({ ok: true, data: root === null ? [] : await readDevelopmentModels(root) })
    } catch (error) { return developmentModelsResultSchema.parse({ ok: false, error: { code: 'E-DEVELOPMENT-MODEL', message: error instanceof Error ? error.message : 'Project discovery failed.' } }) }
  })
  handle(IPC_CHANNELS.developmentAction, async (_event, input: unknown) => {
    try {
      const parsed = developmentActionInputSchema.parse(input)
      const root = readWorkspace(database)?.path ?? null
      if (root === null || readWorkspaceTrust(database) !== 'trusted') throw new DevelopmentWorkspaceError('E-DEVELOPMENT-TRUST', 'Open and trust this workspace before running project tools.')
      const owner = codeTasks.runDevelopmentCommand.bind(codeTasks)
      const ownerComplete = codeTasks.runDevelopmentToCompletion.bind(codeTasks)
      const env = { ...(getChildEnv() ?? {}) }
      const saved = readDevelopmentPreferences(database.settings, root, parsed.kind, parsed.project)
      const preferences = {
        ...saved,
        configuration: parsed.configuration,
        generator: parsed.generator ?? saved.generator,
        target: parsed.target ?? saved.target,
        kit: parsed.kit ?? saved.kit,
        configurePreset: parsed.configurePreset ?? saved.configurePreset,
        buildPreset: parsed.buildPreset ?? saved.buildPreset,
        testPreset: parsed.testPreset ?? saved.testPreset
      }
      if (preferences.kit !== 'auto') {
        const selected = environment.selections?.state(root).entries.find((entry) => entry.role === preferences.kit)?.selection
        if (selected == null || selected.state === 'invalid') throw new DevelopmentWorkspaceError('E-CMAKE-KIT', 'The saved compiler kit is unavailable. Select/revalidate it explicitly.')
        const cc = selected.executables[preferences.kit === 'msvc' ? 'cl' : preferences.kit]
        const cxx = selected.executables[preferences.kit === 'msvc' ? 'cl' : preferences.kit === 'clang' ? 'clang++' : 'g++']
        if (env.CC !== cc || env.CXX !== cxx) throw new DevelopmentWorkspaceError('E-CMAKE-KIT-CONFLICT', 'The effective compiler selection conflicts with the saved project kit. Resolve it in Environment; no compiler was substituted.')
      }
      if (parsed.kind === 'dotnet' && ['build', 'test', 'restore', 'clean'].includes(parsed.action)) {
        const tools = inspectDotnetTools({ workspaceRoot: root, env })
        const environment = await probeDotnetEnvironment({ ...tools, run: runToolCommand })
        const resolution = resolveDotnetSdk({
          workspaceRoot: root,
          project: parsed.project,
          dotnetPath: environment.dotnetPath,
          launcherVersion: environment.launcherVersion,
          installedSdks: environment.sdkInstallations,
          runtimeCount: environment.runtimes.length
        })
        if (!resolution.buildReady) throw new DevelopmentWorkspaceError('E-DOTNET-SDK-STATE', resolution.reason)
      }
      let cmakePlan: ReturnType<typeof planCmakePresetExecution> = null
      let presetCatalog: ReturnType<typeof readCmakePresets> | null = null
      if (parsed.kind === 'cmake') {
        if (parsed.action === 'restore') throw new DevelopmentWorkspaceError('E-DEVELOPMENT-ACTION', 'Restore is a .NET project action; CMake configures dependencies through its own build system.')
        presetCatalog = readCmakePresets(root, parsed.project)
        cmakePlan = planCmakePresetExecution(root, presetCatalog, preferences, env, parsed.action)
      }
      const command = await developmentCommand(root, { ...parsed, ...preferences }, env)
      if (parsed.kind === 'dotnet' && parsed.action === 'restore') {
        const window = BrowserWindow.fromWebContents(_event.sender)
        if (window === null) throw new DevelopmentWorkspaceError('E-DOTNET-CONSENT', 'Restore requires the owning native window.')
        await confirmProjectRestore({
          project: parsed.project,
          current: () => window.isDestroyed() || readWorkspaceTrust(database) !== 'trusted' || root !== readWorkspace(database)?.path
            ? null : JSON.stringify([root, parsed.project, getChildEnv(), readFileSync(confinedPath(root, parsed.project), 'utf8'), resolveDotnetSdk({ workspaceRoot: root, project: parsed.project, dotnetPath: env[toolchainExecutableKey('dotnet')] ?? 'dotnet', launcherVersion: null, installedSdks: [], runtimeCount: 0 }).globalJson]),
          confirm: async () => (await dialog.showMessageBox(window, { type: 'warning', title: 'Restore NuGet packages?', message: `Restore packages for ${parsed.project}?`, detail: 'This executes project/MSBuild logic and may download from configured NuGet sources. Workspace trust alone does not authorize this restore. No licenses are accepted automatically.', buttons: ['Cancel', 'Restore'], defaultId: 0, cancelId: 0 })).response === 1
        })
      }
      if ((readWorkspace(database)?.path ?? null) !== root) throw new DevelopmentWorkspaceError('E-DEVELOPMENT-WORKSPACE', 'The workspace changed before launch; nothing was started.')
      if (parsed.kind === 'cmake' && parsed.action === 'configure') prepareCmakeQuery(root, parsed.project, preferences, command.buildDirectory)
      // Only build/rebuild may seed the "latest development build" used by Debug
      // readiness. Configure, run and test rows are real tasks but not build proof.
      const buildContext = (parsed.action === 'build' || parsed.action === 'rebuild') && command.buildDirectory !== undefined
        ? { buildDirectory: command.buildDirectory, configuration: preferences.configuration }
        : { configuration: preferences.configuration }
      const completed = parsed.kind === 'cmake' && parsed.action === 'configure'
        ? await ownerComplete({ ...command, env, ...buildContext })
        : null
      const run = completed === null ? await owner({ ...command, env, ...buildContext }) : completed.run
      if (completed !== null && completed.run.state !== 'passed') return codeTaskRunResultSchema.parse({ ok: true, data: completed.run })
      if (parsed.kind === 'cmake' && parsed.action === 'configure' && cmakePlan !== null && presetCatalog !== null) {
        try { verifyConfiguredPreset(root, cmakePlan.configure, preferences, env, presetCatalog.sourcePath) }
        catch (error) {
          throw new DevelopmentWorkspaceError(error instanceof CmakePresetError ? error.code : 'E-CMAKE-PRESET-VERIFY', `Configure completed, but the preset build directory could not be verified, so its metadata is not trusted. ${error instanceof Error ? error.message : ''}`.trim())
        }
      }
      return codeTaskRunResultSchema.parse({ ok: true, data: run })
    } catch (error) { return codeTaskRunResultSchema.parse({ ok: false, error: { code: error instanceof DevelopmentWorkspaceError || error instanceof ToolchainSelectionError || error instanceof CmakePresetError ? error.code : 'E-DEVELOPMENT-ACTION', message: error instanceof Error ? error.message : 'Project execution failed.' } }) }
  })

  const selectionReply = (root: string | null) => toolchainSelectionResultSchema.parse({ ok: true, data: environment.selections?.state(root) ?? { workspace: root, entries: [] } })
  const selectionFailure = (error: unknown) => toolchainSelectionResultSchema.parse({ ok: false, error: {
    code: error instanceof ToolchainSelectionError ? error.code : 'E-TOOLCHAIN-VALIDATION',
    message: error instanceof Error ? error.message.slice(0, 2000) : 'The toolchain operation failed.'
  } })
  handle(IPC_CHANNELS.envToolchainSelections, () => {
    try { return selectionReply(readWorkspace(database)?.path ?? null) } catch (error) { return selectionFailure(error) }
  })
  for (const channel of [IPC_CHANNELS.envSelectToolchain, IPC_CHANNELS.envResetToolchain, IPC_CHANNELS.envRevalidateToolchain]) {
    handle(channel, async (event, input: unknown) => {
      const parsed = toolchainSelectionInputSchema.safeParse(input)
      if (!parsed.success) return selectionFailure(new ToolchainSelectionError('E-TOOLCHAIN-INPUT', 'Invalid toolchain selection request.'))
      const root = readWorkspace(database)?.path ?? null
      try {
        const selections = environment.selections
        if (selections === null) throw new ToolchainSelectionError('E-TOOLCHAIN-STORE', 'Toolchain settings are unavailable.')
        const { role, scope } = parsed.data
        if (channel === IPC_CHANNELS.envResetToolchain) selections.reset(role, scope, root)
        else if (channel === IPC_CHANNELS.envRevalidateToolchain) await selections.revalidate(role, root)
        else {
          const owner = BrowserWindow.fromWebContents(event.sender)
          if (owner === null) throw new ToolchainSelectionError('E-TOOLCHAIN-WINDOW', 'The requesting window is no longer open.')
          const e2ePath = process.env.OPENASSIST_E2E === '1' ? process.env.OPENASSIST_E2E_TOOLCHAIN_PATH : undefined
          const picked = e2ePath === undefined ? await dialog.showOpenDialog(owner, {
            title: `Select existing ${role} installation`,
            properties: SDK_ROLES.has(role) ? ['openDirectory'] : ['openFile'],
            message: 'Validates the selected local tool. Nothing will be installed and no system PATH is changed.'
          }) : { canceled: false, filePaths: [e2ePath] }
          if (picked.canceled || picked.filePaths[0] === undefined) return selectionReply(root)
          if ((readWorkspace(database)?.path ?? null) !== root) throw new ToolchainSelectionError('E-TOOLCHAIN-WORKSPACE', 'The workspace changed while selecting a toolchain. Nothing was saved.')
          await selections.select(role, scope, root, picked.filePaths[0], () => !owner.isDestroyed() && (readWorkspace(database)?.path ?? null) === root)
        }
        if (['clangd', 'msvc', 'clang', 'gcc', 'cmake', 'ninja'].includes(role)) {
          const affected = scope === 'user' ? activeWorkspaceRuntime?.list() ?? [] : [activeWorkspaceRuntime?.current()].filter((state) => state !== undefined)
          for (const state of affected) void state.services?.ide.invalidateLspConfiguration('clangd', 'The selected compiler or language-server installation changed.')
        }
        return selectionReply(root)
      } catch (error) { return selectionFailure(error) }
    })
  }

  const envWorkspaceRoot = (input: unknown): string | null =>
    typeof (input as { workspaceRoot?: unknown } | null)?.workspaceRoot === 'string'
      ? (input as { workspaceRoot: string }).workspaceRoot
      : readWorkspace(database)?.path ?? null

  const envStateFor = (workspaceRoot: string | null) => {
    // `stateFor` hydrates the persisted profile/toolchains, re-analyzes the
    // workspace manifests and composes from real probe records only. It never
    // probes, so reading state cannot promote an unverified tool.
    const state = environment.stateFor(workspaceRoot)
    return {
      profile: state.profile,
      toolchains: state.toolchains,
      summary: state.health,
      plan: environment.compose(workspaceRoot).plan,
      planId: environment.planId,
      requirements: state.requirements,
      defaults: state.defaults,
      notes: state.notes
    }
  }

  const broadcastEnvState = (state: ReturnType<typeof envStateFor>): void => {
    const scope = currentWindowScope()
    const target = scope === undefined ? undefined : managedWindows.get(scope.windowId)
    if (target !== undefined && !target.window.isDestroyed()) {
      target.window.webContents.send(IPC_CHANNELS.envEvent, { type: 'state', state })
      return
    }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.envEvent, { type: 'state', state })
    }
  }

  handle(IPC_CHANNELS.envGetState, (_event, input: unknown) => {
    return envStateResultSchema.parse({ ok: true, data: envStateFor(envWorkspaceRoot(input)) })
  })

  // E5.1 / E17: the startup check. It measures the platform, uses the cached
  // probe records when the fingerprint is unchanged, and re-probes only when the
  // machine actually changed or nothing has been probed yet.
  handle(IPC_CHANNELS.envEnsure, async (_event, input: unknown) => {
    const workspaceRoot = envWorkspaceRoot(input)
    await environment.ensureFresh(workspaceRoot)
    const data = envStateFor(workspaceRoot)
    broadcastEnvState(data)
    return envStateResultSchema.parse({ ok: true, data })
  })

  handle(IPC_CHANNELS.envRefresh, async (_event, input: unknown) => {
    const workspaceRoot = envWorkspaceRoot(input)
    await environment.refresh(workspaceRoot)
    const data = envStateFor(workspaceRoot)
    broadcastEnvState(data)
    return envStateResultSchema.parse({ ok: true, data })
  })

  handle(IPC_CHANNELS.envCompose, (_event, input: unknown) => {
    const workspaceRoot = envWorkspaceRoot(input)
    // compose is pure; even when there is no plan it surfaces the health notes
    const data = envStateFor(workspaceRoot)
    return envStateResultSchema.parse({ ok: true, data })
  })

  // E15 "Pin for this project": a two-step write. The preview returns the exact
  // current/next file content; the apply must echo it back, and the service re-reads
  // the file before writing. Only the service's trusted active workspace is writable.
  handle(IPC_CHANNELS.envPinPreview, (_event, input: unknown) => {
    const parsed = envPinPreviewInputSchema.safeParse(input)
    if (!parsed.success) {
      return envPinPreviewResultSchema.parse({
        ok: false,
        error: { code: 'E-PIN-INVALID', message: 'The pin request is invalid.' }
      })
    }
    return environment.previewPin(parsed.data)
  })

  handle(IPC_CHANNELS.envPinApply, (_event, input: unknown) => {
    const parsed = envPinApplyInputSchema.safeParse(input)
    if (!parsed.success) {
      return envPinApplyResultSchema.parse({
        ok: false,
        error: { code: 'E-PIN-INVALID', message: 'The pin request is invalid.' }
      })
    }
    const result = environment.applyPin(parsed.data)
    if (!result.ok) return envPinApplyResultSchema.parse(result)
    const workspaceRoot = readWorkspace(database)?.path ?? null
    const data = envStateFor(workspaceRoot)
    broadcastEnvState(data)
    return envPinApplyResultSchema.parse({ ok: true, data: { plan: result.data, state: data } })
  })

  // E16 "Set default": a user preference, not a probe result. The service refuses a
  // row that never passed a probe or that is currently broken, so the composer can
  // never be steered towards an unproven runtime. A successful write re-composes and
  // broadcasts, because the preference changes the resolved toolchain for every E2
  // consumer at once.
  handle(IPC_CHANNELS.envSetDefaultRuntime, (_event, input: unknown) => {
    const parsed = envDefaultRuntimeInputSchema.safeParse(input)
    if (!parsed.success) {
      return envSetDefaultRuntimeResultSchema.parse({
        ok: false,
        error: { code: 'E-DEFAULT-INVALID', message: 'The default runtime request is invalid.' }
      })
    }
    const result = environment.setDefaultRuntime(parsed.data)
    if (!result.ok) return envSetDefaultRuntimeResultSchema.parse({ ok: false, error: result.error })
    const workspaceRoot = readWorkspace(database)?.path ?? null
    const data = envStateFor(workspaceRoot)
    broadcastEnvState(data)
    return envSetDefaultRuntimeResultSchema.parse({
      ok: true,
      data: { defaults: result.defaults, state: data }
    })
  })


  // E8.5 step 4: an install that reaches ready recomposes the active workspace's plan
  // and broadcasts it, so the Runtimes table and the status chips show the new runtime
  // immediately (the hydration merge re-reads the persisted toolchain rows).
  provisioning.setInstalledNotifier(() => {
    const workspaceRoot = readWorkspace(database)?.path ?? null
    broadcastEnvState(envStateFor(workspaceRoot))
  })

  // E4/E8: the toolchain catalog release surface. The config file is re-read on every
  // call, so dropping `catalog-config.json` into the app-data folder takes effect
  // without a restart. A config alone never makes a catalog trusted: `active` appears
  // only after the signed envelope verified against the PINNED key and was activated.
  const catalogStatusResult = () => {
    const loaded = loadCatalogConfig({ userData: app.getPath('userData'), appRoot: app.getAppPath() })
    const active = database.environment.activeCatalog()
    return envCatalogStatusResultSchema.parse({
      ok: true,
      data: {
        configured: loaded.config !== null,
        configPath: loaded.path,
        reason: loaded.reason,
        url: loaded.config?.url ?? null,
        keyId: loaded.config?.keyId ?? null,
        platform: `${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`,
        active: active === null
          ? null
          : {
              catalogVersion: active.catalogVersion,
              signedBy: active.signedBy,
              fetchedAt: active.fetchedAt,
              toolchains: active.toolchains
            },
        jobs: provisioning.listJobs(20)
      }
    })
  }
  handle(IPC_CHANNELS.envCatalogStatus, () => catalogStatusResult())
  handle(IPC_CHANNELS.languageToolchains, async event => {
    const data = await languageToolchains.list()
    const owner = managedByWebContents.get(event.sender.id)
    const scope = owner && setupScope(owner.id)
    const installed = scope ? projectSetup.installedLanguages(scope) : []
    const languages = data.languages.map(row => {
      const tool = installed.find(item => item.id === row.id)
      return tool ? { ...row, state: 'ready', version: tool.version, path: tool.path } : row
    })
    return languageToolchainListResultSchema.parse({ ok: true, data: { ...data, languages } })
  })
  handle(IPC_CHANNELS.languageInstall, async (_event, input: unknown) => {
    const parsed = languageInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return languageInstallResultSchema.parse({
        ok: false,
        error: { code: 'E-LANGUAGE-INVALID', message: 'That language request is invalid.' }
      })
    }
    const reason = await languageToolchains.install(parsed.data.id)
    return languageInstallResultSchema.parse({ ok: true, data: { started: reason === null, reason } })
  })
  handle(IPC_CHANNELS.languageCancelInstall, (_event, input: unknown) => {
    const parsed = languageInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return languageInstallResultSchema.parse({
        ok: false,
        error: { code: 'E-LANGUAGE-INVALID', message: 'That language request is invalid.' }
      })
    }
    const cancelled = languageToolchains.cancel(parsed.data.id)
    return languageInstallResultSchema.parse({
      ok: true,
      data: { started: false, reason: cancelled ? null : 'That install is not running.' }
    })
  })
  handle(IPC_CHANNELS.languageInstallMissing, async () => {
    const queued = await languageToolchains.installMissing()
    return languageInstallResultSchema.parse({
      ok: true,
      data: { started: queued > 0, reason: queued > 0 ? null : 'Every language with an automatic installer is already installed.' }
    })
  })
  handle(IPC_CHANNELS.languageOpenDownload, async (_event, input: unknown) => {
    const parsed = languageInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-LANGUAGE-INVALID', message: 'That language request is invalid.' } })
    }
    // Only the catalog's own pages may be opened; the renderer never supplies a URL.
    const url = languageDownloadUrl(parsed.data.id)
    if (url === null) {
      return emptyOkResultSchema.parse({ ok: false, error: { code: 'E-LANGUAGE-NO-PAGE', message: 'That language has no download page.' } })
    }
    await shell.openExternal(url)
    return emptyOkResultSchema.parse({ ok: true, data: {} })
  })
  handle(IPC_CHANNELS.languageSetAutoInstall, (_event, input: unknown) => {
    const parsed = languageAutoInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return languageAutoInstallResultSchema.parse({
        ok: false,
        error: { code: 'E-LANGUAGE-INVALID', message: 'That setting is invalid.' }
      })
    }
    return languageAutoInstallResultSchema.parse({ ok: true, data: { enabled: languageToolchains.setAutoInstall(parsed.data.enabled) } })
  })
  handle(IPC_CHANNELS.envCatalogRefresh, async () => {
    const loaded = loadCatalogConfig({ userData: app.getPath('userData'), appRoot: app.getAppPath() })
    if (loaded.config === null) {
      return envCatalogStatusResultSchema.parse({
        ok: false,
        error: { code: 'E-CATALOG-NOT-CONFIGURED', message: loaded.reason ?? 'No catalog configuration is present.' }
      })
    }
    try {
      const verified = await fetchSignedCatalog({
        url: loaded.config.url,
        pinnedPublicKeyPem: loaded.config.publicKeyPem
      })
      // Verified against the pinned key, so the repository activates it; every version
      // is retained for rollback (E4).
      database.environment.saveCatalog(verified.catalog)
      logMain('info', 'catalog_activated', { catalogVersion: verified.catalog.catalogVersion, keyId: loaded.config.keyId })
      return catalogStatusResult()
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-CATALOG-FAILED'
      logMain('warn', 'catalog_refresh_failed', { code })
      return envCatalogStatusResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : String(error) }
      })
    }
  })
  handle(IPC_CHANNELS.envInstall, (_event, input: unknown) => {
    const parsed = envInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return envInstallJobResultSchema.parse({
        ok: false,
        error: { code: 'E-INSTALL-INPUT', message: 'The install request is invalid.' }
      })
    }
    try {
      // Returns the persisted `planned` job immediately; the queue, consent and the
      // download keep running and progress is read through envInstallJobs.
      const { job } = provisioning.startInstall({ toolchainId: parsed.data.toolchainId, trigger: 'user' })
      return envInstallJobResultSchema.parse({ ok: true, data: job })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-INSTALL-FAILED'
      return envInstallJobResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : String(error) }
      })
    }
  })
  handle(IPC_CHANNELS.envInstallJobs, () =>
    envInstallJobsResultSchema.parse({ ok: true, data: provisioning.listJobs(20) })
  )
  handle(IPC_CHANNELS.envInstallCancel, (_event, input: unknown) => {
    const parsed = envInstallJobIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return envInstallJobResultSchema.parse({ ok: false, error: { code: 'E-INSTALL-INPUT', message: 'The install job id is invalid.' } })
    }
    try {
      return envInstallJobResultSchema.parse({ ok: true, data: provisioning.cancelInstall(parsed.data.jobId) })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-INSTALL-FAILED'
      return envInstallJobResultSchema.parse({ ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } })
    }
  })
  handle(IPC_CHANNELS.envInstallRetry, (_event, input: unknown) => {
    const parsed = envInstallJobIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return envInstallJobResultSchema.parse({ ok: false, error: { code: 'E-INSTALL-INPUT', message: 'The install job id is invalid.' } })
    }
    try {
      const { job } = provisioning.retryInstall(parsed.data.jobId)
      return envInstallJobResultSchema.parse({ ok: true, data: job })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-INSTALL-FAILED'
      return envInstallJobResultSchema.parse({ ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } })
    }
  })
  // Bundled setup retry: reruns the installer's own hydration after a failure. The
  // service dedupes concurrent runs and skips an already healthy version, so this
  // can never duplicate jobs or damage an existing runtime.
  handle(IPC_CHANNELS.envBundledSetupRetry, async () => {
    try {
      await provisioning.hydrateBundledRuntimes(bundledSetupDirectory(), new AbortController().signal)
      return envInstallJobsResultSchema.parse({ ok: true, data: provisioning.listJobs(20) })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'E-BUNDLED-FAILED'
      logMain('warn', 'bundled_setup_retry_failed', { code })
      return envInstallJobsResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : String(error) }
      })
    }
  })

  // A25 §25 — declarative (Tier 2) extension lifecycle. The service refuses VS Code
  // API packages and never executes extension code; the renderer only receives the
  // activation payload (sanitized language configurations and snippets).
  const runtimeWorkspace = (sender: Electron.WebContents) => {
    const scope = activeWorkspaceRuntime?.fromSender(sender)?.scope
    const root = scope?.workspace?.path
    const owner = BrowserWindow.fromWebContents(sender)
    const account = auth.currentUserId() ?? 'local'
    const current = () => !!root && !sender.isDestroyed() && (auth.currentUserId() ?? 'local') === account && scope?.workspace?.path === root && readWorkspaceTrustForPath(database, root) === 'trusted'
    if (!root || !owner || !current()) throw new Error('Open and trust a coding project before using its extension runtime.')
    return {owner, root, current, account}
  }
  handle(IPC_CHANNELS.remoteWorkspace, async (event,raw:unknown)=>{
    const input=remoteWorkspaceInputSchema.parse(raw)
    const {owner,root,current}=runtimeWorkspace(event.sender)
    const find=()=>current()?codeTerm.getState().sessions.find(s=>s.id===input.sessionId && s.createdBy==='user' && s.state==='running')?.remote:undefined
    const remote=find()
    if(!remote||remote.kind==='sftp')throw Error('Connect an SSH, WSL or container terminal in a trusted project first.')
    const label=remote.kind.toUpperCase()
    const base=remote.kind==='docker'||remote.kind==='podman'?'Container root · ':'~/'
    const active=()=>find()===remote
    const transfer: {vsix?:Awaited<ReturnType<typeof readSshVsix>>}={}
    let review=''
    if(input.installVsix){
      const pick=await dialog.showOpenDialog(owner,{
        title:'Choose a VSIX for '+label,filters:[{name:'VSIX extension',extensions:['vsix']}],properties:['openFile']
      })
      if(pick.canceled || !pick.filePaths[0] || !active())return false
      transfer.vsix=await readSshVsix(pick.filePaths[0])
      if(!active())return false
      review='Upload and install '+basename(pick.filePaths[0])+' ('+transfer.vsix.bytes.length+' bytes) on '+remote.target+'?\nSHA-256 '+transfer.vsix.sha256+'\nThe extension can execute code as the remote user and stays installed for future sessions.\n\n'
    }
    const answer=await dialog.showMessageBox(owner,{
      type:'question',title:'Remote workspace',message:'Start extensions and debugging on '+remote.target+'?',
      detail:review+label+' project: '+base+input.path.join('/')+'\n\nOnly continue for a trusted project and host. The server, extensions, terminal and debugger run under the remote account. Save your remote drafts first. This opens a separate view of saved files.',
      buttons:['Cancel',input.installVsix?'Install on server and open':'Open '+label+' workspace'],cancelId:0,defaultId:0
    })
    if(answer.response!==1 || !active())return false
    await openExtensionWorkspace(owner,root,active,{},{
      remote,path:input.path,...transfer,knownHosts:join(app.getPath('userData'),'ssh_known_hosts')
    })
    return true
  })
  handle(IPC_CHANNELS.extOpenWorkbench, async (event, input: unknown) => {
    const request = z.object({
      action: z.enum(['list', 'python', 'select', 'run', 'install', 'uninstall', 'commands', 'invoke', 'format', 'workspace', 'closeDock']),
      dockId: z.string().uuid().optional(),
      value: z.string().max(4096).optional(),
      commandId: z.string().min(1).max(512).optional(),
      editorFile: z.string().min(1).max(4096).optional()
    }).strict().parse(input)
    if (request.action === 'closeDock') {
      const owner = BrowserWindow.fromWebContents(event.sender)
      if (!owner || !request.dockId) throw Error('Missing extension panel.')
      await closeExtensionDock(owner, request.dockId)
      return []
    }
    if (request.dockId && request.action !== 'invoke') throw Error('Choose an installed sidebar view.')
    if (request.action === 'list') {
      const folder = activeWorkspaceRuntime?.fromSender(event.sender)?.scope.workspace?.path
      if (!folder) return []
      return runtimePackages()
    }
    const {owner, root, current, account} = runtimeWorkspace(event.sender)
    const env = getChildEnv() ?? process.env
    if(request.action==='workspace'){
      await openExtensionWorkspace(owner,root,current,env,undefined,account)
      return []
    }
    if (request.action === 'uninstall') {
      await uninstallRuntimePackage(request.value ?? '', env)
      if (!current()) throw new Error('The project changed. Reopen Extensions to view the current package list.')
      return runtimePackages()
    }
    if (request.action === 'install') {
      const choice = await dialog.showOpenDialog(owner, {title: 'Install runtime extension', filters: [{name: 'VSIX extension', extensions: ['vsix']}], properties: ['openFile']})
      if (choice.canceled) return []
      if (!current() || !choice.filePaths[0]?.toLowerCase().endsWith('.vsix')) throw new Error('The workspace or package changed.')
      await extensions.installLocalRuntime(choice.filePaths[0], async (archive, expected) => {
        if (!current()) throw new Error('The project changed during review.')
        const answer = await dialog.showMessageBox(owner, {
          type: 'warning', title: 'Install in extension host', message: expected.id + ' · ' + expected.version,
          detail: 'Only install packages from publishers you trust. This host can run extension code with your user permissions. The selected package is installed for the local extension host across projects.',
          buttons: ['Cancel', 'Install in host'], cancelId: 0, defaultId: 0
        })
        if (answer.response !== 1) throw new Error('Installation cancelled.')
        if (!current()) throw new Error('The project changed during review.')
        await installRuntimePackage(archive, env, expected)
      })
      if (!current()) throw new Error('The project changed during installation.')
    }
    let panelActions: string[] | undefined
    if (request.action === 'commands' || request.action === 'invoke') {
      const pkg = (await runtimePackages()).find(pkg => pkg.id === request.value)
      if (!pkg) throw new Error('Choose an installed extension.')
      if (request.dockId) {
        const view = pkg.sidebarViews?.find(item => item.id + '.focus' === request.commandId)
        if (!view) throw Error('This extension does not provide the selected sidebar view.')
        panelActions = view.actions
      }
      if (!current()) throw new Error('Reopen Extensions in the current project.')
    }
    return request.action === 'install' ? runtimePackages() : extensionTool(owner, root, current, env, request, extensionHost, panelActions, account)
  })
  handle(IPC_CHANNELS.extState, () => {
    try {
      return extensionsStateResultSchema.parse({ ok: true, data: extensions.state() })
    } catch (error) {
      logMain('warn', 'extensions_state_failed', {})
      return extensionsStateResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-STATE') })
    }
  })
  handle(IPC_CHANNELS.extSearch, async (_event, input: unknown) => {
    const parsed = extensionSearchInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionSearchResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The search query is invalid.' } })
    }
    try {
      return extensionSearchResultSchema.parse({ ok: true, data: await extensions.search(parsed.data) })
    } catch (error) {
      return extensionSearchResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-NETWORK') })
    }
  })
  handle(IPC_CHANNELS.extCatalogDetail, async (_event, input: unknown) => {
    const parsed = extensionCatalogDetailInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionCatalogDetailResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The catalog request is invalid.' } })
    }
    try {
      return extensionCatalogDetailResultSchema.parse({ ok: true, data: await extensions.catalogDetail(parsed.data) })
    } catch (error) {
      return extensionCatalogDetailResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-NETWORK') })
    }
  })
  handle(IPC_CHANNELS.extInstallVsix, async (event) => {
    const selectedRoot = activeWorkspaceRuntime?.fromSender(event.sender)?.scope.workspace?.path
    try {
      // E2E seam (same pattern as OPENASSIST_E2E_PICK_FOLDER): a native OS file
      // picker cannot be driven by Playwright, so a test run pins the VSIX path.
      // Only the picker is replaced — extraction, manifest validation, the registry
      // row and the permission review all stay the production path.
      const e2eFile = process.env.OPENASSIST_E2E === '1'
        ? process.env.OPENASSIST_E2E_PICK_VSIX
        : undefined
      let file: string | undefined
      if (e2eFile !== undefined && e2eFile.length > 0) {
        if (e2eVsixQueue === null) e2eVsixQueue = e2eFile.split(';').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
        file = e2eVsixQueue.shift()
      } else {
        const owner = BrowserWindow.fromWebContents(event.sender)
        if (!owner || owner.isDestroyed()) throw new Error('Reopen Extensions in the project window and try again.')
        const options = {
          title: 'Install extension package',
          properties: ['openFile' as const],
          filters: [{ name: 'VSIX extension packages', extensions: ['vsix'] }]
        }
        const picked = await dialog.showOpenDialog(owner, options)
        file = picked.canceled ? undefined : picked.filePaths[0]
      }
      if (file === undefined) {
        return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-CANCELLED', message: 'No package was selected.' } })
      }
      if (!file.toLowerCase().endsWith('.vsix')) throw new Error('Select an extension package with the .vsix file extension.')
      if (selectedRoot !== activeWorkspaceRuntime?.fromSender(event.sender)?.scope.workspace?.path) {
        throw new Error('The project changed while selecting the extension. Open Extensions in the intended project and try again.')
      }
      try {
        return extensionInstallResultSchema.parse({ ok: true, data: { extension: await extensions.installFromVsixArchive(file, 'vsix') } })
      } catch (error) {
        if (!(error instanceof ExtensionError) || error.code !== 'E-EXT-VSCODE-API') throw error
        const { root, current } = runtimeWorkspace(event.sender)
        if (selectedRoot !== root) throw new Error('The project changed during installation.')
        await extensions.installLocalRuntime(file, async (archive, expected) => {
          if (!current()) throw new Error('The project changed during review.')
          await installRuntimePackage(archive, getChildEnv() ?? process.env, expected)
        })
        if (!current()) throw new Error('The project changed during installation. Reopen Extensions to view the installed package.')
        return extensionInstallResultSchema.parse({ok: true, data: {runtimeInstalled: true, packageFile: basename(file)}})
      }
    } catch (error) {
      logMain('warn', 'extension_install_failed', { source: 'vsix' })
      return extensionInstallResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-INSTALL') })
    }
  })
  handle(IPC_CHANNELS.extInstallRegistry, async (_event, input: unknown) => {
    const parsed = extensionRegistryInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The registry install request is invalid.' } })
    }
    try {
      const extension = await extensions.installFromRegistry(parsed.data.namespace, parsed.data.name, parsed.data.version)
      return extensionInstallResultSchema.parse({ ok: true, data: { extension } })
    } catch (error) {
      logMain('warn', 'extension_install_failed', { source: 'open-vsx' })
      return extensionInstallResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-INSTALL') })
    }
  })
  handle(IPC_CHANNELS.extReviewRegistry, async (event, input: unknown) => {
    const parsed = extensionRegistryInstallInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionInstallReviewResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The registry review request is invalid.' } })
    }
    try {
      const review = await extensions.reviewRegistryInstall(parsed.data.namespace, parsed.data.name, parsed.data.version, true)
      installReviewOwners.set(review.token, review.tier === 'runtime' ? {sender: event.sender.id, root: runtimeWorkspace(event.sender).root} : {sender: event.sender.id})
      return extensionInstallReviewResultSchema.parse({ ok: true, data: review })
    } catch (error) {
      logMain('warn', 'extension_review_failed', { source: 'open-vsx' })
      return extensionInstallReviewResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-REVIEW') })
    }
  })
  handle(IPC_CHANNELS.extInstallReviewed, async (event, input: unknown) => {
    const parsed = extensionInstallReviewedInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The installation review is invalid.' } })
    }
    const owner = installReviewOwners.get(parsed.data.token)
    if (owner?.sender !== event.sender.id) {
      return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-REVIEW', message: 'That installation review belongs to another window or expired.' } })
    }
    installReviewOwners.delete(parsed.data.token)
    try {
      const extension = await extensions.installReviewed(parsed.data.token, async (archive, expected) => {
        if (runtimeWorkspace(event.sender).root !== owner.root) throw new Error('The project changed. Review this extension again.')
        await installRuntimePackage(archive, getChildEnv() ?? process.env, expected)
      })
      return extensionInstallResultSchema.parse({ok: true, data: extension ? {extension} : {runtimeInstalled: true}})
    } catch (error) {
      logMain('warn', 'extension_install_failed', { source: 'open-vsx', reviewed: true })
      return extensionInstallResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-INSTALL') })
    }
  })
  handle(IPC_CHANNELS.extCheckUpdates, async () => {
    try {
      return extensionUpdatesResultSchema.parse({ ok: true, data: { updates: await extensions.checkUpdates() } })
    } catch (error) {
      return extensionUpdatesResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-NETWORK') })
    }
  })
  handle(IPC_CHANNELS.extUpdate, async (_event, input: unknown) => {
    const parsed = extensionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The extension request is invalid.' } })
    }
    try {
      return extensionInstallResultSchema.parse({ ok: true, data: { extension: await extensions.update(parsed.data.id) } })
    } catch (error) {
      logMain('warn', 'extension_update_failed', {})
      return extensionInstallResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-INSTALL') })
    }
  })
  handle(IPC_CHANNELS.extReviewUpdate, async (event, input: unknown) => {
    const parsed = extensionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionInstallReviewResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The update review request is invalid.' } })
    }
    try {
      const review = await extensions.reviewRegistryUpdate(parsed.data.id)
      installReviewOwners.set(review.token, review.tier === 'runtime' ? {sender: event.sender.id, root: runtimeWorkspace(event.sender).root} : {sender: event.sender.id})
      return extensionInstallReviewResultSchema.parse({ ok: true, data: review })
    } catch (error) {
      logMain('warn', 'extension_update_review_failed', {})
      return extensionInstallReviewResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-REVIEW') })
    }
  })
  handle(IPC_CHANNELS.extRollbackUpdate, async (_event, input: unknown) => {
    const parsed = extensionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionInstallResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The rollback request is invalid.' } })
    }
    try {
      return extensionInstallResultSchema.parse({ ok: true, data: { extension: await extensions.rollbackUpdate(parsed.data.id) } })
    } catch (error) {
      logMain('warn', 'extension_rollback_failed', {})
      return extensionInstallResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-ROLLBACK') })
    }
  })

  /**
   * Milestone 41 / Session H: Tier 1 extension code runs in a disposable utility
   * process owned by the calling WINDOW. A contributed view and its configuration
   * never bleed across projects; the per-window host instance is created by the
   * workspace session factory below.
   */
  const stopExtensionHostsEverywhere = async (id: string): Promise<void> => {
    const states = activeWorkspaceRuntime?.list() ?? []
    await Promise.allSettled(states.map(async (state) => {
      await state.services?.extensionHost.stop(id)
    }))
  }
  handle(IPC_CHANNELS.extHostStatus, () => extensionHostStatusResultSchema.parse({ ok: true, data: extensionHost.status() }))
  handle(IPC_CHANNELS.extPermissions, async (_event, input: unknown) => {
    const parsed = extensionPermissionsInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionHostStatusResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The permission request is invalid.' } })
    }
    try {
      // Revoking while the extension runs stops it first: the grant is the boundary.
      await stopExtensionHostsEverywhere(parsed.data.id)
      extensions.setPermissions(parsed.data.id, parsed.data.permissions)
      return extensionHostStatusResultSchema.parse({ ok: true, data: extensionHost.statusFor(parsed.data.id) })
    } catch (error) {
      return extensionHostStatusResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-UNKNOWN') })
    }
  })
  handle(IPC_CHANNELS.extHostActivate, async (_event, input: unknown) => {
    const parsed = extensionHostActionInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionHostStatusResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The activation request is invalid.' } })
    }
    try {
      return extensionHostStatusResultSchema.parse({ ok: true, data: await extensionHost.start(parsed.data.id, parsed.data.reason ?? null) })
    } catch (error) {
      return extensionHostStatusResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-ACTIVATION') })
    }
  })
  handle(IPC_CHANNELS.extHostDeactivate, async (_event, input: unknown) => {
    const parsed = extensionHostStopInputSchema.safeParse(input ?? {})
    if (!parsed.success) {
      return extensionHostStatusResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The stop request is invalid.' } })
    }
    try {
      return extensionHostStatusResultSchema.parse({ ok: true, data: await extensionHost.stop(parsed.data.id) })
    } catch (error) {
      return extensionHostStatusResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-UNKNOWN') })
    }
  })
  handle(IPC_CHANNELS.extHostCommand, async (_event, input: unknown) => {
    const parsed = extensionHostCommandInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionHostCommandResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The command request is invalid.' } })
    }
    try {
      const value = parsed.data.id === undefined
        ? await extensionHost.invoke(parsed.data.command, parsed.data.args ?? [])
        : await extensionHost.invokeFor(parsed.data.id, parsed.data.command, parsed.data.args ?? [])
      return extensionHostCommandResultSchema.parse({ ok: true, data: { value } })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-COMMAND'
      return extensionHostCommandResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : 'The command failed.' }
      })
    }
  })

  // Session J: output channels, real user prompts and contributed webviews. All are
  // owned by the sender's window service bundle, so another project cannot answer or
  // read them.
  handle(IPC_CHANNELS.extOutputState, () => {
    return extensionOutputStateResultSchema.parse({ ok: true, data: extensionHost.outputState() })
  })
  handle(IPC_CHANNELS.extDocumentPublish, async (_event, input: unknown) => {
    await extensionHost.publishDocument(extensionDocumentEventSchema.parse(input))
  })
  handle(IPC_CHANNELS.extDocumentRespond, (_event, input: unknown) => {
    const parsed = extensionDocumentResponseSchema.safeParse(input)
    if (!parsed.success) throw new Error('Invalid editor document response.')
    extensionHost.respondDocument(parsed.data)
  })
  handle(IPC_CHANNELS.extUiRespond, async (_event, input: unknown) => {
    const parsed = extensionUiResponseInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The prompt answer is invalid.' } })
    }
    try {
      extensionHost.respondUi(parsed.data)
      return extensionMutationResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return extensionMutationResultSchema.parse({
        ok: false,
        error: {
          code: typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-UI',
          message: error instanceof Error ? error.message : 'The prompt answer was refused.'
        }
      })
    }
  })
  handle(IPC_CHANNELS.extUiValidate, async (_event, input: unknown) => {
    const parsed = extensionUiValidationInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionUiValidationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The validation request is invalid.' } })
    }
    try {
      return extensionUiValidationResultSchema.parse({ ok: true, data: await extensionHost.validateUi(parsed.data) })
    } catch (error) {
      return extensionUiValidationResultSchema.parse({
        ok: false,
        error: {
          code: typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-UI',
          message: error instanceof Error ? error.message : 'Validation failed.'
        }
      })
    }
  })
  handle(IPC_CHANNELS.extWebviewOpen, async (_event, input: unknown) => {
    const parsed = extensionWebviewInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionWebviewOpenResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The webview request is invalid.' } })
    }
    try {
      return extensionWebviewOpenResultSchema.parse({
        ok: true,
        data: await extensionHost.openWebview(parsed.data.id, parsed.data.viewId)
      })
    } catch (error) {
      return extensionWebviewOpenResultSchema.parse({
        ok: false,
        error: {
          code: typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-WEBVIEW',
          message: error instanceof Error ? error.message : 'The webview could not be opened.'
        }
      })
    }
  })
  handle(IPC_CHANNELS.extWebviewClose, async (_event, input: unknown) => {
    const parsed = extensionWebviewInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The webview request is invalid.' } })
    }
    try {
      extensionHost.closeWebview(parsed.data.id, parsed.data.viewId)
      return extensionMutationResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return extensionMutationResultSchema.parse({
        ok: false,
        error: {
          code: typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-WEBVIEW',
          message: error instanceof Error ? error.message : 'The webview could not be closed.'
        }
      })
    }
  })
  handle(IPC_CHANNELS.extWebviewMessage, async (_event, input: unknown) => {
    const parsed = extensionWebviewMessageInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The webview message is invalid.' } })
    }
    try {
      extensionHost.receiveWebviewMessage(parsed.data.id, parsed.data.viewId, parsed.data.payload)
      return extensionMutationResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return extensionMutationResultSchema.parse({
        ok: false,
        error: {
          code: typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-WEBVIEW',
          message: error instanceof Error ? error.message : 'The webview message was refused.'
        }
      })
    }
  })

  // Session F: contributed UI. Icons are read from INSIDE the installed package and
  // returned as data URLs; tree nodes come from the real provider in the host.
  handle(IPC_CHANNELS.extReadAsset, async (_event, input: unknown) => {
    const parsed = extensionAssetInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionAssetResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The asset request is invalid.' } })
    }
    try {
      return extensionAssetResultSchema.parse({ ok: true, data: await extensions.readAsset(parsed.data.id, parsed.data.path) })
    } catch (error) {
      logMain('warn', 'extension_asset_failed', {})
      return extensionAssetResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-SOURCE') })
    }
  })
  handle(IPC_CHANNELS.extTreeGet, async (_event, input: unknown) => {
    const parsed = extensionTreeInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionTreeResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The tree request is invalid.' } })
    }
    try {
      const tree = await extensionHost.getTree(parsed.data.id, parsed.data.viewId, parsed.data.parentHandle ?? null)
      return extensionTreeResultSchema.parse({
        ok: true,
        data: { id: parsed.data.id, viewId: parsed.data.viewId, generation: tree.generation, nodes: tree.nodes }
      })
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-EXT-TREE'
      return extensionTreeResultSchema.parse({
        ok: false,
        error: { code, message: error instanceof Error ? error.message : 'The tree request failed.' }
      })
    }
  })

  // Session F: package-declared configuration. Only declared keys can be written, and
  // only with the declared type/range. A running host receives the new snapshot live.
  const configurationInput = (input: unknown): { id: string; workspaceId: string | null } | null => {
    const parsed = extensionConfigurationInputSchema.safeParse(input)
    return parsed.success ? { id: parsed.data.id, workspaceId: parsed.data.workspaceId ?? null } : null
  }
  /**
   * A workspace-scoped extension setting may only address the CALLER's current
   * workspace. The provided id is therefore matched against the sender's real
   * project row, not trusted as authority.
   */
  const ownsConfigurationWorkspace = (workspaceId: string | null): boolean => {
    if (workspaceId === null) return true
    const workspace = readWorkspace(database)
    if (workspace === null) return false
    return database.code.getByPath(workspace.path)?.id === workspaceId
  }
  const pushConfiguration = (id: string, workspaceId: string | null): void => {
    try {
      extensionHost.configure(id, extensions.configuration(id, workspaceId).values)
    } catch {
      // A stopped host has nothing to update; the next activation reads the snapshot.
    }
  }
  handle(IPC_CHANNELS.extConfigGet, (_event, input: unknown) => {
    const target = configurationInput(input)
    if (target === null) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The configuration request is invalid.' } })
    }
    if (!ownsConfigurationWorkspace(target.workspaceId)) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-WORKSPACE', message: 'That setting belongs to another project window.' } })
    }
    try {
      return extensionConfigurationResultSchema.parse({ ok: true, data: extensions.configuration(target.id, target.workspaceId) })
    } catch (error) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-CONFIG') })
    }
  })
  handle(IPC_CHANNELS.extConfigSet, (_event, input: unknown) => {
    const parsed = extensionConfigurationSetInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The configuration request is invalid.' } })
    }
    if (!ownsConfigurationWorkspace(parsed.data.workspaceId ?? null)) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-WORKSPACE', message: 'That setting belongs to another project window.' } })
    }
    try {
      const configuration = extensions.setConfiguration(parsed.data.id, parsed.data.key, parsed.data.value, parsed.data.workspaceId ?? null)
      pushConfiguration(parsed.data.id, parsed.data.workspaceId ?? null)
      return extensionConfigurationResultSchema.parse({ ok: true, data: configuration })
    } catch (error) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-CONFIG') })
    }
  })
  handle(IPC_CHANNELS.extConfigReset, (_event, input: unknown) => {
    const parsed = extensionConfigurationResetInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The configuration request is invalid.' } })
    }
    if (!ownsConfigurationWorkspace(parsed.data.workspaceId ?? null)) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: { code: 'E-EXT-WORKSPACE', message: 'That setting belongs to another project window.' } })
    }
    try {
      const configuration = extensions.resetConfiguration(parsed.data.id, parsed.data.key, parsed.data.workspaceId ?? null)
      pushConfiguration(parsed.data.id, parsed.data.workspaceId ?? null)
      return extensionConfigurationResultSchema.parse({ ok: true, data: configuration })
    } catch (error) {
      return extensionConfigurationResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-CONFIG') })
    }
  })

  // Milestone 40: the renderer asks for the TEXT of one activated grammar when a
  // language is first used. The service re-checks the extension id, the scope and the
  // real path, so this endpoint cannot be used to read arbitrary files.
  handle(IPC_CHANNELS.extReadGrammar, async (_event, input: unknown) => {
    const parsed = extensionGrammarInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionGrammarResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The grammar request is invalid.' } })
    }
    try {
      return extensionGrammarResultSchema.parse({ ok: true, data: await extensions.readGrammar(parsed.data.id, parsed.data.scopeName) })
    } catch (error) {
      logMain('warn', 'extension_grammar_failed', {})
      return extensionGrammarResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-SOURCE') })
    }
  })

  handle(IPC_CHANNELS.extSetEnabled, async (_event, input: unknown) => {
    const parsed = extensionEnabledInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The extension request is invalid.' } })
    }
    try {
      if (!parsed.data.enabled) await stopExtensionHostsEverywhere(parsed.data.id)
      extensions.setEnabled(parsed.data.id, parsed.data.enabled)
      return extensionMutationResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return extensionMutationResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-UNKNOWN') })
    }
  })
  handle(IPC_CHANNELS.extUninstall, async (_event, input: unknown) => {
    const parsed = extensionIdInputSchema.safeParse(input)
    if (!parsed.success) {
      return extensionMutationResultSchema.parse({ ok: false, error: { code: 'E-EXT-INPUT', message: 'The extension request is invalid.' } })
    }
    try {
      await stopExtensionHostsEverywhere(parsed.data.id)
      await extensions.uninstall(parsed.data.id)
      return extensionMutationResultSchema.parse({ ok: true, data: {} })
    } catch (error) {
      return extensionMutationResultSchema.parse({ ok: false, error: extensionFailure(error, 'E-EXT-UNKNOWN') })
    }
  })

  handle(IPC_CHANNELS.envVerify, async () => {
    const workspaceRoot = readWorkspace(database)?.path ?? null
    if (workspaceRoot === null) {
      return envVerifyResultSchema.parse({
        ok: false,
        error: {
          code: 'E-VERIFY-NO-WORKSPACE',
          message: 'Open a workspace before verifying that its environment is shared.'
        }
      })
    }
    try {
      const composed = environment.compose(workspaceRoot)
      const verification = await verifyEnvironmentPlan({
        plan: composed.plan,
        composedEnv: composed.env,
        providers: spawnEnvironmentProviders
      })
      return envVerifyResultSchema.parse({
        ok: true,
        data: { ...verification, workspaceRoot, persistedAt: environment.planPersistedAt }
      })
    } catch (error) {
      return envVerifyResultSchema.parse({
        ok: false,
        error: {
          code: 'E-VERIFY-FAILED',
          message: `The environment could not be verified: ${error instanceof Error ? error.message : String(error)}`
        }
      })
    }
  })

  // E11 system exposure. The renderer may only ask for a preview of one action and
  // then apply the exact before/after/commands it was shown; the service refuses a
  // stale preview. This is USER scope only (HKCU Path / login profile).
  handle(IPC_CHANNELS.envExposureStatus, () => systemExposure.status())
  handle(IPC_CHANNELS.envExposurePreview, async (_event, input: unknown) => {
    const action = typeof input === 'object' && input !== null && 'action' in input
      ? (input as { action?: unknown }).action
      : null
    if (action !== 'enable' && action !== 'disable') {
      return envExposurePreviewResultSchema.parse({
        ok: false,
        error: { code: 'E-EXPOSURE-INPUT', message: 'Choose whether to enable or undo system exposure.' }
      })
    }
    return await systemExposure.preview(action)
  })
  handle(IPC_CHANNELS.envExposureApply, async (_event, input: unknown) => {
    try {
      const result = await systemExposure.apply(input as EnvExposureApplyInput)
      // E25: the user consented to a user-scope environment change (HKCU Path / login
      // profile), so the consent gets a durable decision row under its real category —
      // not `system_change`, and never a silent side effect. The exposure dialog is the
      // explicit confirmation (exact before/after/commands); the action is undoable via
      // the same dialog, so the record says `confirmed · user`.
      if (result.ok) {
        const action = typeof input === 'object' && input !== null && 'action' in input
          ? (input as { action?: unknown }).action
          : null
        if (action === 'enable' || action === 'disable') {
          try {
            database.permissions.recordDecision({
              runId: null,
              category: 'env.system_change',
              target: `environment.exposure:${action}`,
              tier: 'medium',
              ruleId: 'env.system_change:exposure',
              outcome: 'confirmed',
              decidedBy: 'user',
              grantScope: null,
              expiresAt: null,
              now: Date.now()
            })
          } catch (recordError) {
            // A trace failure must never roll back a completed, consented change;
            // the write already happened, so only the audit row would be lost.
            logMain('warn', 'exposure_decision_record_failed', {
              message: recordError instanceof Error ? recordError.message : String(recordError)
            })
          }
        }
      }
      return result
    } catch (error) {
      return envExposureApplyResultSchema.parse({
        ok: false,
        error: {
          code: 'E-EXPOSURE-FAILED',
          message: `The exposure change failed: ${error instanceof Error ? error.message : String(error)}`
        }
      })
    }
  })

  // E18 auto-repair. Scan persists plans (result `planned`, no consent); apply
  // requires the exact plan hash the renderer saw, and only SXCLAW-owned fixes are
  // automatic. A plan that needs a download is recorded but refused, honestly,
  // because this build has no provisioner.
  const repairError = (error: unknown): { code: string; message: string } => {
    if (error instanceof RepairError) return { code: error.code, message: error.message }
    return {
      code: 'E-REPAIR-FAILED',
      message: error instanceof Error ? error.message : 'The repair operation failed.'
    }
  }
  handle(IPC_CHANNELS.envRepairScan, async () => {
    try {
      return envRepairReportResultSchema.parse({ ok: true, data: await environmentRepair.scan() })
    } catch (error) {
      return envRepairReportResultSchema.parse({ ok: false, error: repairError(error) })
    }
  })
  handle(IPC_CHANNELS.envRepairApply, async (_event, input: unknown) => {
    const parsed = envRepairApplyInputSchema.safeParse(input)
    if (!parsed.success) {
      return envRepairApplyResultSchema.parse({
        ok: false,
        error: { code: 'E-REPAIR-INPUT', message: 'Choose a repair from the list that was just scanned.' }
      })
    }
    try {
      return envRepairApplyResultSchema.parse({ ok: true, data: await environmentRepair.apply(parsed.data) })
    } catch (error) {
      return envRepairApplyResultSchema.parse({ ok: false, error: repairError(error) })
    }
  })
  handle(IPC_CHANNELS.envRepairApplyAll, async () => {
    try {
      return envRepairApplyAllResultSchema.parse({ ok: true, data: await environmentRepair.applyAll() })
    } catch (error) {
      return envRepairApplyAllResultSchema.parse({ ok: false, error: repairError(error) })
    }
  })
  handle(IPC_CHANNELS.envRepairHistory, () => {
    try {
      return envRepairHistoryResultSchema.parse({ ok: true, data: environmentRepair.history() })
    } catch (error) {
      return envRepairHistoryResultSchema.parse({ ok: false, error: repairError(error) })
    }
  })

  // When sign-in is not configured (no Supabase creds, or E2E), report it so the
  // gate offers the local-only "Continue offline" path instead of a dead sign-in
  // form — the local-first app must never be bricked by absent credentials.
  handle(IPC_CHANNELS.authGetStatus, (): AuthStatusResult =>
    isSupabaseConfigured
      ? auth.status()
      : authStatusResultSchema.parse({
          ok: false,
          error: { code: 'not-configured', message: 'Sign-in is not configured on this build.' }
        })
  )
  handle(
    IPC_CHANNELS.authSignInWithGoogle,
    (): Promise<AuthStatusResult> => auth.signInWithGoogle()
  )
  handle(
    IPC_CHANNELS.authSignInWithPassword,
    (_event, payload: unknown): Promise<AuthPasswordResult> => {
      const parsed = authCredentialsSchema.safeParse(payload)
      if (!parsed.success) {
        return Promise.resolve({
          ok: false,
          error: { code: 'invalid-input', message: 'Enter a valid email and a password of at least 8 characters.' }
        })
      }
      return auth.signInWithPassword(parsed.data.email, parsed.data.password)
    }
  )
  handle(
    IPC_CHANNELS.authSignUpWithPassword,
    (_event, payload: unknown): Promise<AuthPasswordResult> => {
      const parsed = authCredentialsSchema.safeParse(payload)
      if (!parsed.success) {
        return Promise.resolve({
          ok: false,
          error: { code: 'invalid-input', message: 'Enter a valid email and a password of at least 8 characters.' }
        })
      }
      return auth.signUpWithPassword(parsed.data.email, parsed.data.password, parsed.data.username, parsed.data.signupMethod)
    }
  )
  handle(IPC_CHANNELS.authSignOut, (): Promise<AuthStatusResult> => auth.signOut())
  const invalidEmail = (): Promise<AuthActionResult> => Promise.resolve({
    ok: false,
    error: { code: 'invalid-email', message: 'Enter a valid email address.' }
  })
  handle(IPC_CHANNELS.authResendConfirmation, (_event, payload: unknown): Promise<AuthActionResult> => {
    const parsed = authEmailInputSchema.safeParse(payload)
    return parsed.success ? auth.resendConfirmation(parsed.data.email) : invalidEmail()
  })
  handle(IPC_CHANNELS.authRequestPasswordReset, (_event, payload: unknown): Promise<AuthActionResult> => {
    const parsed = authEmailInputSchema.safeParse(payload)
    return parsed.success ? auth.requestPasswordReset(parsed.data.email) : invalidEmail()
  })
  handle(IPC_CHANNELS.authVerifyEmailOtp, (_event, payload: unknown): Promise<AuthPasswordResult> => {
    const parsed = authOtpVerifySchema.safeParse(payload)
    if (!parsed.success) {
      return Promise.resolve({
        ok: false,
        error: { code: 'invalid-otp', message: 'Enter the numeric code from your email.' }
      })
    }
    return auth.verifyEmailOtp(parsed.data.email, parsed.data.token)
  })
  handle(IPC_CHANNELS.authStartPasswordReset, (_event, payload: unknown): Promise<AuthActionResult> => {
    const parsed = authEmailInputSchema.safeParse(payload)
    return parsed.success ? auth.startPasswordReset(parsed.data.email) : invalidEmail()
  })
  handle(IPC_CHANNELS.authConfirmPasswordReset, (_event, payload: unknown): Promise<AuthPasswordResult> => {
    const parsed = authPasswordResetConfirmSchema.safeParse(payload)
    if (!parsed.success) {
      return Promise.resolve({
        ok: false,
        error: { code: 'invalid-otp', message: 'Enter the numeric code from your email and a password of at least 8 characters.' }
      })
    }
    return auth.confirmPasswordReset(parsed.data.email, parsed.data.token, parsed.data.password)
  })
  handle(IPC_CHANNELS.authChangeEmail, (_event, payload: unknown): Promise<AuthActionResult> => {
    const parsed = authEmailInputSchema.safeParse(payload)
    return parsed.success ? auth.changeEmail(parsed.data.email) : invalidEmail()
  })

  handle(
    IPC_CHANNELS.profileGet,
    (): UserProfileResult => profile.get({ displayName: auth.currentDisplayName(), signup: auth.isSignupSession() })
  )
  handle(
    IPC_CHANNELS.profileUpdate,
    (_event, payload: unknown): UserProfileResult =>
      profile.updateFromWindow(payload, { displayName: auth.currentDisplayName() })
  )

  handle(IPC_CHANNELS.appCopyText, async (_event, text: unknown) => {
    if (typeof text !== 'string' || text.length > 4_194_304) return false
    await clipboard.writeText(text)
    return true
  })
  handle(IPC_CHANNELS.appGetInfo, (): AppInfoResult => {
    const platform = platformSchema.safeParse(process.platform)

    if (!platform.success) {
      return {
        ok: false,
        error: {
          code: 'E-APP-UNSUPPORTED-PLATFORM',
          message: 'This operating system is not supported.'
        }
      }
    }

    return appInfoResultSchema.parse({
      ok: true,
      data: {
        name: app.getName(),
        version: app.getVersion(),
        platform: platform.data,
        isPackaged: app.isPackaged
      }
    })
  })

  handle(IPC_CHANNELS.preferencesGetShell, (): ShellPreferencesResult =>
    getShellPreferences(database)
  )

  handle(IPC_CHANNELS.providersList, (): ProvidersResult => {
    void providerRegistry.refreshStale().catch(() => undefined)
    try {
      return providersResultSchema.parse({
        ok: true,
        data: database.providers.list().map((record) => toProvider(record, database))
      })
    } catch {
      return {
        ok: false,
        error: { code: 'E-PROVIDER-LIST', message: 'Providers could not be loaded.' }
      }
    }
  })

  handle(
    IPC_CHANNELS.providersCreate,
    async (_event, input: unknown): Promise<ProviderResult> => {
      const parsed = createProviderSchema.safeParse(input)
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-INVALID', message: parsed.error.issues[0]?.path[0] === 'baseUrl' ? providerAddressMessage : 'Provider settings are invalid.' }
        }
      }

      try {
        const provider = await providerRegistry.create(parsed.data)
        void providerRegistry.refreshStale().catch(() => undefined)
        return providerResultSchema.parse({ ok: true, data: toProvider(provider, database) })
      } catch {
        return {
          ok: false,
          error: {
            code: 'E-PROVIDER-SAVE',
            message: 'Provider could not be saved securely.'
          }
        }
      }
    }
  )

  handle(
    IPC_CHANNELS.providersDiscoverModels,
    async (_event, input: unknown): Promise<ProviderModelsResult> => {
      const id = providerIdSchema.safeParse(input)
      if (!id.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-INVALID-ID', message: 'Provider ID is invalid.' }
        }
      }

      const provider = database.providers.get(id.data)
      if (provider === undefined) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-NOT-FOUND', message: 'Provider was not found.' }
        }
      }

      const startedAt = performance.now()
      try {
        const models = await providerRegistry.discover(id.data)
        return providerModelsResultSchema.parse({
          ok: true,
          data: { models, latencyMs: performance.now() - startedAt }
        })
      } catch (error) {
        if (error instanceof ProviderRegistryError) return { ok: false, error: { code: error.code, message: error.message } }
        const authenticationFailed =
          error instanceof AdapterError && error.code === 'AUTHENTICATION_ERROR'
        return {
          ok: false,
          error: {
            code: authenticationFailed ? 'E-PROVIDER-AUTH' : 'E-PROVIDER-CONNECTION',
            // The specific, safe cause (auth / rate limit / HTTP status / network)
            // instead of one generic sentence that discarded it.
            message: error instanceof AdapterError && error.code === 'ABORTED' ? 'Model discovery timed out. Check the API base URL or try again when the provider is available.' : describeAdapterError(error)
          }
        }
      }
    }
  )

  /**
   * "Test connection" before saving. Lists the provider's real models with the
   * exact adapter a saved provider would use, and persists nothing. An edit that
   * left the key untouched reuses the stored secret instead of demanding it again.
   */
  handle(
    IPC_CHANNELS.providersPreview,
    async (_event, input: unknown): Promise<ProviderModelsResult> => {
      const parsed = previewProviderSchema.safeParse(input)
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-INVALID', message: parsed.error.issues[0]?.message ?? 'The provider details are invalid.' }
        }
      }
      const request = parsed.data
      let apiKey = request.apiKey
      const stored = request.providerId === undefined ? undefined : database.providers.get(request.providerId)
      if (request.providerId !== undefined) {
        if (stored && !stored.enabled) return { ok: false, error: { code: 'E-PROVIDER-DISABLED', message: 'Turn on this provider before fetching models.' } }
        if (apiKey === undefined && stored?.keyRef != null && stored.kind === request.kind && (stored.baseUrl ?? null) === (request.baseUrl ?? null)) {
          apiKey = await secretStore.get(createSecretReference(stored.keyRef))
        }
      }
      const startedAt = performance.now()
      try {
        const adapter = adapterFromFields({
          kind: request.kind,
          ...(request.label === undefined ? {} : { label: request.label }),
          ...(request.baseUrl === undefined ? {} : { baseUrl: request.baseUrl }),
          ...(apiKey === undefined ? {} : { apiKey })
        })
        const source = request.providerId
        const guarded = source ? providerAccess.bind(source, adapter, () => {
          const current = database.providers.get(source)
          return current?.enabled === true && current.keyRef === stored?.keyRef && current.baseUrl === stored?.baseUrl
        }) : adapter
        const models = await guarded.listModels(AbortSignal.timeout(50_000))
        return providerModelsResultSchema.parse({
          ok: true,
          data: { models, latencyMs: performance.now() - startedAt }
        })
      } catch (error) {
        if (error instanceof ProviderRegistryError) return { ok: false, error: { code: error.code, message: error.message } }
        const authenticationFailed =
          error instanceof AdapterError && error.code === 'AUTHENTICATION_ERROR'
        return {
          ok: false,
          error: {
            code: authenticationFailed ? 'E-PROVIDER-AUTH' : 'E-PROVIDER-CONNECTION',
            message: error instanceof AdapterError && error.code === 'ABORTED' ? 'Model discovery timed out. Check the API base URL or try again when the provider is available.' : describeAdapterError(error)
          }
        }
      }
    }
  )

  handle(
    IPC_CHANNELS.providersVerifyModel,
    async (_event, input: unknown): Promise<ProviderVerificationResult> => {
      const selection = providerModelSelectionSchema.safeParse(input)
      if (!selection.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-MODEL-INVALID', message: 'Model selection is invalid.' }
        }
      }

      const provider = database.providers.get(selection.data.id)
      if (provider === undefined) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-NOT-FOUND', message: 'Provider was not found.' }
        }
      }

      try {
        const snapshot = providerRegistry.snapshot(provider.id, 'verification')
        const adapter = await createModelAdapter(snapshot.provider, secretStore, database)
        const controller = new AbortController()
        // Verification performs generation and an optional tool probe. Keep a
        // bounded deadline that permits both on reasoning/custom endpoints.
        const timeout = setTimeout(() => controller.abort(), 120_000)
        let verification
        try {
          verification = await verifyModelGeneration(adapter, selection.data.model, controller.signal, () => performance.now(), makeVisionChallenge())
        } finally {
          clearTimeout(timeout)
        }
        providerRegistry.saveVerification(snapshot, verification)
        return providerVerificationResultSchema.parse({ ok: true, data: verification })
      } catch (error) {
        const timedOut = error instanceof AdapterError && error.code === 'ABORTED'
        const code = timedOut ? 'E-PROVIDER-TIMEOUT' : error instanceof AdapterError ? `E-PROVIDER-${error.code}` : 'E-PROVIDER-VERIFY'
        return {
          ok: false,
          error: {
            code,
            message: timedOut ? 'Model verification timed out after two minutes. The configured model remains available; try verification again later.' : describeAdapterError(error)
          }
        }
      }
    }
  )

  handle(
    IPC_CHANNELS.providersSetDefaultModel,
    async (_event, input: unknown): Promise<ProviderResult> => {
      const selection = providerModelSelectionSchema.safeParse(input)
      if (!selection.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-MODEL-INVALID', message: 'Model selection is invalid.' }
        }
      }

      try {
        const existing = database.providers.get(selection.data.id)
        if (existing === undefined) {
          return {
            ok: false,
            error: { code: 'E-PROVIDER-NOT-FOUND', message: 'Provider was not found.' }
          }
        }
        const updated = await providerRegistry.update({ id: selection.data.id, defaultModel: selection.data.model })
        if (updated === undefined) {
          return {
            ok: false,
            error: { code: 'E-PROVIDER-NOT-FOUND', message: 'Provider was not found.' }
          }
        }
        return providerResultSchema.parse({ ok: true, data: toProvider(updated, database) })
      } catch {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-MODEL-SAVE', message: 'Default model could not be saved.' }
        }
      }
    }
  )

  handle(
    IPC_CHANNELS.providersUpdate,
    async (_event, input: unknown): Promise<ProviderResult> => {
      const parsed = updateProviderSchema.safeParse(input)
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-INVALID', message: parsed.error.issues[0]?.path[0] === 'baseUrl' ? providerAddressMessage : 'Provider settings are invalid.' }
        }
      }

      const existing = database.providers.get(parsed.data.id)
      if (existing === undefined) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-NOT-FOUND', message: 'Provider was not found.' }
        }
      }

      try {
        const updated = await providerRegistry.update(parsed.data)
        if (!updated.enabled || updated.keyRef !== existing.keyRef || updated.baseUrl !== existing.baseUrl) providerAccess.revoke(updated.id)
        if (parsed.data.visibleModels === undefined) void providerRegistry.refreshStale().catch(() => undefined)
        return providerResultSchema.parse({ ok: true, data: toProvider(updated, database) })
      } catch (error) {
        if (error instanceof ProviderRegistryError) return { ok: false, error: { code: error.code, message: error.message } }
        return {
          ok: false,
          error: { code: 'E-PROVIDER-SAVE', message: 'Provider could not be saved securely.' }
        }
      }
    }
  )

  handle(
    IPC_CHANNELS.providersDelete,
    async (_event, input: unknown): Promise<ProviderDeleteResult> => {
      const id = providerIdSchema.safeParse(input)
      if (!id.success) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-INVALID-ID', message: 'Provider ID is invalid.' }
        }
      }

      const provider = database.providers.get(id.data)
      if (provider === undefined) {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-NOT-FOUND', message: 'Provider was not found.' }
        }
      }

      try {
        await providerRegistry.delete(id.data)
        providerAccess.revoke(id.data)
        return providerDeleteResultSchema.parse({ ok: true, data: { id: id.data } })
      } catch {
        return {
          ok: false,
          error: { code: 'E-PROVIDER-DELETE', message: 'Provider could not be removed.' }
        }
      }
    }
  )

  handle(
    IPC_CHANNELS.preferencesUpdateShell,
    (_event, input: unknown): ShellPreferencesResult => {
      const patch = shellPreferencesPatchSchema.safeParse(input)
      if (!patch.success) {
        return {
          ok: false,
          error: {
            code: 'E-PREFERENCES-INVALID',
            message: 'The requested shell preference update is invalid.'
          }
        }
      }

      const current = getShellPreferences(database)
      if (!current.ok) return current

      try {
        const updated = shellPreferencesSchema.parse({ ...current.data, ...patch.data })
        database.settings.set(SHELL_PREFERENCES_KEY, updated)
        return shellPreferencesResultSchema.parse({ ok: true, data: updated })
      } catch {
        return {
          ok: false,
          error: {
            code: 'E-PREFERENCES-WRITE',
            message: 'Shell preferences could not be saved.'
          }
        }
      }
    }
  )

  let createServices: (state: ManagedWindowState) => WorkspaceServices
  try {
    createServices = (state): WorkspaceServices => {
      const getChildEnv = (): Record<string, string> => environment.childEnv(state.scope.workspace?.path ?? null)
      const send = <T>(channel: string, value: T): void => {
        if (state.window.isDestroyed()) return
        state.window.webContents.send(channel, value)
      }
      const sendCodeEvent = (event: CodeEvent): void => {
        const validated = codeEventSchema.safeParse(event)
        if (!validated.success) return
        if (validated.data.type === 'tree') codeContext.invalidate()
        send(IPC_CHANNELS.codeEvent, validated.data)
      }
      const codeGit = new CodeGitService({
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        onEvent: (event) => {
          const validated = codeGitEventSchema.safeParse(event)
          if (validated.success) send(IPC_CHANNELS.codeGitEvent, validated.data)
        },
        discardStorePath: join(app.getPath('userData'), 'git-discards'),
        getChildEnv
      })
      const codeTerm = new CodeTerminalService({
        knownHosts: join(app.getPath('userData'), 'ssh_known_hosts'),
        isTrusted: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null) === 'trusted',
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        onEvent: (event) => {
          const validated = codeTermEventSchema.safeParse(event)
          if (validated.success) send(IPC_CHANNELS.codeTermEvent, validated.data)
        },
        getChildEnv
      })
      const codeTasks = new CodeTaskService({
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        getWorkspaceTrust: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null),
        onEvent: (event) => {
          const validated = codeTaskEventSchema.safeParse(event)
          if (!validated.success) return
          try { runWithWindowScope(state.scope, () => taskRunLedger.observe(validated.data)) } catch { /* ledger failure never hides output */ }
          if (event.type === 'run' && ['failed', 'passed', 'stopped'].includes(event.run.state)) state.services?.preview.taskEnded(event.run.id)
          send(IPC_CHANNELS.codeTaskEvent, validated.data)
          if (validated.data.type === 'run' && validated.data.run.taskId.startsWith('development:') && ['passed', 'failed', 'stopped'].includes(validated.data.run.state)) void ide.invalidateLspConfiguration('clangd', 'A project configure/build task finished; compilation metadata must be revalidated.')
        },
        getChildEnv,
        runConfigs: {
          list: (workspaceId) => database.environment.listRunConfigs(workspaceId),
          get: (id) => database.environment.getRunConfig(id),
          save: (config) => database.environment.saveRunConfig(config),
          delete: (id) => database.environment.deleteRunConfig(id)
        },
        toolchainFor: (id) => database.environment.getToolchain(id),
        getTaskBudget: () => {
          try {
            return codeSettings.current().tasks
          } catch {
            return { maxConcurrentTasks: 2, queueLimit: 16 }
          }
        }
      })
      const code = new CodeWorkspaceService({
        database,
        getWorkspace: () => state.scope.workspace,
        setWorkspace: (workspace) => state.scope.setWorkspace(workspace),
        guardWorkspace: (path) => {
          const existing = activeWorkspaceRuntime?.byWorkspace(path)
          if (existing !== undefined && existing.id !== state.id) {
            activeWorkspaceRuntime?.focus(existing.id)
            throw new CodeServiceError('E-WINDOW-PROJECT-OPEN', 'That project is already open in another window; it was focused instead.')
          }
        },
        pickFolder: async () => {
          if (process.env.OPENASSIST_E2E === '1' && process.env.OPENASSIST_E2E_PICK_FOLDER !== undefined) {
            return process.env.OPENASSIST_E2E_PICK_FOLDER
          }
          const selection = await dialog.showOpenDialog(state.window, { properties: ['openDirectory', 'createDirectory'] })
          return selection.canceled ? undefined : selection.filePaths[0]
        },
        trashItem: (absolutePath) => shell.trashItem(absolutePath),
        onEvent: sendCodeEvent,
        ripgrepPath,
        getChildEnv: (workspaceRoot) => environment.childEnv(workspaceRoot)
      })
      const ide = new IdeService({
        noteSelfWrites: paths => code.noteSelfWrites(paths),
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        getWorkspaceTrust: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null),
        onEvent: (event) => {
          const validated = ideEventSchema.safeParse(event)
          if (!validated.success) return
          send(IPC_CHANNELS.ideEvent, validated.data)
          send(IPC_CHANNELS.dapEvent, validated.data)
        },
        getChildEnv,
        configureLsp: async (input) => input.serverId === 'clangd' ? await prepareClangdConfiguration({ ...input, projectPreferences: (project) => projectPreferencesFor(input.workspaceRoot, project) }) : null,
        languageServices: {
          get: (kind, language) => database.environment.getLanguageService(kind, language),
          list: (kind) => database.environment.listLanguageServices(kind),
          save: (kind, service) => { database.environment.saveLanguageService(kind, service) }
        },
        toolchainIdForPath,
        onRecordError: (error) => { logMain('warn', 'language_service_record_failed', {}, error) }
      })
      const codeContext = new CodeContextService({
        database,
        getWorkspace: () => state.scope.workspace,
        gitSummary: async () => {
          try {
            const status = await codeGit.getStatus()
            return {
              isRepo: status.isRepo,
              branch: status.branch,
              ahead: status.ahead,
              behind: status.behind,
              dirtyCount: status.files.length
            }
          } catch {
            return null
          }
        }
      })
      const codePatch = new CodePatchService({
        database,
        getWorkspace: () => state.scope.workspace,
        createCheckpoint: async (input) => (await checkpointStore.snapshot(input))?.id ?? null,
        trashItem: (absolutePath) => shell.trashItem(absolutePath),
        onApplied: (paths) => {
          codeContext.invalidate()
          code.noteSelfWrites(paths)
          const dirs = new Set(paths.map((path) => {
            const slash = path.lastIndexOf('/')
            return slash === -1 ? '' : path.slice(0, slash)
          }))
          for (const dir of dirs) sendCodeEvent({ type: 'tree', dir, origin: 'self' })
        }
      })
      const codeChat = new CodeChatService({
        guidance: async message => integrationFor(state.id)?.guidance(message).catch(() => '') ?? '',
        database,
        createAdapter: (provider) => createModelAdapter(provider, secretStore, database),
        getWorkspacePath: () => state.scope.workspace?.path ?? null,
        // Chat receives only explicitly supplied context, never an automatic workspace brief.
        onEvent: (event) => {
          const validated = codeChatEventSchema.safeParse(event)
          if (validated.success) send(IPC_CHANNELS.codeChatEvent, validated.data)
        }
      })
      const getOwnerIdentity = (): string | null => state.window.isDestroyed() ? null : JSON.stringify([state.id, auth.currentUserId() ?? 'local', state.scope.workspace?.path ?? null])
      const getCodeBrowser = (): BrowserWorker => {
        const identity = getOwnerIdentity()
        if (identity === null) throw new Error('The project window is no longer available.')
        const existing = codeBrowsers.get(state.id)
        if (existing?.identity === identity) return existing.worker
        closeCodeBrowser(state.id)
        const worker = new BrowserWorker({ guardUrl: async (url) => { await assertSafeUrl(url) } })
        codeBrowsers.set(state.id, { identity, worker })
        return worker
      }
      const scopedToolRunner = new ToolRunner({
        registry: createDefaultToolRegistry(), approvals,
        integrations: () => integrationFor(state.id),
        getWorkspace: () => state.scope.workspace,
        getWorkspaceTrust: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null),
        getOwnerIdentity,
        authorize: (input, signal) => permissions.authorize(input, signal),
        getChildEnv,
        getEnvironmentTools: () => environmentToolRecords(environment, state.scope.workspace?.path ?? null),
        checkpointBeforeWrite: async ({ runId, workspaceRoot, paths }) => {
          const checkpoint = await checkpointStore.snapshot({ runId, workspaceRoot, paths })
          if (checkpoint === null) throw new Error('The run has no durable checkpoint.')
        },
        trashItem: (path) => shell.trashItem(path),
        getBrowser: getCodeBrowser,
        getSearchBackend: () => search.backend
      })
      const codeAgent = new CodeAgentService({
        indexWorkerFile: join(currentDirectory, 'code-project-worker.js'),
        indexCacheDir: join(app.getPath('userData'), 'cache', 'project-lens'),
        onDraft: sendCodeEvent,
        database,
        keepDevPreview: (id, target) => {
          const root = state.scope.workspace?.path
          if (!root || readWorkspaceTrustForPath(database, root) !== 'trusted' || !codeTasks.getState().runs.some(run => run.id === id && run.state === 'running')) throw new Error('The verified project server has stopped or its workspace has changed.')
          preview.attachTask(root, id, target, () => codeTasks.stop(id))
          sendCodeEvent({ type: 'web-preview', workspace: root, url: target })
        },
        showProjectPreview: async (directory) => {
          const root = state.scope.workspace?.path
          if (!root || readWorkspaceTrustForPath(database, root) !== 'trusted') throw new Error('Trust the current project to open its preview.')
          const next = await preview.start({ workspaceRoot: root, ...(directory ? { directory } : {}) })
          if (!next.url || next.status !== 'running') throw new Error(next.error ?? 'The website preview could not start. Check that the project has an index.html entry.')
          if (state.scope.workspace?.path !== root) throw new Error('The project changed while its preview was starting.')
          sendCodeEvent({ type: 'web-preview', workspace: root, url: next.url })
          return 'The local website preview is open beside the source editor at ' + next.url
        },
        projectDependencies: async () => {
          const scope = setupScope(state.id)
          if (!scope) throw new Error('The project window is unavailable.')
          return projectSetup.pending(scope, { workspacePath: scope.workspacePath })
        },
        requestProjectSetup: async () => {
          const scope = setupScope(state.id)
          if (!scope?.trusted || state.window.isDestroyed()) throw new Error('A trusted current project window is required.')
          send(PROJECT_SETUP_CHANNELS.openReview, undefined)
        },
        toolRunner: scopedToolRunner,
        ideService: ide,
        getOwnerIdentity,
        getToolAvailability: () => ({ webSearch: search.backend === undefined ? 'Configure a web search provider in Settings.' : null, browser: null }),
        getEnvironmentTools: () => environmentToolRecords(environment, state.scope.workspace?.path ?? null),
        getModelOptions: (providerId, modelId) => {
          const record = database.providers.get(providerId)
          if (record === undefined) return {}
          const model = providerModelSettings(database, record, modelId)
          return { ...(model.reasoningCapabilities === undefined ? {} : { reasoningCapabilities: model.reasoningCapabilities }), ...(model.contextWindow === undefined ? {} : { contextWindowTokens: model.contextWindow }) }
        },
        getWorkspace: () => state.scope.workspace,
        getProjectBrief: () => projectBriefFor(state.scope.workspace?.path ?? null),
        getWorkspaceTrust: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null),
        createAdapter: (provider) => createModelAdapter(provider, secretStore, database),
        approvals,
        workspaceService: code,
        patchService: codePatch,
        taskService: codeTasks,
        onEvent: (event) => {
          const validated = codeAgentEventSchema.safeParse(event)
          if (validated.success) send(IPC_CHANNELS.codeAgentEvent, validated.data)
        }
      })
      const formatting = new CodeFormatService({
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        getWorkspaceTrust: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null),
        getChildEnv: () => getChildEnv()
      })
      const linting = new LintService({
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        getWorkspaceTrust: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null),
        getChildEnv: () => getChildEnv()
      })
      const buildTimings = new BuildPerformanceLedger()
      const buildScheduler = new BuildScheduler({
        onMetric: metric => {
          if (metric.state === 'passed') buildTimings.add({
            key: metric.projectKind + ' / ' + metric.configuration,
            durationMs: metric.durationMs, cacheHit: metric.cacheHit
          })
        },
        runTask: async (taskId, signal) => {
          const override = state.buildOverrides.get(taskId)
          let env: Record<string, string> | undefined
          if (override !== undefined && Object.keys(override.envRefs).length > 0) {
            env = {}
            for (const [name, reference] of Object.entries(override.envRefs)) {
              const value = await secretStore.get(createSecretReference(reference)).catch(() => null)
              if (value === null) {
                throw new BuildProfileError('E-BUILD-PROFILE-ENV', `Environment reference ${reference} for ${name} is not configured. Nothing ran with a partial environment.`)
              }
              env[name] = value
              state.buildSecretValues.push(value)
            }
          }
          const overrides: CodeTaskOverrides = {
            ...(override === undefined ? {} : { extraArgs: override.extraArgs }),
            ...(env === undefined ? {} : { env })
          }
          const { run, output } = await codeTasks.runToCompletion(taskId, signal, overrides)
          return {
            state: run.state === 'passed' ? 'passed' : run.state === 'stopped' ? 'stopped' : 'failed',
            exitCode: run.exitCode,
            output: redactSecretValues(output, state.buildSecretValues),
            reason: run.reason
          }
        },
        onUpdate: (run) => send(IPC_CHANNELS.buildEvent, run)
      })
      const testTaskResult = ({ run, output }: { readonly run: CodeTaskRun; readonly output: string }): BuildRunnerResult => ({
        state: run.state === 'passed' ? 'passed' : run.state === 'stopped' ? 'stopped' : 'failed',
        exitCode: run.exitCode,
        output: redactSecretValues(output, state.testSecretValues),
        reason: run.reason
      })
      const testRuns = new TestRunService({
        runTask: async (taskId, signal, onOutput) => testTaskResult(await codeTasks.runToCompletion(taskId, signal, undefined, onOutput)),
        acquireBudget: (limit) => {
          const lease = codeTasks.createConcurrencyLease(limit)
          return {
            maxConcurrentTasks: lease.maxConcurrentTasks,
            runTask: async (taskId, signal, onOutput) => testTaskResult(await lease.runToCompletion(taskId, signal, undefined, onOutput)),
            release: () => lease.release()
          }
        },
        store: {
          get: (key) => database.settings.get(key, { parse: (value) => value }),
          set: (key, value) => database.settings.set(key, value)
        },
        workspacePath: () => state.scope.workspace?.path ?? null,
        onUpdate: (run) => send(IPC_CHANNELS.testsRunEvent, run)
      })
      const ctest = new CtestService({
        getWorkspaceRoot: () => state.scope.workspace?.path ?? null,
        getPreferences: (project) => readDevelopmentPreferences(database.settings, state.scope.workspace?.path ?? '', 'cmake', project),
        getEnvironment: getChildEnv,
        runTool: async (file, args, timeoutMs, env, cwd) => await spawnTool(file, args, timeoutMs, env, undefined, cwd),
        runManaged: async (input, hooks) => {
          const completion = await codeTasks.runDevelopmentToCompletion({
            label: input.label,
            argv: input.argv,
            cwd: input.cwd,
            env: { ...input.environment },
            // A CTest run is not a build. Omitting build-directory context keeps it out
            // of latestDevelopmentBuild, which drives Debug readiness.
            ...(hooks.onStart === undefined ? {} : { onStart: hooks.onStart }),
            ...(hooks.onOutput === undefined ? {} : { onOutput: hooks.onOutput })
          })
          return { run: completion.run, output: completion.output }
        },
        stopManaged: (runId) => codeTasks.stop(runId),
        redactOutput: redactSecretValues,
        getSecretValues: () => state.testSecretValues,
        onEvent: (run) => {
          const parsed = ctestRunSchema.safeParse(run)
          if (parsed.success) send(IPC_CHANNELS.ctestEvent, parsed.data)
        }
      })
      const androidBuild = new AndroidBuildSession({
        root: () => state.scope.workspace?.path ?? null,
        trusted: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null) === 'trusted',
        environment: getChildEnv,
        tasks: codeTasks
      })
      const codeAI = new CodeAIService({
        onDraft: sendCodeEvent,
        getWorkspace: () => state.scope.workspace,
        workspaceService: code,
        contextService: codeContext,
        chatService: codeChat,
        patchService: codePatch,
        settingsService: codeSettings,
        getDiagnostics: () => ide.listLspSessions(),
        getBuildRun: () => buildScheduler.state() ?? buildScheduler.history()[0] ?? null,
        getTestRun: () => testRuns.state()
      })
      const preview = new PreviewSession({
        owner: state.window,
        onState: (next) => send(IPC_CHANNELS.previewEvent, next)
      })
      const webDesigner = new WebDesignerService({
        getWorkspace: () => state.scope.workspace,
        code,
        preview,
        onSaved: (path) => {
          code.noteSelfWrites([path])
          const slash = path.lastIndexOf('/')
          sendCodeEvent({ type: 'tree', dir: slash === -1 ? '' : path.slice(0, slash), origin: 'self' })
        }
      })
      const extensionHost = new ExtensionHostManager({
        onDocumentRequest: (request) => send(IPC_CHANNELS.extDocumentRequest, request),
        entryPath: join(currentDirectory, 'extension-host.js'),
        extensions,
        runtimeState: extensionRuntimeState,
        auth: extensionAuth,
        workspaceContext: (): WorkspaceContext | null => {
          const workspace = state.scope.workspace
          if (workspace === null) return null
          const row = database.code.getByPath(workspace.path)
          return { id: row?.id ?? workspace.path, root: workspace.path, name: row?.name ?? basename(workspace.path) }
        },
        workspaceTrusted: () => readWorkspaceTrustForPath(database, state.scope.workspace?.path ?? null) === 'trusted',
        onStatus: (status) => send(IPC_CHANNELS.extHostEvent, status),
        onTreeChanged: (event) => {
          const parsed = extensionTreeEventSchema.safeParse(event)
          if (parsed.success) send(IPC_CHANNELS.extTreeEvent, parsed.data)
        },
        onOutput: (event) => {
          const parsed = extensionOutputEventSchema.safeParse(event)
          if (parsed.success) send(IPC_CHANNELS.extOutputEvent, parsed.data)
        },
        onUiRequest: (request) => {
          const parsed = extensionUiRequestSchema.safeParse(request)
          if (parsed.success) send(IPC_CHANNELS.extUiRequest, parsed.data)
        },
        onUiCancel: (requestId) => send(IPC_CHANNELS.extUiCancel, { requestId }),
        onWebviewEvent: (event) => {
          const parsed = extensionWebviewEventSchema.safeParse(event)
          if (parsed.success) send(IPC_CHANNELS.extWebviewEvent, parsed.data)
        }
      })
      return {
        code,
        codeTerm,
        codeGit,
        codeTasks,
        ide,
        formatting,
        linting,
        codeChat,
        codeContext,
        codePatch,
        codeAgent,
        codeAI,
        buildScheduler,
        buildTimings,
        testRuns,
        ctest,
        androidBuild,
        extensionHost,
        preview,
        webDesigner
      }
    }
  } catch (error) {
    // Factory definition itself cannot throw; this guards against a typo that would
    // otherwise only surface when the first window attaches.
    logMain('error', 'workspace_service_factory_failed', {}, error)
    throw error
  }

  const runtime: WorkspaceRuntime = {
    current: () => {
      const scope = currentWindowScope()
      return scope === undefined ? undefined : managedWindows.get(scope.windowId)
    },
    fromSender: (sender) => managedByWebContents.get(sender.id),
    attach: (window, id, createdAt, workspace, persisted) => {
      let state: ManagedWindowState
      let currentWorkspace = workspace
      const scope: WindowWorkspaceScope = {
        windowId: id,
        get workspace() { return currentWorkspace },
        setWorkspace: (next) => {
          if ((next?.path ?? null) === (currentWorkspace?.path ?? null)) return
          computerUse.endLiveForWindow(id)
          approvals.cancelOwner(id)
          projectSetup.cancelOwner(id)
          closeCodeBrowser(id)
          state.services?.codeTasks.stopNotebook()
          void cleanupAndroidOwner?.(id, currentWorkspace?.path ?? null)
          currentWorkspace = next
          state.services?.androidBuild.workspaceChanged()
          if (next === null) {
            // Keep the window's row for this session: closing a folder is not
            // closing the window. If the app quits while empty, restore skips it.
            if (state.persisted) database.windows.setWorkspace(id, null)
          } else if (!state.persisted) {
            // A window born with no project becomes recoverable only when it has
            // one; an empty window is never resurrected on the next launch.
            try {
              database.windows.create({ id, workspacePath: next.path, bounds: window.getBounds(), at: createdAt })
              state.persisted = true
            } catch {
              // A duplicate open row (same project) must not break the live switch;
              // the same-project policy already prevents a second native window.
            }
          } else {
            database.windows.setWorkspace(id, next.path)
          }
          try {
            database.settings.set(WORKSPACE_STATE_KEY, workspaceStateSchema.parse({ workspace: next }))
          } catch { /* the durable window row is the source of truth */ }
          closeHub(id)
          state.services?.extensionHost.stop().catch(() => undefined)
          void state.services?.ide.disposeForWorkspaceChange().catch(() => undefined)
          state.services?.webDesigner.dispose()
          void state.services?.preview.stop().catch(() => undefined)
          if (next !== null) {
            window.setTitle(`SXCLAW — ${next.name}`)
          } else {
            window.setTitle('SXCLAW')
          }
          const payload = workspaceChangedPayloadSchema.parse({ workspace: next })
          if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.workspaceChanged, payload)
          runtime.broadcast()
        }
      }
      state = {
        id,
        window,
        webContentsId: window.webContents.id,
        scope,
        createdAt,
        lastActiveAt: Date.now(),
        persisted,
        services: null,
        buildOverrides: new Map(),
        buildSecretValues: [],
        testSecretValues: [],
        closeRequestId: null,
        allowClose: false,
        lastCloseDirtyCount: null
      }
      state.services = createServices(state)
      managedWindows.set(id, state)
      managedByWebContents.set(window.webContents.id, state)
      window.webContents.on('render-process-gone', () => {
        computerUse.endLiveForWindow(id)
        approvals.cancelOwner(id)
      })
      window.webContents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
        if (isMainFrame && !_inPlace) computerUse.endLiveForWindow(id)
        if (isMainFrame) approvals.cancelOwner(id)
      })
      window.on('focus', () => {
        state.lastActiveAt = Date.now()
        runtime.broadcast()
      })
      runtime.broadcast()
      return state
    },
    detach: (id) => {
      computerUse.endLiveForWindow(id)
      approvals.cancelOwner(id)
      projectSetup.cancelOwner(id)
      const state = managedWindows.get(id)
      if (state === undefined) return undefined
      managedWindows.delete(id)
      managedByWebContents.delete(state.webContentsId)
      return state
    },
    list: () => [...managedWindows.values()],
    byWorkspace: (path) => {
      const canonical = canonicalWorkspacePath(path)
      return [...managedWindows.values()].find((state) =>
        state.scope.workspace !== null && canonicalWorkspacePath(state.scope.workspace.path) === canonical
      )
    },
    focus: (id) => {
      const state = managedWindows.get(id)
      if (state === undefined || state.window.isDestroyed()) return false
      if (state.window.isMinimized()) state.window.restore()
      state.window.show()
      state.window.focus()
      state.lastActiveAt = Date.now()
      runtime.broadcast()
      return true
    },
    broadcast: () => {
      const windows = [...managedWindows.values()]
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((state) => windowInfo(state))
      const event = windowEventSchema.parse({ type: 'state', windows })
      for (const state of managedWindows.values()) {
        if (!state.window.isDestroyed()) state.window.webContents.send(IPC_CHANNELS.windowsEvent, event)
      }
    },
    activeTaskCount: () => [...managedWindows.values()].reduce((total, state) => {
      try {
        return total + (state.services?.codeTasks.getState().runs.filter((run) => run.state === 'running').length ?? 0)
      } catch {
        return total
      }
    }, 0),
    disposeWindow: async (state) => {
      closeHub(state.id)
      projectSetup.cancelOwner(state.id)
      closeCodeBrowser(state.id)
      const services = state.services
      state.services = null
      if (services === null) return
      services.buildScheduler.cancel()
      services.testRuns.cancel()
      services.ctest.dispose()
      services.androidBuild.dispose()
      services.codeChat.shutdown()
      services.codeAgent.shutdown()
      services.code.shutdown()
      const terminalShutdown = services.codeTerm.shutdown()
      services.extensionHost.dispose()
      services.webDesigner.dispose()
      await Promise.allSettled([terminalShutdown, cleanupAndroidOwner?.(state.id, state.scope.workspace?.path ?? null) ?? Promise.resolve(), services.preview.dispose(), services.ide.shutdown(), services.codeTasks.shutdown()])
    },
    shutdownAll: async () => {
      const states = [...managedWindows.values()]
      await Promise.allSettled(states.map((state) => runtime.disposeWindow(state)))
      managedWindows.clear()
      managedByWebContents.clear()
    }
  }

  // Track the most recently focused native window so window-scoped actions and
  // app-level surfaces can be explicit instead of guessing from BrowserWindow order.
  activeWorkspaceRuntime = runtime
  app.on('browser-window-focus', (_event, window) => {
    const state = managedByWebContents.get(window.webContents.id)
    if (state !== undefined) {
      state.lastActiveAt = Date.now()
      runtime.broadcast()
    }
  })
  return runtime
}

/**
 * Application menu. Electron's default menu ships Reload (Ctrl+R), Force Reload
 * and Toggle Developer Tools; in a packaged build one stray keystroke would then
 * throw away an in-flight stream or open the renderer internals. It also binds
 * Ctrl+W to closing the whole window, which in the CODE IDE turns VS Code muscle
 * memory for "close tab" into quitting the app. The packaged menu keeps only what
 * a desktop app owes its users: undo/clipboard (macOS needs the Edit roles for
 * those shortcuts to work at all), zoom, full screen, minimise. Development builds
 * add reload/devtools back. On Windows/Linux the bar itself is hidden by
 * createMainWindow because the renderer owns navigation; accelerators still fire.
 */
function buildApplicationMenu(isPackaged: boolean): Menu {
  const isMac = process.platform === 'darwin'
  const developerItems: MenuItemConstructorOptions[] = isPackaged
    ? []
    : [
        { role: 'reload' },
        { role: 'forceReload' },
        // `toggleDevTools` would otherwise claim F12, which is Go to Definition in
        // the editor: the accelerator never reaches the renderer. Ctrl+Shift+I is
        // Chromium's own DevTools shortcut, so nothing is lost.
        { role: 'toggleDevTools', accelerator: 'Ctrl+Shift+I' },
        { type: 'separator' }
      ]
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } satisfies MenuItemConstructorOptions] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...developerItems,
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    isMac
      ? { role: 'windowMenu' }
      : {
          label: 'Window',
          submenu: [
            { role: 'minimize' },
            { label: 'Close window', click: (_item, window) => window?.close() }
          ]
        }
  ]
  return Menu.buildFromTemplate(template)
}

// The primary window, also reachable from the early 'second-instance' listener
// below (which must exist before the first renderer finishes loading).
let primaryWindow: BrowserWindow | null = null
let appDatabase: OpenAssistDatabase | null = null
let isAppQuitting = false
const MAX_NATIVE_WINDOWS = 16
const closeStateWaiters = new Map<string, (dirtyCount: number) => void>()
const saveAllWaiters = new Map<string, (result: WindowSaveAllResultInput) => void>()

interface CreateWindowOptions {
  readonly openEditor?: boolean
  readonly windowId?: string
  readonly workspacePath?: string | null
  readonly bounds?: WindowBounds
  readonly focus?: boolean
}

const defaultWindowBounds = (): WindowBounds => {
  const area = screen.getPrimaryDisplay().workArea
  const width = Math.min(1_440, Math.max(1_104, area.width - 48))
  const height = Math.min(900, Math.max(700, area.height - 48))
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height
  }
}

/** Keep a restored window on a real display; an off-screen rectangle is unusable. */
const visibleBounds = (bounds: WindowBounds): WindowBounds => {
  const intersects = screen.getAllDisplays().some((display) => {
    const area = display.workArea
    const overlapX = Math.max(0, Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x))
    const overlapY = Math.max(0, Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y))
    return overlapX >= 120 && overlapY >= 80
  })
  return intersects ? bounds : defaultWindowBounds()
}

const canonicalWorkspacePath = (path: string): string => {
  try { return realpathSync.native(path) } catch { return resolve(path) }
}

const directoryWorkspace = (path: string | null | undefined): Workspace | null => {
  if (path === null || path === undefined || path.length === 0) return null
  try {
    if (!statSync(path).isDirectory()) return null
    const canonical = canonicalWorkspacePath(path)
    return { path: canonical, name: basename(canonical) || canonical }
  } catch {
    return null
  }
}

async function requestWindowClose(state: ManagedWindowState): Promise<boolean> {
  if (state.allowClose) return true
  if (state.closeRequestId !== null) return false
  const requestId = randomUUID()
  state.closeRequestId = requestId
  state.lastCloseDirtyCount = null
  const dirtyCount = await new Promise<number | null>((resolvePromise) => {
    let settled = false
    const finish = (value: number | null): void => {
      if (settled) return
      settled = true
      closeStateWaiters.delete(requestId)
      resolvePromise(value)
    }
    closeStateWaiters.set(requestId, (value) => finish(value))
    try {
      if (state.window.isDestroyed()) {
        finish(null)
        return
      }
      state.window.webContents.send(IPC_CHANNELS.windowsCloseRequest, { requestId, windowId: state.id })
    } catch {
      finish(null)
      return
    }
    setTimeout(() => finish(null), 5_000)
  })
  state.lastCloseDirtyCount = dirtyCount
  if (dirtyCount === null) {
    state.closeRequestId = null
    return state.window.isDestroyed() || state.window.webContents.isCrashed()
  }
  if (dirtyCount === 0) {
    state.closeRequestId = null
    return true
  }
  const e2eChoice = process.env.OPENASSIST_E2E === '1'
    ? (() => {
        const choiceFile = process.env.OPENASSIST_E2E_CLOSE_CHOICE_FILE
        if (choiceFile !== undefined && choiceFile.length > 0) {
          try {
            const value = readFileSync(choiceFile, 'utf8').trim()
            if (value === 'save' || value === 'discard' || value === 'cancel') return value
          } catch {
            return undefined
          }
        }
        return process.env.OPENASSIST_E2E_CLOSE_CHOICE
      })()
    : undefined
  let choice = e2eChoice
  if (choice === undefined) {
    const response = await dialog.showMessageBox(state.window, {
      type: 'warning',
      title: 'Unsaved changes',
      message: `${dirtyCount} file${dirtyCount === 1 ? ' has' : 's have'} unsaved changes.`,
      detail: 'Save them before closing this window, discard them, or cancel and keep working.',
      buttons: ['Save All', 'Discard', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    })
    choice = response.response === 0 ? 'save' : response.response === 1 ? 'discard' : 'cancel'
  }
  if (choice === 'cancel') {
    state.closeRequestId = null
    return false
  }
  if (choice === 'discard') {
    state.closeRequestId = null
    return true
  }
  const saveResult = await new Promise<WindowSaveAllResultInput | null>((resolvePromise) => {
    let settled = false
    const finish = (value: WindowSaveAllResultInput | null): void => {
      if (settled) return
      settled = true
      saveAllWaiters.delete(requestId)
      resolvePromise(value)
    }
    saveAllWaiters.set(requestId, (value) => finish(value))
    try {
      state.window.webContents.send(IPC_CHANNELS.windowsSaveAllRequest, { requestId, windowId: state.id })
    } catch {
      finish(null)
      return
    }
    setTimeout(() => finish(null), 15_000)
  })
  state.closeRequestId = null
  if (saveResult === null) return false
  if (saveResult.failed.length > 0) {
    await dialog.showMessageBox(state.window, {
      type: 'error',
      title: 'Some files could not be saved',
      message: `${saveResult.failed.length} file${saveResult.failed.length === 1 ? '' : 's'} could not be saved, so the window was not closed.`,
      detail: saveResult.failed.slice(0, 6).map((failure) => `${failure.path}: ${failure.message}`).join('\n'),
      buttons: ['OK'],
      noLink: true
    }).catch(() => undefined)
    return false
  }
  return true
}

function saveWindowBounds(state: ManagedWindowState): void {
  if (!state.persisted || state.window.isDestroyed() || appDatabase === null) return
  try {
    const bounds = state.window.getBounds()
    appDatabase.windows.setBounds(state.id, bounds)
  } catch {
    // Bounds are a convenience; losing them never blocks closing a window.
  }
}

async function createMainWindow(options: CreateWindowOptions = {}): Promise<BrowserWindow> {
  if (appDatabase === null || activeWorkspaceRuntime === null) {
    throw new Error('The window manager is not ready.')
  }
  if (activeWorkspaceRuntime.list().length >= MAX_NATIVE_WINDOWS) {
    throw new Error(`SXCLAW can keep at most ${MAX_NATIVE_WINDOWS} project windows open. Close one first.`)
  }
  const database = appDatabase
  const runtime = activeWorkspaceRuntime
  const requestedPath = options.workspacePath ?? null
  const workspace = directoryWorkspace(requestedPath)
  // Same-project policy: one window per project, focus the existing one.
  if (workspace !== null) {
    const existing = runtime.byWorkspace(workspace.path)
    if (existing !== undefined && existing.window.isDestroyed() === false) {
      runtime.focus(existing.id)
      return existing.window
    }
  }
  const requestedRecord = options.windowId === undefined ? null : database.windows.get(options.windowId)
  const record = requestedRecord ?? (workspace === null ? null : database.windows.create({
    id: randomUUID(),
    workspacePath: workspace.path,
    bounds: visibleBounds(options.bounds ?? defaultWindowBounds())
  }))
  const windowId = record?.id ?? randomUUID()
  const createdAt = record?.createdAt ?? Date.now()
  const bounds = visibleBounds(options.bounds ?? record?.bounds ?? defaultWindowBounds())
  logStartup('info', 'window_creating', { windowId, restored: options.windowId !== undefined })
  const mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 1104,
    minHeight: 700,
    show: false,
    // FRAMELESS CUSTOM TITLE BAR: the native white Windows title bar is hidden
    // and the renderer draws its own dark charcoal strip (brand + window
    // controls + drag region) that blends into the app. Resizable edges and the
    // system menu (Alt+Space) stay native.
    titleBarStyle: 'hidden',
    backgroundColor: '#202020',
    title: workspace === null ? 'SXCLAW' : `SXCLAW — ${workspace.name}`,
    webPreferences: {
      preload: join(currentDirectory, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true
    }
  })
  mainWindow.webContents.on('context-menu', (event, params) => {
    if (!params.isEditable && !params.selectionText) return
    event.preventDefault()
    const flags = params.editFlags
    const menu = Menu.buildFromTemplate([
      ...(params.isEditable ? [{ role: 'cut' as const, enabled: flags.canCut }] : []),
      { role: 'copy', enabled: flags.canCopy },
      ...(params.isEditable ? [{ role: 'paste' as const, enabled: flags.canPaste }, {type:'separator' as const},
        {role:'selectAll' as const, enabled: flags.canSelectAll}] : [])
    ])
    menu.popup({window: mainWindow})
  })
  if (process.platform !== 'darwin') mainWindow.setMenuBarVisibility(false)
  primaryWindow = mainWindow
  // The custom title bar's maximize/restore icon follows the real window state.
  const sendMaximizeState = (): void => {
    if (mainWindow.isDestroyed()) return
    mainWindow.webContents.send(IPC_CHANNELS.windowMaximizeState, mainWindow.isMaximized())
  }
  mainWindow.on('maximize', sendMaximizeState)
  mainWindow.on('unmaximize', sendMaximizeState)
  const state = runtime.attach(mainWindow, windowId, createdAt, workspace, record !== null)
  mainWindow.on('closed', () => {
    saveWindowBounds(state)
    if (!isAppQuitting && state.persisted) {
      try { database.windows.markClosed(state.id) } catch { /* recovery row is best-effort */ }
      state.persisted = false
    }
    runtime.detach(state.id)
    runtime.broadcast()
    // Closing one window must reap ONLY its own watchers, PTYs, tasks, language
    // servers, debug adapters and extension hosts.
    void runtime.disposeWindow(state).catch((error: unknown) => {
      logStartup('warn', 'window_resource_dispose_failed', { windowId: state.id }, error)
    })
    if (primaryWindow === mainWindow) primaryWindow = null
  })
  mainWindow.on('close', (event) => {
    if (state.allowClose) return
    event.preventDefault()
    void requestWindowClose(state).then((allowed) => {
      if (!allowed || mainWindow.isDestroyed()) return
      state.allowClose = true
      mainWindow.close()
    }).catch((error: unknown) => logStartup('warn', 'window_close_request_failed', {}, error))
  })
  let boundsTimer: NodeJS.Timeout | null = null
  const scheduleBounds = (): void => {
    if (boundsTimer !== null) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => {
      boundsTimer = null
      saveWindowBounds(state)
    }, 350)
  }
  mainWindow.on('resize', scheduleBounds)
  mainWindow.on('move', scheduleBounds)
  mainWindow.on('closed', () => { if (boundsTimer !== null) clearTimeout(boundsTimer) })

  let recoveryMode = false
  mainWindow.once('ready-to-show', () => {
    logStartup('info', 'window_ready_to_show', { recoveryMode })
    mainWindow.show()
    // The workspace should fill the screen on every start (user preference:
    // "proper full screen"), not reopen as a small floating window.
    if (mainWindow.isMinimized() === false && mainWindow.isMaximized() === false) {
      mainWindow.maximize()
    }
  })
  mainWindow.webContents.on('did-finish-load', () => {
    logStartup('info', recoveryMode ? 'renderer_recovery_loaded' : 'renderer_loaded')
  })
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    logStartup('error', 'renderer_load_failed', { errorCode, errorDescription })
  })
  // Self-healing: when the renderer process dies (crash, OOM, GPU fault), don't
  // leave the user with a blank window — reload it automatically. A crash-loop
  // cap prevents a renderer that dies on every load from reloading forever
  // (which would burn CPU and flash the window); after the cap we fall back to
  // the static recovery page, which cannot itself crash. `clean-exit` (a normal
  // teardown) is never treated as a crash.
  const rendererCrashes: number[] = []
  const RENDERER_CRASH_LIMIT = 3
  const RENDERER_CRASH_WINDOW_MS = 60_000
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logStartup('error', 'renderer_process_gone', {
      windowId: state.id,
      reason: details.reason,
      exitCode: details.exitCode
    })
    if (details.reason === 'clean-exit' || mainWindow.isDestroyed()) return

    const now = Date.now()
    rendererCrashes.push(now)
    while ((rendererCrashes[0] ?? now) < now - RENDERER_CRASH_WINDOW_MS) rendererCrashes.shift()

    if (rendererCrashes.length > RENDERER_CRASH_LIMIT) {
      logStartup('error', 'renderer_crash_loop', { windowId: state.id, crashes: rendererCrashes.length })
      recoveryMode = true
      // The recovery page has no app shell, so it cannot answer a close handshake.
      state.allowClose = true
      void mainWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(RENDERER_RECOVERY_HTML)}`
      ).catch((error) => logStartup('error', 'renderer_recovery_failed', {}, error))
      return
    }

    logStartup('warn', 'renderer_auto_reload', { attempt: rendererCrashes.length })
    mainWindow.webContents.reload()
  })
  mainWindow.on('unresponsive', () => logStartup('warn', 'window_unresponsive'))
  mainWindow.on('responsive', () => logStartup('info', 'window_responsive'))

  mainWindow.webContents.on('will-attach-webview', event => event.preventDefault())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const link = externalBrowserLink(url)
    if (link) void shell.openExternal(link).catch(() => logMain('warn', 'external_link_failed'))
    return { action: 'deny' }
  })

  const renderer = rendererLocation({ isPackaged: app.isPackaged, directory: currentDirectory, environment: process.env })
  const expectedDocument = rendererDocumentUrl(renderer)
  const checkNavigation = (details: {
    url: string
    isMainFrame: boolean
    frame: { name: string; url: string } | null
    preventDefault(): void
  }): void => {
    const allowed = details.isMainFrame
      ? isRendererDocument(details.url, expectedDocument)
      : allowedPreviewNavigation(details.url, details.frame?.name ?? '', details.frame?.url ?? '', state.services?.preview.state.url)
    if (allowed) return
    details.preventDefault()
    logMain('warn', details.isMainFrame ? 'blocked_main_navigation' : 'blocked_subframe_navigation')
  }
  mainWindow.webContents.on('will-frame-navigate', checkNavigation)
  mainWindow.webContents.on('will-redirect', checkNavigation)

  try {
    if ('url' in renderer) {
      await mainWindow.loadURL(options.openEditor ? renderer.url.split('#')[0] + '#editor' : renderer.url)
    } else {
      const load = () => mainWindow.loadFile(renderer.file, options.openEditor ? { hash: 'editor' } : {})
      if (app.isPackaged) {
        await loadPackagedRenderer(
          load,
          () => !state.allowClose && !recoveryMode && rendererCrashes.length === 0 &&
            !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed(),
          (attempt) => logStartup('warn', 'renderer_navigation_retry', { attempt })
        )
      } else {
        await load()
      }
    }
  } catch (error) {
    logStartup('error', 'renderer_navigation_failed', {}, error)
    recoveryMode = true
    // No preload/app shell exists on the recovery page: close must not wait for
    // a renderer response that can never arrive.
    state.allowClose = true
    try {
      await mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(RENDERER_RECOVERY_HTML)}`)
    } catch (recoveryError) {
      logStartup('error', 'renderer_recovery_failed', {}, recoveryError)
      if (!mainWindow.isDestroyed()) mainWindow.destroy()
      throw recoveryError
    }
  }

  return mainWindow
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()
const explorerFolder = (args: readonly string[]): string | null => {
  const index = args.indexOf('--open-folder')
  const path = index < 0 ? undefined : args[index + 1]
  return path && isAbsolute(path) ? directoryWorkspace(path)?.path ?? null : null
}
const pendingExplorerFolders = new Set<string>()
let openExplorerFolder: ((path: string) => Promise<BrowserWindow>) | undefined

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  let deliverDeepLink: ((url: string) => void) | undefined
  const pendingDeepLinks: string[] = []
  const queueOrDeliverDeepLink = (url: string): void => {
    if (deliverDeepLink) deliverDeepLink(url)
    else pendingDeepLinks.push(url)
  }

  // Opening a candidate is not permission to alter OS URL handlers. NSIS owns
  // normal registration; explicit registration is a separate command-line action.
  const hasAuthHandler = app.isDefaultProtocolClient(AUTH_PROTOCOL) ||
    app.getApplicationNameForProtocol(`${AUTH_PROTOCOL}://`).length > 0
  if (shouldRegisterAuthProtocol(app.isPackaged, process.platform, hasAuthHandler, process.argv.includes('--register-auth-protocol'))) {
    const registered = process.defaultApp
      ? app.setAsDefaultProtocolClient(AUTH_PROTOCOL, process.execPath, [app.getAppPath()])
      : app.setAsDefaultProtocolClient(AUTH_PROTOCOL)
    logStartup('info', 'auth_protocol_registered', { registered, dev: process.defaultApp === true })
  } else if (hasAuthHandler && process.platform === 'win32' && !app.isDefaultProtocolClient(AUTH_PROTOCOL, process.execPath)) {
    // Another installation owns the scheme; it will receive the callback.
    logStartup('info', 'auth_protocol_owned_elsewhere', {})
  }

  // macOS delivers the deep link via 'open-url'.
  app.on('open-url', (event, url) => {
    event.preventDefault()
    queueOrDeliverDeepLink(url)
  })

  // Windows/Linux deliver the deep link as an argv on the second-instance event,
  // or on the very first launch (checked once app is ready, below). This listener
  // is registered BEFORE the first window loads on purpose: the event fires the
  // moment the second process asks for the single-instance lock, and a listener
  // added after that moment never sees it.
  app.on('second-instance', (_event, argv) => {
    const folder = explorerFolder(argv)
    if (folder) {
      if (!openExplorerFolder) pendingExplorerFolders.add(folder)
      else void openExplorerFolder(folder).catch(error => dialog.showErrorBox('Open with SXCLAW', String(error)))
      return
    }
    logStartup('info', 'second_instance_received')
    const recent = activeWorkspaceRuntime?.list().sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0]?.window ?? null
    const target = recent ?? primaryWindow
    if (target !== null && !target.isDestroyed()) {
      if (target.isMinimized()) target.restore()
      target.focus()
    }
    const url = argv.find((argument) => argument.startsWith(`${AUTH_PROTOCOL}://`))
    if (url !== undefined) queueOrDeliverDeepLink(url)
  })

  void app.whenReady().then(async () => {
    const userDataPath = app.getPath('userData')
    startupLogger = new StartupLogger(join(userDataPath, 'logs', 'startup.jsonl'))
    mainLogger = new JsonlLogger(join(userDataPath, 'logs', 'main.jsonl'), { name: 'main-logger' })
    logStartup('info', 'app_ready', {
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      // Milliseconds since this process started: the log timestamp minus this is the
      // real process start, which is what "Electron boot" means in the attribution.
      uptimeMs: Math.round(process.uptime() * 1_000)
    })
    logMain('info', 'app_ready', {
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch
    })
    // Process-level faults after launch. Without these a post-startup crash
    // leaves no local trace; with them it lands in main.jsonl, redacted and
    // rotated. The handlers only RECORD — they deliberately do not swallow the
    // fault or exit, leaving Electron's own crash behaviour unchanged.
    process.on('uncaughtException', (error) => {
      logMain('error', 'uncaught_exception', {}, error)
    })
    process.on('unhandledRejection', (reason) => {
      logMain('error', 'unhandled_rejection', {}, reason)
    })
    const database = openDatabase(join(userDataPath, 'db', 'app.db'))
    appDatabase = database
    const databaseHealth = database.health()
    logStartup('info', 'database_opened', {
      healthy: databaseHealth.healthy,
      quickCheck: databaseHealth.quickCheck,
      migrationVersion: databaseHealth.migrationVersion,
      fts5Available: databaseHealth.fts5Available
    })
    /**
     * The Environment Service (E2).
     *
     * It owns the ONE composed environment every process SXCLAW starts runs with, so
     * the terminal, the managed runner, Git, the language servers, the debug adapters
     * and the agent's exec tools all resolve the same `node`/`python`/`java` for a
     * workspace. `getChildEnv` is the only way any of them reach it: the plan is
     * handed over as plain data, so no service has to import the composer and the
     * global PATH is never touched (ER4).
     *
     * The store root is where the app keeps the runtimes it manages, and it is also
     * what the platform probe measures free space against. It is created lazily by
     * whatever installs a runtime, so an empty path here is not an error.
     */
    const environment = new EnvironmentService({
      database,
      settings: database.settings,
      storeRoot: join(userDataPath, 'store'),
      // E15 writes only into the project the shell has open, and only when that
      // project is trusted. Both facts come from the workspace records, not from a
      // renderer-supplied path.
      getActiveWorkspaceRoot: () => readWorkspace(database)?.path ?? null,
      getWorkspaceTrust: () => readWorkspaceTrust(database),
      // The same non-path identity the Run Ledger uses, so an `env_plans` row and a run
      // recorded for the same workspace can be correlated without storing the path twice.
      workspaceIdFor: (workspaceRoot) => ledgerWorkspaceId(workspaceRoot)
    })
    /**
     * Language toolchains. This is the answer to "Running .cpp files has no
     * single-file runner": every ecosystem the IDE compiles or runs gets a row
     * with a real version probe and, when the tool is missing, a one-click (and
     * optionally automatic) install that streams installer output.
     */
    const languageToolchains = new LanguageToolchainService({
      database,
      // rc43 X-SAFE: version probes must never resolve or run a tool from inside
      // the open workspace (its node_modules/.bin shims shadow the PATH).
      getWorkspaceRoot: () => readWorkspace(database)?.path ?? null,
      log: (message, detail) => logStartup('info', message, detail ?? {}),
      // Every window learns about a live install the moment it changes a phase, so
      // a toolchain installed by an automatic project setup is visible even when
      // the user is in the editor and never opened the Languages panel.
      onChange: (languages) => {
        const event = languageToolchainEventSchema.safeParse({ type: 'changed', languages: [...languages] })
        if (!event.success) return
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.languageEvent, event.data)
        }
        // A brief that still said "missing" after a successful install would make
        // the agent refuse to run the very toolchain the user just installed.
        for (const window of BrowserWindow.getAllWindows()) {
          if (window.isDestroyed()) continue
          const root = managedByWebContents.get(window.webContents.id)?.scope.workspace?.path ?? null
          if (root !== null) void refreshProjectBrief(root)
        }
      }
    })
    app.on('will-quit', () => {
      languageToolchains.dispose()
    })

    /**
     * Per-project toolchain brief for the AI services.
     *
     * The agent and the chat both work inside ONE workspace. Telling them which
     * compilers/interpreter that folder actually has — and that nothing else is
     * available here — is what keeps a C# project from being advised to run cargo,
     * and lets the agent name the real toolchain instead of guessing. The brief is
     * cached per workspace and refreshed when a toolchain changes state, so a
     * system prompt never claims a toolchain that is still installing or missing.
     */
    const refreshProjectBrief = async (root: string): Promise<void> => {
      try {
        const needed = detectWorkspaceToolchains(root)
        if (needed.length === 0) {
          projectBriefs.delete(root)
          return
        }
        const rows = await languageToolchains.listFor(needed)
        const resolved = environment.compose(root).resolved
        const lines = rows.map((row) => {
          const tool = row.id === 'java' ? 'jdk' : row.id === 'cpp' ? 'c-compiler' : row.id
          const installed = resolved.find((candidate) => candidate.tool === tool)
          const version = installed?.version ?? row.version
          const where = installed !== undefined ? 'ready in this project environment' : row.state
          return `- ${row.label}${version === null ? '' : ` ${version}`}: ${where}${row.progress === null ? '' : ` (installing: ${row.progress.phase})`}`
        })
        const neededLabels = rows.map((row) => row.label).join(', ')
        projectBriefs.set(root, [
          `This workspace needs: ${neededLabels}.`,
          'Toolchains on this PC, verified by a real version probe:',
          ...lines,
          'Use ONLY these toolchains for build, run, test and debug commands. If one is missing or failed, say so and point to Environment › Languages instead of substituting a different language tool.'
        ].join('\n'))
      } catch {
        projectBriefs.delete(root)
      }
    }
    // The AI services read the module-level slot, so it is pointed at THIS
    // window's probe implementation (same service, same cache).
    projectBriefRefresh = refreshProjectBrief
    /**
     * E11 system exposure. The adapter is the only code that touches a user PATH; it
     * is created once and is user-scope only. Nothing is exposed until the user
     * confirms a preview, and the same screen can undo it.
     */
    const systemExposure = new SystemExposureService({
      adapter: createExposureAdapter(),
      storeRoot: join(userDataPath, 'store'),
      listToolchains: () => environment.toolchains
    })
    /**
     * E18 repair. It reads the same store records the rest of the Environment layer
     * uses; it never downloads and never changes user/system PATH. A corrupt store file
     * is diagnosed and recorded, then refused with a typed "download unavailable"
     * error; a dead SXCLAW shim is the one automatic, local repair.
     */
    const environmentRepair = new EnvironmentRepairService({
      store: {
        listToolchains: () => database.environment.listToolchains(),
        manifestForToolchain: (toolchainId) => database.environment.manifestForToolchain(toolchainId),
        saveRepair: (repair) => database.environment.saveRepair(repair),
        listRepairs: (limit) => database.environment.listRepairs(limit)
      },
      storeRoot: join(userDataPath, 'store')
    })
    /**
     * The composed environment for the current workspace, or undefined before the first
     * refresh has produced anything to compose.
     *
     * Returning undefined rather than an empty record matters: an empty environment
     * would strip PATH from every child, so a service that has not been refreshed yet
     * must fall back to its own sanitised inheritance instead. That fallback is honest
     * - it is exactly the pre-composer behaviour - rather than a fabricated plan.
     */
    const getChildEnv = (): Record<string, string> | undefined => {
      const workspaceRoot = readWorkspace(database)?.path ?? null
      try {
        return environment.childEnv(workspaceRoot)
      } catch (error) {
        if (error instanceof ToolchainSelectionError) throw error
        logMain('warn', 'environment_compose_failed', {}, error)
        return undefined
      }
    }
    /**
     * The EXACT spawn-provider closures handed to each service, kept so E2's
     * verification invokes the same functions a real spawn would (not a copy).
     *
     * A consumer registered twice (LSP and DAP share IdeService) points at the same
     * function, which is correct: the debug adapter and the language server literally
     * read one provider in that service.
     */
    const registerSpawnEnvironment = (
      consumers: readonly EnvSpawnConsumer[],
      provider: () => Record<string, string> | undefined
    ): (() => Record<string, string> | undefined) => {
      for (const consumer of consumers) {
        ;(spawnEnvironmentProviders as Record<EnvSpawnConsumer, () => Record<string, string> | undefined>)[consumer] = provider
      }
      return provider
    }
    const encryptionCodec: EncryptionCodec = {
      isAvailable: () =>
        safeStorage.isEncryptionAvailable() &&
        !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'),
      encryptString: (plaintext) => safeStorage.encryptString(plaintext),
      decryptString: (ciphertext) => safeStorage.decryptString(ciphertext)
    }
    const secretStore = new EncryptedFileSecretStore(
      join(userDataPath, 'secrets'),
      encryptionCodec
    )
    logStartup('info', 'secure_storage_initialized', {
      encryptionAvailable: encryptionCodec.isAvailable()
    })
    const approvals = new ApprovalGateway({
      resolveOwner: () => {
        const scope = currentWindowScope()
        if (scope !== undefined) return managedWindows.has(scope.windowId) ? scope.windowId : undefined
        // App-level background work may request consent only from a focused managed window.
        const focused = BrowserWindow.getFocusedWindow()
        return focused === null ? undefined : activeWorkspaceRuntime?.fromSender(focused.webContents)?.id
      },
      send: (request: ConfirmationRequest, owner) => {
        const target = owner === undefined ? undefined : managedWindows.get(owner)?.window
        if (target === undefined || target.isDestroyed()) return false
        target.webContents.send(IPC_CHANNELS.approvalRequest, request)
        return true
      },
      sendBatch: (request, owner) => {
        const target = owner === undefined ? undefined : managedWindows.get(owner)?.window
        if (target === undefined || target.isDestroyed()) return false
        target.webContents.send(IPC_CHANNELS.approvalBatchRequest, request)
        return true
      }
    })
    /**
     * E8.1/E8.2 provisioning. The service is fully wired (consent through the same
     * approval surface as every other consent, durable runtime.install decisions,
     * Run Ledger records with the `environment` origin) but installs nothing until a
     * trusted catalog exists: `activeCatalog()` returns null until E4 release
     * configuration (pinned key + URL) lands, and every request then fails with the
     * typed E-INSTALL-NO-CATALOG. No IPC surface is exposed yet, so there is no
     * control that could promise an install the catalog cannot serve (P1).
     */
    const provisioning = new ProvisioningService({
      environment: database.environment,
      activeCatalog: () => database.environment.activeCatalog(),
      requestConsent: async (sheet) => {
        const approved = await approvals.request(
          {
            category: 'runtime.install',
            risk: 'medium',
            title: `Install ${sheet.label}`,
            description: `${sheet.what} · ${sheet.systemNote}`,
            scopes: ['environment.install'],
            paths: [],
            preview: [
              `Source: ${sheet.source}`,
              `Verify: ${sheet.verify}`,
              `Location: ${sheet.location}`,
              sheet.sizeBytes === null ? 'Size: unknown until download starts' : `Size: about ${Math.round(sheet.sizeBytes / (1024 * 1024))} MB download`,
              ...(sheet.freeBytes === null ? [] : [`Free: about ${Math.round(sheet.freeBytes / (1024 * 1024 * 1024) * 10) / 10} GB`])
            ].join('\n')
          },
          new AbortController().signal
        )
        return approved
      },
      // Bundled hydration: the installer acceptance IS the consent. Record it durably
      // (decidedBy system) without any dialog; a trace failure never blocks setup.
      recordSystemConsent: (input) => {
        try {
          return database.permissions.recordDecision({
            runId: null,
            category: 'runtime.install',
            target: input.target,
            tier: 'medium',
            ruleId: 'bundled-install',
            outcome: 'confirmed',
            decidedBy: 'system',
            grantScope: null,
            expiresAt: null,
            now: Date.now()
          }).id
        } catch {
          return null
        }
      },
      recordConsent: (input) => {
        try {
          return database.permissions.recordDecision({
            runId: null,
            category: 'runtime.install',
            target: input.target,
            tier: 'medium',
            ruleId: 'runtime.install:catalog',
            outcome: input.approved ? 'confirmed' : 'denied',
            decidedBy: 'user',
            grantScope: null,
            expiresAt: null,
            now: Date.now()
          }).id
        } catch {
          return null
        }
      },
      storeRoot: join(userDataPath, 'store'),
      ledger: {
        beginRun: (input) => {
          beginLedgerRun(database, {
            runId: input.runId,
            workspaceId: ledgerWorkspaceId(null),
            taskTitle: input.taskTitle,
            // An install is a deterministic scripted job, not an agent loop: Automate
            // is the honest §17.1 mode label for it.
            mode: 'act',
            executionMode: 'automate',
            modelId: 'environment',
            profileId: 'environment',
            origin: 'environment',
            startedAt: input.startedAt
          })
        },
        appendEvent: (runId, type, payload, at) => {
          appendLedgerEvent(database, runId, type, payload, at)
        }
      }
    })
    const search = new SearchProviderManager(database, secretStore)
    void search.load()
    const browser = new BrowserWorker({
      guardUrl: async (url) => {
        await assertSafeUrl(url)
      }
    })
    const sendComputerUseEvent = (event: ComputerUseEvent, ownerWindowId?: string): void => {
      const validated = computerUseEventSchema.safeParse(event)
      if (!validated.success) return
      if (ownerWindowId) {
        const owner = managedWindows.get(ownerWindowId)
        if (!owner || owner.window.isDestroyed() || owner.window.webContents.isDestroyed()) return
        if (event.type === 'focus_live') activeWorkspaceRuntime?.focus(ownerWindowId)
        owner.window.webContents.send(IPC_CHANNELS.computerUseEvent, validated.data)
        return
      }
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.computerUseEvent, validated.data)
      }
    }
    /**
     * Resolve the ripgrep binary that ships with `@vscode/ripgrep` so search
     * uses the streaming rg backend in production. externalizeDepsPlugin keeps
     * the package out of the bundle, so it resolves from node_modules at
     * runtime; if that ever fails we hand back `'rg'` and let CodeWorkspaceService
     * fall through to PATH and then to its in-process walker. In a packaged build
     * the resolved path points inside app.asar, which the OS cannot execute
     * (existsSync still says yes through Electron's asar shim), so it is mapped to
     * the app.asar.unpacked copy that electron-builder.yml's asarUnpack emits.
     */
    const resolveRipgrepBinary = (): string => {
      try {
        const requireFromMain = createRequire(import.meta.url)
        const rgPath = (requireFromMain('@vscode/ripgrep') as { rgPath?: unknown }).rgPath
        const resolved = typeof rgPath === 'string' ? rgPath.replace(/\bapp\.asar([\\/])/u, 'app.asar.unpacked$1') : rgPath
        if (typeof resolved === 'string' && resolved.length > 0 && existsSync(resolved)) return resolved
      } catch {
        // Package not resolvable in this build — fall back to PATH lookup.
      }
      return 'rg'
    }
    /**
     * Cloud computers and pairing (Milestones 39–43). The service keeps the device
     * identity in the OS-backed secret store and the pairing/connection state in
     * settings; no relay exists in this build, which `connect` reports honestly.
     */
    const cloud = new CloudService({
      store: {
        get: (key) => database.settings.get(key, { parse: (value) => value }),
        set: (key, value) => { database.settings.set(key, value) }
      },
      secrets: {
        get: async (reference) => {
          try {
            return await secretStore.get(createSecretReference(reference))
          } catch {
            return null
          }
        },
        set: async (reference, value) => { await secretStore.set(createSecretReference(reference), value) },
        delete: async (reference) => {
          await secretStore.delete(createSecretReference(reference)).catch(() => undefined)
        }
      },
      relayUrl: process.env.SXCLAW_CLOUD_RELAY ?? null
    })
    const cloudError = (error: unknown): { code: string; message: string } => {
      // The renderer only ever sees a safe sentence; the main-process log keeps the
      // cause (error names/codes, never secret values) so a broken store is diagnosable.
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
      console.warn('[cloud] request failed:', detail)
      return error instanceof CloudServiceError
        ? { code: error.code, message: error.message }
        : { code: 'E-CLOUD', message: 'The cloud request failed.' }
    }

    // Reading the panel creates the device identity on first use, so the first paint
    // shows the real fingerprint instead of a placeholder that only fills in later.
    handle(IPC_CHANNELS.hostedAgent, async (event, input:unknown) => {
      const owner = BrowserWindow.fromWebContents(event.sender)
      if (!owner || event.senderFrame !== event.sender.mainFrame) throw new Error('Open this action in SXCLAW.')
      return hostedAgent(input,{
        workflow:readFileSync(join(currentDirectory,'hosted-agent.yml'),'utf8'),
        exportWorkflow:async contents => Boolean(await saveTextFile(event,'sxclaw-multi.yml',contents)),
        open:url => shell.openExternal(url),
        approve:async (message,detail) => {
          if (owner.isDestroyed()) return false
          const result=await dialog.showMessageBox(owner,{type:'question',message,detail,
            buttons:['Go back','Confirm'],defaultId:0,cancelId:0})
          return result.response===1 && !owner.isDestroyed()
        }
      })
    })
    handle(IPC_CHANNELS.cloudStatus, async () => {
      try {
        await cloud.ensureIdentity()
        return { ok: true as const, data: cloud.status() }
      } catch (error) {
        return { ok: false as const, error: cloudError(error) }
      }
    })
    handle(IPC_CHANNELS.cloudStartPairing, async () => {
      try {
        return { ok: true as const, data: await cloud.startPairing() }
      } catch (error) {
        return { ok: false as const, error: cloudError(error) }
      }
    })
    handle(IPC_CHANNELS.cloudConfirmPairing, async (_event, input: unknown) => {
      const parsed = cloudPairConfirmSchema.safeParse(input)
      if (!parsed.success) {
        return { ok: false as const, error: { code: 'E-CLOUD-BAD-INPUT', message: 'Enter the 6-digit code and a name for the other device.' } }
      }
      try {
        return { ok: true as const, data: await cloud.confirmPairing(parsed.data) }
      } catch (error) {
        return { ok: false as const, error: cloudError(error) }
      }
    })
    handle(IPC_CHANNELS.cloudRevoke, async () => {
      try {
        return { ok: true as const, data: await cloud.revokePairing() }
      } catch (error) {
        return { ok: false as const, error: cloudError(error) }
      }
    })
    handle(IPC_CHANNELS.cloudOpenDesktop, async () => {
      const systemRoot = process.env.SystemRoot
      if (process.platform !== 'win32' || !systemRoot || !isAbsolute(systemRoot)) {
        return { ok: false, error: { code: 'E-CLOUD-CLIENT', message: 'Open your operating system’s Remote Desktop client.' } }
      }
      const problem = await shell.openPath(join(systemRoot, 'System32', 'mstsc.exe'))
      return problem ? { ok: false, error: { code: 'E-CLOUD-CLIENT', message: problem } } : { ok: true, data: {} }
    })
    handle(IPC_CHANNELS.cloudConnect, async () => {
      try {
        return { ok: true as const, data: await cloud.connect() }
      } catch (error) {
        return { ok: false as const, error: cloudError(error) }
      }
    })
    handle(IPC_CHANNELS.cloudDisconnect, () => ({ ok: true as const, data: cloud.disconnect() }))

    /**
   * Startup attribution (Milestone 32): the renderer's own marks, logged once.
   *
   * Only sent when OPENASSIST_STARTUP_TRACE=1 (the preload decides), so a normal
   * run never reaches this handler. The record is redacted like every other
   * startup line and carries no file paths or content.
   */
  handle(IPC_CHANNELS.perfRendererTimeline, (_event, timeline: unknown) => {
    const parsed = z.object({
      timeOrigin: z.number(),
      marks: z.array(z.object({ name: z.string().max(60), at: z.number() }).strict()).max(40),
      longTasks: z.array(z.object({
        startTime: z.number(),
        duration: z.number(),
        name: z.string().max(60),
        containerType: z.string().max(40)
      }).strict()).max(60),
      longTaskTotalMs: z.number(),
      windowMs: z.number()
    }).strict().safeParse(timeline)
    if (parsed.success) logStartup('info', 'renderer_timeline', parsed.data)
    return undefined
  })

  handle(IPC_CHANNELS.previewStart, async (_event, input: unknown) => {
    const parsed = previewStartInputSchema.safeParse(input ?? {})
    if (!parsed.success) {
      return { ok: false as const, error: { code: 'E-PREVIEW-INVALID', message: 'The preview request is invalid.' } }
    }
    const session = activeWorkspaceRuntime?.current()
    const workspace = readWorkspace(database)
    if (session === undefined || session.services === null || workspace === null) {
      return { ok: false as const, error: { code: 'E-PREVIEW-NO-WORKSPACE', message: 'Open a folder before previewing it.' } }
    }
    const state = await session.services.preview.start({
      workspaceRoot: workspace.path,
      ...(parsed.data.directory === undefined ? {} : { directory: parsed.data.directory })
    })
    return { ok: true as const, data: state }
  })

  handle(IPC_CHANNELS.previewInspect, async (event, input: unknown) => {
    const point = previewPointSchema.safeParse(input)
    const preview = activeWorkspaceRuntime?.current()?.services?.preview
    const initialUrl = preview?.state.url
    if (!point.success || !initialUrl || preview?.state.status !== 'running' ||
        event.senderFrame !== event.sender.mainFrame) return null
    const origin = new URL(initialUrl)
    if (origin.protocol !== 'http:' || !origin.port || !['localhost','127.0.0.1','[::1]'].includes(origin.hostname)) return null
    const matches = event.sender.mainFrame.frames.filter(frame => frame.name === 'sxclaw-site-preview' && frame.url.startsWith(origin.origin + '/'))
    const frame = matches[0]
    if (matches.length !== 1 || !frame) return null
    const frameUrl = frame.url
    // Only numeric coordinates enter the fixed script. Never read text, form
    // values, attributes containing URLs, or nested browsing contexts.
    try {
      const raw: unknown = await frame.executeJavaScript(`(() => {
        const el = document.elementFromPoint(${point.data.x},${point.data.y})
        if (!el || el.closest('iframe,object,embed,input[type=password]')) return null
        const parts = []
        for (let node = el; node && parts.length < 5; node = node.parentElement) {
          const tag = node.localName
          if (/^[A-Za-z][a-zA-Z0-9_-]{0,39}$/.test(node.id) && document.querySelectorAll('#'+node.id).length === 1) {
            parts.unshift(tag + '#' + node.id)
            break
          }
          const index = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children,node) + 1 : 1
          parts.unshift(tag + ':nth-child(' + index + ')')
        }
        const rect = el.getBoundingClientRect()
        return { selector: parts.join(' > '), width: Math.round(rect.width), height: Math.round(rect.height),
          fontSize: Math.round(parseFloat(getComputedStyle(el).fontSize)) }
      })()`)
      if (frame.url !== frameUrl || activeWorkspaceRuntime?.current()?.services?.preview !== preview || preview.state.url !== initialUrl) return null
      return previewElementSchema.safeParse(raw).data ?? null
    } catch { return null }
  })

  handle(IPC_CHANNELS.previewStop, async () => {
    const session = activeWorkspaceRuntime?.current()
    if (session === undefined || session.services === null) {
      return { ok: true as const, data: { status: 'stopped' as const, url: null, port: null, root: null, error: null } }
    }
    return { ok: true as const, data: await session.services.preview.releasePreview() }
  })

  handle(IPC_CHANNELS.previewState, () => {
    const session = activeWorkspaceRuntime?.current()
    return {
      ok: true as const,
      data: session?.services?.preview.state ?? { status: 'stopped' as const, url: null, port: null, root: null, error: null }
    }
  })

  // FRAMELESS CUSTOM TITLE BAR: the renderer's own window controls. `close` goes
  // through win.close() so the SAME unsaved-editor handshake as the native close
  // button runs — the custom bar is chrome, never a bypass.
  handle(IPC_CHANNELS.windowMinimize, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
    return windowMutationResultSchema.parse({ ok: true, data: {} })
  })
  handle(IPC_CHANNELS.windowMaximizeToggle, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win != null) {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    }
    return windowMutationResultSchema.parse({ ok: true, data: {} })
  })
  handle(IPC_CHANNELS.windowClose, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
    return windowMutationResultSchema.parse({ ok: true, data: {} })
  })

    const taskRunLedger = new TaskRunLedger(database, () => readWorkspace(database)?.path ?? null)
    const checkpointStore = new CheckpointStore(database, join(userDataPath, 'blobs', 'checkpoints'))

    // Phase 11 host adapters. No event stream: these are request/response probes
    // with no background state, so there is nothing to push at the renderer.
    const phase11 = new Phase11Service()
    const integrationFor: HubLookup = (id = currentWindowScope()?.windowId) => {
      if (!id) return
      const owner = managedWindows.get(id)
      if (!owner || owner.window.isDestroyed()) return
      const cached = hubs.get(id)
      if (cached) return cached
      const root = owner.scope.workspace?.path ?? ''
      const account = auth.currentUserId() ?? 'local'
      const current = () => managedWindows.get(id) === owner && !owner.window.isDestroyed()
        && (auth.currentUserId() ?? 'local') === account && (owner.scope.workspace?.path ?? '') === root
      const hub = new IntegrationHub({
        root, account, settings: database.settings, skills, secrets: secretStore, current,
        trusted: () => !!root && readWorkspaceTrustForPath(database, root) === 'trusted',
        choose: async () => {
          const selected = await dialog.showOpenDialog(owner.window, {
            title: 'Import a skill or plugin', properties: ['openDirectory']
          })
          return selected.filePaths[0]
        },
        approve: async (title, description, preview, signal) => {
          if (!current() || signal.aborted) return false
          const answer = await dialog.showMessageBox(owner.window, {
            type: 'question', title: 'SXCLAW · Integrations', message: title,
            detail: description + '\n\n' + preview, buttons: ['Cancel', 'Allow once'],
            defaultId: 0, cancelId: 0, noLink: true, signal
          })
          return current() && !signal.aborted && answer.response === 1
        },
        browser: async (url, signal) => {
          const worker = new BrowserWorker({guardUrl: async target => {await assertSafeUrl(target)}})
          const stop = () => void worker.close()
          signal.addEventListener('abort', stop, {once:true})
          try {
            signal.throwIfAborted()
            return await worker.open(url)
          } finally {
            signal.removeEventListener('abort', stop)
            await worker.close()
          }
        }
      })
      hubs.set(id, hub)
      return hub
    }
    app.once('will-quit', () => { for (const id of hubs.keys()) closeHub(id) })
    const desktopSearchTool = createDefaultToolRegistry().get('web_search')
    const operatorChecks = new OperatorStartup()
    const computerUse = new ComputerUseService({
      getAccountId: () => auth.currentUserId(),
      getWorkspaceRoot: () => {
        const root = activeWorkspaceRuntime?.current()?.scope.workspace?.path
        return root && readWorkspaceTrustForPath(database, root) === 'trusted' ? root : null
      },
      getProject: () => {
        const owner = activeWorkspaceRuntime?.current()
        const root = owner?.scope.workspace?.path
        const service = owner?.services?.codeTasks
        if (!owner || !root || !service) return undefined
        const current = () => !owner.window.isDestroyed() && owner.scope.workspace?.path === root &&
          owner.services?.codeTasks === service && readWorkspaceTrustForPath(database, root) === 'trusted'
        return current() ? computerProjectTasks(root, service, current) : undefined
      },
      getWebSearch: () => {
        const backend = search.backend
        if (!backend || !desktopSearchTool) return undefined
        return async (query, signal) => {
          const output = await desktopSearchTool.execute({query, limit: 5}, {signal, workspaceRoot: '', searchBackend: backend})
          return output.content
        }
      },
      database,
      approvals,
      sessionsRoot: join(userDataPath, 'computer-use'),
      createAdapter: async (operatorModel?: string | null) => {
        /**
         * Operator model resolution for desktop tasks.
         *
         * The user's dedicated Computer Use "Operator model" choice wins. When it
         * is unset, the first configured provider with a VISION-capable default is
         * used — a text-only default (e.g. a pure completion model) can never act
         * from screenshots, so silently borrowing it produced the reported
         * "model can't see the screen" refusal. No candidate: honest failure with
         * the fix (choose an Operator model in Settings), not a guess.
         */
        const providers = database.providers.list().filter((record) =>
          record.enabled &&
          (record.kind === 'ollama' || record.kind === 'local' || record.keyRef !== null)
        )
        const modelOf = (record: ProviderRecord): string | null =>
          record.defaultModel ?? (Array.isArray(record.modelsCache) && record.modelsCache.length > 0
            ? (record.modelsCache[0] as { id?: unknown }).id as string | undefined ?? null
            : null)
        const visionHint = (record: ProviderRecord, modelId: string): boolean => {
          const metadata = Array.isArray(record.modelsCache)
            ? record.modelsCache.find((candidate) => typeof candidate === 'object' && candidate !== null && (candidate as { id?: unknown }).id === modelId)
            : undefined
          const advertised = typeof metadata === 'object' && metadata !== null && Array.isArray((metadata as { capabilities?: unknown }).capabilities)
            ? (metadata as { capabilities: unknown[] }).capabilities.filter((capability): capability is string => typeof capability === 'string')
            : []
          // A provider-level 'vision'/'image' capability or a known vision family
          // name qualifies. Models with NO metadata either way are treated as
          // CAPABLE: the real task error surfaces in the session if they are not,
          // and a false refusal blocks the user harder than a recoverable failure.
          if (record.verification?.modelId === modelId && record.verification.checks) return record.verification.capabilities.includes('vision') && record.verification.capabilities.includes('tools')
          return advertised.length === 0 ||
            advertised.some((item) => /vision|image|multimodal/iu.test(item)) ||
            /gpt-4o|gpt-4\.1|gpt-5|o3|o4|claude|gemini|sonnet|haiku|opus|qwen.*vl|llava|computer-use|ui-tars|vision|vlm|internvl|minicpm-v|glm-4v|pixtral/iu.test(modelId)
        }
        let provider: ProviderRecord | undefined
        let model: string | null = null
        if (operatorModel !== undefined && operatorModel !== null && operatorModel.includes('/')) {
          const [providerId, ...rest] = operatorModel.split('/')
          model = rest.join('/')
          provider = providers.find((record) => record.id === providerId) ?? undefined
          if (!provider || !model) return null
        }
        if (provider === undefined || model === null) {
          provider = providers.find((record) => {
            const candidate = modelOf(record)
            return candidate !== null && visionHint(record, candidate)
          })
          model = provider === undefined ? null : modelOf(provider)
        }
        if (provider === undefined || model === null) return null
        const metadata = Array.isArray(provider.modelsCache)
          ? provider.modelsCache.find((candidate) => {
              if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return false
              return candidate.id === model
            })
          : undefined
        const advertisedCapabilities = provider.verification?.modelId === model && provider.verification.checks
          ? [...provider.verification.capabilities] :
          typeof metadata === 'object' && metadata !== null && !Array.isArray(metadata) && Array.isArray(metadata.capabilities)
            ? metadata.capabilities.filter((capability: unknown): capability is string => typeof capability === 'string')
            : undefined
        /**
         * Narrow the stored provider kind to the known set.
         *
         * The repository stores `kind` as a free string. Validating it here
         * rather than casting means a database written by a future version, or
         * hand-edited, cannot smuggle an unrecognised kind into an entitlement
         * decision — it simply reports no kind, and the run is treated as
         * entitled by the default rather than mis-gated.
         */
        const parsedKind = providerKindSchema.safeParse(provider.kind)
        const adapter = await createModelAdapter(provider, secretStore, database)
        const chosen = model
        const key = JSON.stringify([provider.id,provider.kind,provider.baseUrl,provider.keyRef,chosen])
        const { reasoningCapabilities } = providerModelSettings(database, provider, chosen)
        const verification = provider.verification
        return {
          adapter,
          ...(reasoningCapabilities ? { reasoningCapabilities } : {}),
          qualify: (signal, background = false) => operatorChecks.resolve({
            key, adapter, model: chosen, signal, background, verification, challenge: makeVisionChallenge,
            ...(reasoningCapabilities ? { capabilities: reasoningCapabilities } : {})
          }),
          model,
          // Entitlement is decided from the provider the user configured: a
          // provider with a stored credential (or a self-hosted base URL) is
          // what unlocks the heavy toolset. `keyRef` being set is the durable
          // signal that a key was stored — the key itself lives in the
          // encrypted secret store and is never read here.
          ...(parsedKind.success ? { providerKind: parsedKind.data } : {}),
          providerConfigured: provider.keyRef !== null || provider.baseUrl !== null,
          ...(advertisedCapabilities === undefined ? {} : { advertisedCapabilities })
        }
      },
      onEvent: sendComputerUseEvent
    })
    const permissionService = new PermissionService({
      repository: database.permissions,
      approvals,
      workspaceIdFor: (workspaceRoot) =>
        workspaceRoot.length === 0 ? null : ledgerWorkspaceId(workspaceRoot)
    })
    const toolRunner = new ToolRunner({
      registry: createDefaultToolRegistry(),
      integrations: () => integrationFor(),
      approvals,
      getWorkspace: () => readWorkspace(database),
      getWorkspaceTrust: () => readWorkspaceTrust(database),
      authorize: (input, signal) => permissionService.authorize(input, signal),
      // E2 names the agent's exec tools explicitly. Without this the model's `python`
      // would fall back to the host PATH while the terminal used the composed plan.
      getChildEnv: registerSpawnEnvironment(['agent'], getChildEnv),
      getEnvironmentTools: () => environmentToolRecords(environment, currentWindowScope()?.workspace?.path ?? readWorkspace(database)?.path ?? null),
      checkpointBeforeWrite: async ({ runId, workspaceRoot, paths }) => {
        const checkpoint = await checkpointStore.snapshot({ runId, workspaceRoot, paths })
        if (checkpoint === null) throw new Error('The run has no durable ledger record for this checkpoint.')
      },
      trashItem: (absolutePath) => shell.trashItem(absolutePath),
      getBrowser: () => browser,
      getSearchBackend: () => search.backend,
      computerUse: (task, signal, minutes) => computerUse.runToolTask(task, signal, minutes)
    })
    const memoryControls: MemoryControlsService = new MemoryControlsService(database, () => readWorkspace(database)?.path ?? null, (text) => memory.redact(text))
    const memory: MemoryService = new MemoryService({
      rootDirectory: join(userDataPath, 'memory'),
      redactionPatterns: database.settings.get(REDACTION_RULES_KEY, redactionRulesSchema)?.patterns ?? [],
      contextEnabled: () => memoryControls.contextEnabled(),
      getContextItems: () => memoryControls.contextItems()
    })
    await memory.initialize()
    logStartup('info', 'memory_initialized')

    const skills = new SkillManager({
      skillsRoot: join(userDataPath, 'skills'),
      stagingRoot: join(userDataPath, 'skill-staging'),
      settings: database.settings,
      secretStore,
      downloadGitHubArchive: async (url, signal) => {
        const response = await fetch(url, {
          signal,
          redirect: 'error',
          headers: { Accept: 'application/zip' }
        })
        if (!response.ok) throw new Error(`GitHub archive download failed with status ${response.status}.`)
        const contentLength = response.headers.get('content-length')
        if (contentLength !== null && Number(contentLength) > 10 * 1024 * 1024) {
          throw new Error('GitHub archive exceeds the download limit.')
        }
        return new Uint8Array(await response.arrayBuffer())
      }
    })
    try {
      await skills.seedBuiltins(BUILTIN_SKILLS)
      logStartup('info', 'skills_seeded', { count: BUILTIN_SKILLS.length })
    } catch (error) {
      // Seeding is best-effort — a failure here must never block startup.
      logStartup('warn', 'skills_seed_failed', { message: error instanceof Error ? error.message : String(error) })
    }
    logStartup('info', 'skills_initialized')

    const chat = new ChatService({
      database,
      createAdapter: (provider) => createModelAdapter(provider, secretStore, database),
      toolRunner,
      getWorkspace: () => readWorkspace(database),
      // The same source the ToolRunner reads: a trust-blocked action must never raise
      // a batch consent prompt.
      getWorkspaceTrust: () => readWorkspaceTrust(database),
      // §30.2: consecutive same-category actions in one step get one grouped approval.
      authorizeBatch: (entries, options, signal) => permissionService.authorizeBatch(entries, options, signal),
      attachmentsRoot: join(userDataPath, 'attachments'),
      getMemoryContext: () => memory.buildSystemContext(),
      // Read fresh each turn so toggling a Settings › Agent control takes effect on
      // the very next message. appSettings is declared just below; the closure only
      // runs during a chat turn, long after startup, so the reference is resolved.
      getAgentBehavior: () => {
        const result = appSettings.get()
        const source = result.ok ? result.data : defaultAppSettings
        return {
          agentVerbosity: source.agentVerbosity,
          agentClarify: source.agentClarify,
          agentVerification: source.agentVerification
        }
      },
      onTutorialCompleted: (itemId) => {
        if (isTutorialItem(itemId)) database.attribution.setTutorialCompletion(itemId, Date.now())
      }
    })
    chat.recoverInterruptedMessages()
    const appSettings = new AppSettingsService(database, secretStore, userDataPath)
    // §17.4 retention: best-effort GC of unreferenced checkpoint blobs on startup using the
    // USER'S configured retention (Settings › Application). It never removes a blob a surviving
    // checkpoint references, and a failure must never block launch.
    const retention = appSettings.get()
    const retentionDays = retention.ok ? retention.data.checkpointRetentionDays : 14
    const retentionMb = retention.ok ? retention.data.checkpointRetentionMb : 2_048
    void checkpointStore.collectGarbage({
      maxAgeMs: retentionDays * 24 * 60 * 60 * 1000,
      maxBytes: retentionMb * 1024 * 1024
    }).catch(() => undefined)
    let historyAccount: string | null = null
    const syncHistory = (next: string | null) => {
      if (next === historyAccount) return
      for (const id of hubs.keys()) closeHub(id)
      chat.abortAll()
      for (const state of activeWorkspaceRuntime?.list() ?? []) {
        state.services?.codeChat.shutdown()
        state.services?.codeAgent.shutdown()
      }
      historyAccount = next
      database.setHistoryAccount(next)
    }
    const sendAuthEvent = (result: AuthStatusResult): void => {
      const validated = authStatusResultSchema.safeParse(result)
      if (!validated.success) return
      if (validated.data.ok) syncHistory(validated.data.data.state === 'signed-in' ? validated.data.data.user.id : null)
      onSetupIdentityChange?.()
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.authEvent, validated.data)
      }
    }
    if (!isSupabaseConfigured) {
      logStartup('warn', 'supabase_not_configured', {
        hint: 'Set MAIN_VITE_SUPABASE_URL and MAIN_VITE_SUPABASE_PUBLISHABLE_KEY in .env — sign-in is disabled until then.'
      })
    }
    // The SXCLAW website can deliver the one-time code over 127.0.0.1 as well as
    // through axiom://. That loopback path is what completes sign-in on machines
    // where the protocol handler is missing (never-installed build) or refused
    // by the browser, which used to leave the user waiting forever.
    let deliverLoopback: ((delivery: AuthLoopbackDelivery) => Promise<AuthLoopbackOutcome>) | undefined
    const authLoopback = new AuthLoopbackServer({
      allowedOrigins: [GOOGLE_RETURN_ORIGIN],
      onDelivery: async (delivery) =>
        deliverLoopback === undefined ? 'ignored' : deliverLoopback(delivery),
      log: (message, detail) => logStartup('info', message, detail ?? {})
    })
    const authLoopbackPort = await authLoopback.start()
    if (authLoopbackPort === null) {
      logStartup('warn', 'auth_loopback_unavailable', {
        hint: 'Sign-in will rely on the axiom:// link only; the browser must be able to open it.'
      })
    }
    app.on('will-quit', () => {
      void authLoopback.stop()
    })
    const auth = new AuthService({
      googleReturnOrigin: GOOGLE_RETURN_ORIGIN,
      database,
      secretStore,
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_ANON_KEY,
      redirectUri: AUTH_REDIRECT_URI,
      siteUrl: GOOGLE_RETURN_ORIGIN,
      loopbackPort: authLoopbackPort,
      navigationTicket: authLoopback.navigationTicket,
      onStatusChange: sendAuthEvent
    })
    deliverLoopback = async (delivery) => {
      const outcome = await auth.handleLoopbackDelivery(delivery)
      if (outcome === 'signed-in' && primaryWindow && !primaryWindow.isDestroyed()) {
        if (primaryWindow.isMinimized()) primaryWindow.restore()
        primaryWindow.show()
        primaryWindow.focus()
      }
      return outcome
    }
    logStartup('info', 'auth_restore_started')
    await auth.restore()
    syncHistory(auth.currentUserId())
    logStartup('info', 'auth_restored')
    const profile = new ProfileService(database, () => auth.currentUserId())
    deliverDeepLink = (url) => {
      void auth.handleDeepLink(url)
    }
    for (const url of pendingDeepLinks.splice(0)) deliverDeepLink(url)
    const initialDeepLink = process.argv.find((argument) => argument.startsWith(`${AUTH_PROTOCOL}://`))
    if (initialDeepLink !== undefined) deliverDeepLink(initialDeepLink)

    const telegram = new TelegramChannelService({
      database,
      secretStore,
      chat,
      approvals,
      workspaceRoot: () => readWorkspace(database)?.path ?? null
    })
    await telegram.restore()
    logStartup('info', 'telegram_restored')

    // Schedule OS notifications now obey the SAME ladder as the in-app toasts, instead
    // of firing unconditionally: the master switch, the per-kind flag the settings pane
    // exposes (notifyScheduleCompleted / notifyScheduleFailed — previously dead), and
    // quiet hours (§33.3) all gate them, read live at fire time so a mid-run toggle
    // takes effect. Completed fires a genuine success notice (the checkbox promised one
    // but nothing emitted it before); failed keeps its notice but honours its flag.
    const scheduleNotificationAllowed = (kind: 'completed' | 'failed'): boolean => {
      if (!Notification.isSupported()) return false
      const settings = appSettings.get()
      if (!settings.ok) return false
      const s = settings.data
      if (!s.notificationsEnabled) return false
      if (kind === 'completed' ? !s.notifyScheduleCompleted : !s.notifyScheduleFailed) return false
      return !inQuietHours(s.quietHoursEnabled, s.quietHoursFrom, s.quietHoursTo, new Date())
    }
    const scheduleExecutor = new AppScheduleExecutor({
      database,
      chat,
      notifyCompleted: ({ title, body }) => {
        if (scheduleNotificationAllowed('completed')) new Notification({ title, body }).show()
      },
      notifyFailure: ({ title, body }) => {
        if (scheduleNotificationAllowed('failed')) new Notification({ title, body }).show()
      }
    })

    const sendGatewayEvent = (event: GatewayEvent): void => {
      const validated = gatewayEventSchema.safeParse(event)
      if (!validated.success) return
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.gatewayEvent, validated.data)
      }
    }

    const gateway = new GatewayProcessController({
      spawn: () => {
        const channel = new MessageChannelMain()
        const child = utilityProcess.fork(join(currentDirectory, 'gateway-utility.js'), [], {
          serviceName: 'SXCLAW Gateway',
          stdio: 'pipe',
          env: {
            OPENASSIST_GATEWAY_DATABASE_PATH: join(userDataPath, 'db', 'app.db'),
            OPENASSIST_GATEWAY_HEARTBEAT_PATH: join(userDataPath, 'memory')
          }
        })
        return {
          process: child,
          hostPort: channel.port1,
          childPort: channel.port2
        }
      },
      executeSchedule: (schedule, signal, correlation) => scheduleExecutor.execute(schedule, signal, {
        scheduleRunId: correlation.scheduleRunId,
        gatewayExecutionId: correlation.gatewayExecutionId
      }),
      onEvent: sendGatewayEvent,
      onHealth: (health: GatewayHealth) => {
        sendGatewayEvent({ type: 'health', health })
        logStartup('info', 'gateway_health', {
          state: health.state,
          authenticated: health.authenticated,
          crashCountWindow: health.crashCountWindow
        })
      }
    })
    gateway.start()
    logStartup('info', 'gateway_start_requested')

    let shutdownStarted = false
    app.on('before-quit', (event) => {
      if (shutdownStarted) return
      shutdownStarted = true
      logStartup('info', 'shutdown_requested')
      event.preventDefault()
      void (async () => {
        // A quit is a close for every window: ask each one for its real dirty
        // count, then Save All / Discard / Cancel. One cancel keeps the app
        // open with every buffer intact.
        const states = workspaceRuntime.list().filter((state) => !state.window.isDestroyed())
        const allowed = await Promise.all(states.map((state) => requestWindowClose(state)))
        if (allowed.some((value) => !value)) {
          releaseUpdates.cancelInstall()
          shutdownStarted = false
          logStartup('info', 'shutdown_cancelled_by_unsaved_changes')
          return
        }
        if (!(await releaseUpdates.openRequestedInstaller())) {
          shutdownStarted = false
          return
        }
        for (const state of states) {
          state.services?.codeAgent.checkpointForQuit()
          state.allowClose = true
          saveWindowBounds(state)
        }
        isAppQuitting = true
        logStartup('info', 'shutdown_started')
        await computerUse.shutdown()
        await workspaceRuntime.shutdownAll()
        await telegram.shutdown()
        await gateway.shutdown()
        approvals.cancelAll()
        chat.abortAll()
        appSettings.releaseSleepBlocker()
        await browser.close()
        database.close()
        logStartup('info', 'shutdown_completed')
        app.exit(0)
      })().catch((error: unknown) => {
        logStartup('error', 'shutdown_failed', {}, error)
        app.exit(1)
      })
    })

    const expectedRenderer = rendererDocumentUrl(rendererLocation({
      isPackaged: app.isPackaged, directory: currentDirectory, environment: process.env
    }))
    // Never leave the desktop operator armed across a Windows lock or sleep.
    const stopOnLock = (): void => { computerUse.revokeScreenAccess('Windows locked or suspended.') }
    powerMonitor.on('lock-screen', stopOnLock)
    powerMonitor.on('suspend', stopOnLock)
    app.once('will-quit',()=>{
      powerMonitor.off('lock-screen',stopOnLock)
      powerMonitor.off('suspend',stopOnLock)
    })
    const microphoneConsents = new Set<number>()
    const microphonePrompts = new Set<number>()
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const state = activeWorkspaceRuntime?.fromSender(webContents)
      const mediaTypes = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
      const eligible = (): boolean => canRequestMicrophone(
        webContents, state !== undefined && !webContents.isDestroyed() && webContents.isFocused() && activeWorkspaceRuntime?.fromSender(webContents) === state,
        expectedRenderer, permission, details, mediaTypes
      )
      if (!eligible() || state === undefined || microphonePrompts.has(webContents.id)) {
        callback(false)
        return
      }
      if (microphoneConsents.has(webContents.id)) {
        callback(true)
        return
      }
      const id = webContents.id
      microphonePrompts.add(id)
      void dialog.showMessageBox(state.window, {
        type: 'question',
        title: 'Microphone access',
        message: 'Allow microphone input in this SXCLAW window?',
        detail: 'Only start voice input when you intend to use it. Browser speech recognition may send audio to its speech service; offline processing is not guaranteed. Permission lasts until this window navigates or closes.',
        buttons: ['Deny', 'Allow microphone'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }).then(({ response }) => {
        const allowed = response === 1 && eligible()
        if (allowed) {
          microphoneConsents.add(id)
          const revoke = (): void => { microphoneConsents.delete(id) }
          webContents.once('destroyed', revoke)
          webContents.once('render-process-gone', revoke)
          webContents.once('did-start-navigation', revoke)
        }
        callback(allowed)
      }).catch(() => callback(false)).finally(() => microphonePrompts.delete(id))
    })
    session.defaultSession.setPermissionCheckHandler((webContents, permission, _origin, details) =>
      canRequestMicrophone(
        webContents, webContents !== null && activeWorkspaceRuntime?.fromSender(webContents) !== undefined,
        expectedRenderer, permission, details, [details.mediaType ?? 'unknown']
      ) && webContents !== null && microphoneConsents.has(webContents.id)
    )

    // A25 §25: declarative extensions only. Files live under the profile's extensions
    // directory; the DB row owns lifecycle state. OPENASSIST_OPENVSX_BASE exists so a
    // self-hosted Open VSX mirror (or the offline E2E) can be used without code edits.
    // AI10: opt-in ghost text uses the shared registry and strict completion runner.
    const inlineCompletion = new CodeInlineCompletionService({
      providers: database.providers,
      createAdapter: (provider) => createModelAdapter(provider, secretStore, database),
      modelOptions: (provider, modelId) => {
        const settings = providerModelSettings(database, provider, modelId)
        return {
          ...(settings.reasoningCapabilities === undefined ? {} : { reasoningCapabilities: settings.reasoningCapabilities }),
          ...(settings.contextWindow === undefined ? {} : { contextWindowTokens: settings.contextWindow })
        }
      }
    })

    // Performance & storage snapshots for the Environment → Performance tab. Real
    // Electron process metrics; sizes come from bounded walks of the app's own areas.
    const diagnosticsService = new DiagnosticsService({
      userDataPath,
      storeRoot: join(userDataPath, 'store'),
      extensionsRoot: join(userDataPath, 'extensions'),
      workspaceRoot: () => readWorkspace(database)?.path ?? null,
      metrics: () =>
        app.getAppMetrics().map((metric) => ({
          pid: metric.pid,
          type: metric.type,
          cpuPercent: metric.cpu?.percentCPUUsage ?? 0,
          workingSetBytes: (metric.memory?.workingSetSize ?? 0) * 1024
        })),
      activeTasks: () => activeWorkspaceRuntime?.activeTaskCount() ?? 0
    })

    const extensionRuntimeState = new ExtensionRuntimeStateService(database.extensionRuntimeState, secretStore)
    const extensionAuth = new ExtensionAuthService({
      database: database.extensionAuth,
      secretStore,
      confirm: async (request) => {
        // E2E can specify the decision because Playwright cannot drive a native
        // modal; production always requires the real dialog below.
        if (process.env.OPENASSIST_E2E === '1') return process.env.OPENASSIST_E2E_AUTH_CONSENT === 'allow'
        const owner = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
        const options = {
          type: 'question' as const,
          buttons: ['Allow', 'Deny'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          title: 'Extension sign-in',
          message: `Allow ${request.extensionId} to use ${request.providerLabel}?`,
          detail: `Account: ${request.accountLabel}\nScopes: ${request.scopes.join(', ') || '(none)'}\n\nNo external provider is configured; this is a local SXCLAW account.`
        }
        const result = owner === undefined
          ? await dialog.showMessageBox(options)
          : await dialog.showMessageBox(owner, options)
        return result.response === 0
      }
    })
    const extensionService = new ExtensionService({
      runtimeVersion,
      extensions: database.extensions,
      extensionConfiguration: database.extensionConfiguration,
      extensionsRoot: join(userDataPath, 'extensions'),
      registryBaseUrl: process.env.OPENASSIST_OPENVSX_BASE ?? 'https://open-vsx.org',
      cleanupExtensionData: async (id) => {
        await extensionRuntimeState.removeAllForExtension(id)
        await extensionAuth.removeAllForExtension(id)
      }
    })

    // One composed environment provider for every managed consumer; the
    // per-window services below all resolve through this same plan.
    registerSpawnEnvironment(['lsp', 'dap', 'terminal', 'git', 'run', 'agent'], getChildEnv)

    const workspaceRuntime = registerIpcHandlers(
      database,
      checkpointStore,
      taskRunLedger,
      secretStore,
      chat,
      toolRunner,
      approvals,
      permissionService,
      memory,
      memoryControls,
      search,
      browser,
      skills,
      integrationFor,
      gateway,
      appSettings,
      telegram,
      auth,
      profile,
      computerUse,
      phase11,
      environment,
      languageToolchains,
      systemExposure,
      environmentRepair,
      provisioning,
      extensionService,
      extensionRuntimeState,
      extensionAuth,
      inlineCompletion,
      diagnosticsService,
      resolveRipgrepBinary(),
      getChildEnv
    )
    activeWorkspaceRuntime = workspaceRuntime
    handle(IPC_CHANNELS.integrations, async (_event, input: unknown): Promise<IntegrationResult> => {
      try {
        const hub = integrationFor()
        if (!hub) throw new HubError('Open a workspace window first.')
        return integrationResultSchema.parse({ok:true, data:await hub.manage(input)})
      } catch (error) {
        return {ok:false, error:error instanceof HubError ? error.message : 'Check your project trust, server connection and configuration.'}
      }
    })
    logStartup('info', 'ipc_registered')

    const windowList = (): ReturnType<typeof windowListResultSchema.parse> => {
      const current = workspaceRuntime.current()
      if (current === undefined) {
        return windowListResultSchema.parse({ ok: false, error: { code: 'E-WINDOW-NONE', message: 'This request did not come from an IDE window.' } })
      }
      return windowListResultSchema.parse({
        ok: true,
        data: {
          windows: workspaceRuntime.list()
            .sort((a, b) => a.createdAt - b.createdAt)
            .map((state) => windowInfo(state)),
          currentWindowId: current.id
        }
      })
    }
    handle(IPC_CHANNELS.windowsList, () => windowList())
    handle(IPC_CHANNELS.windowsOpenNew, async (_event, input: unknown) => {
      const parsed = windowOpenInputSchema.safeParse(input)
      if (!parsed.success) {
        return windowOpenResultEnvelopeSchema.parse({ ok: false, error: { code: 'E-WINDOW-INVALID', message: 'The project path is invalid.' } })
      }
      const workspace = directoryWorkspace(parsed.data.path)
      if (workspace === null) {
        return windowOpenResultEnvelopeSchema.parse({ ok: false, error: { code: 'E-WINDOW-NOT-DIRECTORY', message: 'That project folder does not exist on disk.' } })
      }
      if (workspaceRuntime.list().length >= MAX_NATIVE_WINDOWS) {
        return windowOpenResultEnvelopeSchema.parse({ ok: false, error: { code: 'E-WINDOW-LIMIT', message: `Close a project window first (limit ${MAX_NATIVE_WINDOWS}).` } })
      }
      const existing = workspaceRuntime.byWorkspace(workspace.path)
      if (existing !== undefined) {
        workspaceRuntime.focus(existing.id)
        return windowOpenResultEnvelopeSchema.parse({
          ok: true,
          data: { opened: false, focusedExisting: true, window: windowInfo(existing) }
        })
      }
      try {
        const created = await createMainWindow({ workspacePath: workspace.path })
        const state = workspaceRuntime.list().find((candidate) => candidate.window === created)
        if (state === undefined) throw new Error('The new window did not register.')
        return windowOpenResultEnvelopeSchema.parse({
          ok: true,
          data: { opened: true, focusedExisting: false, window: windowInfo(state) }
        })
      } catch (error) {
        return windowOpenResultEnvelopeSchema.parse({
          ok: false,
          error: { code: 'E-WINDOW-OPEN', message: error instanceof Error ? error.message : 'The project window could not be opened.' }
        })
      }
    })
    handle(IPC_CHANNELS.windowsFocus, (_event, input: unknown) => {
      const parsed = windowFocusInputSchema.safeParse(input)
      if (!parsed.success || !workspaceRuntime.focus(parsed.data.windowId)) {
        return windowMutationResultSchema.parse({ ok: false, error: { code: 'E-WINDOW-NOT-FOUND', message: 'That project window is no longer open.' } })
      }
      return windowMutationResultSchema.parse({ ok: true, data: {} })
    })
    handle(IPC_CHANNELS.windowsReveal, (_event, input: unknown) => {
      const parsed = windowRevealInputSchema.safeParse(input)
      if (!parsed.success) {
        return windowMutationResultSchema.parse({ ok: false, error: { code: 'E-WINDOW-INVALID', message: 'The project path is invalid.' } })
      }
      try {
        if (!statSync(parsed.data.path).isDirectory()) throw new Error('not a directory')
      } catch {
        return windowMutationResultSchema.parse({ ok: false, error: { code: 'E-WINDOW-MISSING', message: 'That project folder no longer exists.' } })
      }
      shell.showItemInFolder(parsed.data.path)
      return windowMutationResultSchema.parse({ ok: true, data: {} })
    })
    handle(IPC_CHANNELS.windowsCloseState, (_event, input: unknown) => {
      const parsed = windowCloseStateInputSchema.safeParse(input)
      const state = workspaceRuntime.current()
      if (!parsed.success || state === undefined || state.closeRequestId !== parsed.data.requestId) {
        return windowMutationResultSchema.parse({ ok: false, error: { code: 'E-WINDOW-CLOSE', message: 'The close request is no longer active.' } })
      }
      closeStateWaiters.get(parsed.data.requestId)?.(parsed.data.dirtyCount)
      return windowMutationResultSchema.parse({ ok: true, data: {} })
    })
    handle(IPC_CHANNELS.windowsSaveAllResult, (_event, input: unknown) => {
      const parsed = windowSaveAllResultInputSchema.safeParse(input)
      const state = workspaceRuntime.current()
      if (!parsed.success || state === undefined || state.closeRequestId !== parsed.data.requestId) {
        return windowMutationResultSchema.parse({ ok: false, error: { code: 'E-WINDOW-SAVE', message: 'The save request is no longer active.' } })
      }
      saveAllWaiters.get(parsed.data.requestId)?.(parsed.data)
      return windowMutationResultSchema.parse({ ok: true, data: {} })
    })

    // BUNDLED RUNTIME HYDRATION (shipping): prepare the runtime that ships inside the
    // installer — no network, no catalog, no dialog. Runs in the background after the
    // IPC surfaces exist (so the progress is visible through install_jobs and the
    // environment broadcast), and is idempotent on every later launch. A dev run has
    // no installer payload, so it only hydrates through the explicit
    // OPENASSIST_BUNDLED_DIR seam (the E2E path that exercises the real artifact).
    const bundledOverride = process.env.OPENASSIST_BUNDLED_DIR ?? null
    if (app.isPackaged || bundledOverride !== null) {
      logStartup('info', 'bundled_runtime_hydration_started')
      void provisioning
        .hydrateBundledRuntimes(bundledSetupDirectory(), new AbortController().signal)
        .then((jobs) => {
          // A job that ended `failed` still comes back in this list — surface it as
          // the error it is. The old green `bundled_runtimes_hydrated` line sat on
          // top of E-INSTALL-PROBE failures and hid them from every startup log.
          const failed = jobs.filter((candidate) => candidate.state === 'failed')
          for (const job of failed) {
            logStartup('error', 'bundled_runtime_install_failed', {
              jobId: job.id,
              target: job.target,
              errorCode: job.errorCode,
              errorMessage: job.error?.message ?? null
            })
          }
          if (jobs.length > 0) {
            logStartup('info', 'bundled_runtimes_hydrated', { jobs: jobs.length, failed: failed.length })
          }
        })
        .catch((error: unknown) => {
          logStartup('warn', 'bundled_runtime_hydration_failed', {}, error)
        })
    }

    Menu.setApplicationMenu(buildApplicationMenu(app.isPackaged))
    let mainWindow: BrowserWindow | null = null
    const restoredPaths = new Set<string>()
    for (const row of database.windows.listOpen()) {
      if (workspaceRuntime.list().length >= MAX_NATIVE_WINDOWS) {
        database.windows.markClosed(row.id)
        continue
      }
      if (row.workspacePath === null) {
        // Project-less windows are never restored; the final fallback creates one
        // blank window only when there is no project to recover.
        database.windows.markClosed(row.id)
        continue
      }
      if (restoredPaths.has(row.workspacePath)) {
        database.windows.markClosed(row.id)
        continue
      }
      const workspace = directoryWorkspace(row.workspacePath)
      if (workspace === null) {
        // A moved/deleted project must not produce a broken window on every launch.
        database.windows.markClosed(row.id)
        logStartup('warn', 'window_restore_missing_workspace', {})
        continue
      }
      restoredPaths.add(row.workspacePath)
      const window = await createMainWindow({ windowId: row.id, workspacePath: row.workspacePath, bounds: row.bounds })
      if (mainWindow === null) mainWindow = window
    }
    openExplorerFolder = async path => {
      const existing = workspaceRuntime.byWorkspace(path)
      if (existing) { workspaceRuntime.focus(existing.id); return existing.window }
      return await createMainWindow({ workspacePath: path, openEditor: true })
    }
    const initialFolder = explorerFolder(process.argv)
    if (initialFolder) pendingExplorerFolders.add(initialFolder)
    for (const path of pendingExplorerFolders) {
      try { mainWindow = await openExplorerFolder(path) }
      catch (error) { dialog.showErrorBox('Open with SXCLAW', String(error)) }
    }
    pendingExplorerFolders.clear()
    if (mainWindow === null) mainWindow = await createMainWindow()
    const focusedWindow = mainWindow
    focusedWindow.focus()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createMainWindow()
          .then((window) => {
            mainWindow = window
          })
          .catch((error: unknown) => {
            logStartup('error', 'window_recreation_failed', {}, error)
          })
      }
    })
  }).catch((error: unknown) => {
    logStartup('error', 'startup_failed', {}, error)
    dialog.showErrorBox(
      'SXCLAW could not start',
      'The application could not finish starting. Review the local startup log for details.'
    )
    app.exit(1)
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

async function saveTextFile(
  event: Electron.IpcMainInvokeEvent,
  suggestedName: string,
  contents: string
): Promise<string | undefined> {
  const window = BrowserWindow.fromWebContents(event.sender)
  const selection = window === null
    ? await dialog.showSaveDialog({ defaultPath: suggestedName })
    : await dialog.showSaveDialog(window, { defaultPath: suggestedName })
  if (selection.canceled || selection.filePath === undefined) return undefined
  writeFileSync(selection.filePath, contents, { encoding: 'utf8' })
  return selection.filePath
}
