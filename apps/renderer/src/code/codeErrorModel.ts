// §31 error anatomy for the CODE section stores (Changes review, coding agent,
// debugger). Pure and DOM-free: each store records a locale-free operation id +
// normalized cause (see errors/opError.ts), and these functions turn that into the
// localized SxError the shared ErrorAnatomy card renders. No store holds a locale,
// and no CODE surface dumps a raw `result.error.message` string any more.
import type { CodePatchIssue, SxError } from '@openassist/shared-contracts'
import { fill } from '../fill-template'
import { opError, presentOpError, type OpError } from '../errors/opError'

// --- Changes review (patch-store) ------------------------------------------------

export type PatchOp = 'list' | 'preview' | 'apply' | 'reject'

/** A Changes-review failure. `conflict` and `not-applied` are not IPC failures: the
 *  apply call succeeded but main reported that nothing was written (all-or-nothing,
 *  code-patch-service.apply). They are surfaced instead of being silently refreshed. */
export type PatchStoreError =
  | OpError<PatchOp>
  | { readonly op: 'conflict'; readonly path: string | null }
  | { readonly op: 'not-applied'; readonly issues: readonly CodePatchIssue[] }

export type PatchErrorKey =
  | 'codeErrPatchList'
  | 'codeErrPatchPreview'
  | 'codeErrPatchApply'
  | 'codeErrPatchReject'
  | 'codeErrPatchConflict'
  | 'codeErrPatchConflictWhy'
  | 'codeErrPatchConflictFileWhy'
  | 'codeErrPatchConflictTried'
  | 'codeErrPatchNotApplied'
  | 'codeErrPatchNotAppliedWhy'

const PATCH_OP_TITLE: Record<PatchOp, PatchErrorKey> = {
  list: 'codeErrPatchList',
  preview: 'codeErrPatchPreview',
  apply: 'codeErrPatchApply',
  reject: 'codeErrPatchReject'
}

/** Most issues main reports per apply are listed verbatim in Details; the summary
 *  line names the count so a long list never floods the card. */
const MAX_ISSUE_LINES = 20

export function patchErrorToSx(err: PatchStoreError, text: Record<PatchErrorKey, string>): SxError {
  switch (err.op) {
    case 'conflict':
      return {
        code: 'PATCH_CONFLICT',
        what: text.codeErrPatchConflict,
        why: err.path === null ? text.codeErrPatchConflictWhy : fill(text.codeErrPatchConflictFileWhy, { path: err.path }),
        // True by construction: the store re-previews the patch right after a conflict.
        tried: [text.codeErrPatchConflictTried]
      }
    case 'not-applied': {
      const lines = err.issues.slice(0, MAX_ISSUE_LINES).map((issue) => `${issue.path}: ${issue.message}`)
      return {
        code: 'PATCH_NOT_APPLIED',
        what: text.codeErrPatchNotApplied,
        why: fill(text.codeErrPatchNotAppliedWhy, { count: String(err.issues.length) }),
        ...(lines.length > 0 ? { raw: lines.join('\n') } : {})
      }
    }
    default:
      return presentOpError(err, (op) => text[PATCH_OP_TITLE[op]])
  }
}

// --- Coding agent (agent-store) --------------------------------------------------

export type AgentOp = 'permission' | 'start' | 'turn' | 'audit'

export type AgentErrorKey = 'codeErrAgentPermission' | 'codeErrAgentStart' | 'codeErrAgentTurn' | 'codeErrAgentAudit'

const AGENT_OP_TITLE: Record<AgentOp, AgentErrorKey> = {
  permission: 'codeErrAgentPermission',
  start: 'codeErrAgentStart',
  turn: 'codeErrAgentTurn',
  audit: 'codeErrAgentAudit'
}

export function agentErrorToSx(err: OpError<AgentOp>, text: Record<AgentErrorKey, string>): SxError {
  return presentOpError(err, (op) => text[AGENT_OP_TITLE[op]])
}

// --- AI chat dock (ai-store) -----------------------------------------------------

export type AIDockOp = 'models' | 'sessions' | 'load' | 'create' | 'delete' | 'send' | 'turn' | 'context'

/** An AI-dock failure. `no-model` and `no-context-map` are not IPC failures: nothing
 *  was sent / attached, and the reason is a known local condition, so it carries no
 *  cause — the copy is fully localized instead of a hard-coded English string. */
export type AIDockError =
  | OpError<AIDockOp>
  | { readonly op: 'no-model' }
  | { readonly op: 'no-context-map' }

