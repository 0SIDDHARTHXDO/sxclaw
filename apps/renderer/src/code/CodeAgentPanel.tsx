import { renderMarkdown } from '../components/MessageMarkdown'
import { BrandMark } from '../components/BrandMark'
import { useEditorDraft } from './editor-draft'
import { MessageHeading, PromptMessage, RunClock, useTranscript } from './IdeConversation'
import { ConversationChanges } from './ConversationChanges'
import { parseChoices } from '../chat-choices'
import { NativeSelect, Select } from '../primitives/Select'
import { ActivityGlyph, glyphForActivityKind } from '../motion/ActivityGlyph'
/**
 * CodeAgentPanel — the coding-agent surface (PRDIDE §7, PHASE 11).
 *
 * This is the "Agent" mode of the AI dock. Unlike chat (which only talks), the
 * agent inspects the workspace, PROPOSES structured patches, and can run tasks —
 * each gated by the workspace permission level. Everything shown here is real
 * main-process activity (RULE B): the run state, the live activity list, and the
 * streamed text all come from codeagent events. Proposed patches are NOT applied
 * here — on completion the user reviews them in the Changes surface (RULE C).
 *
 * The model is shared with the chat dock (ai-store.modelRef) so there is one
 * model selector for the whole dock; the agent adds a permission selector on top.
 */

import { ArrowUp, CirclePause, CirclePlay, History, Loader, Mic, Plus, SlidersHorizontal, ShieldAlert, ShieldCheck, StopCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CodeAgentActivity, CodeAgentAuditEvent, CodeAgentPlanItem, CodePermissionLevel } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useVoice } from '../useVoice'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { agentErrorToSx } from './codeErrorModel'
import { useAIDockStore } from './ai-store'
import { useCodeStore } from './code-store'
import type { CodeAgentStartInput } from '@openassist/shared-contracts'
import { useShellStore } from '../store'
import { useAgentStore, isAgentActive } from './agent-store'
import { usePatchStore } from './patch-store'
import { CodeReviewFindings, PatchTypeCheck } from './CodeReviewFindings'
import { CodeUsageMeter } from './CodeUsageMeter'
import { CodeSessionDetail } from './CodeSessionDetail'
import { summarizeAudit } from './session-summary'

type LocalizedText = Record<keyof typeof en, string>

function AgentProjectMap({ map }: { map: NonNullable<CodeAgentAuditEvent['projectMap']> }) {
  const [error, setError] = useState<string | null>(null)
  const open = async (path: string) => setError(await useCodeStore.getState().openFile(path))
  return <details className="ide-impact">
    <summary>Project map · {map.indexed.toLocaleString()} files{map.partial ? ' · partial' : ''}</summary>
    <p>{map.matches.length ? 'Likely connections when this task started. Open a file to inspect it.' : 'No matching symbols or paths found.'}</p>
    {map.matches.map(file => <div key={file.path}>
      <button type="button" onClick={() => void open(file.path)}>{file.path}</button>
      {file.symbols.length > 0 && <span>{file.symbols.join(' · ')}</span>}
      {file.links.map(link => <button type="button" className="ide-impact-link" key={link.path + link.via} onClick={() => void open(link.path)}>
        {link.path}<span>{link.via}</span>
      </button>)}
    </div>)}
    {error && <p role="alert">{error}</p>}
  </details>
}

const PERMISSION_ORDER: readonly CodePermissionLevel[] = ['read-only', 'propose', 'edit', 'execute']

function permissionLabel(level: CodePermissionLevel, text: LocalizedText): string {
  switch (level) {
    case 'read-only': return text.codeAgentPermReadOnly
    case 'propose': return text.codeAgentPermPropose
    case 'edit': return text.codeAgentPermEdit
    case 'execute': return text.codeAgentPermExecute
  }
}

/** Glyph for a plan step's status (the 'running' status renders a spinner instead). */
const PLAN_GLYPH: Record<Exclude<CodeAgentPlanItem['status'], 'running'>, string> = {
  pending: '○',
  done: '✓',
  skipped: '⊘',
  failed: '✗'
}

/** Screen-reader label for a plan item's status (the glyph alone is silent). */
const PLAN_STATUS_KEY: Record<CodeAgentPlanItem['status'], keyof typeof en> = {
  pending: 'codeAgentPlanPending',
  running: 'codeAgentPlanRunning',
  done: 'codeAgentPlanDone',
  skipped: 'codeAgentPlanSkipped',
  failed: 'codeAgentPlanFailed'
}

