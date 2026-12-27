import type { ChatAttachmentDraft, ChatEvent, ChatSearchHit, ExecutionMode, PermissionMode, Message, PromptOrigin, Session, SxError, Workspace, ChatReference, ModelReasoningOptions, HistoryCursor, ActivePathCursor } from '@openassist/shared-contracts'
import { toSxError } from '@openassist/shared-contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fill } from './fill-template'
import { announceComposerOptions, configuredModels, mergeById, onComposerOptions, PROFILE_EXECUTION_MODE, readComposerOptions, saveComposerOptions, validReasoning, type ChatProfile, type ModelChoice } from './chat-options'
import { notifyIfWorkspaceTrustBlocked } from './trust-notify'

export type UsableProvider = ModelChoice
export type SessionsCursor = HistoryCursor
export type MessagesCursor = ActivePathCursor
export interface ChatController {
  readonly sessions: readonly Session[]
  readonly activeSessionId: string | null
  readonly messages: readonly Message[]
  readonly usableProviders: readonly UsableProvider[]
  /** Composite providerId/modelId, not a provider default. */
  readonly selectedProviderId: string | null
  readonly running: boolean
  readonly error: SxError | null
  readonly notice: string | null
  readonly messageErrors: Readonly<Record<string, string>>
  readonly workspace: Workspace | null
  readonly executionMode: ExecutionMode
  readonly profile: ChatProfile
  readonly reasoning: ModelReasoningOptions
  readonly permissionMode: PermissionMode
  readonly searchHits: readonly ChatSearchHit[]
  readonly sessionsHasMore: boolean
  readonly sessionsLoading: boolean
  readonly sessionsQuery: string
  readonly messagesHasMore: boolean
  readonly messagesLoading: boolean
  loadMoreSessions: () => Promise<void>
  loadMoreMessages: () => Promise<void>
  setSessionsQuery: (query: string) => void
  selectProvider: (id: string) => void
  selectProfile: (profile: ChatProfile) => void
  selectReasoning: (reasoning: ModelReasoningOptions) => void
  selectPermissionMode: (mode: PermissionMode) => void
  selectSession: (sessionId: string) => Promise<void>
  startNewSession: () => void
  send: (content: string, origin?: PromptOrigin, attachments?: readonly ChatAttachmentDraft[], references?: readonly ChatReference[]) => Promise<boolean>
  invokeSkill: (content: string) => Promise<boolean>
  stop: () => Promise<void>
  renameSession: (sessionId: string, title: string) => Promise<boolean>
  deleteSession: (sessionId: string) => Promise<boolean>
  archiveSession: (sessionId: string) => Promise<boolean>
  unarchiveSession: (sessionId: string) => Promise<boolean>
  listArchivedSessions: () => Promise<readonly Session[]>
  listArchivedSessionsPage: (input: { cursor?: SessionsCursor | null; query?: string }) => Promise<{ items: readonly Session[]; nextCursor: SessionsCursor | null }>
  exportSession: (sessionId: string, format?: 'markdown' | 'text') => Promise<void>
  regenerate: (messageId: string) => Promise<void>
  edit: (messageId: string, content: string) => Promise<void>
  navigateBranch: (messageId: string, direction: 'previous' | 'next') => Promise<void>
  search: (query: string) => Promise<void>
  clearSearch: () => void
  chooseWorkspace: () => Promise<void>
  clearWorkspace: () => Promise<void>
  dismissError: () => void
}
export interface ChatLabels {
  readonly needsProvider: string
  readonly sendFailed: string
  readonly slashUnknown: string
  readonly missingConfig: string
  readonly skillFinished: string
  readonly skillNoOutput: string
  readonly exportedTo: string
}
const PAGE_SIZE = 50

function readChatOptions(sessionId: string | null) {
  const saved = readComposerOptions('chat', sessionId)
  return { ...saved, profile: saved.profile === 'plan' || saved.profile === 'web' ? saved.profile : 'chat' as const }
}

