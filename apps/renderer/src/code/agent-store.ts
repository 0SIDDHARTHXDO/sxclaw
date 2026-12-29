/**
 * Coding agent state (PRDIDE §7, PHASE 11) — a separate zustand domain from the
 * chat dock (ai-store) and the workspace store, so a streaming agent turn never
 * re-renders the editor or the file tree.
 *
 * Everything here reflects REAL main-process activity (RULE B): the state, the
 * activity entries, and the streamed text all arrive as codeagent events tied to
 * an actual model step or tool call. The store computes nothing on its own — it
 * mirrors what main reports. When a turn finishes, the patches it proposed are
 * surfaced through the existing Changes store (patch-store), never applied here:
 * the user still accepts them (RULE C).
 */

import type {
  CodeAgentActivity,
  CodeAgentStartInput,
  CodeAgentAuditEvent,
  CodeAgentPlanItem,
  CodeAgentTurnState,
  CodeChatContextBlock,
  CodePermissionLevel,
  CodeTurnUsage,
  ModelReasoningOptions,
  CodingProfile,
  CodeChatMessage,
  CodeChatSession,
  CodeMessagesCursor,
  HistoryCursor,
  CodeAgentEvent
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { opError, type OpError } from '../errors/opError'
import type { AgentOp } from './codeErrorModel'
import { usePatchStore } from './patch-store'
import { useCodeStore } from './code-store'
import { mergeById } from '../chat-options'

interface AgentState {
  readonly hydrated: boolean
  readonly permissionLevel: CodePermissionLevel
  readonly turnId: string | null
  readonly startedAt: number | null
  readonly writingReply: boolean
  readonly sessionId: string | null
  readonly sessions: readonly CodeChatSession[]
  readonly sessionsCursor: HistoryCursor | null
  readonly messages: readonly CodeChatMessage[]
  readonly messagesCursor: CodeMessagesCursor | null
  readonly historyLoading: boolean
  readonly refreshSessions: (more?: boolean) => Promise<void>
  readonly loadMessages: (more?: boolean) => Promise<void>
  readonly openSession: (sessionId: string) => Promise<void>
  readonly newSession: () => void
  readonly resetForWorkspace: (accountChanged?: boolean) => Promise<void>
  readonly turnState: CodeAgentTurnState | null
  /**
   * The agent's visible step-by-step plan for the running turn (§7.8, FR-CODE
   * structured plan). Populated ONLY from real `plan` events the model emits by
   * calling its update_plan tool — the store never invents or advances a step
   * (RULE A/B). Empty before the model posts one; kept after a turn ends so the
   * final checklist stays visible until the next turn resets it.
   */
  readonly plan: readonly CodeAgentPlanItem[]
  readonly activities: readonly CodeAgentActivity[]
  readonly streamingText: string
  readonly summary: string
  readonly lastPatchIds: readonly string[]
  /**
   * The real usage meter for the last finished agent turn (FR-CODE-074): the
   * runtime's summed, provider-reported token tally and the measured latency.
   * Null before the first turn and while one runs; token fields inside are null
   * when the provider reported nothing (the UI shows "unavailable", never a
   * guess — RULE A).
   */
  readonly lastUsage: CodeTurnUsage | null
  /** The last failure as a locale-free op id + normalized cause (§31); the panel
   *  localizes it into the shared ErrorAnatomy card. */
  readonly error: OpError<AgentOp> | null
  /**
   * A prompt staged from elsewhere (Problems → "Ask AI to Fix", FR-CODE-030).
   * The panel seeds its composer from this and clears it; it is deliberately NOT
   * auto-sent — the model call stays behind the visible Run button so a fix is
   * never dispatched (and never spends tokens) without the user's click.
   */
  readonly pendingPrompt: string | null

  /** The persisted, tamper-evident audit trail for the current session (§7.10). */
  readonly auditEvents: readonly CodeAgentAuditEvent[]
  readonly auditIntegrity: { readonly ok: boolean; readonly brokenAt: number | null } | null
  readonly auditLoading: boolean
  readonly auditError: OpError<'audit'> | null

  readonly hydrate: () => Promise<void>
  readonly setPermission: (level: CodePermissionLevel) => Promise<void>
  readonly start: (input: { modelRef: string; message: string; context: readonly CodeChatContextBlock[]; verifyEdits?: boolean; profile?: CodingProfile; reasoning?: ModelReasoningOptions } & Pick<CodeAgentStartInput, 'workflow' | 'fallbackModelId' | 'fallbackModelRef' | 'teamModelRef' | 'resumeCheckpoint'>) => Promise<void>
  readonly stop: () => Promise<void>
  readonly pause: () => Promise<void>
  readonly resume: () => Promise<void>
  readonly loadAudit: (sessionId: string) => Promise<void>
  readonly setPendingPrompt: (prompt: string) => void
  readonly clearPendingPrompt: () => void
  readonly dismissError: () => void
}

/** Turn states where the agent is still doing work (STOP/PAUSE are meaningful). */
const ACTIVE_STATES: ReadonlySet<CodeAgentTurnState> = new Set<CodeAgentTurnState>([
  'planning',
  'running',
  'awaiting-approval',
  'paused'
])

export function isAgentActive(state: CodeAgentTurnState | null): boolean {
  return state !== null && ACTIVE_STATES.has(state)
}

let unsubscribeEvents: (() => void) | null = null
const MAX_ACTIVITIES = 200
let loadedWorkspace: string | null | undefined
let workspaceGeneration = 0
let historyRequest = 0
let auditRequest = 0
let starting = false
let queuedEvents: CodeAgentEvent[] = []
let handleEvent: ((event: CodeAgentEvent) => void) | null = null
const sessionKey = (): string => `sxclaw.agent.session.${useCodeStore.getState().workspace?.path ?? ''}`
const rememberSession = (id: string | null): void => {
  try { if (id === null) window.localStorage.removeItem(sessionKey()); else window.localStorage.setItem(sessionKey(), id) } catch { /* Local storage may be unavailable. */ }
}

export const useAgentStore = create<AgentState>((set, get) => ({
  hydrated: false,
  permissionLevel: 'propose',
  turnId: null,
  startedAt: null,
  writingReply: false,
  sessionId: null,
  sessions: [], sessionsCursor: null, messages: [], messagesCursor: null, historyLoading: false,
  refreshSessions: async (more = false) => {
    if (!window.desktopApi.codechat) return
    const generation = workspaceGeneration
    try {
      const result = await window.desktopApi.codechat.listSessionsPage({ kind: 'agent', limit: 50, ...(more && get().sessionsCursor ? { cursor: get().sessionsCursor } : {}) })
      if (generation !== workspaceGeneration) return
      if (result.ok) set(state => ({ sessions: more ? mergeById(state.sessions, result.data.items) : result.data.items, sessionsCursor: result.data.nextCursor }))
      else set({ error: opError('turn', result.error) })
    } catch (cause) { if (generation === workspaceGeneration) set({ error: opError('turn', cause) }) }
  },
  loadMessages: async (more = false) => {
    const id = get().sessionId
    if (id === null || !window.desktopApi.codechat) return
    const request = ++historyRequest
    set({ historyLoading: true })
    try {
      const result = await window.desktopApi.codechat.listMessagesPage({ sessionId: id, limit: 50, ...(more && get().messagesCursor ? { cursor: get().messagesCursor } : {}) })
      if (request !== historyRequest || get().sessionId !== id) return
      if (result.ok) set(state => ({
        messages: more ? mergeById(result.data.items, state.messages) : result.data.items,
        messagesCursor: result.data.nextCursor,
        // The SQLite summary lacks stream timings. Keep the detailed live
        // result until a new turn starts or the selected conversation changes.
        lastUsage: more || state.lastUsage?.timing || state.turnId
          ? state.lastUsage : result.data.items.at(-1)?.usage ?? state.lastUsage
      }))
      else set({ error: opError('turn', result.error) })
    } catch (cause) { if (request === historyRequest) set({ error: opError('turn', cause) }) }
    finally { if (request === historyRequest) set({ historyLoading: false }) }
  },
  openSession: async sessionId => {
    if (isAgentActive(get().turnState) || !get().sessions.some(session => session.id === sessionId)) return
    historyRequest++; auditRequest++
    set({ sessionId, messages: [], messagesCursor: null, summary: '', streamingText: '', activities: [], plan: [], turnState: null, error: null, auditEvents: [], auditIntegrity: null, lastPatchIds: [], lastUsage: null })
    rememberSession(sessionId)
    await get().loadMessages()
  },
  newSession: () => {
    if (isAgentActive(get().turnState)) return
    historyRequest++; auditRequest++
    set({ sessionId: null, messages: [], messagesCursor: null, summary: '', streamingText: '', activities: [], plan: [], turnState: null, error: null, auditEvents: [], auditIntegrity: null, lastPatchIds: [], lastUsage: null })
    rememberSession(null)
  },
  resetForWorkspace: async (accountChanged = false) => {
    const path = useCodeStore.getState().workspace?.path ?? null
    if (!accountChanged && path === loadedWorkspace) return
    loadedWorkspace = path
    workspaceGeneration++; historyRequest++; auditRequest++; queuedEvents = []; starting = false
    set({ sessionId: null, turnId: null, turnState: null, messages: [], sessions: [], messagesCursor: null, sessionsCursor: null, summary: '', streamingText: '', activities: [], plan: [], error: null, auditEvents: [], auditIntegrity: null, auditLoading: false, historyLoading: false, lastUsage: null, lastPatchIds: [] })
    const generation = workspaceGeneration
    await get().hydrate()
    if (generation !== workspaceGeneration) return
    await get().refreshSessions()
    if (generation !== workspaceGeneration || get().turnId) return
    let saved: string | null = null
    try { saved = window.localStorage.getItem(sessionKey()) } catch { /* No saved selection. */ }
    const selected = get().sessions.find(session => session.id === saved) ?? get().sessions[0]
    if (selected) await get().openSession(selected.id)
  },
  turnState: null,
  plan: [],
  activities: [],
  streamingText: '',
  summary: '',
  lastPatchIds: [],
  lastUsage: null,
  error: null,
  pendingPrompt: null,
  auditEvents: [],
  auditIntegrity: null,
  auditLoading: false,
  auditError: null,

  hydrate: async () => {
    // One event subscription for the lifetime of the section.
    handleEvent ??= (event) => {
      const active = get().turnId
      if (starting && active === null) { queuedEvents.push(event); return }
      if (active === null || event.turnId !== active) return

      switch (event.type) {
        case 'state':
          set({ turnState: event.state, writingReply: false })
          return
        case 'activity':
          set((state) => ({
            writingReply: false,
            activities: [...state.activities, event.activity].slice(-MAX_ACTIVITIES)
          }))
          return
        case 'proposal':
          set(state => ({ writingReply: false, lastPatchIds: [...state.lastPatchIds, event.patchId] }))
          void usePatchStore.getState().refreshCount()
          void usePatchStore.getState().previewInline(event.patchId, true)
          return
        case 'delta':
          set((state) => ({ writingReply: true, streamingText: state.streamingText + event.text }))
          return
        case 'plan':
          // A real structured plan the model posted via its update_plan tool
          // (§7.8). We mirror it verbatim — the model owns the steps and their
          // statuses; we neither add nor advance a box (RULE B).
          set({ writingReply: false, plan: event.items })
          return
        case 'done': {
          set({
            turnState: event.outcome === 'completed' ? 'completed' : event.outcome === 'stopped' ? 'stopped' : 'failed',
            writingReply: false,
            summary: event.summary,
            lastPatchIds: event.patchIds,
            lastUsage: event.usage ?? null,
            turnId: null,
            ...(event.errorMessage !== null ? { error: opError('turn', event.errorMessage) } : {})
          })
          // Surface any proposed patches in the Changes badge/surface and as
          // transient inline changes. The agent never applied them — the user
          // reviews and accepts (RULE C).
          if (event.patchIds.length > 0) {
            void usePatchStore.getState().refreshCount()
            const first = event.patchIds[0]
            if (first !== undefined && !event.patchIds.includes(usePatchStore.getState().inlinePatchId ?? '')) void usePatchStore.getState().previewInline(first, true)
          }
          // Refresh the audit timeline so the finished turn's trail (and its
          // integrity check) is visible without a manual reload.
          const doneSessionId = get().sessionId
          if (doneSessionId !== null) void get().loadAudit(doneSessionId)
          void get().loadMessages()
          void get().refreshSessions()
          return
        }
      }
    }
    unsubscribeEvents ??= window.desktopApi.codeagent.onEvent(handleEvent)

    const generation = workspaceGeneration
    const result = await window.desktopApi.codeagent.reconnect()
    if (generation !== workspaceGeneration) return
    if (result.ok) {
      set({ permissionLevel: result.data.level })
      const live = result.data.activeTurn
      if (live && !get().turnId && !starting) {
        set({ turnId: live.turnId, startedAt: live.startedAt ?? Date.now(), writingReply: false, sessionId: live.sessionId, turnState: live.state, streamingText: live.content, plan: live.plan })
        rememberSession(live.sessionId)
        await get().loadMessages()
      }
    }
    set({ hydrated: true })
  },

  setPermission: async (level) => {
    const result = await window.desktopApi.codeagent.setPermission({ level })
    if (!result.ok) {
      set({ error: opError('permission', result.error) })
      return
    }
    set({ permissionLevel: result.data.level })
  },

  start: async ({ modelRef, message, context, profile, reasoning, verifyEdits, workflow, fallbackModelId, fallbackModelRef, teamModelRef, resumeCheckpoint }) => {
    if (isAgentActive(get().turnState) || starting) return
    const generation = workspaceGeneration
    starting = true; queuedEvents = []
    set({
      error: null,
      activities: [],
      plan: [],
      streamingText: '',
      summary: '',
      lastPatchIds: [],
      lastUsage: null,
      writingReply: false,
      startedAt: Date.now(),
      turnState: 'planning'
    })
    try {
      const result = await window.desktopApi.codeagent.start({
        sessionId: get().sessionId,
        modelRef, message, context: [...context],
        ...(verifyEdits ? { verifyEdits } : {}),
        ...(workflow && workflow !== 'standard' ? { workflow } : {}),
        ...(fallbackModelId ? { fallbackModelId } : {}),
        ...(fallbackModelRef ? { fallbackModelRef } : {}),
        ...(workflow === 'team' && teamModelRef ? { teamModelRef } : {}),
        ...(resumeCheckpoint ? { resumeCheckpoint } : {}),
        ...(profile === undefined ? {} : { profile }),
        ...(reasoning === undefined ? {} : { reasoning })
      })
      if (generation !== workspaceGeneration) return
      if (!result.ok) { set({ error: opError('start', result.error), turnState: 'failed' }); return }
      set({ turnId: result.data.turnId, sessionId: result.data.sessionId })
      rememberSession(result.data.sessionId)
      starting = false
      const early = queuedEvents; queuedEvents = []
      for (const event of early) handleEvent?.(event)
      await get().loadMessages()
      await get().refreshSessions()
    } catch (cause) { if (generation === workspaceGeneration) set({ error: opError('start', cause), turnState: 'failed' }) }
    finally { if (generation === workspaceGeneration) { starting = false; queuedEvents = [] } }
  },

  stop: async () => {
    const turnId = get().turnId
    if (turnId === null) return
    await window.desktopApi.codeagent.stop({ turnId })
  },

  pause: async () => {
    const turnId = get().turnId
    if (turnId === null) return
    await window.desktopApi.codeagent.pause({ turnId })
  },

  resume: async () => {
    const turnId = get().turnId
    if (turnId === null) return
    await window.desktopApi.codeagent.resume({ turnId })
  },

  loadAudit: async (sessionId) => {
    const request = ++auditRequest
    const generation = workspaceGeneration
    set({ auditLoading: true, auditError: null })
    const result = await window.desktopApi.codeagent.listAudit({ sessionId })
    if (request !== auditRequest || generation !== workspaceGeneration) return
    if (!result.ok) {
      set({ auditLoading: false, auditError: opError('audit', result.error) })
      return
    }
    set({
      auditLoading: false,
      auditError: null,
      auditEvents: result.data.events,
      auditIntegrity: result.data.integrity
    })
  },

  setPendingPrompt: (prompt) => set({ pendingPrompt: prompt }),

  clearPendingPrompt: () => set({ pendingPrompt: null }),

  dismissError: () => set({ error: null })
}))