/** A human label for an audit event's dotted type (e.g. "patch.proposed" → "Patch proposed"). */
function auditTypeLabel(type: string, text: LocalizedText): string {
  switch (type) {
    case 'turn.start': return text.codeAuditTurnStart
    case 'turn.done': return text.codeAuditTurnDone
    case 'patch.proposed': return text.codeAuditPatchProposed
    case 'task.run': return text.codeAuditTaskRun
    case 'verify.result': return text.codeAuditVerify
    case 'browser_verify.result': return text.codeAuditBrowserVerify
    case 'permission.denied': return text.codeAuditPermissionDenied
    case 'approval.requested': return text.codeAuditApprovalRequested
    case 'approval.decided': return text.codeAuditApprovalDecided
    case 'plan.update': return text.codeAuditPlan
    default: return type
  }
}

/** Local wall-clock time for an audit row; falls back to "" when the timestamp is not finite. */
function auditTime(at: number): string {
  if (!Number.isFinite(at)) return ''
  try {
    return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return ''
  }
}

export function CodeAgentPanel({ text, modelControls, effortControl, contextControl }: { text: LocalizedText; modelControls: React.ReactNode; effortControl: React.ReactNode; contextControl: React.ReactNode }): React.JSX.Element {
  const modelRef = useAIDockStore((state) => state.modelRef)
  const profile = useAIDockStore((state) => state.profile)
  const reasoning = useAIDockStore((state) => state.reasoning)
  const context = useAIDockStore((state) => state.context)
  // The in-editor agent's "no model" hint opens the shared provider dialog — the
  // same registration path as Agent chat and the dock, never a second one.
  const openModelSetup = useShellStore((state) => state.openModelSetup)

  const hydrated = useAgentStore((state) => state.hydrated)
  const permissionLevel = useAgentStore((state) => state.permissionLevel)
  const turnState = useAgentStore((state) => state.turnState)
  const plan = useAgentStore((state) => state.plan)
  const startedAt = useAgentStore(state => state.startedAt)
  const writingReply = useAgentStore(state => state.writingReply)
  const completedSteps = plan.filter(item => item.status === 'done').length
  const activities = useAgentStore((state) => state.activities)
  const streamingText = useAgentStore((state) => state.streamingText)
  const summary = useAgentStore((state) => state.summary)
  const lastPatchIds = useAgentStore((state) => state.lastPatchIds)
  const draft = useEditorDraft(state => state.current?.file)
  const inlineFiles = usePatchStore(state => state.inlineFiles)
  const inlinePatchId = usePatchStore(state => state.inlinePatchId)
  const lastUsage = useAgentStore((state) => state.lastUsage)
  const error = useAgentStore((state) => state.error)
  const hydrate = useAgentStore((state) => state.hydrate)
  const setPermission = useAgentStore((state) => state.setPermission)
  const start = useAgentStore((state) => state.start)
  const stop = useAgentStore((state) => state.stop)
  const pause = useAgentStore((state) => state.pause)
  const resume = useAgentStore((state) => state.resume)
  const dismissError = useAgentStore((state) => state.dismissError)

  const sessionId = useAgentStore((state) => state.sessionId)
  const sessions = useAgentStore(state => state.sessions)
  const sessionsCursor = useAgentStore(state => state.sessionsCursor)
  const messages = useAgentStore(state => state.messages)
  const messagesCursor = useAgentStore(state => state.messagesCursor)
  const historyLoading = useAgentStore(state => state.historyLoading)
  const refreshSessions = useAgentStore(state => state.refreshSessions)
  const openSession = useAgentStore(state => state.openSession)
  const newSession = useAgentStore(state => state.newSession)
  const loadMessages = useAgentStore(state => state.loadMessages)
  const auditEvents = useAgentStore((state) => state.auditEvents)
  const auditIntegrity = useAgentStore((state) => state.auditIntegrity)
  const auditLoading = useAgentStore((state) => state.auditLoading)
  const auditError = useAgentStore((state) => state.auditError)
  const loadAudit = useAgentStore((state) => state.loadAudit)
  const pendingPrompt = useAgentStore((state) => state.pendingPrompt)
  const clearPendingPrompt = useAgentStore((state) => state.clearPendingPrompt)

  // §31: the store keeps locale-free op ids + normalized causes; localize them here.
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(() => (error === null ? null : agentErrorToSx(error, text)), [error, text])
  const auditErrorRecord = useMemo(() => (auditError === null ? null : agentErrorToSx(auditError, text)), [auditError, text])

  const active = isAgentActive(turnState)
  const transcript = useTranscript(sessionId, active)
  const decisions = usePatchStore(state => state.decisions)
  const pendingIds = lastPatchIds.filter(id => !['applied', 'rejected'].includes(decisions.get(id)?.status ?? ''))
  const pendingInline = inlinePatchId && pendingIds.includes(inlinePatchId)
  // Index the verified history once. Older proposals stay attached to their
  // own reply when another task starts, even in a long thread.
  const history = useMemo(() => {
    const byMessage = new Map<string, CodeAgentAuditEvent[]>()
    if (auditIntegrity?.ok) for (const event of auditEvents) {
      const id = event.changes?.messageId ?? event.projectMap?.messageId
      if (!id) continue
      const items = byMessage.get(id) ?? []
      items.push(event)
      byMessage.set(id, items)
    }
    return byMessage
  }, [auditEvents, auditIntegrity])
  const composerElement = useRef<HTMLTextAreaElement>(null)
  const [checkEdits, setCheckEdits] = useState(false)
  const canVerify = profile === 'code' && permissionLevel === 'execute'
  const models = useAIDockStore(state => state.models)
  const workspacePath = useCodeStore(state => state.workspace?.path)
  type Workflow = NonNullable<CodeAgentStartInput['workflow']>
  const [choice, setChoice] = useState<Workflow>('standard')
  const [backup, setBackup] = useState('')
  useEffect(() => setBackup(''), [workspacePath, modelRef])
  const alternatives = models.filter(m => modelRef && m.ref !== modelRef)
  const allowBackup = !reasoning || reasoning.mode === 'providerDefault'
  const selectedBackup = allowBackup ? alternatives.find(m => m.ref === backup) : undefined
  const fallbackModelRef = selectedBackup?.ref
  const [worker, setWorker] = useState('')
  useEffect(() => { setChoice('standard'); setWorker('') }, [workspacePath])
  const workflow = !canVerify && (choice === 'team' || choice === 'engineering') ? 'standard' : choice
  const engineering = workflow === 'team' || workflow === 'engineering'
  const teamModelRef = workflow === 'team' && models.some(m => m.ref === worker) ? worker : undefined
  const verifyEdits = canVerify && (checkEdits || engineering)
  const [composer, setComposer] = useState('')
  const [showTimeline, setShowTimeline] = useState(false)

  // Dictation into the agent composer, sharing the same honest Web Speech
  // controller as the chat dock (one-shot: speak a phrase, it appends).
  const voice = useVoice()

  // Per-session roll-up of the loaded trail (FR-CODE-071 detail) — pure counts,
  // recomputed only when the events change.
  const sessionSummary = useMemo(() => summarizeAudit(auditEvents), [auditEvents])

  useEffect(() => {
    if (!hydrated) void hydrate()
    void refreshSessions()
  }, [hydrated, hydrate, refreshSessions])

  // A staged fix (Problems → "Ask AI to Fix") seeds the composer, so the user
  // sees the exact prompt and the attached context and sends it with Run. It is
  // never auto-sent, and it waits until no turn is running so it can't clobber a
  // live composition.
  useEffect(() => {
    if (pendingPrompt !== null && !isAgentActive(turnState)) {
      setComposer(current => current.trim() ? current + '\n\n' + pendingPrompt : pendingPrompt)
      clearPendingPrompt()
    }
  }, [pendingPrompt, turnState, clearPendingPrompt])

  // Load the persisted trail whenever the timeline is opened for a session; the
  // store also refreshes it when a turn finishes, so an open timeline stays live.
  useEffect(() => {
    if (sessionId !== null) void loadAudit(sessionId)
  }, [sessionId, loadAudit])

  const paused = turnState === 'paused'

  const submit = useCallback((): void => {
    const message = composer.trim()
    if (message.length === 0 || active || modelRef === null) return
    voice.stopListening()
    setComposer('')
    void start({ modelRef, message, context, profile, reasoning, verifyEdits, workflow, fallbackModelRef, teamModelRef })
  }, [composer, active, modelRef, context, profile, reasoning, verifyEdits, workflow, fallbackModelRef, teamModelRef, start, voice.stopListening])

  const stateLabel = ((): string => {
    switch (turnState) {
      case 'planning': return text.codeAgentStatePlanning
      case 'running': return text.codeAgentStateRunning
      case 'awaiting-approval': return text.codeAgentStateAwaiting
      case 'paused': return text.codeAgentStatePaused
      case 'stopped': return text.codeAgentStateStopped
      case 'completed': return text.codeAgentStateCompleted
      case 'failed': return text.codeAgentStateFailed
      case null: return text.codeAgentStateIdle
    }
  })()

  const currentAction = paused || turnState === 'awaiting-approval' ? stateLabel
    : draft ? 'Writing ' + draft.path : writingReply ? 'Writing a response'
    : activities.at(-1)?.label || plan.find(step => step.status === 'running')?.title || stateLabel
  return (
    <div className="code-agent-panel" aria-label={text.codeAgentTitle} data-active={active || undefined} data-state={turnState ?? undefined}>
      <div className="code-agent-perm-row ide-agent-history-bar">
        <BrandMark /><History size={15} aria-hidden="true" />
        <NativeSelect searchable aria-label="Agent conversation" value={sessionId ?? ''} disabled={active} onChange={event => { if (event.target.value) void openSession(event.target.value); else newSession() }}>
          <option value="">New conversation</option>
          {sessions.map(session => <option key={session.id} value={session.id}>{session.title}</option>)}
        </NativeSelect>
        <button type="button" disabled={active} onClick={newSession} title="New conversation"><Plus size={15} />New</button>
        {sessionsCursor && <button type="button" disabled={active} title="Load older conversations" aria-label="Load older conversations" onClick={() => void refreshSessions(true)}>Older</button>}
      </div>

      <div className="ide-thread-frame">
      <div className="ide-agent-scroll" role="region" aria-label="Conversation" tabIndex={0} ref={transcript.ref} onScroll={transcript.onScroll}>
      <div className="ide-thread-content">
      <section aria-label="Agent conversation history" className="code-agent-history">
        {messagesCursor && <button type="button" disabled={historyLoading} onClick={() => void transcript.prepend(() => loadMessages(true))}>Load older messages</button>}
        {messages.map((message, index) => {
          if (active && index === messages.length - 1 && message.role === 'assistant' && message.interrupted) return null
          const choices = message.role === 'assistant' && !message.interrupted ? parseChoices(message.content) : null
          return <article key={message.id} className="code-agent-summary" data-role={message.role}>
          {message.role === 'user'
            ? <PromptMessage content={message.content} at={message.createdAt} user={text.you}/>
            : <>
              <MessageHeading at={message.createdAt} duration={message.usage?.latencyMs} copy={message.content}/>
              {renderMarkdown((choices?.prose ?? message.content) || (message.interrupted ? 'No completed response was saved.' : ''), text)}
              {history.get(message.id)?.map(event => event.changes
                ? <ConversationChanges key={event.id} turnId={event.turnId} patchId={event.patchId} files={event.changes.files}/>
                : event.projectMap && <AgentProjectMap key={event.id} map={event.projectMap}/>)}
            </>}
          {choices && !active && index === messages.length - 1 && <div className="choice-picker" role="group" aria-label={text.choicesLabel}>
            {choices.choices.map((choice, i) => <button type="button" className="choice-chip" key={i} onClick={() => { setComposer(choice); composerElement.current?.focus() }}>{choice}</button>)}
            <button type="button" className="choice-chip" onClick={() => composerElement.current?.focus()}>{text.choiceOther}</button>
          </div>}
          {!active && message.interrupted && index === messages.length - 1 && modelRef && <button type="button" className="code-agent-btn" onClick={() => void start({ modelRef, message: 'Continue the unfinished task in this conversation. Inspect the current project and previous results before doing the remaining work.', context, profile, reasoning, verifyEdits, workflow, fallbackModelRef, teamModelRef, resumeCheckpoint: true })}>Continue task</button>}
          {message.interrupted && <small>{message.error?.message ?? 'Interrupted response — not a completed action.'}</small>}
        </article>})}
      </section>
      <div className="code-agent-activity" aria-live="polite" aria-label={text.codeAgentActivity}>
        {messages.length === 0 && activities.length === 0 && !active && summary.length === 0 && (
          <div className="code-agent-empty">
            <BrandMark />
            <strong>{profile === 'plan' ? 'Plan a change' : 'Work on this project'}</strong>
            <p>{profile === 'plan' ? 'Explore the code and outline a solution without editing files.' : 'Describe a feature or a bug. Review each proposed change before it goes on disk.'}</p>
          </div>
        )}
      {plan.length > 0 && (
        <section className="code-agent-plan" aria-label={text.codeAgentPlanTitle}>
          <p className="code-agent-plan-title">{text.codeAgentPlanTitle}<span>{completedSteps} of {plan.length} done</span></p>
          <div className="ide-plan-track" aria-hidden="true">{plan.map(item => <i key={item.id} data-status={item.status}/>)}</div>
          <ol className="code-agent-plan-list">
            {plan.map((item: CodeAgentPlanItem) => (
              <li key={item.id} className="code-agent-plan-item" data-status={item.status}>
                <span className="code-agent-plan-icon" role="img" aria-label={text[PLAN_STATUS_KEY[item.status]]}>
                  {item.status === 'running'
                    ? <Loader size={12} className="code-spin" />
                    : PLAN_GLYPH[item.status]}
                </span>
                <span className="code-agent-plan-label">{item.title}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

        {activities.length > 0 && <details className="agent-step-list"><summary>{activities.length} {activities.length === 1 ? 'step' : 'steps'}{active ? ' so far' : ' in this run'}</summary>
        {activities.map((activity) => (
          <div key={activity.id} className="code-agent-activity-row" data-kind={activity.kind}>
            <span className="code-agent-activity-icon" aria-hidden="true"><ActivityGlyph kind={glyphForActivityKind(activity.kind)} size={13} /></span>
            <time>{auditTime(activity.at)}</time>
            <span className="code-agent-activity-label">{activity.label}</span>
          </div>
        ))}
        </details>}
        {active && streamingText.length > 0 && (
          <div className="code-agent-stream">
            <MessageHeading />
            {renderMarkdown(streamingText, text)}
            <span className="code-ai-cursor" aria-hidden="true">▍</span>
          </div>
        )}
        {!active && summary.length > 0 && !messages.some(message => message.role === 'assistant' && message.content === summary) && (
          <div className="code-agent-summary"><MessageHeading duration={lastUsage?.latencyMs} copy={summary}/>{renderMarkdown(summary, text)}</div>
        )}
        {!active && lastUsage !== null && <CodeUsageMeter usage={lastUsage} text={text} />}
        {pendingInline && inlineFiles.length > 0 && !(auditIntegrity?.ok && auditEvents.some(event => event.patchId === inlinePatchId && event.changes)) &&
          <ConversationChanges patchId={inlinePatchId} files={inlineFiles} live />}
        {pendingInline && inlineFiles.map((file, index) =>
          <CodeReviewFindings key={file.path + index} file={file} showPath />)}
        {pendingIds.length > 0 && <div className="code-agent-review-actions">
          {pendingInline && <PatchTypeCheck key={inlinePatchId} patchId={inlinePatchId} files={inlineFiles}/>}
          <button type="button" className="code-agent-open-changes" onClick={() => void usePatchStore.getState().openPanel()}>
            Open Changes
          </button>
        </div>}
      </div>

      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          className="code-error-card"
          error={errorRecord}
          chrome={errorChrome}
          onDismiss={dismissError}
        />
      )}

      </div>
      </div>
      {transcript.jump}
      </div>
      {active && <div className="code-agent-status ide-live-state">
        <span className="ide-live-light" aria-hidden="true"/>
        <div role="status"><strong>{stateLabel}</strong>
          {currentAction !== stateLabel && <span title={currentAction}>{currentAction}</span>}
        </div>
        {startedAt != null && <RunClock startedAt={startedAt}/>}
      </div>}
      <div className="code-agent-controls">
        {active ? (
          <>
            {paused ? (
              <button className="code-agent-btn" onClick={() => void resume()} title={text.codeAgentResume}>
                <CirclePlay size={15} /> {text.codeAgentResume}
              </button>
            ) : (
              <button className="code-agent-btn" onClick={() => void pause()} disabled={turnState === 'awaiting-approval'} title={text.codeAgentPause}>
                <CirclePause size={15} /> {text.codeAgentPause}
              </button>
            )}
            <button className="code-agent-btn code-agent-btn-stop" onClick={() => void stop()} title={text.stop}>
              <StopCircle size={15} /> {text.stop}
            </button>
          </>
        ) : (
          <div className="code-agent-composer">
            {workflow !== 'standard' && <div className="ide-run-policy">
              {workflow === 'team' && <NativeSelect searchable aria-label="Worker model" value={teamModelRef ?? ''} onChange={e => setWorker(e.target.value)}>
                <option value="">Workers · same model</option>
                {models.filter(m => m.ref !== modelRef).map(m => <option key={m.ref} value={m.ref} data-search-only={m.visibleByDefault === false}>{m.providerLabel} · {m.modelName ?? m.modelId}</option>)}
              </NativeSelect>}
              <details><summary>{engineering ? 'Review and verification' : 'Project context'}</summary>
              <span>{workflow === 'map' && permissionLevel === 'propose' && profile === 'code'
                ? 'Attach one saved file and type replace "old" with "new" for local review. AI edits share relevant context.'
                : 'Shares matching file and symbol names with your model.'}
                {engineering && ' Saves progress. After edit review, approve checks for changed projects and their detected dependents. 30 min limit.'}
                {workflow === 'team' && ' Review up to 8 file requests, including shared prerequisites. Up to 4 run at once.'}
              </span></details>
            </div>}
            {allowBackup && alternatives.length > 0 && <details className="ide-fallback">
              <summary>{selectedBackup ? 'Backup · ' + selectedBackup.providerLabel + ' · ' + selectedBackup.modelId : 'Backup model · Off'}</summary>
              <NativeSelect searchable aria-label="Backup model" value={backup} onChange={e => setBackup(e.target.value)}>
                <option value="">Off</option>
                {alternatives.map(m => <option key={m.ref} value={m.ref} data-search-only={m.visibleByDefault === false}>{m.providerLabel} · {m.modelName ?? m.modelId}</option>)}
              </NativeSelect>
              <p>If the first request stalls for 20 seconds or fails temporarily before output, the selected backup provider receives your prompt and project context for the rest of this turn. Both providers may charge you.</p>
            </details>}
            <textarea ref={composerElement}
              className="code-ai-input"
              value={composer}
              placeholder={text.codeAgentPlaceholder}
              aria-label={text.codeAgentPlaceholder}
              rows={2}
              disabled={modelRef === null}
              onChange={(event) => setComposer(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  submit()
                }
              }}
            />
            <div className="code-agent-composer-actions">
              <NativeSelect aria-label="Coding workflow" className="ide-workflow" value={workflow} onChange={e => setChoice(e.target.value as Workflow)}
                title={canVerify ? 'Choose how the agent works' : 'Switch to Code with Execute permission to enable Engineering and Team'}>
                <option value="standard">Standard</option>
                <option value="map">Project map</option>
                <option value="engineering" disabled={!canVerify}>Engineering</option>
                <option value="team" disabled={!canVerify}>Team</option>
              </NativeSelect>
              {canVerify && !engineering && <label className="ide-verify-choice" title="Wait for your patch review, then request approval to run detected project checks.">
                <input type="checkbox" checked={checkEdits} onChange={event => setCheckEdits(event.target.checked)} />
                Verify edits
              </label>}
              {voice.sttSupported && (
                <button
                  className="code-ai-voicebtn"
                  data-active={voice.listening}
                  disabled={modelRef === null}
                  title={voice.starting ? text.voiceStarting : voice.listening ? text.voiceListening : text.voiceListen}
                  aria-label={voice.starting ? text.voiceStarting : voice.listening ? text.voiceListening : text.voiceListen}
                  onClick={() => {
                    if (voice.listening || voice.starting) {
                      voice.stopListening()
                      return
                    }
                    voice.startListening((spoken) => {
                      setComposer((current) => (current.trim().length === 0 ? spoken : `${current} ${spoken}`))
                    })
                  }}
                >
                  <Mic size={15} />
                </button>
              )}
              <button
                className="code-agent-run"
                onClick={submit}
                disabled={composer.trim().length === 0 || modelRef === null}
                title={text.codeAgentRun}
                aria-label={text.codeAgentRun}
              >
                <ArrowUp size={17} strokeWidth={2.4} />
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="ide-composer-toolbar">
        {modelControls}
      <div className="code-agent-perm-row">
        <ShieldCheck size={13} />

        <Select label={text.codeAgentPermission} value={permissionLevel} disabled={active}
          triggerProps={{ className: 'code-agent-perm-select', title: text.codeAgentPermHint }}
          onValueChange={value => void setPermission(value as CodePermissionLevel)}
          options={PERMISSION_ORDER.map(level => ({
            value: level, label: permissionLabel(level, text),
            selectedLabel: permissionLabel(level, text).split(/ · | \(/)[0]
          }))} />
      </div>
        {effortControl}
        <details className="ide-composer-more"><summary aria-label="Conversation tools" title="Context and activity log"><SlidersHorizontal size={15}/>{context.length > 0 && <b>{context.length}</b>}</summary>
          <div className="ide-tools-popover">{contextControl}
      {sessionId !== null && (
        <div className="code-agent-timeline">
          <button
            className="code-agent-timeline-toggle"
            onClick={() => setShowTimeline((open) => !open)}
            aria-expanded={showTimeline}
            title={text.codeAuditTimeline}
          >
            <History size={13} />
            <span>{text.codeAuditTimeline}</span>
            {auditIntegrity !== null && (
              auditIntegrity.ok
                ? <span className="code-agent-audit-badge code-agent-audit-ok"><ShieldCheck size={12} /> {text.codeAuditVerified}</span>
                : <span className="code-agent-audit-badge code-agent-audit-broken"><ShieldAlert size={12} /> {text.codeAuditTampered.replace('{seq}', String(auditIntegrity.brokenAt ?? 0))}</span>
            )}
            <span className="code-agent-timeline-caret" aria-hidden="true">{showTimeline ? '▾' : '▸'}</span>
          </button>

          {showTimeline && (
            <div className="code-agent-timeline-body" aria-label={text.codeAuditTimeline}>
              {auditLoading && <div className="code-agent-timeline-note"><Loader size={12} className="code-spin" /> {text.codeAuditLoading}</div>}
              {auditErrorRecord !== null && (
                <ErrorAnatomy
                  key={`${auditErrorRecord.what}\u0000${auditErrorRecord.why}`}
                  className="code-error-card"
                  error={auditErrorRecord}
                  chrome={errorChrome}
                />
              )}
              {!auditLoading && auditError === null && auditEvents.length === 0 && (
                <div className="code-agent-timeline-note">{text.codeAuditEmpty}</div>
              )}
              {!auditLoading && auditError === null && auditEvents.length > 0 && (
                <CodeSessionDetail summary={sessionSummary} text={text} />
              )}
              {auditEvents.length > 0 && (
                <ol className="code-agent-timeline-list">
                  {auditEvents.map((event: CodeAgentAuditEvent) => (
                    <li
                      key={event.id}
                      className="code-agent-timeline-item"
                      data-broken={auditIntegrity !== null && !auditIntegrity.ok && auditIntegrity.brokenAt !== null && event.seq >= auditIntegrity.brokenAt}
                    >
                      <span className="code-agent-timeline-seq">#{event.seq}</span>
                      <div className="code-agent-timeline-main">
                        <span className="code-agent-timeline-type">{auditTypeLabel(event.type, text)}</span>
                        <span className="code-agent-timeline-summary">{event.summary}</span>
                      </div>
                      <span className="code-agent-timeline-time">{auditTime(event.at)}</span>
                    </li>
                  ))}
                </ol>
              )}
              {auditEvents.length > 0 && (
                <p className="code-agent-timeline-hint">{text.codeAuditHint}</p>
              )}
            </div>
          )}
        </div>
      )}

          </div>
        </details>
      </div>
      {voice.error !== null && <p className="code-ai-voice-status" role="status">{voice.error}</p>}
      {modelRef === null && (
        <p className="code-ai-no-model-hint">
          {text.needsProvider}{' '}
          <button type="button" className="code-ai-setup-link" onClick={openModelSetup}>{text.modelSetup}</button>
        </p>
      )}
    </div>
  )
}
