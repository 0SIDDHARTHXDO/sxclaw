import { renderMarkdown } from '../components/MessageMarkdown'
import { MessageHeading, RunClock, useTranscript } from './IdeConversation'
import { parseChoices } from '../chat-choices'
import { ActivityAtmosphere } from '../motion/ActivityAtmosphere'
import { NativeSelect, Select } from '../primitives/Select'
/**
 * CodeAIDock — the AI assistant dock (PRDIDE FR-CODE-044…050, PHASE 8).
 *
 * Real model calls through the existing BYOK provider stack; streaming is
 * live deltas with a working STOP (mid-token abort, FR-049). Context chips
 * attach the ACTUAL content of the active file, the editor selection, the
 * current diagnostics, or the git state — what the chip shows is what the
 * model receives. A persistent session list lives on the left of the dock.
 */

import { AlertTriangle, Check, History, FileText, LoaderCircle, Mic, Plus, SendHorizontal, StopCircle, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { BrandMark } from '../components/BrandMark'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sumSessionUsage, type CodeChatContextBlock, type CodingProfile } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError } from '../errors/opError'
import { useVoice } from '../useVoice'
import { aiDockErrorToSx } from './codeErrorModel'
import { useCodeStore } from './code-store'
import { fileContextText } from './editor-buffers'
import { useAIDockStore } from './ai-store'
import { useShellStore } from '../store'
import { isAgentActive, useAgentStore } from './agent-store'
import { CodeAgentPanel } from './CodeAgentPanel'
import { CodeAIActionPanel } from './CodeAIActionPanel'
import { CodeAIContextReview } from './CodeAIContextReview'
import { CodeUsageMeter } from './CodeUsageMeter'
import { CodeSessionUsageBar } from './CodeSessionUsageBar'
import { ActivityGlyph, glyphForActivityKind } from '../motion/ActivityGlyph'
import { PROFILE_LABELS } from '../chat-options'
import { ReasoningControl } from '../components/ReasoningControl'

type LocalizedText = Record<keyof typeof en, string>

