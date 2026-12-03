/**
 * CodeLanding — the Smart IDE entry surface (no-folder-open state).
 *
 * A fast, skippable "what do you want to do?" launcher whose choices configure
 * REAL flows: existing project templates, the native folder picker, recent
 * workspaces, the AI workspace, or the advanced IDE with adaptive tools enabled.
 * The recents list still reports live missing paths and interrupted creations.
 */

import {
  ArrowRight,
  Bot,
  Clock,
  Code2,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  FolderX,
  GitFork,
  Globe,
  Layers,
  Monitor,
  Pin,
  PinOff,
  Rocket,
  Smartphone,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { en } from '../locales/en'
import type { CodeProjectTemplate, ProjectCreation } from '@openassist/shared-contracts'
import { useShellStore } from '../store'
import { useCodeStore } from './code-store'
import { useWindowStore } from './window-store'
import { CodeNewProjectDialog } from './CodeNewProjectDialog'
import { CodeCloneDialog } from './CodeCloneDialog'
import { templateCopy } from './project-template-copy'
import {
  defaultTemplateForGoal,
  goalCreatesProject,
  suggestedProjectName,
  templatesForGoal,
  type EntryGoal
} from './entry-goals'
import { ACTIVITY_TABS } from './workspace-profile'
import { continueRecent, sortRecents } from './project-library'

type LocalizedText = Record<keyof typeof en, string>

const formatWhen = (timestamp: number): string =>
  new Date(timestamp).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  })

