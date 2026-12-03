/**
 * CodeGitPanel — Source Control (PRDIDE FR-CODE-051…057).
 *
 * Real git, real states: the panel never renders an empty tree as "clean"
 * unless the repo IS clean — a non-repo shows the Initialize action instead.
 * Destructive ops (discard, push) always confirm with the exact command's
 * effect spelled out. Status refreshes are event-driven (codegit events +
 * the fs watcher), never polled on a timer.
 */

import {
  GitBranch,
  FileDiff,
  Globe,
  GitCommitHorizontal,
  GitPullRequestArrow,
  HardDriveDownload,
  History,
  LoaderCircle,
  Link,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Archive,
  ArchiveRestore,
  Package,
  Pencil,
  Trash2,
  Undo2,
  Upload
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CodeGitBranches, CodeGitDiscardState, CodeGitLog, CodeGitOperationState, CodeGitStatus } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { useDialogFocus } from '../useDialogFocus'
import { afterGitStatusOk, gitErrorToSx, type GitOp } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import { CodeGitDiffView } from './CodeGitDiffView'

type LocalizedText = Record<keyof typeof en, string>

const STATUS_LABEL_KEYS: Record<string, 'codeGitModified' | 'codeGitAdded' | 'codeGitDeleted' | 'codeGitRenamed' | 'codeGitUntracked'> = {
  M: 'codeGitModified',
  A: 'codeGitAdded',
  D: 'codeGitDeleted',
  R: 'codeGitRenamed',
  '?': 'codeGitUntracked'
}

