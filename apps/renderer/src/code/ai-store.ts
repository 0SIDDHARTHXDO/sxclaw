import type { CodeAIContextBundle, CodeAIContextRequest, CodeChatActivity, CodeChatContextBlock, CodeChatEvent, CodeChatMessage, CodeChatModel, CodeChatSession, CodeTurnUsage, HistoryCursor, CodeMessagesCursor, ModelReasoningOptions, CodingProfile } from '@openassist/shared-contracts'
import { contextBlocksFromBundle } from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError } from '../errors/opError'
import { announceComposerOptions, mergeById, onComposerOptions, readComposerOptions, saveComposerOptions, validReasoning, type ComposerOptionsEvent } from '../chat-options'
import { notifyIfWorkspaceTrustBlocked } from '../trust-notify'
import type { AIDockError } from './codeErrorModel'
import { useCodeSettings } from './code-settings-store'
import { useCodeStore } from './code-store'

interface AIDockState {
  readonly hydrated: boolean
  readonly models: readonly CodeChatModel[]
  readonly modelRef: string | null
  readonly profile: CodingProfile
  readonly reasoning: ModelReasoningOptions
  readonly sessions: readonly CodeChatSession[]
  readonly sessionsCursor: HistoryCursor | null
  readonly sessionsLoading: boolean
  readonly sessionsQuery: string
  readonly sessionId: string | null
  readonly messages: readonly CodeChatMessage[]
  readonly messagesCursor: CodeMessagesCursor | null
  readonly messagesLoading: boolean
  readonly streamingText: string
  readonly activities: readonly CodeChatActivity[]
  readonly turnId: string | null
  readonly sending: boolean
  readonly context: readonly CodeChatContextBlock[]
  readonly lastUsage: CodeTurnUsage | null
  readonly mode: 'chat' | 'agent'
  readonly error: AIDockError | null
  readonly messageErrors: Readonly<Record<string, string>>
  readonly contextOptions: { readonly openTabs: boolean; readonly diagnostics: boolean; readonly build: boolean; readonly tests: boolean; readonly project: boolean }
  readonly review: { readonly message: string; readonly bundle: CodeAIContextBundle; readonly request: CodeAIContextRequest; readonly manual: readonly CodeChatContextBlock[] } | null
  readonly composerSeed: string | null
  readonly hydrate: () => Promise<void>
  readonly setMode: (mode: 'chat' | 'agent') => void
  readonly setProfile: (profile: CodingProfile) => void
  readonly setReasoning: (reasoning: ModelReasoningOptions) => void
  readonly refreshModels: () => Promise<void>
  readonly refreshSessions: () => Promise<void>
  readonly loadMoreSessions: () => Promise<void>
  readonly loadMoreMessages: () => Promise<void>
  readonly setSessionsQuery: (query: string) => Promise<void>
  readonly selectModel: (ref: string) => void
  readonly newSession: () => Promise<void>
  readonly openSession: (sessionId: string) => Promise<void>
  readonly deleteSession: (sessionId: string) => Promise<boolean>
  readonly addContext: (block: CodeChatContextBlock) => void
  readonly removeContext: (index: number) => void
  readonly send: (message: string) => Promise<boolean>
  /** Optional disclosure review; ordinary submit calls send directly. */
  readonly prepareSend: (message: string) => Promise<void>
  readonly confirmSend: () => Promise<boolean>
  readonly cancelSend: () => void
  readonly toggleContextOption: (key: keyof AIDockState['contextOptions']) => void
  readonly seedComposer: (text: string) => void
  readonly clearComposerSeed: () => void
  readonly resetForWorkspace: (accountChanged?: boolean) => Promise<void>
  readonly stop: () => Promise<void>
  readonly dismissError: () => void
}
let unsubscribeEvents: (() => void) | null = null
let unsubscribeProviders: (() => void) | null = null
let unsubscribeComposerOptions: (() => void) | null = null
const PAGE_SIZE = 50
const readModeOptions = (mode: 'chat' | 'agent', sessionId: string | null) => {
  const saved = readComposerOptions(mode === 'chat' ? 'code-chat' : 'code-agent', sessionId)
  return { ...saved, profile: mode === 'chat' ? 'chat' as const : saved.profile === 'chat' || saved.profile === 'computer' || saved.profile === 'debug' || (saved.profile === 'web' || saved.profile === 'mcp') ? 'code' as const : saved.profile }
}
const readOptions = (sessionId: string | null) => {
  const legacy = readComposerOptions('code', sessionId)
  const mode = legacy.profile === 'chat' || legacy.profile === 'computer' || (legacy.profile === 'web' || legacy.profile === 'mcp') ? 'chat' : 'agent'
  const saved = readModeOptions(mode, sessionId)
  return saved.modelRef === null ? { ...legacy, profile: mode === 'chat' ? 'chat' as const : legacy.profile === 'computer' || legacy.profile === 'debug' || (legacy.profile === 'web' || legacy.profile === 'mcp') ? 'code' as const : legacy.profile } : saved
}
export const useAIDockStore = create<AIDockState>((set, get) => {
  let modelRequest = 0
  let sessionRequest = 0
  let messagesTailLoaded = false
  let sessionsTailLoaded = false
  let messageRequest = 0
  let contextRequest = 0
  let loadedWorkspace: string | null | undefined
  let workspaceGeneration = 0
  let hydrating: Promise<void> | null = null
  let queuedEvents: CodeChatEvent[] = []
  const persist = (): void => {
    const { modelRef, profile, reasoning, sessionId } = get()
    const surface = profile === 'chat' ? 'code-chat' : 'code-agent'
    saveComposerOptions(surface, sessionId, { modelRef, profile, reasoning })
    saveComposerOptions(surface, null, { modelRef, profile, reasoning })
    saveComposerOptions('code', sessionId, { modelRef, profile, reasoning })
    saveComposerOptions('code', null, { modelRef, profile, reasoning })
    // The shared surface lets the chat pane and other composers start from this choice.
    saveComposerOptions('global', null, { modelRef, profile, reasoning })
  }
  // A choice made on the chat pane propagates here live: the model applies only when
  // this store can resolve it, and the chat-only Computer profile maps to Code.
  const applyAnnouncedOptions = ({ source, options: next }: ComposerOptionsEvent): void => {
    if (source !== 'chat') return
    const state = get()
    const model = state.models.find(item => item.ref === next.modelRef)
    const profile = (next.profile === 'web' || next.profile === 'mcp') ? get().profile : next.profile === 'computer' ? 'code' as const : next.profile
    set({ modelRef: model !== undefined ? next.modelRef : state.modelRef, profile,
      reasoning: validReasoning(next.reasoning, model?.reasoningCapabilities) })
    persist()
  }
  const switchMode = (mode: 'chat' | 'agent', requestedProfile?: CodingProfile): void => {
    if (get().turnId !== null || get().sending) return
    const state = get()
    if (mode !== state.mode) {
      persist()
      const saved = readModeOptions(mode, state.sessionId)
      const fallback = readModeOptions(mode, null)
      const options = saved.modelRef === null ? fallback : saved
      const modelRef = state.models.some(model => model.ref === options.modelRef) ? options.modelRef : state.modelRef
      set({ mode, profile: requestedProfile ?? options.profile, modelRef,
        reasoning: validReasoning(options.reasoning, state.models.find(model => model.ref === modelRef)?.reasoningCapabilities), review: null })
    } else if (requestedProfile !== undefined) set({ profile: requestedProfile })
    persist()
  }
  const loadMessages = async (sessionId: string, cursor?: CodeMessagesCursor): Promise<void> => {
    const request = ++messageRequest
    set({ messagesLoading: true })
    try {
      const result = await window.desktopApi.codechat.listMessagesPage({ sessionId, limit: PAGE_SIZE, ...(cursor === undefined ? {} : { cursor }) })
      if (request !== messageRequest || sessionId !== get().sessionId) return
      if (result.ok) {
        if (cursor !== undefined) messagesTailLoaded = true
        set(state => ({ messages: cursor === undefined ? mergeById(state.messages, result.data.items) : mergeById(result.data.items, state.messages), messagesCursor: cursor === undefined && messagesTailLoaded ? state.messagesCursor : result.data.nextCursor }))

      } else set({ error: opError('load', result.error) })
    } catch (cause) { if (request === messageRequest) set({ error: opError('load', cause) }) }
    finally { if (request === messageRequest) set({ messagesLoading: false }) }
  }
  const applyEvent = (event: CodeChatEvent): void => {
    const state = get()
    if (state.sending && state.turnId === null) { queuedEvents.push(event); return }
    if (event.turnId !== state.turnId) return
    if (event.type === 'delta') { set({ streamingText: state.streamingText + event.text }); return }
    if (event.type === 'activity') { set({ activities: [...state.activities, event.activity].slice(-30) }); return }
    set({ streamingText: '', turnId: null, lastUsage: event.usage ?? null })
    if (event.outcome === 'error' && event.errorMessage != null) {
      if (event.messageId !== undefined) set(current => ({ messageErrors: { ...current.messageErrors, [event.messageId!]: event.errorMessage! } }))
      set({ error: opError('turn', event.errorMessage) })
      // A trust-blocked tool run pops the real trust flow instead of a dead error.
      notifyIfWorkspaceTrustBlocked(event.errorMessage)
    }
    if (state.sessionId !== null) void loadMessages(state.sessionId)
    void get().refreshSessions()
  }
  const deliver = async (message: string, contextBlocks: readonly CodeChatContextBlock[]): Promise<boolean> => {
    const { modelRef, sessionId, profile, reasoning, models } = get()
    if (modelRef === null) { set({ error: { op: 'no-model' } }); return false }
    const generation = workspaceGeneration
    set({ error: null, streamingText: '', activities: [], lastUsage: null })
    try {
      const result = await window.desktopApi.codechat.send({ sessionId, modelRef, message, context: [...contextBlocks], profile, reasoning: validReasoning(reasoning, models.find(model => model.ref === modelRef)?.reasoningCapabilities) })
      if (generation !== workspaceGeneration) return false
      if (!result.ok) { set({ error: opError('send', result.error) }); return false }
      const sent = result.data
      set(state => ({ turnId: sent.turnId, sessionId: sent.sessionId, context: [], messages: mergeById(state.messages, [sent.userMessage]) }))
      persist()
      const events = queuedEvents; queuedEvents = []
      for (const event of events) applyEvent(event)
      await get().refreshSessions()
      return true
    } catch (cause) { if (generation === workspaceGeneration) set({ error: opError('send', cause) }); return false }
  }
  const buildContext = async (message: string): Promise<AIDockState['review']> => {
    const code = useCodeStore.getState()
    const state = get()
    const options = state.contextOptions
    const request: CodeAIContextRequest = {
      message, modelRef: state.modelRef,
      // Ordinary chat never implicitly uploads active file or selection.
      activeFile: null, selection: null, openTabs: options.openTabs ? [...code.openTabs] : [], mentions: [],
      includeOpenTabs: options.openTabs, includeProject: options.project, includeDiagnostics: options.diagnostics,
      includeBuild: options.build, includeTests: options.tests, searchQuery: null, budgetTokens: null
    }
    const built = await window.desktopApi.codeai.context(request)
    if (!built.ok) { set({ error: opError('context', built.error) }); return null }
    return { message, bundle: built.data, request, manual: [...state.context] }
  }
  const combinedContext = (review: NonNullable<AIDockState['review']>): CodeChatContextBlock[] => {
    const blocks = new Map<string, CodeChatContextBlock>()
    for (const block of [...review.manual, ...contextBlocksFromBundle(review.bundle)]) blocks.set(`${block.type}\u0000${block.label}`, block)
    return [...blocks.values()].slice(0, 12)
  }
  const initialOptions = readOptions(null)
  return {
    hydrated: false, models: [], ...initialOptions, sessions: [], sessionsCursor: null, sessionsLoading: false, sessionsQuery: '', sessionId: null,
    messages: [], messagesCursor: null, messagesLoading: false, streamingText: '', activities: [], turnId: null, sending: false, context: [], lastUsage: null, mode: initialOptions.profile === 'chat' ? 'chat' : 'agent', error: null, messageErrors: {},
    contextOptions: { openTabs: false, diagnostics: false, build: false, tests: false, project: false }, review: null, composerSeed: null,
    hydrate: async () => {
      if (hydrating !== null) return hydrating
      if (get().hydrated) return
      hydrating = (async () => {
        unsubscribeEvents ??= window.desktopApi.codechat.onEvent(applyEvent)
        await get().refreshModels()
        if (unsubscribeProviders === null && typeof window.addEventListener === 'function') {
          const refresh = (): void => { void get().refreshModels() }
          window.addEventListener('openassist:providers-changed', refresh)
          window.addEventListener('focus', refresh)
          unsubscribeProviders = () => { window.removeEventListener('openassist:providers-changed', refresh); window.removeEventListener('focus', refresh) }
          unsubscribeComposerOptions = onComposerOptions(applyAnnouncedOptions)
        }
        await get().refreshSessions()
        const first = get().sessions[0]
        if (first !== undefined && get().sessionId === null) await get().openSession(first.id)
        set({ hydrated: true })
      })()
      try { await hydrating } finally { hydrating = null }
    },
    setMode: mode => switchMode(mode),
    setProfile: profile => { switchMode(profile === 'chat' ? 'chat' : 'agent', profile); announceComposerOptions('dock', { modelRef: get().modelRef, profile, reasoning: get().reasoning }) },
    setReasoning: reasoning => {
      set({ reasoning: validReasoning(reasoning, get().models.find(model => model.ref === get().modelRef)?.reasoningCapabilities) }); persist()
      announceComposerOptions('dock', { modelRef: get().modelRef, profile: get().profile, reasoning: get().reasoning })
    },
    refreshModels: async () => {
      const request = ++modelRequest
      let result
      try { result = await window.desktopApi.codechat.listModels() }
      catch (cause) { if (request === modelRequest) set({ error: opError('models', cause) }); return }
      if (request !== modelRequest) return
      if (!result.ok) { set({ error: opError('models', result.error) }); return }
      const configured = useCodeSettings.getState().settings.ai.defaultModelRef
      const candidates = [get().modelRef, configured, result.data.defaultRef, result.data.models.find(model => model.visibleByDefault !== false)?.ref]
      const modelRef = candidates.find(ref => ref != null && result.data.models.some(model => model.ref === ref)) ?? null
      set({ models: result.data.models, modelRef, reasoning: validReasoning(get().reasoning, result.data.models.find(model => model.ref === modelRef)?.reasoningCapabilities) })
      persist()
    },
    refreshSessions: async () => {
      const request = ++sessionRequest
      set({ sessionsLoading: true })
      try {
        const result = await window.desktopApi.codechat.listSessionsPage({ limit: PAGE_SIZE, query: get().sessionsQuery })
        if (request !== sessionRequest) return
        if (result.ok) set(state => ({ sessions: mergeById(result.data.items, state.sessions.filter(item => !result.data.items.some(next => next.id === item.id))), sessionsCursor: sessionsTailLoaded ? state.sessionsCursor : result.data.nextCursor }))
        else set({ error: opError('sessions', result.error) })
      } catch (cause) { if (request === sessionRequest) set({ error: opError('sessions', cause) }) }
      finally { if (request === sessionRequest) set({ sessionsLoading: false }) }
    },
    loadMoreSessions: async () => {
      const state = get()
      if (state.sessionsLoading || state.sessionsCursor === null) return
      const request = ++sessionRequest
      set({ sessionsLoading: true })
      try {
        const result = await window.desktopApi.codechat.listSessionsPage({ limit: PAGE_SIZE, cursor: state.sessionsCursor, query: state.sessionsQuery })
        if (request !== sessionRequest) return
        if (result.ok) { sessionsTailLoaded = true; set(current => ({ sessions: mergeById(current.sessions, result.data.items), sessionsCursor: result.data.nextCursor })) }
        else set({ error: opError('sessions', result.error) })
      } catch (cause) { if (request === sessionRequest) set({ error: opError('sessions', cause) }) }
      finally { if (request === sessionRequest) set({ sessionsLoading: false }) }
    },
    setSessionsQuery: async query => { sessionRequest++; sessionsTailLoaded = false; set({ sessionsQuery: query.slice(0, 200), sessions: [], sessionsCursor: null }); await get().refreshSessions() },
    loadMoreMessages: async () => { const state = get(); if (state.sessionId !== null && state.messagesCursor !== null && !state.messagesLoading) await loadMessages(state.sessionId, state.messagesCursor) },
    selectModel: ref => {
      const model = get().models.find(item => item.ref === ref)
      if (model === undefined) return
      set({ modelRef: ref, reasoning: validReasoning(get().reasoning, model.reasoningCapabilities) }); persist()
      announceComposerOptions('dock', { modelRef: ref, profile: get().profile, reasoning: get().reasoning })
    },
    newSession: async () => {
      if (get().turnId !== null || get().sending) return
      const modelRef = get().modelRef
      const result = await window.desktopApi.codechat.createSession({ title: 'New session', ...(modelRef === null ? {} : { modelRef }) })
      if (!result.ok) { set({ error: opError('create', result.error) }); return }
      messageRequest++; contextRequest++; messagesTailLoaded = false
      set({ sessionId: result.data.id, messages: [], messagesCursor: null, review: null, streamingText: '', activities: [], turnId: null, error: null })
      persist(); await get().refreshSessions()
    },
    openSession: async sessionId => {
      if (get().turnId !== null || get().sending) return
      contextRequest++; messagesTailLoaded = false
      const saved = readOptions(sessionId)
      const modelRef = get().models.some(model => model.ref === saved.modelRef) ? saved.modelRef : get().modelRef
      set({ ...saved, modelRef, reasoning: validReasoning(saved.reasoning, get().models.find(model => model.ref === modelRef)?.reasoningCapabilities), sessionId, messages: [], messagesCursor: null, review: null, streamingText: '', activities: [], turnId: null, error: null, mode: saved.profile === 'chat' ? 'chat' : 'agent' })
      await loadMessages(sessionId)
    },
    deleteSession: async sessionId => {
      try {
        const result = await window.desktopApi.codechat.deleteSession({ sessionId })
        if (!result.ok) { set({ error: opError('delete', result.error) }); return false }
        if (get().sessionId === sessionId) { messageRequest++; contextRequest++; set({ sessionId: null, messages: [], messagesCursor: null, review: null }) }
        set(state => ({ sessions: state.sessions.filter(item => item.id !== sessionId) }))
        await get().refreshSessions(); return true
      } catch (cause) { set({ error: opError('delete', cause) }); return false }
    },
    addContext: block => {
      contextRequest++
      set(state => ({
        context: state.context.some(item => item.type === block.type && item.label === block.label)
          ? state.context.map(item => item.type === block.type && item.label === block.label ? block : item)
          : [...state.context, block].slice(0, 12),
        review: null
      }))
    },
    removeContext: index => { contextRequest++; set(state => ({ context: state.context.filter((_, position) => position !== index), review: null })) },
    send: async message => {
      const state = get()
      if (!message.trim() || state.sending || state.turnId !== null) return false
      if (state.modelRef === null) { set({ error: { op: 'no-model' } }); return false }
      set({ sending: true, review: null })
      const request = ++contextRequest
      try {
        // Without explicit opt-ins, not even the context API is called.
        let blocks = [...state.context]
        if (Object.values(state.contextOptions).some(Boolean)) {
          const review = await buildContext(message.trim())
          if (review === null || request !== contextRequest) return false
          blocks = combinedContext(review)
        }
        return await deliver(message.trim(), blocks)
      } catch (cause) { set({ error: opError('context', cause) }); return false }
      finally { set({ sending: false }); queuedEvents = [] }
    },
    prepareSend: async message => {
      if (!message.trim() || get().sending || get().turnId !== null) return
      const request = ++contextRequest
      try {
        const review = await buildContext(message.trim())
        if (request === contextRequest) set({ review })
      } catch (cause) { if (request === contextRequest) set({ error: opError('context', cause) }) }
    },
    confirmSend: async () => {
      const review = get().review
      if (review === null || get().sending || get().turnId !== null) return false
      set({ sending: true })
      try { const ok = await deliver(review.message, combinedContext(review)); if (ok) set({ review: null }); return ok }
      finally { set({ sending: false }); queuedEvents = [] }
    },
    cancelSend: () => { contextRequest++; set({ review: null }) },
    toggleContextOption: key => { contextRequest++; set(state => ({ contextOptions: { ...state.contextOptions, [key]: !state.contextOptions[key] }, review: null })) },
    seedComposer: composerSeed => set({ composerSeed }), clearComposerSeed: () => set({ composerSeed: null }),
    resetForWorkspace: async (accountChanged = false) => {
      const path = useCodeStore.getState().workspace?.path ?? null
      if (!accountChanged && loadedWorkspace === path) return
      loadedWorkspace = path
      workspaceGeneration++; sessionRequest++; messageRequest++; contextRequest++; messagesTailLoaded = false; sessionsTailLoaded = false; queuedEvents = []
      set({ sessionId: null, messages: [], messagesCursor: null, messagesLoading: false, sessions: [], sessionsCursor: null, sessionsQuery: '', streamingText: '', activities: [], turnId: null, sending: false, context: [], review: null, lastUsage: null, error: null })
      await get().refreshSessions()
      const first = get().sessions[0]
      if (first !== undefined && get().mode === 'chat') await get().openSession(first.id)
    },
    stop: async () => { const turnId = get().turnId; if (turnId !== null) await window.desktopApi.codechat.stop({ turnId }) },
    dismissError: () => set({ error: null })
  }
})