const FILE_REF_PATTERN = /(^|[\s"'`(])([\w./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|c|h|cpp|hpp|cs|html|css|scss|json|md|yml|yaml|toml|ini|xml|sql|sh|bat|ps1))(?::(\d+))?(?=$|[\s"'`),.])/g


/** Only plain prose and inline code can contain workspace links. */
function linkFiles(segment: string, onOpenFile: (path: string) => void) {
    const nodes: React.ReactNode[] = []
    let lastIndex = 0
    let key = 0
    for (const match of segment.matchAll(FILE_REF_PATTERN)) {
      const matchIndex = match.index + (match[1]?.length ?? 0)
      nodes.push(segment.slice(lastIndex, matchIndex))
      const filePath = match[2] ?? ''
      const line = match[3] !== undefined ? Number(match[3]) : null
      nodes.push(
        <button
          key={`ref-${key++}`}
          className="code-ai-file-ref"
          onClick={() => onOpenFile(filePath)}
          title={filePath}
        >
          {filePath}{line !== null ? `:${line}` : ''}
        </button>
      )
      lastIndex = matchIndex + filePath.length + (match[3] !== undefined ? match[3].length + 1 : 0)
    }
    nodes.push(segment.slice(lastIndex))
    return nodes
}

export function CodeAIDock({ text }: { text: LocalizedText }): React.JSX.Element {
  const hydrated = useAIDockStore((state) => state.hydrated)
  const models = useAIDockStore((state) => state.models)
  const modelRef = useAIDockStore((state) => state.modelRef)
  // One registration surface for the whole app: the dock's "no model" line opens
  // the SAME provider dialog Agent uses. Without this, a user who started in the
  // IDE had to leave the section and find Settings to connect anything.
  const openModelSetup = useShellStore((state) => state.openModelSetup)
  const sessions = useAIDockStore((state) => state.sessions)
  const sessionId = useAIDockStore((state) => state.sessionId)
  const messages = useAIDockStore((state) => state.messages)
  const streamingText = useAIDockStore((state) => state.streamingText)
  const activities = useAIDockStore((state) => state.activities)
  const turnId = useAIDockStore((state) => state.turnId)
  const context = useAIDockStore((state) => state.context)
  const lastUsage = useAIDockStore((state) => state.lastUsage)
  const mode = useAIDockStore((state) => state.mode)
  const error = useAIDockStore((state) => state.error)
  const hydrate = useAIDockStore((state) => state.hydrate)
  const selectModel = useAIDockStore((state) => state.selectModel)
  const newSession = useAIDockStore((state) => state.newSession)
  const openSession = useAIDockStore((state) => state.openSession)
  const deleteSession = useAIDockStore((state) => state.deleteSession)
  const addContext = useAIDockStore((state) => state.addContext)
  const removeContext = useAIDockStore((state) => state.removeContext)
  const send = useAIDockStore((state) => state.send)
  const sending = useAIDockStore((state) => state.sending)
  const profile = useAIDockStore((state) => state.profile)
  const setProfile = useAIDockStore((state) => state.setProfile)
  const reasoning = useAIDockStore((state) => state.reasoning)
  const setReasoning = useAIDockStore((state) => state.setReasoning)
  const sessionsCursor = useAIDockStore((state) => state.sessionsCursor)
  const sessionsLoading = useAIDockStore((state) => state.sessionsLoading)
  const sessionsQuery = useAIDockStore((state) => state.sessionsQuery)
  const setSessionsQuery = useAIDockStore((state) => state.setSessionsQuery)
  const loadMoreSessions = useAIDockStore((state) => state.loadMoreSessions)
  const messagesCursor = useAIDockStore((state) => state.messagesCursor)
  const messagesLoading = useAIDockStore((state) => state.messagesLoading)
  const loadMoreMessages = useAIDockStore((state) => state.loadMoreMessages)
  const messageErrors = useAIDockStore((state) => state.messageErrors)
  const prepareSend = useAIDockStore((state) => state.prepareSend)
  const confirmSend = useAIDockStore((state) => state.confirmSend)
  const cancelSend = useAIDockStore((state) => state.cancelSend)
  const contextOptions = useAIDockStore((state) => state.contextOptions)
  const toggleContextOption = useAIDockStore((state) => state.toggleContextOption)
  const review = useAIDockStore((state) => state.review)
  const composerSeed = useAIDockStore((state) => state.composerSeed)
  const clearComposerSeed = useAIDockStore((state) => state.clearComposerSeed)
  const stop = useAIDockStore((state) => state.stop)
  const dismissError = useAIDockStore((state) => state.dismissError)
  // §31: the store keeps a locale-free op id + normalized cause; localize it here.
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(() => (error === null ? null : aiDockErrorToSx(error, text)), [error, text])
  // The autonomous agent mode carries its own run state; the Ownership Edge must
  // honor it too (RULE B) so the surface reads as agent-active in either mode.
  const agentTurnState = useAgentStore((state) => state.turnState)

  const fileCache = useCodeStore((state) => state.fileCache)
  const editorSelection = useCodeStore((state) => state.editorSelection)
  const openFile = useCodeStore((state) => state.openFile)

  const [composer, setComposer] = useState('')
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const thread = useTranscript(sessionId, turnId !== null, mode === 'chat')
  const [filePickerOpen, setFilePickerOpen] = useState(false)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)

  // Voice in/out for the dock, sharing the same honest Web Speech controller the
  // general chat uses (dictation into the composer + speaking replies aloud).
  const voice = useVoice()
  const prevStreamingRef = useRef(false)
  const stoppedRef = useRef(false)
  const dockStreamFedRef = useRef(0)

  useEffect(() => {
    if (!hydrated) void hydrate()
  }, [hydrated, hydrate])

  // An editor action can seed the composer; it is never auto-sent.
  useEffect(() => {
    if (composerSeed === null) return
    setComposer(composerSeed)
    clearComposerSeed()
  }, [composerSeed, clearComposerSeed])

  // Opening the dock puts the composer in the keyboard path after the toggle
  // click has finished, so focus is not immediately stolen back by the button.
  useEffect(() => {
    // The editor may claim focus in its own post-layout frame when the dock
    // opens; focus after that settled frame so the composer actually wins.
    const timer = setTimeout(() => composerRef.current?.focus(), 80)
    return () => clearTimeout(timer)
  }, [])

  // Follow the stream tail.
  const attachSelection = useCallback((): void => {
    // The chip is real or absent — never the whole file under a false label.
    const selection = useCodeStore.getState().editorSelection
    if (selection === null) {
      useAIDockStore.getState().dismissError()
      return
    }
    addContext({
      type: 'selection',
      label: `${selection.path} (${selection.lineCount} lines)`,
      content: selection.text
    })
  }, [addContext])

  const [projectLoading, setProjectLoading] = useState(false)
  const attachProject = useCallback(async (): Promise<void> => {
    // The repo-map summary is real content built in main from the actual tree
    // — never a fabricated overview. What the chip shows is what the model gets.
    setProjectLoading(true)
    try {
      const result = await window.desktopApi.codecontext.getMap()
      if (!result.ok) {
        useAIDockStore.setState({ error: opError('context', result.error) })
        return
      }
      const map = result.data.map
      if (map === null || result.data.summary.length === 0) {
        useAIDockStore.setState({ error: { op: 'no-context-map' } })
        return
      }
      addContext({
        type: 'project',
        label: `${text.codeContextProjectChip}${map.partial ? ' (partial)' : ''}`,
        content: result.data.summary
      })
    } finally {
      setProjectLoading(false)
    }
  }, [addContext, text])

  const activeModel = modelRef === null ? undefined : models.find((model) => model.ref === modelRef)
  // The registry is shared with Settings, so a custom Base URL/local provider
  // and every discovered model appear here under their real provider label.
  const modelOptions = useMemo(() => models.map(model => ({
    value: model.ref,
    label: model.modelName ?? model.modelId,
    description: model.modelName && model.modelName !== model.modelId ? model.modelId : undefined,
    title: model.providerLabel + ' · ' + model.modelId,
    selectedLabel: `${model.providerLabel} · ${model.modelName ?? model.modelId}`,
    group: model.providerLabel, groupId: model.providerId, searchText: model.ref,
    badge: model.locality === 'local' ? 'Local' : undefined,
    showOnlyOnSearch: model.visibleByDefault === false
  })), [models])
  const streaming = turnId !== null
  const surfaceActive = streaming || isAgentActive(agentTurnState)

  // Speak the assistant's reply AS IT STREAMS, when voice output is enabled.
  // Deltas feed the sentence queue directly — the exact live text, nothing
  // fabricated (RULE B) — so playback starts on the first complete sentence.
  // A stopped turn (the user hit STOP) or an errored turn stays silent.
  useEffect(() => {
    if (!voice.enabled) return
    if (streaming) {
      const fresh = streamingText.slice(dockStreamFedRef.current)
      if (fresh.length > 0) {
        dockStreamFedRef.current = streamingText.length
        voice.speakStream(fresh)
      }
      return
    }
    const wasStreaming = prevStreamingRef.current
    prevStreamingRef.current = false
    if (!wasStreaming) return
    const stopped = stoppedRef.current
    stoppedRef.current = false
    if (stopped || error !== null) voice.stopSpeaking()
    else voice.endStream()
    dockStreamFedRef.current = 0
  }, [streaming, streamingText, voice, error])

  // The whole session's persisted usage (FR-CODE-071): rolled up from every
  // recorded turn in the loaded transcript, so it survives a reload rather than
  // vanishing with the live per-turn meter.
  const sessionUsage = useMemo(
    () => sumSessionUsage(messages.map((message) => message.usage ?? null)),
    [messages]
  )

  const submit = useCallback((): void => {
    const message = composer.trim()
    if (message.length === 0 || streaming || sending) return
    stoppedRef.current = false
    void send(message).then(ok => { if (ok) setComposer(current => current.trim() === message ? '' : current) })
  }, [composer, streaming, sending, send])


  const fileReferences = useCallback((part: string) => linkFiles(part, path => { void openFile(path) }), [openFile])

  const modelControls = (
    <div className="code-ai-model-row">
        <Select className="code-ai-model" label={text.codeAISwitchModel} value={modelRef ?? ''} disabled={models.length === 0} searchable placeholder={models.length ? text.modelPickHint : text.codeAINoModels}
          triggerProps={{ title: activeModel ? activeModel.providerLabel + ' · ' + activeModel.modelId : text.codeAISwitchModel }}
          options={modelOptions}
          onValueChange={selectModel} />
        <Select label="Mode" value={profile} disabled={surfaceActive} onValueChange={value => setProfile(value as CodingProfile)}
          options={(['chat', 'plan', 'code'] as const).map(value => ({
            value, label: PROFILE_LABELS[value], selectedLabel: PROFILE_LABELS[value].split(' — ')[0]
          }))}/>

      </div>
  )
  const effortControl = <ReasoningControl compact value={reasoning} capabilities={activeModel?.reasoningCapabilities} onChange={setReasoning} disabled={surfaceActive} />
  const contextControl = (
    <details className="ide-chat-options"><summary>Attach context</summary>

      <div className="code-ai-chips" aria-label={text.codeAIContext}>
        <button className="code-mini-toggle" onClick={() => setFilePickerOpen(open => !open)} disabled={Object.keys(fileCache).length === 0}>
          @file
        </button>
        <button
          className="code-mini-toggle"
          onClick={attachSelection}
          disabled={editorSelection === null}
        >
          @selection
        </button>
        <button
          className="code-mini-toggle"
          onClick={() => void attachProject()}
          disabled={projectLoading}
          title={text.codeContextProjectHint}
        >
          {projectLoading ? <LoaderCircle size={11} className="code-spin" /> : null}
          @project
        </button>
        {([
          ['openTabs', '@tabs'],
          ['diagnostics', '@diagnostics'],
          ['build', '@build'],
          ['tests', '@tests']
        ] as const).map(([option, label]) => (
          <button
            key={option}
            type="button"
            className="code-mini-toggle"
            data-on={contextOptions[option]}
            aria-pressed={contextOptions[option]}
            title={label}
            onClick={() => toggleContextOption(option)}
          >
            {label}
          </button>
        ))}
        {filePickerOpen && <div role="group" aria-label="Attach an open file">
          {Object.keys(fileCache).map(path => <button key={path} type="button" onClick={() => {
            const current = useCodeStore.getState()
            const entry = current.fileCache[path]
            if (entry === undefined || current.workspace === null) return
            try {
              const content = fileContextText({ root: current.workspace.path, path, dirty: current.dirty[path] === true, saved: entry.content, secretGuarded: entry.secretGuarded })
              addContext({ type: 'file', label: path, content })
              setFilePickerOpen(false)
            } catch (error) {
              useAIDockStore.setState({ error: opError('context', { code: 'E-CODE-CONTEXT', message: error instanceof Error ? error.message : 'The file could not be attached.' }) })
            }
          }}>{path}</button>)}
          <button onClick={() => setFilePickerOpen(false)}>Cancel</button>
        </div>}
        {context.map((block, index) => (
          <span key={`${block.type}-${block.label}`} className="code-ai-chip" title={block.label}>
            {block.label}
            <button className="code-ai-chip-remove" onClick={() => removeContext(index)} aria-label={text.codeRemoveRecent}>
              <X size={9} />
            </button>
          </span>
        ))}
      </div>

      </details>
  )

  return (
    <div className="code-ai-dock" data-agent-active={surfaceActive} aria-label={text.codeAIDock}>
      <ActivityAtmosphere active={surfaceActive} family="code" />
      {mode === 'chat' && <div className="code-ai-header">
        <div className="code-ai-title">
          <BrandMark />
          <span>{sessions.find(session => session.id === sessionId)?.title || 'Project chat'}</span>
        </div>
        <div className="code-ai-header-actions">
              <button
                className="code-icon-button"
                onClick={() => setSessionsOpen((current) => !current)}
                title={text.codeAISessions}
                aria-label={text.codeAISessions}
                aria-expanded={sessionsOpen}
              >
                <History size={16} />
              </button>
              <button
                className="code-icon-button"
                onClick={() => { setSessionsOpen(false); void newSession() }}
                title={text.codeAINewSession}
                aria-label={text.codeAINewSession}
              >
                <Plus size={16} />
              </button>
        </div>
      </div>}

      {mode === 'chat' && sessionsOpen && (
        <div className="code-ai-sessions">
          <input aria-label="Search local IDE sessions" placeholder="Search sessions" value={sessionsQuery} maxLength={200} onChange={event => void setSessionsQuery(event.target.value)} />
          {sessions.length === 0 && <p className="code-ai-menu-empty">{text.codeAINoSessions}</p>}
          {sessions.map((session) => (
            <div key={session.id} className="code-ai-session-row" data-active={session.id === sessionId}>
              <button className="code-ai-session-name" disabled={streaming || sending} onClick={() => { setSessionsOpen(false); void openSession(session.id) }} title={session.title}>
                {session.title}
              </button>
              <button
                className="code-icon-button"
                onClick={() => { if (window.confirm(`Delete “${session.title}”?`)) void deleteSession(session.id) }}
                title={text.codeDelete}
                aria-label={`${text.codeDelete}: ${session.title}`}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
          {sessionsCursor !== null && <button disabled={sessionsLoading} onClick={() => void loadMoreSessions()}>{sessionsLoading ? 'Loading…' : 'Load more sessions'}</button>}
        </div>
      )}


      {mode === 'agent' ? (
        <CodeAgentPanel text={text} modelControls={modelControls} effortControl={effortControl} contextControl={contextControl} />
      ) : (
      <>
      <CodeAIActionPanel text={text} />
      {review !== null && (
        <CodeAIContextReview
          title={text.codeAIContextReviewTitle}
          modelLabel={activeModel === undefined ? null : `${activeModel.providerLabel} · ${activeModel.modelId}`}
          bundle={review.bundle}
          manual={review.manual}
          busy={false}
          canRun={modelRef !== null}
          error={null}
          onRun={() => { void confirmSend().then(ok => { if (ok) setComposer('') }) }}
          onCancel={cancelSend}
          text={text}
        />
      )}
      <div className="ide-thread-frame">
      <div className="code-ai-transcript" ref={thread.ref} role="region" aria-label="Conversation" tabIndex={0} onScroll={thread.onScroll}>
      <div className="ide-thread-content">
        {messagesCursor !== null && <button disabled={messagesLoading} onClick={() => void thread.prepend(loadMoreMessages)}>{messagesLoading ? 'Loading…' : 'Load older messages'}</button>}
        {messages.length === 0 && !streaming && activities.length === 0 && (
          <div className="code-ai-empty">
            <BrandMark />
            <strong>Ask about this project</strong>
            <p>Attach a file or select code in the editor to give your question more context.</p>
          </div>
        )}
        {messages.map((message, index) => {
          const choices = message.role === 'assistant' && !message.interrupted ? parseChoices(message.content) : null
          return (
          <div key={message.id} className="code-ai-message" data-role={message.role} data-interrupted={message.interrupted}>
            <MessageHeading user={message.role === 'user' ? text.you : undefined} at={message.createdAt} duration={message.usage?.latencyMs} copy={message.content}/>
            <div className="code-ai-body">
              {message.role === 'user'
                ? <span className="code-ai-text">{fileReferences(message.content)}</span>
                : renderMarkdown(choices?.prose ?? message.content, text, fileReferences)}
            </div>
            {choices && index === messages.length - 1 && !streaming && <div className="choice-picker" role="group" aria-label={text.choicesLabel}>
              {choices.choices.map((choice, i) => <button type="button" className="choice-chip" key={i} onClick={() => { setComposer(choice); composerRef.current?.focus() }}>{choice}</button>)}
              <button type="button" className="choice-chip other" onClick={() => composerRef.current?.focus()}>{text.choiceOther}</button>
            </div>}
            {messageErrors[message.id] !== undefined && <p role="alert">{messageErrors[message.id]}</p>}
            {message.interrupted && <span className="code-ai-interrupted">{text.codeAIInterrupted}</span>}
          </div>
        )})}
        {streaming && (
          <div className="code-ai-message" data-role="assistant" data-streaming="true">
            <MessageHeading />
            <div className="code-ai-body">
              {renderMarkdown(streamingText, text, fileReferences)}
              <span className="code-ai-cursor" aria-hidden="true">▍</span>
            </div>
          </div>
        )}
      {activities.length > 0 && (
        <div className="code-ai-activity" aria-label={text.codeAgentActivity} aria-live="polite">
          {activities.map((activity, index) => {
            // Dock activities map onto the atelier glyph set (motion graphics for
            // the REAL states: model→thinking, context→file, request→tool).
            const glyphKind = activity.kind === 'model' ? 'thinking' : activity.kind === 'context' ? 'file' : activity.kind === 'request' ? 'tool' : activity.kind === 'complete' ? 'done' : 'error'
            return (
              <div key={`${index}-${activity.kind}-${activity.label}`} className="code-ai-activity-row" data-kind={activity.kind}>
                <ActivityGlyph kind={glyphKind} size={12} />
                <span>{activity.label}</span>
              </div>
            )
          })}
        </div>
      )}

      {!streaming && sessionUsage.turns > 0 && <details className="ide-chat-usage"><summary>Session usage</summary>
        <CodeSessionUsageBar usage={sessionUsage} text={text} />
      </details>}

      {!streaming && lastUsage !== null && <CodeUsageMeter usage={lastUsage} text={text} />}

      {errorRecord !== null && (
        <ErrorAnatomy
          // A fresh, different failure remounts the card (collapses Details again).
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          className="code-error-card"
          error={errorRecord}
          chrome={errorChrome}
          onDismiss={dismissError}
        />
      )}

      </div>
      </div>
      {thread.jump}
      </div>
      {streaming && <div className="code-ai-stream-status ide-live-state">
        <span className="ide-live-light" aria-hidden="true"/>
        <div role="status"><strong>{streamingText.length ? text.codeAIStreamingStatus : text.codeAIWaitingFirstToken}</strong></div>
        {messages.at(-1)?.role === 'user' && <RunClock startedAt={messages.at(-1)!.createdAt}/>}
      </div>}
      {voice.error !== null && (
        <p className="code-ai-voice-status" role="status">{voice.error}</p>
      )}
      {voice.ttsSupported && voice.enabled && (
        <div className="code-ai-voice-picker">
          <NativeSelect
            aria-label={text.voiceLabel}
            value={voice.voiceUri ?? ''}
            onChange={(event) => voice.setVoiceUri(event.target.value)}
          >
            {voice.voices.length === 0 && <option value="">—</option>}
            {voice.voices.map((option) => (
              <option key={option.uri} value={option.uri}>{option.label}</option>
            ))}
          </NativeSelect>
          <div className="code-ai-voice-tones" role="radiogroup" aria-label={text.voiceLabel}>
            {([
              ['natural', text.voiceToneNatural],
              ['deep', text.voiceToneDeep],
              ['warm', text.voiceToneWarm],
              ['bright', text.voiceToneBright]
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={voice.tone === value}
                data-active={voice.tone === value}
                onClick={() => voice.setTone(value)}
              >{label}</button>
            ))}
          </div>
        </div>
      )}

      <div className="ide-chat-attachments">
        {contextControl}
        {composer.trim() && <button className="code-mini-toggle" disabled={streaming || sending} onClick={() => void prepareSend(composer.trim())}>Review context</button>}
      </div>
      <div className="code-ai-composer">
        <textarea
          ref={composerRef}
          className="code-ai-input"
          value={composer}
          placeholder={text.codeAIPlaceholder}
          aria-label={text.codeAIPlaceholder}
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
        {voice.ttsSupported && (
          <button
            className="code-ai-voicebtn"
            data-active={voice.enabled}
            title={voice.enabled ? text.voiceDisable : text.voiceEnable}
            aria-label={voice.enabled ? text.voiceDisable : text.voiceEnable}
            onClick={() => voice.setEnabled(!voice.enabled)}
          >
            {voice.enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        )}
        {streaming ? (
          <button
            className="code-ai-stop"
            onClick={() => {
              stoppedRef.current = true
              voice.stopSpeaking()
              void stop()
            }}
            title={text.stop}
            aria-label={text.stop}
          >
            <StopCircle size={16} />
          </button>
        ) : (
          <button
            className="code-ai-send"
            onClick={submit}
            disabled={composer.trim().length === 0 || modelRef === null || sending}
            title={text.send}
            aria-label={text.send}
          >
            <SendHorizontal size={15} />
          </button>
        )}
      </div>
      <div className="ide-composer-toolbar">
        {modelControls}
        {effortControl}
      </div>
      {models.length === 0 && (
        <p className="code-ai-no-model-hint">
          {text.needsProvider}{' '}
          <button type="button" className="code-ai-setup-link" onClick={openModelSetup}>{text.modelSetup}</button>
        </p>
      )}
      </>
      )}
    </div>
  )
}