export function CodeGitPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const treeVersion = useCodeStore((state) => state.treeVersion)
  const openFile = useCodeStore((state) => state.openFile)
  // Destructive-action confirmations are user-configurable (FR-CODE-069). When a
  // toggle is off the guard dialog is skipped and the op runs directly.
  const confirmDiscard = useCodeSettings((state) => state.settings.git.confirmDiscard)
  const confirmPush = useCodeSettings((state) => state.settings.git.confirmPush)

  const [status, setStatus] = useState<CodeGitStatus | null>(null)
  const [branches, setBranches] = useState<CodeGitBranches | null>(null)
  const [history, setHistory] = useState<CodeGitLog | null>(null)
  // §31: which git operation failed (locale-free) + the normalized cause; the card
  // below localizes it. Git's own message stays verbatim in Why/Details.
  const [error, setError] = useState<OpError<GitOp> | null>(null)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(() => (error === null ? null : gitErrorToSx(error, text)), [error, text])
  const [busy, setBusy] = useState<GitOp | null>(null)
  const [authorName, setAuthorName] = useState('')
  const [authorEmail, setAuthorEmail] = useState('')
  const [accounts, setAccounts] = useState<string[]>([])
  const [accountError, setAccountError] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')
  const [diffFor, setDiffFor] = useState<{ path: string; staged: boolean } | null>(null)
  const [pendingDiscard, setPendingDiscard] = useState<string | null>(null)
  const [pushConfirm, setPushConfirm] = useState(false)
  const [amendConfirm, setAmendConfirm] = useState(false)
  const [resetTarget, setResetTarget] = useState<{ hash: string; shortHash: string } | null>(null)
  const [resetMode, setResetMode] = useState<'soft' | 'mixed' | 'hard'>('mixed')
  const [stashes, setStashes] = useState<string[]>([])
  const [remotes, setRemotes] = useState<{ name: string; fetchUrl: string; pushUrl: string }[]>([])
  const [remoteName, setRemoteName] = useState('')
  const [remoteUrl, setRemoteUrl] = useState('')
  const [renamingRemote, setRenamingRemote] = useState<string | null>(null)
  const [renameRemoteValue, setRenameRemoteValue] = useState('')
  const [editingRemoteUrl, setEditingRemoteUrl] = useState<string | null>(null)
  const [remoteUrlDraft, setRemoteUrlDraft] = useState('')
  // Force-delete is destructive and only reachable after a TYPED confirmation (arreui §23).
  const [forceDeleteName, setForceDeleteName] = useState<string | null>(null)
  const [forceDeleteInput, setForceDeleteInput] = useState('')
  // Destructive confirms — real modal focus (focus in, Tab trap, Escape cancels,
  // focus restored on close).
  const discardDialogRef = useRef<HTMLDivElement>(null)
  const pushDialogRef = useRef<HTMLDivElement>(null)
  const forceDeleteDialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(pendingDiscard !== null, () => setPendingDiscard(null), discardDialogRef)
  useDialogFocus(pushConfirm, () => setPushConfirm(false), pushDialogRef)
  useDialogFocus(forceDeleteName !== null, () => { setForceDeleteName(null); setForceDeleteInput('') }, forceDeleteDialogRef)
  const amendDialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(amendConfirm, () => setAmendConfirm(false), amendDialogRef)
  const resetDialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(resetTarget !== null, () => setResetTarget(null), resetDialogRef)
  const [branchMenuOpen, setBranchMenuOpen] = useState(false)
  const [newBranchName, setNewBranchName] = useState('')
  const [renamingBranch, setRenamingBranch] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  // Commit history pages 20 at a time; "Show more" fetches the NEXT page with a skip cursor.
  const [loadingMore, setLoadingMore] = useState(false)
  const [gitOperation, setGitOperation] = useState<CodeGitOperationState | null>(null)
  const [discardState, setDiscardState] = useState<CodeGitDiscardState | null>(null)
  const LOG_PAGE = 20

  const refreshStatus = useCallback(async (): Promise<void> => {
    const revision = useCodeStore.getState().workspaceRevision
    const [statusResult, branchesResult, logResult, stashResult] = await Promise.all([
      window.desktopApi.codegit.getStatus(),
      window.desktopApi.codegit.branches(),
      window.desktopApi.codegit.log({ limit: LOG_PAGE, skip: 0 }),
      window.desktopApi.codegit.stashList()
    ])
    if (revision !== useCodeStore.getState().workspaceRevision) return
    if (statusResult.ok) {
      setStatus(statusResult.data)
      setError(afterGitStatusOk)
    } else {
      setError(opError('status', statusResult.error))
    }
    if (branchesResult.ok) setBranches(branchesResult.data)
    if (logResult.ok) setHistory(logResult.data)
    if (stashResult.ok) setStashes(stashResult.data.stashes.map((s) => s.subject))
    else setStashes([])
    if (statusResult.ok && !statusResult.data.isRepo) {
      setRemotes([])
      setGitOperation(null)
      setDiscardState(null)
      return
    }
    const [remoteResult, operationResult, discardResult] = await Promise.all([
      window.desktopApi.codegit.remotes(), window.desktopApi.codegit.operation(), window.desktopApi.codegit.discardState()
    ])
    if (revision !== useCodeStore.getState().workspaceRevision) return
    setRemotes(remoteResult.ok ? remoteResult.data.remotes : [])
    setGitOperation(operationResult.ok ? operationResult.data : null)
    setDiscardState(discardResult.ok ? discardResult.data : null)
  }, [])

  const refreshing = useRef(false)
  const refreshAgain = useRef(false)
  const refresh = useCallback(async (): Promise<void> => {
    if (refreshing.current) {
      refreshAgain.current = true
      return
    }
    refreshing.current = true
    try {
      do {
        refreshAgain.current = false
        await refreshStatus()
      } while (refreshAgain.current)
    } catch (cause) {
      setError(opError('status', cause))
    } finally {
      refreshing.current = false
    }
  }, [refreshStatus])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    return window.desktopApi.codegit.onEvent((event) => {
      if (event.type === 'status') void refresh()
    })
  }, [refresh])

  // File watcher events can change the tree (e.g. external edits) — refresh.
  useEffect(() => {
    if (treeVersion === 0) return
    const timer = setTimeout(() => void refresh(), 200)
    return () => clearTimeout(timer)
  }, [treeVersion, refresh])

  const runOp = useCallback(async (label: GitOp, op: () => Promise<unknown>): Promise<boolean> => {
    setBusy(label)
    setError(null)
    try {
      const result = (await op()) as { ok: boolean; error?: { code: string; message: string } }
      if (!result.ok) {
        setError(opError(label, result.error))
      }
      return result.ok
    } catch (cause) {
      // A rejected IPC call (e.g. the main handler threw) must surface, not vanish
      // as an unhandled rejection with the panel silently idle.
      setError(opError(label, cause))
      return false
    } finally {
      setBusy(null)
    }
  }, [])

  const commitBranchRename = useCallback((from: string): void => {
    const to = renameValue.trim()
    if (to.length === 0 || to === from) { setRenamingBranch(null); return }
    void runOp('rename-branch', () => window.desktopApi.codegit.renameBranch({ from, to })).then(() => {
      setRenamingBranch(null)
      void refresh()
    })
  }, [renameValue, runOp, refresh])

  // Amend rewrites the previous commit, so it is gated behind a confirm dialog. When the
  // message box is non-empty that text becomes the new subject; otherwise `--no-edit` keeps it.
  const amendCommit = useCallback((): void => {
    setAmendConfirm(false)
    const message = commitMessage.trim()
    void runOp('amend', () => window.desktopApi.codegit.amendCommit(message.length > 0 ? { message } : {})).then((ok) => {
      if (ok) setCommitMessage('')
      void refresh()
    })
  }, [commitMessage, runOp, refresh])

  // Reset moves the branch; `hard` also discards worktree changes, so the dialog spells out the
  // consequence and the caller confirms. The target commit is pinned in state, not re-read later.
  const applyReset = useCallback((): void => {
    if (resetTarget === null) return
    const target = resetTarget.hash
    const mode = resetMode
    setResetTarget(null)
    void runOp('reset', () => window.desktopApi.codegit.reset({ mode, to: target })).then(() => void refresh())
  }, [resetTarget, resetMode, runOp, refresh])

  // A branch with no upstream can't be pushed by a bare `git push`; publish it to the first
  // remote and record the upstream instead of failing with a detached error.
  const pushCurrentBranch = useCallback((): void => {
    const setUpstream = status !== null && status.upstream === null && remotes.length > 0
    void runOp('push', () => window.desktopApi.codegit.push({ setUpstream }))
  }, [status, remotes, runOp])

  // Append the next page of commits (skip = how many are already shown) instead of re-fetching all.
  const showMoreHistory = useCallback(async (): Promise<void> => {
    if (history === null) return
    setLoadingMore(true)
    const page = await window.desktopApi.codegit.log({ limit: LOG_PAGE, skip: history.entries.length })
    setLoadingMore(false)
    if (!page.ok) return
    setHistory({ entries: [...history.entries, ...page.data.entries], truncated: page.data.truncated })
  }, [history])

  // Safe delete first. If git refuses (an unmerged or checked-out branch) the row offers a
  // TYPED force-delete confirm — a mistaken click can never reach `-D`.
  const requestDeleteBranch = useCallback(async (name: string): Promise<void> => {
    setBusy('delete-branch')
    setError(null)
    try {
    const result = await window.desktopApi.codegit.deleteBranch({ name, force: false })
      if (!result.ok) {
        setError(opError('delete-branch', result.error))
        if (result.error.code === 'E-GIT-BRANCH') { setForceDeleteName(name); setForceDeleteInput('') }
        return
      }
      void refresh()
    } catch (cause) {
      setError(opError('delete-branch', cause))
    } finally {
      setBusy(null)
    }
  }, [refresh])

  const confirmForceDelete = useCallback(async (): Promise<void> => {
    if (forceDeleteName === null || forceDeleteInput !== forceDeleteName) return
    const name = forceDeleteName
    setBusy('delete-branch')
    setError(null)
    try {
      const result = await window.desktopApi.codegit.deleteBranch({ name, force: true })
      if (!result.ok) { setError(opError('delete-branch', result.error)); return }
      setForceDeleteName(null)
      setForceDeleteInput('')
      void refresh()
    } catch (cause) {
      setError(opError('delete-branch', cause))
    } finally {
      setBusy(null)
    }
  }, [forceDeleteName, forceDeleteInput, refresh])

  const statusBadge = (file: CodeGitStatus['files'][number]): { letter: string; className: string } => {
    if (file.untracked) return { letter: 'U', className: 'code-git-badge-untracked' }
    const letter = (file.staged ? file.indexStatus : file.worktreeStatus) ?? 'M'
    const key = STATUS_LABEL_KEYS[letter] ?? 'codeGitModified'
    void key
    return {
      letter,
      className: letter === 'D' ? 'code-git-badge-deleted' : letter === 'A' ? 'code-git-badge-added' : 'code-git-badge-modified'
    }
  }

  const fileRow = (file: CodeGitStatus['files'][number]): React.JSX.Element => {
    const badge = statusBadge(file)
    const canUnstage = file.staged
    return (
      <div className="code-git-row" key={`${file.path}-${file.staged ? 's' : 'w'}`} title={file.path}>
        <span className={`code-git-badge ${badge.className}`} aria-hidden="true">{badge.letter}</span>
        <button
          className="code-git-file"
          onClick={() => {
            if (file.worktreeStatus === 'D' || file.indexStatus === 'D') setDiffFor({ path: file.path, staged: file.staged })
            else void openFile(file.path)
          }}
        >
          {file.path}
        </button>
        <div className="code-git-row-actions">
          <button
            className="code-icon-button"
            title={text.codeGitDiffTitle}
            aria-label={text.codeGitDiffTitle}
            onClick={() => setDiffFor({ path: file.path, staged: file.staged })}
          >
            <FileDiff size={12} />
          </button>
          {canUnstage ? (
            <button
              className="code-icon-button"
              disabled={busy !== null}
              title={text.codeGitUnstage}
              aria-label={text.codeGitUnstage}
              onClick={() => void runOp('unstage', () => window.desktopApi.codegit.unstage({ paths: [file.path] }))}
            >
              <Minus size={12} />
            </button>
          ) : (
            <button
              className="code-icon-button"
              disabled={busy !== null}
              title={text.codeGitStage}
              aria-label={text.codeGitStage}
              onClick={() => void runOp('stage', () => window.desktopApi.codegit.stage({ paths: [file.path] }))}
            >
              <Plus size={12} />
            </button>
          )}
          <button
            className="code-icon-button code-git-discard"
            disabled={busy !== null}
            title={text.codeGitDiscard}
            aria-label={text.codeGitDiscard}
            onClick={() => {
              if (confirmDiscard) setPendingDiscard(file.path)
              else void runOp('discard', () => window.desktopApi.codegit.discard({ paths: [file.path] }))
            }}
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>
    )
  }

  useEffect(() => {
    let active = true
    void window.desktopApi.codegit.githubAccounts().then(result => {
      if (!active) return
      if (result.ok) setAccounts(result.data)
      else setAccountError(result.error.message)
    }).catch(error => { if (active) setAccountError(String(error)) })
    return () => { active = false }
  }, [])
  const github = <section className="code-github-account" aria-label="GitHub account">
    <div><strong>GitHub</strong><span>{accounts.length ? accounts.join(', ') : 'No connected account'}</span></div>
    <button type="button" className="code-text-button" disabled={connecting} onClick={async () => {
      setConnecting(true)
      setAccountError('')
      try {
        const result = await window.desktopApi.codegit.githubLogin()
        if (result.ok) setAccounts(result.data)
        else setAccountError(result.error.message)
      } catch (error) { setAccountError(String(error)) }
      finally { setConnecting(false) }
    }}>{connecting ? 'Waiting for browser…' : accounts.length ? 'Add account' : 'Connect GitHub'}</button>
    {accountError && <p role="status">{accountError}</p>}
  </section>
  const stagedFiles = status?.files.filter((file) => file.staged) ?? []
  const unstagedFiles = status?.files.filter((file) => !file.staged && !file.untracked) ?? []
  const untrackedFiles = status?.files.filter((file) => file.untracked) ?? []
  const totalChanged = stagedFiles.length + unstagedFiles.length + untrackedFiles.length

  if (status !== null && !status.isRepo) {
    return (
      <div className="code-git-panel">
        {github}
        {errorRecord && <ErrorAnatomy error={errorRecord} chrome={errorChrome} />}
        <div className="code-git-empty">
          <GitBranch size={22} strokeWidth={1.4} />
          <p className="code-git-empty-title">{text.codeGitNotRepoTitle}</p>
          <p className="code-git-empty-body">{text.codeGitNotRepoBody}</p>
          <button
            className="code-primary-button"
            disabled={busy !== null}
            onClick={() => void runOp('init', async () => {
              const revision = useCodeStore.getState().workspaceRevision
              const result = await window.desktopApi.codegit.init()
              if (result.ok && revision === useCodeStore.getState().workspaceRevision) setStatus(result.data)
              return result
            })}
          >
            {busy === 'init' ? <LoaderCircle size={13} className="spin" /> : <GitBranch size={14} />}
            <span>{text.codeGitInit}</span>
          </button>
        </div>
      </div>
    )
  }


  const opKind = gitOperation?.kind ?? null
  return (
    <div className="code-git-panel">
      <div className="code-sidebar-header">
        <span className="code-sidebar-title">{text.codeGit}</span>
        <div className="code-sidebar-header-actions">
          <button
            className="code-icon-button"
            disabled={busy !== null}
            onClick={() => void refresh()}
            title={text.codeRefresh}
            aria-label={text.codeRefresh}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {opKind !== null && (
        <div className="code-git-operation" role="status">
          <span>
            {text.codeGitOperationInProgress.replace('{kind}', opKind)}
            {gitOperation !== null && gitOperation.conflicted.length > 0
              ? ` · ${text.codeGitOperationConflicts.replace('{count}', String(gitOperation.conflicted.length))}`
              : ''}
          </span>
          <button
            type="button"
            className="code-danger-button"
            disabled={busy !== null}
            onClick={() => { void runOp('abort-operation', () => window.desktopApi.codegit.abortOperation({ kind: opKind })).then(() => void refresh()) }}
          >
            {text.codeGitAbort}
          </button>
          <button
            type="button"
            className="code-secondary-button"
            disabled={busy !== null || gitOperation === null || gitOperation.conflicted.length > 0}
            title={gitOperation !== null && gitOperation.conflicted.length > 0 ? text.codeGitOperationConflicts.replace('{count}', String(gitOperation.conflicted.length)) : undefined}
            onClick={() => { void runOp('continue-operation', () => window.desktopApi.codegit.continueOperation({ kind: opKind })).then(() => void refresh()) }}
          >
            {text.codeGitContinue}
          </button>
        </div>
      )}

      {github}
      {status !== null && status.isRepo && (
        <div className="code-git-sync-row">
          <button
            className="code-text-button code-git-branch-btn"
            onClick={() => setBranchMenuOpen((current) => !current)}
            title={text.codeGitBranchesTitle}
            aria-haspopup="menu"
            aria-expanded={branchMenuOpen}
          >
            <GitBranch size={13} />
            <span>{status.branch ?? text.codeGitDetached}</span>
            {(status.ahead > 0 || status.behind > 0) && (
              <span className="code-git-sync-counts">
                {status.ahead > 0 ? `↑${status.ahead}` : ''}{status.behind > 0 ? `↓${status.behind}` : ''}
              </span>
            )}
          </button>
          <div className="code-git-sync-actions">
            <button className="code-icon-button" disabled={busy !== null} title={text.codeGitStashSave} aria-label={text.codeGitStashSave}
              onClick={() => void runOp('stash-save', () => window.desktopApi.codegit.stashSave()).then(() => void refresh())} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void runOp('stash-save', () => window.desktopApi.codegit.stashSave()).then(() => void refresh()) } }}>
              <Package size={13} />
            </button>
            <div className="code-git-stash-counter" role="status" aria-live="polite" aria-atomic="true" aria-label={`${text.codeGitStashList}: ${stashes.length}`}>{stashes.length === 0 ? text.codeGitStashEmpty : text.codeGitStashCount.replace('{count}', String(stashes.length))}</div>
            <button className="code-icon-button" disabled={busy !== null || stashes.length === 0} title={text.codeGitStashPop} aria-label={text.codeGitStashPop}
              onClick={() => void runOp('stash-pop', () => window.desktopApi.codegit.stashPop()).then(() => void refresh())} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void runOp('stash-pop', () => window.desktopApi.codegit.stashPop()).then(() => void refresh()) } }}>
              <ArchiveRestore size={13} />
            </button>
            <button className="code-icon-button" disabled={busy !== null || stashes.length === 0} title={text.codeGitStashDrop} aria-label={text.codeGitStashDrop}
              onClick={() => void runOp('stash-drop', () => window.desktopApi.codegit.stashDrop({ index: 0 })).then(() => void refresh())}>
              <Trash2 size={13} />
            </button>
            <button className="code-icon-button" disabled={busy !== null} title={text.codeGitFetch} aria-label={text.codeGitFetch}
              onClick={() => void runOp('fetch', () => window.desktopApi.codegit.fetch())}>
              <HardDriveDownload size={13} />
            </button>
            {discardState !== null && discardState.available && (
              <button className="code-icon-button" disabled={busy !== null} title={text.codeGitRecoverDiscard} aria-label={text.codeGitRecoverDiscard}
                onClick={() => { void runOp('recover-discard', () => window.desktopApi.codegit.recoverDiscard()).then(() => void refresh()) }}>
                <Undo2 size={13} />
              </button>
            )}
            <button className="code-icon-button" disabled={busy !== null} title={text.codeGitPull} aria-label={text.codeGitPull}
              onClick={() => void runOp('pull', () => window.desktopApi.codegit.pull())}>
              <GitPullRequestArrow size={13} />
            </button>
            <button className="code-icon-button" disabled={busy !== null} title={text.codeGitPush} aria-label={text.codeGitPush}
              onClick={() => {
                if (confirmPush) setPushConfirm(true)
                else pushCurrentBranch()
              }}>
              <Upload size={13} />
            </button>
          </div>
        </div>
      )}

      {branchMenuOpen && branches !== null && (
        <div className="code-git-branch-menu" role="menu">
          <div className="code-git-branch-menu-create">
            <input
              className="code-inline-input"
              value={newBranchName}
              placeholder={text.codeGitNewBranchPlaceholder}
              aria-label={text.codeGitNewBranch}
              onChange={(event) => setNewBranchName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && newBranchName.trim().length > 0) {
                  void runOp('branch', () =>
                    window.desktopApi.codegit.createBranch({ name: newBranchName.trim(), checkout: true })
                  ).then(() => {
                    setNewBranchName('')
                    setBranchMenuOpen(false)
                    void refresh()
                  })
                }
                if (event.key === 'Escape') setBranchMenuOpen(false)
              }}
            />
            <button
              className="code-text-button"
              disabled={newBranchName.trim().length === 0 || busy !== null}
              onClick={() => {
                void runOp('branch', () =>
                  window.desktopApi.codegit.createBranch({ name: newBranchName.trim(), checkout: true })
                ).then(() => {
                  setNewBranchName('')
                  setBranchMenuOpen(false)
                  void refresh()
                })
              }}
            >
              {text.codeGitNewBranch}
            </button>
          </div>
          {branches.branches.map((branch) => (
            <div key={branch.name} className="code-git-branch-row" data-current={branch.current}>
              {renamingBranch === branch.name ? (
                <>
                  <input
                    className="code-inline-input"
                    autoFocus
                    aria-label={text.codeGitRenameBranch}
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitBranchRename(branch.name)
                      if (event.key === 'Escape') setRenamingBranch(null)
                    }}
                  />
                  <button
                    type="button"
                    className="code-text-button"
                    disabled={renameValue.trim().length === 0 || busy !== null}
                    onClick={() => commitBranchRename(branch.name)}
                  >
                    {text.codeGitRenameSave}
                  </button>
                </>
              ) : (
                <button
                  className="code-git-branch-item"
                  role="menuitem"
                  onClick={() => {
                    setBranchMenuOpen(false)
                    if (!branch.current) {
                      void runOp('checkout', () => window.desktopApi.codegit.checkout({ name: branch.name, stash: false }))
                    }
                  }}
                >
                  <GitBranch size={12} />
                  <span>{branch.name}</span>
                  {branch.upstream !== null && <span className="code-git-branch-upstream" title={branch.upstream}>{branch.upstream}</span>}
                  {branch.current && <span className="code-git-current-badge">{text.codeGitCurrent}</span>}
                </button>
              )}
              {renamingBranch !== branch.name && (
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitRenameBranch}
                  title={text.codeGitRenameBranch}
                  disabled={busy !== null}
                  onClick={() => { setRenamingBranch(branch.name); setRenameValue(branch.name) }}
                >
                  <Pencil size={12} />
                </button>
              )}
              {!branch.current && renamingBranch !== branch.name && (
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitDeleteBranch}
                  title={text.codeGitDeleteBranch}
                  disabled={busy !== null}
                  onClick={() => { void requestDeleteBranch(branch.name) }}
                >
                  <Trash2 size={12} />
                </button>
              )}
              {!branch.current && renamingBranch !== branch.name && remotes.length > 0 && (
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitSetUpstream}
                  title={`${text.codeGitSetUpstream}: ${remotes[0]?.name ?? ''}/${branch.name}`}
                  disabled={busy !== null}
                  onClick={() => {
                    // Convenience: track this branch on the first remote (same target `push -u` uses).
                    const remote = remotes[0]?.name
                    if (remote === undefined) return
                    void runOp('branch-set-upstream', () => window.desktopApi.codegit.setBranchUpstream({ branch: branch.name, upstream: `${remote}/${branch.name}` })).then(() => void refresh())
                  }}
                >
                  <Link size={12} />
                </button>
              )}
              {!branch.current && renamingBranch !== branch.name && status !== null && status.files.length > 0 && (
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitStashAndSwitch}
                  title={text.codeGitStashAndSwitch}
                  disabled={busy !== null}
                  onClick={() => {
                    setBranchMenuOpen(false)
                    // Explicit "Stash & switch": the service stashes first and restores on failure.
                    void runOp('checkout', () => window.desktopApi.codegit.checkout({ name: branch.name, stash: true }))
                  }}
                >
                  <ArchiveRestore size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {status !== null && status.isRepo && (
        <div className="code-git-commit-box">
          <details className="code-git-author"><summary>Commit author</summary>
            <label>Name<input value={authorName} placeholder="Git default" onChange={event => setAuthorName(event.target.value)} /></label>
            <label>Email<input type="email" value={authorEmail} placeholder="Git default" onChange={event => setAuthorEmail(event.target.value)} /></label>
          </details>
          <textarea
            className="code-git-commit-input"
            value={commitMessage}
            placeholder={text.codeGitCommitPlaceholder}
            aria-label={text.codeGitCommitMessage}
            rows={3}
            onChange={(event) => setCommitMessage(event.target.value)}
          />
          <button
            className="code-primary-button code-git-commit-btn"
            disabled={commitMessage.trim().length === 0 || busy !== null || stagedFiles.length === 0}
            title={stagedFiles.length === 0 ? text.codeGitCommitNeedsStaged : text.codeGitCommitTitle}
            onClick={() => {
              void runOp('commit', () =>
                window.desktopApi.codegit.commit({ message: commitMessage.trim(), stageAll: false, ...((authorName || authorEmail) && { author: { name: authorName.trim(), email: authorEmail.trim() } }) })
              ).then((ok) => {
                if (ok) setCommitMessage('')
                void refresh()
              })
            }}
          >
            {busy === 'commit' ? <LoaderCircle size={13} className="spin" /> : <GitCommitHorizontal size={14} />}
            <span>{text.codeGitCommit}</span>
          </button>
          {stagedFiles.length === 0 && totalChanged > 0 && (
            <p className="code-git-commit-hint">{text.codeGitCommitNeedsStaged}</p>
          )}
          {(history?.entries.length ?? 0) > 0 && (
            <button
              type="button"
              className="code-secondary-button code-git-amend-btn"
              disabled={busy !== null}
              title={text.codeGitAmend}
              onClick={() => setAmendConfirm(true)}
            >
              {busy === 'amend' ? <LoaderCircle size={13} className="spin" /> : <GitCommitHorizontal size={14} />}
              <span>{text.codeGitAmend}</span>
            </button>
          )}
        </div>
      )}

      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          className="code-error-card"
          error={errorRecord}
          chrome={errorChrome}
          onDismiss={() => setError(null)}
        />
      )}


      <div className="code-git-groups">
        {stagedFiles.length > 0 && (
          <details open className="code-git-group">
            <summary>{text.codeGitStaged} <small>({stagedFiles.length})</small></summary>
            <div className="code-git-group-list">{stagedFiles.map((file) => fileRow(file))}</div>
          </details>
        )}
        {unstagedFiles.length > 0 && (
          <details open className="code-git-group">
            <summary>{text.codeGitChanges} <small>({unstagedFiles.length})</small></summary>
            <div className="code-git-group-list">{unstagedFiles.map((file) => fileRow(file))}</div>
          </details>
        )}
        {untrackedFiles.length > 0 && (
          <details open className="code-git-group">
            <summary>{text.codeGitUntrackedGroup} <small>({untrackedFiles.length})</small></summary>
            <div className="code-git-group-list">{untrackedFiles.map((file) => fileRow(file))}</div>
          </details>
        )}
        {status !== null && totalChanged === 0 && (
          <p className="code-git-clean">{text.codeGitClean}</p>
        )}
      </div>

      {history !== null && history.entries.length > 0 && (
        <details className="code-git-history" open={historyOpen}>
          <summary onClick={(event) => {
            event.preventDefault()
            setHistoryOpen((current) => !current)
          }}>
            <History size={12} /> {text.codeGitHistory} <small>({history.entries.length})</small>
          </summary>
          <div className="code-git-history-list">
            {history.entries.map((entry) => (
              <div key={entry.hash} className="code-git-history-row" title={`${entry.hash}\n${entry.author} <${entry.email}>`}>
                <span className="code-git-history-hash">{entry.shortHash}</span>
                <span className="code-git-history-subject">{entry.subject}</span>
                <span className="code-git-history-meta">
                  {entry.author} · {new Date(entry.timestamp * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitResetTo}
                  title={text.codeGitResetTo}
                  disabled={busy !== null}
                  onClick={() => { setResetMode('mixed'); setResetTarget({ hash: entry.hash, shortHash: entry.shortHash }) }}
                >
                  <RotateCcw size={12} />
                </button>
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitCherryPick}
                  title={text.codeGitCherryPick}
                  disabled={busy !== null}
                  onClick={() => { void runOp('cherry-pick', () => window.desktopApi.codegit.cherryPick({ hash: entry.hash })).then(() => void refresh()) }}
                >
                  <GitCommitHorizontal size={12} />
                </button>
              </div>
            ))}
            {history.truncated && (
              <div className="code-git-history-row">
                <button
                  type="button"
                  className="code-secondary-button"
                  disabled={busy !== null || loadingMore}
                  onClick={() => void showMoreHistory()}
                >
                  {text.codeGitShowMore}
                </button>
              </div>
            )}
          </div>
        </details>
      )}

      {status !== null && status.isRepo && (
        <details className="code-git-history">
          <summary><Globe size={12} /> {text.codeGitRemotes} <small>({remotes.length})</small></summary>
          <div className="code-git-history-list">
            {remotes.length === 0 && <div className="code-git-history-row"><span className="code-git-history-subject">{text.codeGitNoRemotes}</span></div>}
            {remotes.map((remote) => (
              <div key={remote.name} className="code-git-history-row" title={remote.fetchUrl}>
                {renamingRemote === remote.name ? (
                  <form className="run-ledger-rename" onSubmit={(event) => {
                    event.preventDefault()
                    const to = renameRemoteValue.trim()
                    if (to.length === 0 || to === remote.name) { setRenamingRemote(null); return }
                    void runOp('remote-rename', () => window.desktopApi.codegit.renameRemote({ from: remote.name, to })).then(() => {
                      setRenamingRemote(null)
                      void refresh()
                    })
                  }}>
                    <input
                      autoFocus
                      value={renameRemoteValue}
                      aria-label={text.codeGitRemoteRename}
                      maxLength={100}
                      onChange={(event) => setRenameRemoteValue(event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setRenamingRemote(null) } }}
                    />
                    <button type="submit" className="small-primary" disabled={renameRemoteValue.trim().length === 0}>{text.runsRenameSave}</button>
                  </form>
                ) : (
                  <>
                    <span className="code-git-history-hash">{remote.name}</span>
                    {editingRemoteUrl === remote.name ? (
                      <form className="run-ledger-rename" onSubmit={(event) => {
                        event.preventDefault()
                        const url = remoteUrlDraft.trim()
                        if (url.length === 0) { setEditingRemoteUrl(null); return }
                        void runOp('remote-set-url', () => window.desktopApi.codegit.setRemoteUrl({ name: remote.name, url })).then(() => {
                          setEditingRemoteUrl(null)
                          void refresh()
                        })
                      }}>
                        <input
                          autoFocus
                          value={remoteUrlDraft}
                          aria-label={text.codeGitRemoteSetUrl}
                          maxLength={500}
                          onChange={(event) => setRemoteUrlDraft(event.target.value)}
                          onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setEditingRemoteUrl(null) } }}
                        />
                        <button type="submit" className="small-primary" disabled={remoteUrlDraft.trim().length === 0}>{text.runsRenameSave}</button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="code-git-history-subject code-git-remote-url"
                        title={text.codeGitRemoteSetUrl}
                        onClick={() => { setRemoteUrlDraft(remote.fetchUrl); setEditingRemoteUrl(remote.name) }}
                      >
                        {remote.fetchUrl}
                      </button>
                    )}
                    <button
                      type="button"
                      className="code-git-branch-delete"
                      aria-label={text.codeGitRemoteRename}
                      title={text.codeGitRemoteRename}
                      disabled={busy !== null}
                      onClick={() => { setRenameRemoteValue(remote.name); setRenamingRemote(remote.name) }}
                    >
                      <Pencil size={12} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="code-git-branch-delete"
                  aria-label={text.codeGitRemoteRemove}
                  title={text.codeGitRemoteRemove}
                  disabled={busy !== null}
                  onClick={() => { void runOp('remote-remove', () => window.desktopApi.codegit.removeRemote({ name: remote.name })).then(() => void refresh()) }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            <div className="code-git-history-row">
              <input
                className="code-git-commit-input"
                aria-label={text.codeGitRemoteName}
                placeholder={text.codeGitRemoteName}
                value={remoteName}
                onChange={(event) => setRemoteName(event.target.value)}
              />
              <input
                className="code-git-commit-input"
                aria-label={text.codeGitRemoteUrl}
                placeholder={text.codeGitRemoteUrl}
                value={remoteUrl}
                onChange={(event) => setRemoteUrl(event.target.value)}
              />
              <button
                type="button"
                className="code-secondary-button"
                disabled={busy !== null || remoteName.trim().length === 0 || remoteUrl.trim().length === 0}
                onClick={() => {
                  void runOp('remote-add', () => window.desktopApi.codegit.addRemote({ name: remoteName.trim(), url: remoteUrl.trim() })).then(() => {
                    setRemoteName('')
                    setRemoteUrl('')
                    void refresh()
                  })
                }}
              >
                {text.codeGitRemoteAdd}
              </button>
            </div>
          </div>
        </details>
      )}

      {diffFor !== null && (
        <CodeGitDiffView
          path={diffFor.path}
          staged={diffFor.staged}
          text={text}
          {...(!status?.files.some(file => file.path === diffFor.path && (file.worktreeStatus === 'D' || file.indexStatus === 'D')) && { onEdit: () => { setDiffFor(null); void openFile(diffFor.path) } })}
          onClose={() => setDiffFor(null)}
        />
      )}

      {pendingDiscard !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeGitDiscardTitle} ref={discardDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeGitDiscardTitle}</h2>
            <p className="code-dialog-body">{text.codeGitDiscardBody.replace('{name}', pendingDiscard)}</p>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => setPendingDiscard(null)}>{text.codeCancel}</button>
              <button
                className="code-danger-button"
                disabled={busy !== null}
                onClick={() => {
                  const path = pendingDiscard
                  setPendingDiscard(null)
                  void runOp('discard', () => window.desktopApi.codegit.discard({ paths: [path] }))
                }}
              >
                {text.codeGitDiscard}
              </button>
            </div>
          </div>
        </div>
      )}

      {pushConfirm && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeGitPushTitle} ref={pushDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeGitPushTitle}</h2>
            <p className="code-dialog-body">
              {text.codeGitPushBody
                .replace('{branch}', status?.branch ?? '')
                .replace('{upstream}', status?.upstream ?? text.codeGitNoUpstream)}
            </p>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => setPushConfirm(false)}>{text.codeCancel}</button>
              <button
                className="code-danger-button"
                disabled={busy !== null}
                onClick={() => {
                  setPushConfirm(false)
                  pushCurrentBranch()
                }}
              >
                {text.codeGitPushConfirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {forceDeleteName !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeGitForceDeleteTitle} ref={forceDeleteDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeGitForceDeleteTitle}</h2>
            <p className="code-dialog-body">{text.codeGitForceDeleteBody.replace('{name}', forceDeleteName)}</p>
            <input
              className="code-git-commit-input"
              aria-label={text.codeGitForceDeleteHint}
              placeholder={text.codeGitForceDeleteHint}
              value={forceDeleteInput}
              autoFocus
              onChange={(event) => setForceDeleteInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && forceDeleteInput === forceDeleteName) { event.preventDefault(); void confirmForceDelete() }
                if (event.key === 'Escape') { event.preventDefault(); setForceDeleteName(null); setForceDeleteInput('') }
              }}
            />
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => { setForceDeleteName(null); setForceDeleteInput('') }}>{text.codeCancel}</button>
              <button
                className="code-danger-button"
                disabled={busy !== null || forceDeleteInput !== forceDeleteName}
                onClick={() => { void confirmForceDelete() }}
              >
                {text.codeGitForceDeleteConfirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {amendConfirm && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeGitAmendConfirmTitle} ref={amendDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeGitAmendConfirmTitle}</h2>
            <p className="code-dialog-body">{text.codeGitAmendConfirmBody}</p>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => setAmendConfirm(false)}>{text.codeCancel}</button>
              <button className="code-danger-button" disabled={busy !== null} onClick={amendCommit}>{text.codeGitAmendConfirm}</button>
            </div>
          </div>
        </div>
      )}

      {resetTarget !== null && (
        <div className="code-dialog-overlay" role="presentation">
          <div className="code-dialog" role="dialog" aria-modal="true" aria-label={text.codeGitResetTitle} ref={resetDialogRef} tabIndex={-1}>
            <h2 className="code-dialog-title">{text.codeGitResetTitle} — {resetTarget.shortHash}</h2>
            <div className="autonomy-picker" role="radiogroup" aria-label={text.codeGitResetTitle}>
              {(['soft', 'mixed', 'hard'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={resetMode === mode}
                  data-active={resetMode === mode}
                  onClick={() => setResetMode(mode)}
                >
                  {mode === 'soft' ? text.codeGitResetSoft : mode === 'mixed' ? text.codeGitResetMixed : text.codeGitResetHard}
                </button>
              ))}
            </div>
            <div className="code-dialog-actions">
              <button className="code-secondary-button" onClick={() => setResetTarget(null)}>{text.codeCancel}</button>
              <button className="code-danger-button" disabled={busy !== null} onClick={applyReset}>{text.codeGitResetConfirm}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