export function useChat(labels: ChatLabels): ChatController {
  const labelsRef = useRef(labels)
  labelsRef.current = labels
  const [sessions, setSessions] = useState<readonly Session[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const activeSessionRef = useRef<string | null>(null)
  const [messages, setMessages] = useState<readonly Message[]>([])
  const [usableProviders, setUsableProviders] = useState<readonly UsableProvider[]>([])
  const [options, setOptions] = useState<ReturnType<typeof readComposerOptions>>(() => readChatOptions(null))
  const selectedProviderId = options.modelRef
  const profile = options.profile
  const reasoning = validReasoning(options.reasoning, usableProviders.find(model => model.id === selectedProviderId)?.reasoningCapabilities)
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  const activeTurnRef = useRef<string | null>(null)
  const [error, setError] = useState<SxError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [messageErrors, setMessageErrors] = useState<Record<string, string>>({})
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('ask')
  const [searchHits, setSearchHits] = useState<readonly ChatSearchHit[]>([])
  const [sessionsCursor, setSessionsCursor] = useState<SessionsCursor | null>(null)
  const [messagesCursor, setMessagesCursor] = useState<MessagesCursor | null>(null)
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [sessionsQuery, setSessionsQuery] = useState('')
  const sessionsTailLoaded = useRef(false)
  const sessionRequest = useRef(0)
  const messageRequest = useRef(0)
  const providerRequest = useRef(0)
  const searchRequest = useRef(0)
  const sendingRef = useRef(false)
  const messageRevisions = useRef(new Map<string, number>())
  const eventsBeforeStart = useRef<ChatEvent[]>([])
  const applyEventRef = useRef<(event: ChatEvent) => void>(() => undefined)
  const mountedRef = useRef(true)
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; providerRequest.current++; sessionRequest.current++; messageRequest.current++ } }, [])
  useEffect(() => {
    saveComposerOptions('chat', activeSessionId, options)
    // The next new conversation remembers the last model without changing provider.defaultModel.
    saveComposerOptions('chat', null, options)
    // The shared surface lets the IDE dock and agent panel start from this choice.
    saveComposerOptions('global', null, options)
  }, [activeSessionId, options])
  // A choice made on another surface (IDE dock, agent panel) propagates here live:
  // the model is applied only when this surface can resolve it, and the dock's
  // chat keeps its own task mode.
  useEffect(() => onComposerOptions(({ source, options: next }) => {
    if (source !== 'dock') return
    setOptions(current => {
      const model = usableProviders.find(item => item.id === next.modelRef)
      const profile = current.profile
      return { modelRef: model !== undefined ? next.modelRef : current.modelRef, profile,
        reasoning: validReasoning(next.reasoning, model?.reasoningCapabilities) }
    })
  }), [usableProviders])

  const refreshSessions = useCallback(async (): Promise<void> => {
    const request = ++sessionRequest.current
    setSessionsLoading(true)
    try {
      const result = await window.desktopApi.chat.listSessionsPage({ limit: PAGE_SIZE, query: sessionsQuery, archived: false })
      if (request !== sessionRequest.current) return
      if (result.ok) {
        // Preserve already loaded pages and selected row while refreshing the first page.
        setSessions(current => mergeById(result.data.items, current.filter(item => !result.data.items.some(next => next.id === item.id))).sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id)))
        setSessionsCursor(current => sessionsTailLoaded.current ? current : result.data.nextCursor)
      } else setError(toSxError(result.error))
    } catch (cause) { if (request === sessionRequest.current) setError(toSxError(cause)) }
    finally { if (request === sessionRequest.current) setSessionsLoading(false) }
  }, [sessionsQuery])
  const loadMoreSessions = useCallback(async (): Promise<void> => {
    if (sessionsCursor === null || sessionsLoading) return
    const request = ++sessionRequest.current
    setSessionsLoading(true)
    try {
      const result = await window.desktopApi.chat.listSessionsPage({ limit: PAGE_SIZE, cursor: sessionsCursor, query: sessionsQuery, archived: false })
      if (request !== sessionRequest.current) return
      if (result.ok) { sessionsTailLoaded.current = true; setSessions(current => mergeById(current, result.data.items)); setSessionsCursor(result.data.nextCursor) }
      else setError(toSxError(result.error))
    } catch (cause) { if (request === sessionRequest.current) setError(toSxError(cause)) }
    finally { if (request === sessionRequest.current) setSessionsLoading(false) }
  }, [sessionsCursor, sessionsLoading, sessionsQuery])
  useEffect(() => { sessionsTailLoaded.current = false; setSessions([]); setSessionsCursor(null); void refreshSessions() }, [refreshSessions])

  const refreshProviders = useCallback(async (): Promise<void> => {
    const request = ++providerRequest.current
    try {
      const result = await window.desktopApi.providers.list()
      if (request !== providerRequest.current || !result.ok) return
      const usable = configuredModels(result.data)
      setUsableProviders(current => JSON.stringify(current) === JSON.stringify(usable) ? current : usable)
      setOptions(current => {
        const selected = usable.find(model => model.id === current.modelRef) ?? usable.find(model => model.visibleByDefault !== false)
        return { ...current, modelRef: selected?.id ?? null, reasoning: validReasoning(current.reasoning, selected?.reasoningCapabilities) }
      })
    } catch { /* Keep the last valid registry during a transient refresh failure. */ }
  }, [])
  useEffect(() => {
    void refreshProviders()
    void window.desktopApi.workspace.get().then(result => { if (mountedRef.current && result.ok) setWorkspace(result.data.workspace) })
    const refresh = (): void => { void refreshProviders() }
    const interval = window.setInterval(refresh, 5000)
    window.addEventListener('focus', refresh)
    window.addEventListener('openassist:providers-changed', refresh)
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); window.removeEventListener('openassist:providers-changed', refresh) }
  }, [refreshProviders])

  const loadMessages = useCallback(async (sessionId: string, older?: MessagesCursor): Promise<void> => {
    const request = ++messageRequest.current
    const revisions = new Map(messageRevisions.current)
    setMessagesLoading(true)
    try {
      const result = await window.desktopApi.chat.listMessagesPage({ sessionId, limit: PAGE_SIZE, ...(older === undefined ? {} : { cursor: older }) })
      if (request !== messageRequest.current || activeSessionRef.current !== sessionId) return
      if (result.ok) {
        setMessages(current => older === undefined ? mergeById(result.data.items, current.filter(item => (messageRevisions.current.get(item.id) ?? 0) !== (revisions.get(item.id) ?? 0))) : mergeById(result.data.items, current))
        setMessagesCursor(result.data.nextCursor)
      } else {
        setError(toSxError(result.error))
        if (older !== undefined && result.error.code === 'HISTORY_CURSOR_STALE') {
          setMessagesCursor(null)
          await loadMessages(sessionId)
        }
      }
    } catch (cause) { if (request === messageRequest.current) setError(toSxError(cause)) }
    finally { if (request === messageRequest.current) setMessagesLoading(false) }
  }, [])
  const loadMoreMessages = useCallback(async (): Promise<void> => {
    if (activeSessionRef.current !== null && messagesCursor !== null && !messagesLoading) await loadMessages(activeSessionRef.current, messagesCursor)
  }, [loadMessages, messagesCursor, messagesLoading])

  // rc43 streaming-churn fix: a fast model fires MANY text_delta events per
  // second and each one re-rendered the whole ChatPane (transcript + composer),
  // which starved input hit-testing mid-click (the reported "stuck reply /
  // Stop does nothing" feel) and kept the pane permanently in-motion. Deltas
  // now buffer and flush once per microtask drain; every other event flushes
  // the buffer first so ordering is preserved exactly.
  const pendingDeltas = useRef(new Map<string, string>())
  const deltaFlushQueued = useRef(false)
  const flushDeltas = useCallback((): void => {
    deltaFlushQueued.current = false
    const pending = pendingDeltas.current
    if (pending.size === 0) return
    pendingDeltas.current = new Map()
    setMessages(current => current.map(target => {
      const append = pending.get(target.id)
      return append === undefined ? target : { ...target, content: target.content + append }
    }))
  }, [])
  const scheduleDelta = useCallback((messageId: string, text: string): void => {
    pendingDeltas.current.set(messageId, (pendingDeltas.current.get(messageId) ?? '') + text)
    if (deltaFlushQueued.current) return
    deltaFlushQueued.current = true
    // A MICROTASK, not an animation frame: the flush must happen deterministically
    // before any later snapshot/branch reload resolves (the streamed-revision
    // guarantee), and several deltas emitted in one drain still coalesce into a
    // single re-render.
    queueMicrotask(() => flushDeltas())
  }, [flushDeltas])

  applyEventRef.current = (event): void => {
    if (sendingRef.current && activeTurnRef.current === null) { eventsBeforeStart.current.push(event); return }
    messageRevisions.current.set(event.messageId, (messageRevisions.current.get(event.messageId) ?? 0) + 1)
    if (event.type === 'error') {
      setMessageErrors(current => ({ ...current, [event.messageId]: event.message }))
      // A trust-blocked tool run pops the real trust flow instead of a dead error.
      notifyIfWorkspaceTrustBlocked(event.message)
    }
    if (event.sessionId === activeSessionRef.current) {
      // A delta never flushes past a completion: order is preserved exactly.
      if (event.type !== 'text_delta') flushDeltas()
      if (event.type === 'tool_status') setMessages(current => mergeById(current, [event.message]))
      else if (event.type === 'text_delta') scheduleDelta(event.messageId, event.text)
      else setMessages(current => current.map(target => {
        if (target.id !== event.messageId) return target
        if (event.type === 'usage') return { ...target, tokensIn: event.inputTokens ?? target.tokensIn, tokensOut: event.outputTokens ?? target.tokensOut }
        if (event.type === 'completed') return { ...target, content: event.content, status: event.status }
        return target
      }))
      if (event.type === 'error') setError(toSxError(event.message))
    }
    if (event.type === 'completed' && event.turnId === activeTurnRef.current) {
      activeTurnRef.current = null
      setActiveTurnId(null)
      // Keep this message's real error after completion and after later sends.
      void refreshSessions()
    }
  }
  useEffect(() => window.desktopApi.chat.onEvent(event => applyEventRef.current(event)), [])

  const selectSession = useCallback(async (sessionId: string): Promise<void> => {
    if (sendingRef.current) return
    activeSessionRef.current = sessionId
    setActiveSessionId(sessionId)
    setMessages([]); setMessagesCursor(null); setSearchHits([])
    const saved = readChatOptions(sessionId)
    setOptions(current => ({ ...saved, modelRef: usableProviders.some(model => model.id === saved.modelRef) ? saved.modelRef : current.modelRef }))
    await loadMessages(sessionId)
  }, [loadMessages, usableProviders])
  const startNewSession = useCallback((): void => {
    if (sendingRef.current) return
    messageRequest.current++
    activeSessionRef.current = null
    setActiveSessionId(null); setMessages([]); setMessagesCursor(null); setMessagesLoading(false); setError(null); setNotice(null); setSearchHits([])
  }, [])

  const send = useCallback(async (content: string, origin?: PromptOrigin, attachments?: readonly ChatAttachmentDraft[], references?: readonly ChatReference[]): Promise<boolean> => {
    const trimmed = content.trim()
    if ((trimmed.length === 0 && !attachments?.length && !references?.length) || sendingRef.current || activeTurnRef.current !== null) return false
    const provider = usableProviders.find(candidate => candidate.id === selectedProviderId)
    if (provider === undefined) { setError(toSxError(labelsRef.current.needsProvider)); return false }
    sendingRef.current = true
    setError(null)
    try {
      if (profile === 'web') {
        const search = await window.desktopApi.search.get()
        if (!search.ok || !search.data.configured) {
          setError(toSxError(search.ok ? 'To use Web Search, connect a search provider in Settings → Models.' : search.error))
          return false
        }
      }
      const result = await window.desktopApi.chat.send({
        ...(activeSessionId === null ? {} : { sessionId: activeSessionId }), providerId: provider.providerId, model: provider.model, content: trimmed,
        profile, executionMode: PROFILE_EXECUTION_MODE[profile], reasoning, permissionMode,
        ...(origin === undefined ? {} : { origin }), ...(attachments?.length ? { attachments: [...attachments] } : {}), ...(references?.length ? { references: [...references] } : {})
      })
      if (!result.ok) { setError(toSxError(result.error)); return false }
      activeSessionRef.current = result.data.sessionId
      setActiveSessionId(result.data.sessionId)
      activeTurnRef.current = result.data.turnId
      setActiveTurnId(result.data.turnId)
      setMessages(current => mergeById(current, [result.data.userMessage, result.data.assistantMessage]))
      for (const event of eventsBeforeStart.current.splice(0)) applyEventRef.current(event)
      await refreshSessions()
      return true
    } catch (cause) { setError(toSxError(cause)); return false }
    finally { sendingRef.current = false; eventsBeforeStart.current = [] }
  }, [activeSessionId, permissionMode, profile, reasoning, refreshSessions, selectedProviderId, usableProviders])

  const invokeSkill = useCallback(async (content: string): Promise<boolean> => {
    const match = /^\/([a-z][a-z0-9-]{1,31})(?:\s+([\s\S]*))?$/u.exec(content.trim())
    if (match === null) return false
    const slash = match[1] ?? ''
    const argumentsText = match[2]?.trim() ?? ''
    const listed = await window.desktopApi.skills.list()
    if (!listed.ok) { setError(toSxError(listed.error)); return true }
    const skill = listed.data.find(candidate => candidate.enabled && candidate.manifest.slash === slash)
    if (skill === undefined) { setError(toSxError(fill(labelsRef.current.slashUnknown, { slash }))); return true }
    if (!skill.configured) { setError(toSxError(fill(labelsRef.current.missingConfig, { name: skill.missingEnv.join(', ') }))); return true }
    const result = await window.desktopApi.skills.run({ id: skill.id, ...(argumentsText.length === 0 ? {} : { input: argumentsText }) })
    if (!result.ok) { setError(toSxError(result.error)); return true }
    const output = [result.data.stdout, result.data.stderr].filter(Boolean).join('\n').trim()
    const title = fill(labelsRef.current.skillFinished, { code: String(result.data.exitCode) })
    const detail = output || labelsRef.current.skillNoOutput
    if (activeSessionId !== null) {
      const noticeResult = await window.desktopApi.chat.appendNotice({ sessionId: activeSessionId, title, detail })
      if (noticeResult.ok) await loadMessages(activeSessionId)
      else setError(toSxError(noticeResult.error))
    } else setNotice(`${title}\n${detail}`)
    return true
  }, [activeSessionId, loadMessages])
  const stop = useCallback(async (): Promise<void> => {
    console.log('[sxclaw-diag] renderer stop clicked, turn=' + String(activeTurnRef.current))
    if (activeTurnRef.current === null) return
    const result = await window.desktopApi.chat.abort({ turnId: activeTurnRef.current })
    if (!result.ok) setError(toSxError(result.error))
  }, [])
  const renameSession = useCallback(async (sessionId: string, title: string): Promise<boolean> => {
    try {
      const result = await window.desktopApi.chat.renameSession({ id: sessionId, title })
      if (!result.ok) { setError(toSxError(result.error)); return false }
      await refreshSessions(); return true
    } catch (cause) { setError(toSxError(cause)); return false }
  }, [refreshSessions])
  const mutateSession = useCallback(async (sessionId: string, archived?: boolean): Promise<boolean> => {
    try {
      const result = archived === undefined ? await window.desktopApi.chat.deleteSession({ id: sessionId }) : await window.desktopApi.chat.archiveSession({ id: sessionId, archived })
      if (!result.ok) { setError(toSxError(result.error)); return false }
      if (archived !== false) { setSessions(current => current.filter(item => item.id !== sessionId)); if (activeSessionRef.current === sessionId) startNewSession() }
      await refreshSessions()
      return true
    } catch (cause) { setError(toSxError(cause)); return false }
  }, [refreshSessions, startNewSession])
  const listArchivedSessionsPage = useCallback(async (input: { cursor?: SessionsCursor | null; query?: string }): Promise<{ items: readonly Session[]; nextCursor: SessionsCursor | null }> => {
    const result = await window.desktopApi.chat.listSessionsPage({ limit: PAGE_SIZE, archived: true, ...input })
    if (result.ok) return result.data
    setError(toSxError(result.error)); throw new Error(toSxError(result.error).why)
  }, [])
  const listArchivedSessions = useCallback(async (): Promise<readonly Session[]> => (await listArchivedSessionsPage({})).items, [listArchivedSessionsPage])
  const exportSession = useCallback(async (sessionId: string, format: 'markdown' | 'text' = 'markdown'): Promise<void> => {
    const result = await window.desktopApi.chat.exportSession({ sessionId, format })
    if (!result.ok) setError(toSxError(result.error)); else setNotice(fill(labelsRef.current.exportedTo, { path: result.data.path }))
  }, [])
  const branchTurn = useCallback(async (messageId: string, content?: string): Promise<void> => {
    if (activeSessionId === null || activeTurnRef.current !== null || sendingRef.current) return
    const provider = usableProviders.find(candidate => candidate.id === selectedProviderId)
    if (provider === undefined) { setError(toSxError(labelsRef.current.needsProvider)); return }
    sendingRef.current = true
    try {
      const common = { sessionId: activeSessionId, messageId, providerId: provider.providerId, model: provider.model, profile, reasoning, executionMode: PROFILE_EXECUTION_MODE[profile], permissionMode }
      const result = content === undefined ? await window.desktopApi.chat.regenerate(common) : await window.desktopApi.chat.edit({ ...common, content: content.trim() })
      if (!result.ok) { setError(toSxError(result.error)); return }
      activeTurnRef.current = result.data.turnId; setActiveTurnId(result.data.turnId)
      setMessages([result.data.userMessage, result.data.assistantMessage]); setMessagesCursor(null)
      for (const event of eventsBeforeStart.current.splice(0)) applyEventRef.current(event)
      await loadMessages(activeSessionId)
    } catch (cause) { setError(toSxError(cause)) }
    finally { sendingRef.current = false; eventsBeforeStart.current = [] }
  }, [activeSessionId, selectedProviderId, usableProviders, profile, reasoning, permissionMode, loadMessages])
  const navigateBranch = useCallback(async (messageId: string, direction: 'previous' | 'next'): Promise<void> => {
    if (activeSessionId === null || activeTurnRef.current !== null) return
    const result = await window.desktopApi.chat.selectBranch({ sessionId: activeSessionId, messageId, direction })
    if (activeSessionRef.current !== activeSessionId) return
    if (result.ok) { setMessages([]); setMessagesCursor(null); await loadMessages(activeSessionId) }
    else setError(toSxError(result.error))
  }, [activeSessionId, loadMessages])
  const search = useCallback(async (query: string): Promise<void> => {
    const request = ++searchRequest.current
    if (!query.trim()) { setSearchHits([]); return }
    const result = await window.desktopApi.chat.search({ query: query.trim(), limit: 20 })
    if (request !== searchRequest.current) return
    if (result.ok) setSearchHits(result.data); else setError(toSxError(result.error))
  }, [])
  const chooseWorkspace = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.workspace.choose()
    if (result.ok) setWorkspace(result.data.workspace); else setError(toSxError(result.error))
  }, [])
  const clearWorkspace = useCallback(async (): Promise<void> => {
    const result = await window.desktopApi.workspace.clear()
    if (result.ok) setWorkspace(result.data.workspace); else setError(toSxError(result.error))
  }, [])
  return {
    sessions, activeSessionId, messages, usableProviders, selectedProviderId, running: activeTurnId !== null,
    error, notice, messageErrors, workspace, profile, reasoning, executionMode: PROFILE_EXECUTION_MODE[profile], permissionMode, searchHits,
    sessionsHasMore: sessionsCursor !== null, sessionsLoading, sessionsQuery, messagesHasMore: messagesCursor !== null, messagesLoading,
    loadMoreSessions, loadMoreMessages, setSessionsQuery: query => setSessionsQuery(query.slice(0, 200)),
    selectProvider: id => {
      const model = usableProviders.find(item => item.id === id)
      if (model !== undefined) {
        setOptions(current => {
          const next = { ...current, modelRef: id, reasoning: validReasoning(current.reasoning, model.reasoningCapabilities) }
          announceComposerOptions('chat', next)
          return next
        })
      }
    },
    selectProfile: next => setOptions(current => {
      const updated = { ...current, profile: next }
      announceComposerOptions('chat', updated)
      return updated
    }),
    selectReasoning: next => setOptions(current => {
      const updated = { ...current, reasoning: validReasoning(next, usableProviders.find(item => item.id === current.modelRef)?.reasoningCapabilities) }
      announceComposerOptions('chat', updated)
      return updated
    }),
    selectPermissionMode: setPermissionMode, selectSession, startNewSession, send, invokeSkill, stop, renameSession,
    deleteSession: id => mutateSession(id), archiveSession: id => mutateSession(id, true), unarchiveSession: id => mutateSession(id, false),
    listArchivedSessions, listArchivedSessionsPage, exportSession, regenerate: id => branchTurn(id), edit: (id, content) => branchTurn(id, content), navigateBranch, search,
    clearSearch: () => { searchRequest.current++; setSearchHits([]) }, chooseWorkspace, clearWorkspace,
    dismissError: () => { setError(null); setNotice(null) }
  }
}
