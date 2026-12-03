/**
 * CodeProblemsPanel — the Problems tab (PRDIDE FR-CODE-028…032).
 *
 * Aggregates diagnostics from every ready LSP session (ide-service pushes
 * whole-session snapshots — this panel never merges deltas). The house rule
 * is visible: "awaiting analysis" and "no problems" are different states,
 * and a file with no server at all says so instead of looking clean.
 */

import { AlertTriangle, CheckCircle2, Info, Lightbulb, LoaderCircle, Sparkles, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CodeTaskDiagnostic, IdeDiagnostic, IdeSession, IdeSeverity } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { codeProblemsErrorToSx, type CodeProblemsOp } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { useLintStore } from './lint-store'
import { useAIDockStore } from './ai-store'
import { useAgentStore } from './agent-store'
import { useAIActionStore } from './ai-action-store'
import { buildDiagnosticContextBlock, buildDiagnosticFixPrompt } from './diagnostic-fix'

type LocalizedText = Record<keyof typeof en, string>

const SEVERITY_ICONS: Record<IdeSeverity, typeof Info> = {
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
  hint: Lightbulb
}

const SEVERITY_ORDER: Record<IdeSeverity, number> = { error: 0, warning: 1, info: 2, hint: 3 }

interface FlatDiagnostic {
  readonly sessionId: string
  readonly diagnostic: IdeDiagnostic
  readonly fileLabel: string
}