export function CodeLanding({ text }: { text: LocalizedText }): React.JSX.Element {
  const recents = useCodeStore((state) => state.recents)
  const openFolder = useCodeStore((state) => state.openFolder)
  const removeRecent = useCodeStore((state) => state.removeRecent)
  const pinnedRecentIds = useCodeStore((state) => state.pinnedRecentIds)
  const togglePinRecent = useCodeStore((state) => state.togglePinRecent)
  const windows = useWindowStore((state) => state.windows)
  const currentWindowId = useWindowStore((state) => state.currentWindowId)
  const openNewWindow = useWindowStore((state) => state.openNew)
  const focusWindow = useWindowStore((state) => state.focus)
  const [windowError, setWindowError] = useState<string | null>(null)
  const setToolOverride = useCodeStore((state) => state.setToolOverride)
  const setPrimarySection = useShellStore((state) => state.setPrimarySection)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const [newProjectTemplate, setNewProjectTemplate] = useState<CodeProjectTemplate>('node-ts')
  const [newProjectName, setNewProjectName] = useState('')
  const [cloneOpen, setCloneOpen] = useState(false)
  const [goal, setGoal] = useState<EntryGoal>('create')
  const [template, setTemplate] = useState<CodeProjectTemplate>('node-ts')
  const [notice, setNotice] = useState<string | null>(null)
  // PRD PRJ-006: an interrupted creation is resumable, not a silent dead end.
  const [creations, setCreations] = useState<readonly ProjectCreation[]>([])
  const [creationError, setCreationError] = useState<string | null>(null)
  const [creationBusy, setCreationBusy] = useState(false)
  const creationLock = useRef(false)

  const orderedRecents = useMemo(() => sortRecents(recents, pinnedRecentIds), [recents, pinnedRecentIds])

  const goals: readonly { id: EntryGoal; label: string; desc: string; icon: typeof Rocket }[] = [
    { id: 'quick', label: text.codeEntryQuick, desc: text.codeEntryQuickDesc, icon: Rocket },
    { id: 'create', label: text.codeEntryNew, desc: text.codeEntryNewDesc, icon: FolderPlus },
    { id: 'open', label: text.codeEntryOpen, desc: text.codeEntryOpenDesc, icon: FolderOpen },
    { id: 'continue', label: text.codeEntryContinue, desc: text.codeEntryContinueDesc, icon: Clock },
    { id: 'desktop', label: text.codeEntryDesktop, desc: text.codeEntryDesktopDesc, icon: Monitor },
    { id: 'android', label: text.codeEntryAndroid, desc: text.codeEntryAndroidDesc, icon: Smartphone },
    { id: 'flutter', label: text.codeEntryFlutter, desc: text.codeEntryFlutterDesc, icon: Smartphone },
    { id: 'web', label: text.codeEntryWeb, desc: text.codeEntryWebDesc, icon: Globe },
    { id: 'ai', label: text.codeEntryAI, desc: text.codeEntryAIDesc, icon: Bot },
    { id: 'advanced', label: text.codeEntryAdvanced, desc: text.codeEntryAdvancedDesc, icon: Layers }
  ]

  const goalTemplates = useMemo(() => templatesForGoal(goal), [goal])

  const refreshCreations = async (): Promise<void> => {
    try {
      const result = await window.desktopApi.codefs.pendingCreations()
      if (result.ok) {
        setCreations(result.data.creations)
        setCreationError(null)
      }
      else setCreationError(result.error.message)
    } catch (caught) {
      setCreationError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  useEffect(() => {
    void refreshCreations()
  }, [])

  const chooseGoal = (next: EntryGoal): void => {
    setGoal(next)
    setNotice(null)
    const first = defaultTemplateForGoal(next)
    if (first !== null) setTemplate(first)
  }

  const openNewProject = (nextTemplate: CodeProjectTemplate, name: string): void => {
    setNewProjectTemplate(nextTemplate)
    setNewProjectName(name)
    setNewProjectOpen(true)
  }

  const runGoal = async (): Promise<void> => {
    setNotice(null)
    if (goal === 'open') {
      await openFolder()
      return
    }
    if (goal === 'advanced') {
      // Advanced means the default IDE with every tool visible; the folder picker
      // is the same real flow, and the overrides persist for this user.
      const error = await openFolder()
      if (error === null) for (const tab of ACTIVITY_TABS) setToolOverride(tab, 'show')
      return
    }
    if (goal === 'continue') {
      const recent = continueRecent(recents, pinnedRecentIds)
      if (recent === null) {
        setNotice(text.codeEntryNoRecent)
        return
      }
      await openFolder(recent.rootPath)
      return
    }
    if (goal === 'ai') {
      setPrimarySection('agent')
      return
    }
    if (goalCreatesProject(goal)) openNewProject(template, suggestedProjectName(goal, template))
  }

  const updateCreation = async (id: string, action: 'resume' | 'forget'): Promise<void> => {
    if (creationLock.current) return
    creationLock.current = true
    setCreationBusy(true)
    setCreationError(null)
    try {
      const result = action === 'resume'
        ? await window.desktopApi.codefs.resumeCreation({ id })
        : await window.desktopApi.codefs.forgetCreation({ id })
      if (!result.ok) setCreationError(result.error.message)
      else await refreshCreations()
    } catch (caught) {
      setCreationError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      creationLock.current = false
      setCreationBusy(false)
    }
  }

  const actionCopy = goal === 'open' || goal === 'advanced'
    ? text.codeEntryRunOpen
    : goal === 'continue'
      ? text.codeEntryRunContinue
      : goal === 'ai'
        ? text.codeEntryRunAI
        : text.codeEntryCreate

  return (
    <div className="code-landing code-entry">
      <div className="code-entry-head">
        <div className="code-entry-brand">
          <span className="code-landing-eyebrow">{text.codeEntryEyebrow}</span>
          <h1 className="code-landing-title">{text.codeEntryTitle}</h1>
          <p className="code-landing-subtitle">{text.codeEntrySubtitle}</p>
        </div>
        <div className="code-landing-actions code-entry-quick-actions">
          <button className="code-primary-button" onClick={() => void openFolder()}>
            <FolderOpen size={15} />
            <span>{text.codeOpenFolder}…</span>
          </button>
          <button className="code-secondary-button" onClick={() => openNewProject('node-ts', '')}>
            <FolderPlus size={15} />
            <span>{text.codeNewProject}…</span>
          </button>
          <button className="code-secondary-button" onClick={() => setCloneOpen(true)}>
            <GitFork size={15} />
            <span>{text.codeClone}…</span>
          </button>
          <button className="code-text-button" onClick={() => void openFolder()} title={text.codeEntryDefaultIdeHint}>
            <Code2 size={14} />
            <span>{text.codeEntryDefaultIde}</span>
          </button>
        </div>
      </div>

      <div className="code-entry-body">
        <section className="code-entry-goals" aria-label={text.codeEntryWhat}>
          <span className="code-section-label">{text.codeEntryWhat}</span>
          <div className="code-entry-goal-grid">
            {goals.map((entry) => {
              const Icon = entry.icon
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="code-entry-goal"
                  data-active={goal === entry.id}
                  aria-pressed={goal === entry.id}
                  onClick={() => chooseGoal(entry.id)}
                >
                  <Icon size={16} strokeWidth={1.7} />
                  <span className="code-entry-goal-copy">
                    <strong>{entry.label}</strong>
                    <small>{entry.desc}</small>
                  </span>
                </button>
              )
            })}
          </div>

          {goalCreatesProject(goal) && goalTemplates.length > 0 && (
            <div className="code-entry-languages">
              <span className="code-section-label">{text.codeEntryLanguage}</span>
              <div className="code-entry-language-row" role="group" aria-label={text.codeEntryLanguage}>
                {goalTemplates.map((option) => {
                  const copy = templateCopy(option, text)
                  return (
                    <button
                      key={option}
                      type="button"
                      className="code-entry-language"
                      data-active={template === option}
                      aria-pressed={template === option}
                      title={copy.desc}
                      onClick={() => setTemplate(option)}
                    >
                      {copy.name}
                    </button>
                  )
                })}
              </div>
              <p className="code-entry-template-note">{templateCopy(template, text).desc}</p>
            </div>
          )}

          <div className="code-entry-run">
            <button
              type="button"
              className="code-primary-button"
              disabled={goal === 'continue' && continueRecent(recents, pinnedRecentIds) === null}
              onClick={() => void runGoal()}
            >
              <span>{actionCopy}</span>
              <ArrowRight size={14} />
            </button>
            {notice !== null && <p className="code-entry-notice" role="status">{notice}</p>}
          </div>
        </section>

        <aside className="code-entry-side">
          {windows.length > 0 && (
            <section className="code-recents code-open-windows-landing" aria-label={text.codeOpenWindows}>
              <span className="code-section-label">{text.codeOpenWindows}</span>
              <ul className="code-recents-list">
                {windows.map((entry) => (
                  <li key={entry.id} className="code-recent-row" data-window-id={entry.id}>
                    <button
                      className="code-recent-open"
                      disabled={entry.id === currentWindowId}
                      onClick={() => void focusWindow(entry.id)}
                      title={text.codeFocusWindow}
                    >
                      <Monitor size={15} className="code-recent-icon" />
                      <span className="code-recent-name">{entry.workspace?.name ?? 'SXCLAW'}</span>
                      <span className="code-recent-path">{entry.workspace?.path ?? ''}</span>
                      {entry.id === currentWindowId && <span className="code-recent-when">{text.codeCurrentWindow}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="code-recents" aria-label={text.codeOpenRecent}>
            <span className="code-section-label">{text.codeOpenRecent}</span>
            {recents.length === 0 ? (
              <p className="code-recents-empty">{text.codeRecentsEmpty}</p>
            ) : (
              <ul className="code-recents-list">
                {orderedRecents.map((recent) => (
                  <li key={recent.id} className="code-recent-row" data-missing={recent.missing}>
                    <button
                      className="code-recent-open"
                      disabled={recent.missing}
                      onClick={() => void openFolder(recent.rootPath)}
                      title={recent.rootPath}
                    >
                      {recent.missing
                        ? <FolderX size={15} className="code-recent-icon" />
                        : <FolderOpen size={15} className="code-recent-icon" />}
                      <span className="code-recent-name">{recent.name}</span>
                      <span className="code-recent-path">{recent.rootPath}</span>
                      <span className="code-recent-when">
                        {recent.missing ? text.codeMissing : formatWhen(recent.lastOpenedAt)}
                      </span>
                    </button>
                    <button
                      className="code-icon-button code-recent-pin"
                      data-pinned={pinnedRecentIds.includes(recent.id)}
                      onClick={() => togglePinRecent(recent.id)}
                      title={pinnedRecentIds.includes(recent.id) ? text.codeUnpinProject : text.codePinProject}
                      aria-label={`${pinnedRecentIds.includes(recent.id) ? text.codeUnpinProject : text.codePinProject}: ${recent.name}`}
                      aria-pressed={pinnedRecentIds.includes(recent.id)}
                    >
                      {pinnedRecentIds.includes(recent.id) ? <Pin size={13} /> : <PinOff size={13} />}
                    </button>
                    <button
                      className="code-icon-button code-recent-new-window"
                      disabled={recent.missing}
                      onClick={() => {
                        setWindowError(null)
                        void openNewWindow(recent.rootPath).then((outcome) => {
                          if (outcome.error !== null) setWindowError(`${text.codeWindowOpenFailed}: ${outcome.error}`)
                        })
                      }}
                      title={text.codeOpenInNewWindow}
                      aria-label={`${text.codeOpenInNewWindow}: ${recent.name}`}
                      data-project-new-window={recent.rootPath}
                    >
                      <ExternalLink size={13} />
                    </button>
                    <button
                      className="code-icon-button code-recent-remove"
                      onClick={() => void removeRecent(recent.id)}
                      title={text.codeRemoveRecent}
                      aria-label={`${text.codeRemoveRecent}: ${recent.name}`}
                    >
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {windowError !== null && <p className="code-entry-notice" role="alert">{windowError}</p>}

          {(creations.length > 0 || creationError !== null) && (
            <section className="code-creations" aria-busy={creationBusy} aria-label={text.codePendingCreations}>
              <div className="code-creations-head">
                <span className="code-section-label">{text.codePendingCreations}</span>
                <button type="button" className="code-text-button" disabled={creationBusy} onClick={() => void refreshCreations()}>
                  {text.codePendingRefresh}
                </button>
              </div>
              {creationError !== null && <p className="code-creations-error" role="alert">{creationError}</p>}
              <ul className="code-creations-list">
                {creations.map((creation) => (
                  <li key={creation.id} className="code-creation-row" data-stage={creation.stage}>
                    <div className="code-creation-copy">
                      <strong>{creation.projectName}</strong>
                      <span className="code-creation-meta">
                        {creation.template} · {text.codePendingStage}: {creation.stage}
                      </span>
                      {creation.error !== null && <span className="code-creation-error">{creation.error}</span>}
                    </div>
                    <div className="code-creation-actions">
                      <button type="button" className="code-primary-button" disabled={creationBusy} onClick={() => void updateCreation(creation.id, 'resume')}>
                        {text.codePendingResume}
                      </button>
                      <button type="button" className="code-text-button" disabled={creationBusy} onClick={() => void updateCreation(creation.id, 'forget')}>
                        {text.codePendingForget}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      <p className="code-landing-footnote">{text.codeLandingFootnote}</p>
      {newProjectOpen && (
        <CodeNewProjectDialog
          text={text}
          initialTemplate={newProjectTemplate}
          initialName={newProjectName}
          onClose={() => setNewProjectOpen(false)}
        />
      )}
      {cloneOpen && <CodeCloneDialog text={text} onClose={() => setCloneOpen(false)} />}
    </div>
  )
}
