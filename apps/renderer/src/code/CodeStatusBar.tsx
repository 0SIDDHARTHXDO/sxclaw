/**
 * IDE status bar — the pro detail strip under the bottom panel.
 *
 * Every item is REAL or ABSENT, never decorative:
 *  - branch + ahead/behind only when the workspace is an actual git repo;
 *  - problem counts only from ready LSP sessions (the Problems panel's own source);
 *  - language id, indentation, and Ln/Col only while a file is open;
 *  - the two interactive items DO things: branch opens the Git sidebar, the problem
 *    count opens the Problems tab. Everything else is plain text, not a dead button.
 */

import { useEffect, useState } from 'react'
import { AlertTriangle, GitBranch, XCircle } from 'lucide-react'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useCodeStore } from './code-store'
import { useCodeSettings } from './code-settings-store'
import type { IdeSession } from '@openassist/shared-contracts'

type LocalizedText = Record<keyof typeof en, string>

interface GitFacts {
  readonly branch: string | null
  readonly ahead: number
  readonly behind: number
}

export function CodeStatusBar({ text }: { text: LocalizedText }): React.JSX.Element {
  const activeTab = useCodeStore((state) => state.activeTab)
  const cursorPosition = useCodeStore((state) => state.cursorPosition)
  const activeLanguage = useCodeStore((state) => state.activeLanguage)
  const setSidebarTab = useCodeStore((state) => state.setSidebarTab)
  const setBottomTab = useCodeStore((state) => state.setBottomTab)
  const editorSettings = useCodeSettings((state) => state.settings.editor)
  const [git, setGit] = useState<GitFacts | null>(null)
  const [problems, setProblems] = useState<{ errors: number; warnings: number } | null>(null)

  // Same live git source the top bar uses; absent when the folder is not a repo.
  useEffect(() => {
    let cancelled = false
    const load = (): void => {
      void window.desktopApi.codegit.getStatus().then((result) => {
        if (cancelled || !result.ok) return
        setGit(result.data.isRepo ? { branch: result.data.branch, ahead: result.data.ahead, behind: result.data.behind } : null)
      })
    }
    load()
    const unsubscribe = window.desktopApi.codegit.onEvent((event) => {
      if (event.type === 'status') load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  // Same live diagnostics source the Problems panel aggregates.
  useEffect(() => {
    let cancelled = false
    const count = (sessions: readonly IdeSession[]): { errors: number; warnings: number } | null => {
      let errors = 0
      let warnings = 0
      let anySession = false
      for (const session of sessions) {
        anySession = true
        if (session.state !== 'ready') continue
        for (const diagnostic of session.diagnostics) {
          if (diagnostic.severity === 'error') errors += 1
          else if (diagnostic.severity === 'warning') warnings += 1
        }
      }
      return anySession ? { errors, warnings } : null
    }
    const load = (): void => {
      void window.desktopApi.ide.listSessions().then((result) => {
        if (cancelled || !result.ok) return
        setProblems(count(result.data.sessions))
      })
    }
    load()
    const unsubscribe = window.desktopApi.ide.onEvent(() => {
      load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const sync = git === null ? 0 : git.ahead + git.behind

  return (
    <footer className="code-status-bar" aria-label={text.codeStatusBarLabel}>
      <div className="code-status-bar-group">
        {git?.branch !== undefined && git !== null && git.branch !== null && (
          <button
            type="button"
            className="code-status-branch"
            onClick={() => setSidebarTab('git')}
            title={text.codeGitBranchesTitle + " · " + git.branch}
          >
            <GitBranch size={11} aria-hidden="true" />
            <span>{git.branch}</span>
            {sync > 0 && (
              <span className="code-git-sync-counts">
                {git.ahead > 0 ? `↑${git.ahead}` : ''}
                {git.behind > 0 ? `↓${git.behind}` : ''}
              </span>
            )}
          </button>
        )}
        {problems !== null && (
          <button
            type="button"
            onClick={() => setBottomTab('problems')}
            title={text.codeProblems}
          >
            <span className="code-status-item" data-tone={problems.errors > 0 ? 'error' : undefined}>
              <XCircle size={11} aria-hidden="true" /> {problems.errors}
            </span>
            <span className="code-status-item" data-tone={problems.warnings > 0 ? 'warn' : undefined}>
              <AlertTriangle size={11} aria-hidden="true" /> {problems.warnings}
            </span>
          </button>
        )}
      </div>
      <div className="code-status-bar-group">
        {activeTab !== null && (
          <>
            <span className="code-status-item">
              {editorSettings.insertSpaces
                ? fill(text.codeStatusBarSpaces, { size: String(editorSettings.tabSize) })
                : fill(text.codeStatusBarTabSize, { size: String(editorSettings.tabSize) })}
            </span>
            {activeLanguage !== null && <span className="code-status-item">{activeLanguage}</span>}
            {cursorPosition !== null && (
              <span className="code-status-item">
                {fill(text.codeStatusBarLnCol, {
                  line: String(cursorPosition.lineNumber),
                  col: String(cursorPosition.column)
                })}
              </span>
            )}
          </>
        )}
      </div>
    </footer>
  )
}