export type AIDockErrorKey =
  | 'codeErrAiModels'
  | 'codeErrAiSessions'
  | 'codeErrAiLoad'
  | 'codeErrAiCreate'
  | 'codeErrAiDelete'
  | 'codeErrAiSend'
  | 'codeErrAiTurn'
  | 'codeErrAiContext'
  | 'codeErrAiNoModel'
  | 'codeErrAiNoModelWhy'
  | 'codeContextNoMap'

const AI_OP_TITLE: Record<AIDockOp, AIDockErrorKey> = {
  models: 'codeErrAiModels',
  sessions: 'codeErrAiSessions',
  load: 'codeErrAiLoad',
  create: 'codeErrAiCreate',
  delete: 'codeErrAiDelete',
  send: 'codeErrAiSend',
  turn: 'codeErrAiTurn',
  context: 'codeErrAiContext'
}

export function aiDockErrorToSx(err: AIDockError, text: Record<AIDockErrorKey, string>): SxError {
  switch (err.op) {
    case 'no-model':
      return { code: 'AI_NO_MODEL', what: text.codeErrAiNoModel, why: text.codeErrAiNoModelWhy }
    case 'no-context-map':
      return { code: 'CONTEXT_MAP_EMPTY', what: text.codeErrAiContext, why: text.codeContextNoMap }
    default:
      return presentOpError(err, (op) => text[AI_OP_TITLE[op]])
  }
}

// --- Workspace + files (code-store) ----------------------------------------------

export type WorkspaceOp = 'hydrate' | 'open-folder' | 'create-project' | 'clone' | 'open-file' | 'save' | 'overwrite' | 'reload'

/** A workspace/file failure. File ops name the workspace-relative `path` in the
 *  localized title; folder-level ops carry `path: null`. `not-loaded` is a local
 *  condition (a save was requested for a file the editor never loaded), so it has no
 *  cause — the copy is fully localized instead of a hard-coded English sentence. */
export type WorkspaceError =
  | (OpError<WorkspaceOp> & { readonly path: string | null })
  | { readonly op: 'not-loaded'; readonly path: string }

export type WorkspaceErrorKey =
  | 'codeErrWsHydrate'
  | 'codeErrWsOpenFolder'
  | 'codeErrWsCreateProject'
  | 'codeErrWsClone'
  | 'codeErrWsOpenFile'
  | 'codeErrWsSave'
  | 'codeErrWsOverwrite'
  | 'codeErrWsReload'
  | 'codeErrWsNotLoadedWhy'

const WORKSPACE_OP_TITLE: Record<WorkspaceOp, WorkspaceErrorKey> = {
  hydrate: 'codeErrWsHydrate',
  'open-folder': 'codeErrWsOpenFolder',
  'create-project': 'codeErrWsCreateProject',
  clone: 'codeErrWsClone',
  'open-file': 'codeErrWsOpenFile',
  save: 'codeErrWsSave',
  overwrite: 'codeErrWsOverwrite',
  reload: 'codeErrWsReload'
}

/** Record a workspace/file op failure, keeping which file it concerned. */
export function workspaceError(op: WorkspaceOp, cause: unknown, path: string | null = null): WorkspaceError {
  return { ...opError(op, cause), path }
}

export function workspaceErrorToSx(err: WorkspaceError, text: Record<WorkspaceErrorKey, string>): SxError {
  if (err.op === 'not-loaded') {
    return {
      code: 'FILE_NOT_LOADED',
      what: fill(text.codeErrWsSave, { path: err.path }),
      why: text.codeErrWsNotLoadedWhy
    }
  }
  const path = err.path ?? ''
  return presentOpError(err, (op) => fill(text[WORKSPACE_OP_TITLE[op]], { path }))
}

// --- Source Control (CodeGitPanel) -----------------------------------------------

export type GitOp =
  | 'status'
  | 'stage'
  | 'unstage'
  | 'discard'
  | 'commit'
  | 'branches'
  | 'checkout'
  | 'branch'
  | 'branches'
  | 'delete-branch'
  | 'rename-branch'
  | 'branch-set-upstream'
  | 'stash-save'
  | 'stash-list'
  | 'stash-pop'
  | 'stash-drop'
  | 'amend'
  | 'reset'
  | 'abort-operation'
  | 'recover-discard'
  | 'cherry-pick'
  | 'continue-operation'
  | 'remote-add'
  | 'remote-rename'
  | 'remote-set-url'
  | 'remote-remove'
  | 'pull'
  | 'fetch'
  | 'push'
  | 'init'