export function CodeProblemsPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const requestReveal = useCodeStore((state) => state.requestReveal)
  const openAIDock = useCodeStore((state) => state.openAIDock)
  const addContext = useAIDockStore((state) => state.addContext)
  const setMode = useAIDockStore((state) => state.setMode)
  const setPendingPrompt = useAgentStore((state) => state.setPendingPrompt)

  const [sessions, setSessions] = useState<readonly IdeSession[]>([])
  const [taskDiagnostics, setTaskDiagnostics] = useState<readonly CodeTaskDiagnostic[]>([])
  const lintByPath = useLintStore((state) => state.byPath)
  const [error, setError] = useState<OpError<CodeProblemsOp> | null>(null)
  const [filter, setFilter] = useState<'all' | 'error' | 'warning'>('all')
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeProblemsErrorToSx(error, text)),
    [error, text]
  )

  // "Ask AI to Fix" (FR-CODE-030): route this exact diagnostic to the coding
  // agent. Open the dock on its Agent face, attach the precise diagnostic (and
  // the file's real content when it opens), reveal the offending line, and stage
  // the fix prompt in the composer. The model call itself stays behind the
  // agent's Run button — a fix is never dispatched without the user's click.
  const fixWithAI = useCallback(async (diagnostic: IdeDiagnostic, fileLabel: string): Promise<void> => {
    openAIDock()
    setMode('agent')
    addContext(buildDiagnosticContextBlock(diagnostic, fileLabel))
    if (diagnostic.file !== null) {
      await requestReveal(diagnostic.file, diagnostic.line + 1, diagnostic.character + 1)
      const entry = useCodeStore.getState().fileCache[diagnostic.file]
      if (entry !== undefined) {
        addContext({ type: 'file', label: diagnostic.file, content: entry.content })
      }
    }
    setPendingPrompt(buildDiagnosticFixPrompt(diagnostic, fileLabel))
  }, [openAIDock, setMode, addContext, requestReveal, setPendingPrompt])

  const refresh = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.ide.listSessions()
    if (result.ok) {
      setSessions(result.data.sessions)
      setError(null)
    } else {
      setError(opError('sessions', result.error))
    }
  }, [])

  useEffect(() => {
    void refresh()
    return window.desktopApi.ide.onEvent(() => {
      void refresh()
    })
  }, [refresh])

  // Task problem matchers share this panel. MAIN owns the latest per-task
  // snapshot; a run start clears its task's old errors immediately.
  useEffect(() => {
    void window.desktopApi.codetasks.getState().then((result) => {
      if (result.ok) setTaskDiagnostics(result.data.diagnostics)
    })
    return window.desktopApi.codetasks.onEvent((event) => {
      if (event.type === 'diagnostics') {
        setTaskDiagnostics((previous) => [
          ...previous.filter((entry) => entry.taskId !== event.taskId),
          ...event.diagnostics
        ])
      } else if (event.type === 'run' && (event.run.state === 'running' || event.run.state === 'queued')) {
        setTaskDiagnostics((previous) => previous.filter((entry) => entry.taskId !== event.run.taskId))
      }
    })
  }, [])

  const { flat, counts, awaiting } = useMemo(() => {
    const flat: FlatDiagnostic[] = []
    let awaiting = 0
    for (const session of sessions) {
      if (session.state === 'ready' && !session.diagnosticsReceived) awaiting += 1
      for (const diagnostic of session.diagnostics) {
        if (filter !== 'all' && diagnostic.severity !== filter) continue
        flat.push({
          sessionId: session.id,
          diagnostic,
          fileLabel: diagnostic.file ?? diagnostic.uri
        })
      }
    }
    flat.sort((a, b) => {
      const severity = SEVERITY_ORDER[a.diagnostic.severity] - SEVERITY_ORDER[b.diagnostic.severity]
      if (severity !== 0) return severity
      return a.fileLabel.localeCompare(b.fileLabel) || a.diagnostic.line - b.diagnostic.line
    })
    const counts = { error: 0, warning: 0, info: 0, hint: 0 }
    for (const session of sessions) {
      for (const diagnostic of session.diagnostics) counts[diagnostic.severity] += 1
    }
    // Task problem matchers (Session N) share THIS panel. Positions are printed
    // 1-based and adapted to the editor's 0-based shape; the task id is the source.
    for (const diagnostic of taskDiagnostics) {
      const adapted: IdeDiagnostic = {
        uri: `task://${diagnostic.taskId}/${diagnostic.path}`,
        file: diagnostic.path,
        line: Math.max(0, diagnostic.line - 1),
        character: Math.max(0, diagnostic.column - 1),
        severity: diagnostic.severity,
        message: diagnostic.message,
        source: 'Task'
      }
      counts[adapted.severity] += 1
      if (filter !== 'all' && adapted.severity !== filter) continue
      flat.push({ sessionId: `task:${diagnostic.taskId}`, diagnostic: adapted, fileLabel: adapted.file ?? diagnostic.path })
    }
    // ESLint diagnostics (Session 14) share THIS panel — no duplicate surface. They are
    // adapted to the same shape (0-based positions), labelled with their source, and a
    // failed/ignored run is never counted as clean.
    for (const [path, entry] of Object.entries(lintByPath)) {
      for (const diagnostic of entry.diagnostics) {
        const adapted: IdeDiagnostic = {
          uri: `eslint://${path}`,
          file: diagnostic.file,
          line: diagnostic.line - 1,
          character: diagnostic.column - 1,
          severity: diagnostic.severity,
          message: diagnostic.ruleId === null ? diagnostic.message : `${diagnostic.message} (${diagnostic.ruleId})`,
          source: 'ESLint'
        }
        counts[adapted.severity] += 1
        if (filter !== 'all' && adapted.severity !== filter) continue
        flat.push({ sessionId: `eslint:${path}`, diagnostic: adapted, fileLabel: adapted.file ?? path })
      }
    }
    flat.sort((a, b) => {
      const severity = SEVERITY_ORDER[a.diagnostic.severity] - SEVERITY_ORDER[b.diagnostic.severity]
      if (severity !== 0) return severity
      return a.fileLabel.localeCompare(b.fileLabel) || a.diagnostic.line - b.diagnostic.line
    })
    return { flat, counts, awaiting }
  }, [sessions, filter, lintByPath, taskDiagnostics])

  const readySessions = sessions.filter((session) => session.state === 'ready').length

  return (
    <div className="code-problems-panel">
      <div className="code-problems-toolbar">
        <span className="code-problems-counts">
          <span className="code-problems-count code-problems-count-error" role="img" aria-label={`${counts.error} ${text.codeProblemsErrors}`}>
            <XCircle size={11} aria-hidden="true" /> {counts.error}
          </span>
          <span className="code-problems-count code-problems-count-warning" role="img" aria-label={`${counts.warning} ${text.codeProblemsWarnings}`}>
            <AlertTriangle size={11} aria-hidden="true" /> {counts.warning}
          </span>
          <span className="code-problems-count code-problems-count-info" role="img" aria-label={`${counts.info + counts.hint} ${text.codeProblemsInfos}`}>
            <Info size={11} aria-hidden="true" /> {counts.info + counts.hint}
          </span>
        </span>
        <div className="code-problems-filters" role="group" aria-label={text.codeProblemsFilter}>
          {(['all', 'error', 'warning'] as const).map((level) => (
            <button
              key={level}
              className="code-mini-toggle"
              data-on={filter === level}
              onClick={() => setFilter(level)}
              aria-pressed={filter === level}
            >
              {level === 'all' ? text.codeProblemsAll : level === 'error' ? text.codeProblemsErrors : text.codeProblemsWarnings}
            </button>
          ))}
        </div>
      </div>
      <div className="code-problems-list" role="list" aria-label={text.codeProblems}>
        {errorRecord !== null && (
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            className="code-tree-error"
            error={errorRecord}
            chrome={errorChrome}
          />
        )}
        {readySessions === 0 && taskDiagnostics.length === 0 && error === null && (
          <p className="code-search-empty">{text.codeProblemsNoServer}</p>
        )}
        {awaiting > 0 && (
          <p className="code-problems-awaiting" role="status">
            <LoaderCircle size={11} className="spin" /> {text.codeProblemsAwaiting}
          </p>
        )}
        {flat.map(({ sessionId, diagnostic, fileLabel }) => {
          const Icon = SEVERITY_ICONS[diagnostic.severity]
          return (
            <div
              key={`${sessionId}:${diagnostic.uri}:${diagnostic.line}:${diagnostic.character}`}
              className="code-problems-row"
              data-severity={diagnostic.severity}
              role="listitem"
            >
              <button
                className="code-problems-open"
                onClick={() => {
                  if (diagnostic.file !== null) {
                    void requestReveal(diagnostic.file, diagnostic.line + 1, diagnostic.character + 1)
                  }
                }}
                disabled={diagnostic.file === null}
                title={diagnostic.file === null ? diagnostic.uri : diagnostic.file}
              >
                <Icon size={13} className="code-problems-icon" />
                <span className="code-problems-message">{diagnostic.message}</span>
                <span className="code-problems-location">
                  {fileLabel}:{diagnostic.line + 1}:{diagnostic.character + 1}
                </span>
              </button>
              <button
                className="code-problems-fix"
                onClick={() => {
                  void useAIActionStore.getState().prepare('explain-error', diagnostic.file === null
                    ? null
                    : { file: diagnostic.file, startLine: diagnostic.line + 1, endLine: diagnostic.line + 1, text: diagnostic.message })
                }}
                title={text.codeAIExplainError}
                aria-label={text.codeAIExplainError}
              >
                <Sparkles size={11} />
                {text.codeAIExplainError}
              </button>
              <button
                className="code-problems-fix"
                onClick={() => void fixWithAI(diagnostic, fileLabel)}
                title={text.codeProblemsFixTitle}
                aria-label={text.codeProblemsFixTitle}
              >
                <Sparkles size={11} />
                {text.codeProblemsFix}
              </button>
            </div>
          )
        })}
        {flat.length === 0 && error === null && readySessions > 0 && awaiting === 0 && (
          <p className="code-problems-clean">
            <CheckCircle2 size={13} /> {text.codeProblemsClean}
          </p>
        )}
      </div>
    </div>
  )
}