export type GitErrorKey =
  | 'codeErrGitStatus'
  | 'codeErrGitStage'
  | 'codeErrGitUnstage'
  | 'codeErrGitDiscard'
  | 'codeErrGitInit'
  | 'codeErrGitFetch'
  | 'codeErrGitPull'
  | 'codeErrGitPush'
  | 'codeErrGitBranch'
  | 'codeErrGitDeleteBranch'
  | 'codeErrGitRenameBranch'
  | 'codeErrGitSetUpstream'
  | 'codeErrGitStashSave'
  | 'codeErrGitStashList'
  | 'codeErrGitStashPop'
  | 'codeErrGitStashDrop'
  | 'codeErrGitAmend'
  | 'codeErrGitReset'
  | 'codeErrGitAbort'
  | 'codeErrGitRecover'
  | 'codeErrGitCherryPick'
  | 'codeErrGitContinue'
  | 'codeErrGitRemote'
  | 'codeErrGitCheckout'
  | 'codeErrGitCommit'

const GIT_OP_TITLE: Record<GitOp, GitErrorKey> = {
  status: 'codeErrGitStatus',
  stage: 'codeErrGitStage',
  unstage: 'codeErrGitUnstage',
  discard: 'codeErrGitDiscard',
  init: 'codeErrGitInit',
  fetch: 'codeErrGitFetch',
  pull: 'codeErrGitPull',
  push: 'codeErrGitPush',
  branch: 'codeErrGitBranch',
  'delete-branch': 'codeErrGitDeleteBranch',
  'rename-branch': 'codeErrGitRenameBranch',
  'branch-set-upstream': 'codeErrGitSetUpstream',
  branches: 'codeErrGitBranch',
  'stash-save': 'codeErrGitStashSave',
  'stash-list': 'codeErrGitStashList',
  'stash-pop': 'codeErrGitStashPop',
  'stash-drop': 'codeErrGitStashDrop',
  amend: 'codeErrGitAmend',
  reset: 'codeErrGitReset',
  'abort-operation': 'codeErrGitAbort',
  'recover-discard': 'codeErrGitRecover',
  'cherry-pick': 'codeErrGitCherryPick',
  'continue-operation': 'codeErrGitContinue',
  'remote-add': 'codeErrGitRemote',
  'remote-rename': 'codeErrGitRemote',
  'remote-set-url': 'codeErrGitRemote',
  'remote-remove': 'codeErrGitRemote',
  checkout: 'codeErrGitCheckout',
  commit: 'codeErrGitCommit'
}

/** Git's own message (e.g. a rejected non-fast-forward push or an auth failure) stays
 *  verbatim in Why/Details — the title only names WHICH operation failed. */
export function gitErrorToSx(err: OpError<GitOp>, text: Record<GitErrorKey, string>): SxError {
  return presentOpError(err, (op) => text[GIT_OP_TITLE[op]])
}

/** The error to keep after a SUCCESSFUL status read. It resolves only a previous
 *  status failure: ops such as commit/branch refresh status right after finishing,
 *  so clearing everything would wipe the op's own failure before it could be read. */
export function afterGitStatusOk(previous: OpError<GitOp> | null): OpError<GitOp> | null {
  return previous?.op === 'status' ? null : previous
}

// --- Debugger (debug-store) ------------------------------------------------------

export type DebugOp = 'launch' | 'attach' | 'control' | 'frame' | 'breakpoints' | 'evaluate' | 'dotnet' | 'native' | 'flutter'

export type DebugErrorKey =
  | 'codeErrDebugLaunch'
  | 'codeErrDebugAttach'
  | 'codeErrDebugControl'
  | 'codeErrDebugFrame'
  | 'codeErrDebugBreakpoints'
  | 'codeErrDebugEvaluate'
  | 'codeErrDebugDotnet'
  | 'codeErrDebugNative'
  | 'codeErrDebugFlutter'

const DEBUG_OP_TITLE: Record<DebugOp, DebugErrorKey> = {
  launch: 'codeErrDebugLaunch',
  attach: 'codeErrDebugAttach',
  control: 'codeErrDebugControl',
  frame: 'codeErrDebugFrame',
  breakpoints: 'codeErrDebugBreakpoints',
  evaluate: 'codeErrDebugEvaluate',
  dotnet: 'codeErrDebugDotnet',
  native: 'codeErrDebugNative',
  flutter: 'codeErrDebugFlutter'
}

export function debugErrorToSx(err: OpError<DebugOp>, text: Record<DebugErrorKey, string>): SxError {
  return presentOpError(err, (op) => text[DEBUG_OP_TITLE[op]])
}

// --- CODE settings (code-settings-store) -----------------------------------------

export type CodeSettingsOp = 'hydrate' | 'save'

export type CodeSettingsErrorKey = 'codeErrSettingsHydrate' | 'codeErrSettingsSave'

const CODE_SETTINGS_OP_TITLE: Record<CodeSettingsOp, CodeSettingsErrorKey> = {
  hydrate: 'codeErrSettingsHydrate',
  save: 'codeErrSettingsSave'
}

export function codeSettingsErrorToSx(
  err: OpError<CodeSettingsOp>,
  text: Record<CodeSettingsErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[CODE_SETTINGS_OP_TITLE[op]])
}

// --- Project search / Problems (small CODE panels) -------------------------------

export type CodeSearchOp = 'search'
export type CodeSearchErrorKey = 'codeErrSearch'

export function codeSearchErrorToSx(
  err: OpError<CodeSearchOp>,
  text: Record<CodeSearchErrorKey, string>
): SxError {
  return presentOpError(err, () => text.codeErrSearch)
}

export type CodeProblemsOp = 'sessions'
export type CodeProblemsErrorKey = 'codeErrProblems'

export function codeProblemsErrorToSx(
  err: OpError<CodeProblemsOp>,
  text: Record<CodeProblemsErrorKey, string>
): SxError {
  return presentOpError(err, () => text.codeErrProblems)
}

// --- Git diff viewer (CodeGitDiffView) -------------------------------------------

/** `diff` is a real IPC failure (git's own cause in Why/Details). `editor` is the
 *  local "Monaco could not be loaded" condition, which has no backend cause — a
 *  fully-localized pair is used instead of an English-only literal. */
export type CodeGitDiffError = OpError<'diff'> | { readonly op: 'editor' }

export type CodeGitDiffErrorKey = 'codeErrGitDiff' | 'codeErrGitDiffEditor' | 'codeErrGitDiffEditorWhy'

export function codeGitDiffErrorToSx(
  err: CodeGitDiffError,
  text: Record<CodeGitDiffErrorKey, string>
): SxError {
  if (err.op === 'editor') {
    return { code: 'EDITOR_LOAD_FAILED', what: text.codeErrGitDiffEditor, why: text.codeErrGitDiffEditorWhy }
  }
  return presentOpError(err, () => text.codeErrGitDiff)
}

// --- Task runner (CodeTasksPanel) -------------------------------------------------

export type CodeTasksOp = 'load' | 'detect' | 'run' | 'stop' | 'config-delete'
export type CodeTasksErrorKey =
  | 'codeErrTasksLoad'
  | 'codeErrTasksDetect'
  | 'codeErrTasksRun'
  | 'codeErrTasksStop'
  | 'codeErrTasksConfigDelete'

const CODE_TASKS_OP_TITLE: Record<CodeTasksOp, CodeTasksErrorKey> = {
  load: 'codeErrTasksLoad',
  detect: 'codeErrTasksDetect',
  run: 'codeErrTasksRun',
  stop: 'codeErrTasksStop',
  'config-delete': 'codeErrTasksConfigDelete'
}

export function codeTasksErrorToSx(
  err: OpError<CodeTasksOp>,
  text: Record<CodeTasksErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[CODE_TASKS_OP_TITLE[op]])
}

// --- Terminal (CodeTerminalPanel) ------------------------------------------------

export type CodeTerminalOp = 'load' | 'create' | 'restart'
export type CodeTerminalErrorKey = 'codeErrTermLoad' | 'codeErrTermCreate' | 'codeErrTermRestart'

const CODE_TERMINAL_OP_TITLE: Record<CodeTerminalOp, CodeTerminalErrorKey> = {
  load: 'codeErrTermLoad',
  create: 'codeErrTermCreate',
  restart: 'codeErrTermRestart'
}

export function codeTerminalErrorToSx(
  err: OpError<CodeTerminalOp>,
  text: Record<CodeTerminalErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[CODE_TERMINAL_OP_TITLE[op]])
}

// --- Explorer (CodeExplorer) -----------------------------------------------------

export type CodeExplorerOp = 'list' | 'rename' | 'create' | 'delete' | 'move'

export type CodeExplorerErrorKey =
  | 'codeErrExplorerList'
  | 'codeErrExplorerRename'
  | 'codeErrExplorerCreate'
  | 'codeErrExplorerDelete'
  | 'codeErrExplorerMove'

const CODE_EXPLORER_OP_TITLE: Record<CodeExplorerOp, CodeExplorerErrorKey> = {
  list: 'codeErrExplorerList',
  rename: 'codeErrExplorerRename',
  create: 'codeErrExplorerCreate',
  delete: 'codeErrExplorerDelete',
  move: 'codeErrExplorerMove'
}

export function codeExplorerErrorToSx(
  err: OpError<CodeExplorerOp>,
  text: Record<CodeExplorerErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[CODE_EXPLORER_OP_TITLE[op]])
}
