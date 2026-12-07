import { copyText } from '../copy-text'
import { ComputerChatTask } from './ComputerChatTask'
import { parseChoices } from '../chat-choices'
import { ActivityAtmosphere } from '../motion/ActivityAtmosphere'
import { NativeSelect } from '../primitives/Select'
import type { ChatAttachmentDraft, ChatReference, ExecutionMode, PermissionMode, PromptOrigin, Skill } from '@openassist/shared-contracts'
import { permissionModeSchema } from '@openassist/shared-contracts'
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  Box,
  ChartNoAxesColumn,
  ChevronRight,
  FolderGit2,
  Copy,
  Download,
  FileText,
  Gauge,
  History,
  Image as ImageIcon,
  LockKeyhole,
  Mic,
  Monitor,
  SlidersHorizontal,
  MoreHorizontal,
  Paperclip,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Zap,
  Pause,
  Play,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X
} from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useShellStore } from '../store'
import { useCodeStore } from '../code/code-store'
import { useCommandMenu } from './command-menu-store'
import { useDropdownPresence } from '../primitives/menuPopover'
import { useChat, type ChatLabels } from '../useChat'
import { useVoice, type VoiceLabels } from '../useVoice'
import { AgentRail } from './AgentRail'
import { ArchivedChatsDialog } from './ArchivedChatsDialog'
import { formatBytes } from './format-bytes'
import { formatDateTime } from './format-datetime'
import { ToolCallCard } from './ToolCallCard'
import { renderMarkdown, type CodeLabels } from './MessageMarkdown'
import { RunningArc, SpineGlyph } from './SpineGlyph'
import { ModelMenu } from './ModelMenu'
import { BrandMark } from './BrandMark'
import { CHAT_SECTION_PROFILES, PROFILE_LABELS, type ChatProfile } from '../chat-options'
import { ReasoningControl } from './ReasoningControl'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'

// §30.1 permission modes offered in the composer. Only the modes the policy engine actually
// ENFORCES today are listed: Read-only (a hard cap) and Ask every time (the default). The
// permissive modes (Trust task / Trust workspace / Full access) are deliberately absent until
// the workspace-policy and hard-guard layers back them — a selectable no-op would be a lie.
// Offered modes are exactly the ENFORCED ones: Read-only (hard cap), Ask every time, and
// Trust this task (approvals persist for the task). Trust this workspace / Full access stay
// out until their in-root / hard-guard layers exist.
type ChatPermissionMode = Exclude<PermissionMode, 'full'>
const CHAT_PERMISSION_MODES = permissionModeSchema.options.filter(
  (mode): mode is ChatPermissionMode => mode === 'read-only' || mode === 'ask' || mode === 'trust-task' || mode === 'trust-workspace'
)

const CHAT_PERMISSION_LABEL = {
  'read-only': 'permissionModeReadOnly',
  ask: 'permissionModeAsk',
  'trust-task': 'permissionModeTrustTask',
  'trust-workspace': 'permissionModeTrustWorkspace'
} as const

interface ChatPaneProps {
  text: {
    historySearch: string
    historySearchEmpty: string
    historyActions: string
    historyRename: string
    historyArchive: string
    historyDelete: string
    historyRenameTitle: string
    historyDeleteTitle: string
    historyDeleteDescription: string
    historyCancel: string
    historySave: string
    historyActionFailed: string
    historyLoadMore: string
    historyLoading: string
    historyLocalNotice: string
    historyTitleLabel: string
    newChat: string
    // The rail inside this workspace needs these four (M34).
    commandEntryLabel: string
    agentRailRecent: string
    agentRailEmpty: string
    navigatorLabel: string
    sessionsEmpty: string
    starterPrompt1: string
    starterPrompt2: string
    starterPrompt3: string
    starterPrompt4: string
    heroWelcome: string
    greeting: string
    subtitle: string
    placeholder: string
    composerLabel: string
    modelSetup: string
    modelSelect: string
    // §17.1 execution-mode selector (chat composer). Automate is intentionally absent: its
    // tools come only from an automation recipe manifest, so it is triggered by an Automation,
    // not typed into chat — offering it here would be a mode with no chat meaning.
    chatModeLabel: string
    chatModeAsk: string
    chatModePlan: string
    chatModeAgent: string
    chatModeCode: string
    chatModeDebug: string
    chatModeReview: string
    permissionModeLabel: string
    permissionModeReadOnly: string
    permissionModeAsk: string
    permissionModeTrustTask: string
    permissionModeTrustWorkspace: string
    workspace: string
    attachments: string
    send: string
    stop: string
    generating: string
    stopped: string
    responseFailed: string
    you: string
    assistant: string
    conversations: string
    needsProvider: string
    sendHint: string
    // Reused verbatim by the §751 offline composer banner (below) as well as the
    // ambient StatusStrip readout, so the two surfaces can never word it differently.
    statusOffline: string
    statusOfflineHint: string
    recentBriefs: string
    toolRunning: string
    toolCompleted: string
    toolInterrupted: string
    toolFailed: string
    approvalEyebrow: string
    approvalApprove: string
    approvalDeny: string
    // §30.2 grouped approval wording (same labels + batch-only strings).
    approvalBatchEyebrow: string
    approvalBatchApprove: string
    approvalBatchDeny: string
    approvalBatchIntro: string
    approvalBatchItems: string
    approvalBatchChecked: string
    approvalPaths: string
    approvalScopes: string
    approvalPreview: string
    approvalRisk: string
    approvalRiskLow: string
    approvalRiskMedium: string
    approvalRiskHigh: string
    approvalRiskDestructive: string
    approvalReach: string
    approvalExpires: string
    approvalRemember: string
    approvalRememberHint: string
    approvalScopeOnce: string
    approvalScopeTask: string
    approvalScopeWorkspace: string
    approvalScopeGlobal: string
    rename: string
    archive: string
    chatArchived: string
    chatUndo: string
    archivedChats: string
    archivedEmpty: string
    restore: string
    archivedRestoreLabel: string
    archivedDeleteLabel: string
    deleteChat: string
    deleteChatConfirm: string
    exportMarkdown: string
    exportText: string
    copy: string
    copied: string
    // §31 error-anatomy card chrome (ErrorAnatomy) — the Details toggle reuses copy/copied.
    errorTried: string
    errorShowDetails: string
    errorHideDetails: string
    regenerate: string
    // Shown in place of `regenerate` when the assistant turn produced NO text
    // (failed or stopped before streaming) — recovering it is a retry, not a
    // re-generation of something that exists.
    tryAgain: string
    // Reused from the CODE usage meter (already localized en+hi): the per-message
    // token readout in the transcript. `codeUsageTokens` is the word "Tokens";
    // `codeUsageInOut` is the "{in} in / {out} out" template filled with the real
    // persisted tokensIn/tokensOut. Exposed here only — no new strings.
    codeUsageTokens: string
    codeUsageInOut: string
    edit: string
    saveEdit: string
    cancelEdit: string
    previousResponse: string
    nextResponse: string
    voiceEnable: string
    voiceDisable: string
    voiceListen: string
    voiceListening: string
    voiceStarting: string
    voiceLabel: string
    voiceToneNatural: string
    voiceToneDeep: string
    voiceToneWarm: string
    voiceToneBright: string
    voicePause: string
    voiceResume: string
    voiceStopSpeaking: string
    voiceSttLanguage: string
    voiceSttAuto: string
    choiceOther: string
    searchChats: string
    noSearchResults: string
    jumpToLatest: string
    follow: string
    following: string
    removeAttachment: string
    attachmentTooLarge: string
    attachmentLimit: string
    dismiss: string
    conversationActions: string
    localFirst: string
    closeSearch: string
    choicesLabel: string
    skills: string
    emptyStatusModelReady: string
    emptyStatusModelSetup: string
    emptyStatusComputerOff: string
    emptyStatusComputerOn: string
    skillMissingConfig: string
    skillFinishedExit: string
    skillNoOutput: string
    chatSendFailed: string
    chatSlashUnknown: string
    chatExportedTo: string
    voiceSttUnavailable: string
    voiceSttStartFailed: string
    voiceMicDenied: string
    voiceNoSpeech: string
    voiceSttError: string
  }
}

function splitToolContent(content: string): { title: string; detail: string } {
  const breakIndex = content.indexOf('\n')
  if (breakIndex === -1) return { title: content, detail: '' }
  return { title: content.slice(0, breakIndex), detail: content.slice(breakIndex + 1) }
}

const STARTER_PROMPTS = [
  { key: 'starterPrompt1', icon: FolderGit2 },
  { key: 'starterPrompt2', icon: ChartNoAxesColumn },
  { key: 'starterPrompt3', icon: Zap },
  { key: 'starterPrompt4', icon: Box }
] as const

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

const sameDay = (left: number, right: number): boolean => {
  const a = new Date(left)
  const b = new Date(right)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

const formatDay = (timestamp: number): string =>
  new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(timestamp)

// Time-of-day for a single message, revealed on row hover. The transcript shows
// day separators inline; the exact minute of each turn stays out of the way until
// wanted. Locale-driven like formatDay, so it carries no translated string of its
// own (SS20 law 9 — a machine-formatted clock reading, not prose).
const formatTime = (timestamp: number): string =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(timestamp)

// The tooltip / assistive-tech form (the full calendar date and clock time, so the
// faded hover time still resolves to one unambiguous moment on inspection) is the
// shared `formatDateTime` — imported above, since the Memory panel shows the same.

// Wrap each occurrence of the search query inside a result snippet in <mark> so the
// eye lands on WHY the row matched. Case-insensitive, split by indexOf (never a
// RegExp) so a query full of metacharacters can neither break nor inject a pattern.
// When the literal query is absent — a tokenised DB match whose snippet fell back
// to a plain head — nothing is marked, which is honest rather than a false anchor.
const highlightSnippet = (snippet: string, query: string): React.JSX.Element => {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return <>{snippet}</>
  const haystack = snippet.toLowerCase()
  const parts: React.JSX.Element[] = []
  let cursor = 0
  let key = 0
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, cursor)) {
    if (at > cursor) parts.push(<Fragment key={key++}>{snippet.slice(cursor, at)}</Fragment>)
    parts.push(<mark className="search-mark" key={key++}>{snippet.slice(at, at + needle.length)}</mark>)
    cursor = at + needle.length
  }
  parts.push(<Fragment key={key++}>{snippet.slice(cursor)}</Fragment>)
  return <>{parts}</>
}

// Fill the shared "{in} in / {out} out" token template with the message's real,
// persisted counts. Grouping is fixed to en-US to match the CODE usage meter, so
// the whole app reads token figures the same way. Never called with a null count
// — the caller only renders this when both figures genuinely arrived.
const formatUsage = (template: string, inputTokens: number, outputTokens: number): string =>
  template
    .replace('{in}', inputTokens.toLocaleString('en-US'))
    .replace('{out}', outputTokens.toLocaleString('en-US'))


export function ChatPane({ text }: ChatPaneProps): React.JSX.Element {
  const toggleLanguage = useShellStore((state) => state.toggleLanguage)
  const language = useShellStore((state) => state.language)
  const pendingPrompt = useShellStore((state) => state.pendingPrompt)
  const clearPendingPrompt = useShellStore((state) => state.clearPendingPrompt)
  // The composer's "Set up a model" chip used to be a non-interactive <span>: on a
  // fresh install the user could click the only affordance telling them how to get
  // started and nothing happened. It now raises the shared provider-registration
  // dialog (the same one the status card and the CODE dock open).
  const openModelSetup = useShellStore((state) => state.openModelSetup)
  // The user-facing errors/notices useChat raises itself, localized here (the
  // hook has no locale of its own). A fresh object each render is fine — useChat
  // only mirrors it into a ref, never a dependency.
  const chatLabels: ChatLabels = {
    needsProvider: text.needsProvider,
    sendFailed: text.chatSendFailed,
    slashUnknown: text.chatSlashUnknown,
    missingConfig: text.skillMissingConfig,
    skillFinished: text.skillFinishedExit,
    skillNoOutput: text.skillNoOutput,
    exportedTo: text.chatExportedTo
  }
  const chat = useChat(chatLabels)
  // §31: the localized chrome for the error-anatomy card the composer banner renders.
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  // Same pattern for the dictation errors useVoice raises itself.
  const voiceLabels: VoiceLabels = {
    sttUnavailable: text.voiceSttUnavailable,
    sttStartFailed: text.voiceSttStartFailed,
    micDenied: text.voiceMicDenied,
    noSpeech: text.voiceNoSpeech,
    sttError: text.voiceSttError
  }
  const voice = useVoice(voiceLabels)
  const [draft, setDraft] = useState('')
  const paneRef = useRef<HTMLElement | null>(null)
  const composerWrapRef = useRef<HTMLDivElement | null>(null)
  const [draftOrigin, setDraftOrigin] = useState<PromptOrigin | undefined>(undefined)
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false)
  const [overflowOpen, setOverflowOpen] = useState(false)
  const sessionTitleRef = useRef<HTMLButtonElement | null>(null)
  const overflowTriggerRef = useRef<HTMLButtonElement | null>(null)
  const sessionPresence = useDropdownPresence(sessionMenuOpen)
  const overflowPresence = useDropdownPresence(overflowOpen)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  // Archive-undo bar: archiving a chat hides it from the session list with no
  // restore UI, so hold the archived id+title briefly to offer an undo. The undo
  // is a REAL backed call (chat.unarchiveSession → archiveSession({archived:false}),
  // then re-select it). Auto-clears after 8s so it never lingers.
  const [archivedInfo, setArchivedInfo] = useState<{ id: string; title: string } | null>(null)
  useEffect(() => {
    if (archivedInfo === null) return
    const timer = window.setTimeout(() => { setArchivedInfo(null) }, 8000)
    return () => { window.clearTimeout(timer) }
  }, [archivedInfo])
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [attachments, setAttachments] = useState<ChatAttachmentDraft[]>([])
  const [references, setReferences] = useState<ChatReference[]>([])
  const [referencePicker, setReferencePicker] = useState(false)
  const referenceFiles = useCodeStore(state => state.fileCache)
  const referenceSelection = useCodeStore(state => state.editorSelection)
  // Why a file the user picked was NOT added (over the 25 MB size cap, or past
  // the 8-attachment limit). Previously these were dropped in silence — §11.8's
  // "Attachment failed" row asks for the reason to be shown. Dismissable; cleared
  // on the next clean add and on submit so it never lingers stale.
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null)
  const [stickToBottom, setStickToBottom] = useState(true)
  const [skills, setSkills] = useState<readonly Skill[]>([])
  const [skillIndex, setSkillIndex] = useState(0)
  // First-open status line (PRD §79): the computer-access half. Defaults to the
  // honest off state (computer use ships disabled) and is corrected from the real
  // snapshot below; the model half is derived from chat.usableProviders.
  const [computerAccessOff, setComputerAccessOff] = useState(true)
  const computerCommand = useRef<{ send: () => void } | null>(null)
  const [submitOnReady, setSubmitOnReady] = useState(false)
  const [computerFlowOpen, setComputerFlowOpen] = useState(false)
  // §751 offline composer banner: a local-first app keeps working offline (local
  // models still run), but cloud providers become unreachable — so the composer
  // states the situation right where work is submitted, distinct from the ambient
  // StatusStrip readout. Seeded from and kept in sync with the real browser flag
  // (the same navigator.onLine + online/offline events the StatusStrip uses).
  const [offline, setOffline] = useState<boolean>(() => !navigator.onLine)
  // Shell-history recall (PRD §509/§905): the briefs submitted this run, newest
  // first, so ↑ can pull the last one back into the composer. historyCursor is
  // null when not navigating; draftBackupRef holds what was typed before recall
  // began so ↓ can restore it.
  const [briefHistory, setBriefHistory] = useState<readonly string[]>([])
  const [historyCursor, setHistoryCursor] = useState<number | null>(null)
  const draftBackupRef = useRef('')
  // §11.5/§11.8 "Recent" list: when the composer is empty, focused and idle for
  // ~600 ms, a subtle list of the last briefs appears BELOW the composer so the
  // ↑ shell-history recall is discoverable by eye, not only by keystroke. Purely
  // additive to the ↑ recall above — clicking a row fills the draft (the same
  // path as the empty-state starters). Armed only when there is real history to
  // show, so it never fakes content.
  const [composerFocused, setComposerFocused] = useState(false)
  const [recentVisible, setRecentVisible] = useState(false)
  const recentTimerRef = useRef<number | undefined>(undefined)
  const searchTimerRef = useRef<number | undefined>(undefined)
  const transcriptRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const chatRef = useRef(chat)
  chatRef.current = chat

  const toolLabels = {
    running: text.toolRunning,
    completed: text.toolCompleted,
    interrupted: text.toolInterrupted,
    failed: text.toolFailed
  }
  const activeSession = chat.sessions.find((session) => session.id === chat.activeSessionId)
  const selectedProvider = chat.usableProviders.find(
    (provider) => provider.id === chat.selectedProviderId
  )
  const desktopRequest = /^(?:(?:please |can you )?(?:open|launch|start|use|control) (?:my (?:pc|computer|browser)|(?:windows )?notepad|wordpad|microsoft word|(?:microsoft )?powerpoint|gmail|whatsapp|chrome|edge|firefox|(?:the |my )?browser|[\w.-]+\.exe)\b|(?:mere (?:pc|computer|laptop) (?:me|mein) )(?:.{1,80}?\b(?:open|kholo|chalao|launch)\b)|(?:notepad|wordpad|chrome|gmail|whatsapp|powerpoint|edge|firefox) (?:open|kholo)\b|(?:please )?(?:make|create|build|prepare)\b.{0,90}\bpowerpoint\b|(?:please )?(?:send|message|browse|check)\b.{0,80}\b(?:whatsapp|(?:my )?gmail)\b|(?:powerpoint|whatsapp|gmail)\s+(?:me|mein|pe|par)\b.{0,100}\b(?:banao|banana|bnao|bhejo|bhejna|kholo|kro)\b)/iu.test(draft.trim())
  const desktopTurn = chat.profile === 'computer' || ((desktopRequest || /^(?:please )?(?:open|play|visit) youtube\b/i.test(draft.trim())) && chat.profile === 'chat' && !attachments.length && !references.length)
  const canSend = (draft.trim().length > 0 || attachments.length > 0 || references.length > 0) && (desktopTurn || selectedProvider !== undefined) && !chat.running
  const groupedProviders = useMemo(() => {
    const groups = new Map<string, typeof chat.usableProviders>()
    for (const provider of chat.usableProviders) {
      const label = provider.label.includes('·') ? provider.label.split('·')[0]?.trim() ?? provider.label : provider.label
      const current = groups.get(label) ?? []
      groups.set(label, [...current, provider])
    }
    return [...groups.entries()]
  }, [chat.usableProviders])

  useEffect(() => {
    const transcript = transcriptRef.current
    if (transcript !== null && stickToBottom) transcript.scrollTop = transcript.scrollHeight
  }, [chat.messages, stickToBottom])

  // Keep the first-open status line's computer-access half truthful: read the
  // live snapshot once, then follow status events. 'disabled' is the off state
  // (mirrors HomeSettingsPanels); any other state means access is on.
  useEffect(() => {
    void window.desktopApi.computerUse.getStatus().then((result) => {
      if (result.ok) setComputerAccessOff(result.data.state === 'disabled')
    })
    return window.desktopApi.computerUse.onEvent((event) => {
      if (event.type === 'status') setComputerAccessOff(event.snapshot.state === 'disabled')
    })
  }, [])

  // §751: follow the browser's real connectivity transitions. The events fire only
  // on a genuine online↔offline change, so no polling is needed; navigator.onLine
  // re-read on each event keeps the flag exact even if listeners coalesce.
  useEffect(() => {
    const sync = (): void => setOffline(!navigator.onLine)
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [])

  // Speak assistant replies AS THEY STREAM: deltas feed the sentence queue, so
  // audio starts on the first complete sentence and keeps pace with generation.
  // A brand-new turn supersedes anything still queued; a completed/interrupted
  // turn flushes its tail; an errored turn falls silent.
  const streamFeedRef = useRef<{ id: string | null; fed: number }>({ id: null, fed: 0 })
  useEffect(() => {
    if (!voice.enabled) {
      streamFeedRef.current = { id: null, fed: 0 }
      return
    }
    const last = chat.messages[chat.messages.length - 1]
    if (last === undefined || last.role !== 'assistant') return
    if (last.status === 'error') {
      if (streamFeedRef.current.id === last.id) voice.stopSpeaking()
      streamFeedRef.current = { id: null, fed: 0 }
      return
    }
    if (last.status === 'completed' || last.status === 'interrupted') {
      if (streamFeedRef.current.id === last.id) {
        const tail = last.content.slice(streamFeedRef.current.fed)
        if (tail.length > 0) voice.speakStream(tail)
        voice.endStream()
      }
      streamFeedRef.current = { id: null, fed: 0 }
      return
    }
    if (streamFeedRef.current.id !== last.id) {
      voice.stopSpeaking()
      streamFeedRef.current = { id: last.id, fed: 0 }
    }
    const fresh = last.content.slice(streamFeedRef.current.fed)
    if (fresh.length > 0) {
      streamFeedRef.current.fed = last.content.length
      voice.speakStream(fresh)
    }
  }, [chat.messages, voice])

  useEffect(() => {
    if (pendingPrompt === null) return
    setDraft(pendingPrompt.text)
    setDraftOrigin(pendingPrompt.origin)
    clearPendingPrompt()
    composerRef.current?.focus()
  }, [clearPendingPrompt, pendingPrompt])

  useEffect(() => {
    const onNewChat = (): void => chatRef.current.startNewSession()
    window.addEventListener('openassist:new-chat', onNewChat)
    return () => window.removeEventListener('openassist:new-chat', onNewChat)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // ⌘L / Ctrl+L jumps focus to the composer — the fastest path back to the
      // command line to write or refine the next instruction. Ignored while the
      // global command menu owns the keyboard so focus never lands behind it.
      // (New task = Ctrl+N and Settings = Ctrl+, are shell-global in App now.)
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l' && !useCommandMenu.getState().open) {
        event.preventDefault()
        composerRef.current?.focus()
      }
      // ⌘F / Ctrl+F opens the chat search and focuses its field (the search is a
      // real cross-session lookup — chat.search → searchHits → selectSession). We
      // repurpose the browser's find-in-page chord because this transcript owns no
      // native page text worth finding; the sheet advertises it in the Chat group.
      // Same command-menu guard as Ctrl+L so it never fires from behind the menu.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !useCommandMenu.getState().open) {
        event.preventDefault()
        setSearchOpen(true)
        // If it is already open the mount effect will not re-run, so focus here too.
        searchInputRef.current?.focus()
      }
      // Stop the running task: Esc, or the canonical cancel chord ⌘./Ctrl+.
      // (§49.1 #3 "Stop uses the macOS cancel convention (⌘.)"; §49.2 map). Both
      // fire only while a run is live, and Ctrl+Shift+. is deliberately left for
      // a future Emergency Stop All (§49.2), so this never claims the key at rest.
      if (chatRef.current.running) {
        if (event.key === 'Escape') void chatRef.current.stop()
        else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key === '.') {
          event.preventDefault()
          void chatRef.current.stop()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Focus the search field whenever the bar opens — whether from Ctrl+F or the
  // header search button — so the user can type at once instead of clicking in.
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    const closeMenus = (): void => {
      setSessionMenuOpen(false)
      setOverflowOpen(false)
    }
    window.addEventListener('click', closeMenus)
    return () => {
      window.removeEventListener('click', closeMenus)
      if (searchTimerRef.current !== undefined) window.clearTimeout(searchTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const composer = composerRef.current
    if (composer === null) return
    composer.style.height = 'auto'
    composer.style.height = `${String(Math.min(140, Math.max(48, composer.scrollHeight)))}px`
  }, [draft])

  useEffect(() => {
    setSkillIndex(0)
    if (!draft.startsWith('/')) {
      setSkills([])
      return
    }
    void window.desktopApi.skills.list().then((result) => {
      if (result.ok) setSkills(result.data.filter((skill) => skill.enabled && skill.manifest.slash !== null))
    })
  }, [draft])

  const slashQuery = draft.startsWith('/') ? draft.slice(1).split(/\s/, 1)[0]?.toLowerCase() ?? '' : ''
  const slashSkills = skills.filter((skill) => (skill.manifest.slash ?? '').toLowerCase().includes(slashQuery)).slice(0, 8)
  const activeSkillIndex = slashSkills.length === 0 ? 0 : skillIndex % slashSkills.length
  // §11.9: while the / popover is open the composer becomes an ARIA combobox that
  // owns the option listbox and points aria-activedescendant at the highlighted row.
  const slashOpen = slashSkills.length > 0

  // Arm/disarm the §11.5 600 ms idle reveal. The list shows only while the
  // composer is empty, focused and there is real history — and never while the
  // slash picker owns the popover space ("suggestions appear only for @ and /").
  // Any draft change re-runs this and resets the timer, so "idle" means 600 ms
  // since the last edit; clearing back to empty re-arms it.
  useEffect(() => {
    const armed = composerFocused && draft.trim().length === 0 && slashSkills.length === 0 && briefHistory.length > 0
    if (!armed) {
      if (recentTimerRef.current !== undefined) window.clearTimeout(recentTimerRef.current)
      recentTimerRef.current = undefined
      setRecentVisible(false)
      return
    }
    recentTimerRef.current = window.setTimeout(() => setRecentVisible(true), 600)
    return () => {
      if (recentTimerRef.current !== undefined) window.clearTimeout(recentTimerRef.current)
      recentTimerRef.current = undefined
    }
  }, [composerFocused, draft, slashSkills.length, briefHistory.length])

  const submit = (): void => {
    if (!canSend) return
    if (desktopTurn) {
      if (chat.profile === 'computer' && computerCommand.current) computerCommand.current.send()
      else {
        setSubmitOnReady(true)
        chat.selectProfile('computer')
      }
      return
    }
    const content = draft
    const origin = draftOrigin
    const pendingAttachments = attachments
    const pendingReferences = references
    setReferences([])
    setDraft('')
    setDraftOrigin(undefined)
    setAttachments([])
    setAttachmentNotice(null)
    // Remember this brief for ↑ recall (newest first, de-duped, capped) and
    // leave history-navigation mode.
    setHistoryCursor(null)
    const trimmed = content.trim()
    if (trimmed.length > 0) setBriefHistory((prev) => [trimmed, ...prev.filter((brief) => brief !== trimmed)].slice(0, 20))
    void (async () => {
      const invoked = pendingAttachments.length === 0 && pendingReferences.length === 0 && await chat.invokeSkill(content)
      if (!invoked && !(await chat.send(content, origin, pendingAttachments, pendingReferences))) {
        setDraft(current => current || content)
        setAttachments(current => [...pendingAttachments, ...current].slice(0, 8))
        setReferences(current => [...pendingReferences, ...current].slice(0, 8))
      }
    })()
  }

  const addFiles = async (files: FileList | null): Promise<void> => {
    if (files === null) return
    const incoming = [...files]
    // Slots left before the 8-attachment cap. Anything beyond `room` never gets
    // considered; anything over the size cap is skipped — both are reported below
    // instead of vanishing silently.
    const room = Math.max(0, 8 - attachments.length)
    const overflow = Math.max(0, incoming.length - room)
    const next: ChatAttachmentDraft[] = []
    let tooLarge = 0
    let empty = 0
    for (const file of incoming.slice(0, room)) {
      if (file.size === 0) {
        empty += 1
        continue
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        tooLarge += 1
        continue
      }
      next.push({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        bytes: new Uint8Array(await file.arrayBuffer())
      })
    }
    if (next.length > 0) setAttachments((current) => [...current, ...next].slice(0, 8))
    const reasons: string[] = []
    if (empty > 0) reasons.push('Empty files cannot be attached.')
    if (tooLarge > 0) reasons.push(text.attachmentTooLarge)
    if (overflow > 0) reasons.push(text.attachmentLimit)
    setAttachmentNotice(reasons.length > 0 ? reasons.join(' · ') : null)
  }

  const copyMessage = async (id: string, content: string): Promise<void> => {
    try {
      await copyText(content)
      setCopiedId(id)
      window.setTimeout(() => setCopiedId(null), 1200)
    } catch {
      setAttachmentNotice('Copy failed. Select the text and press Ctrl+C to copy it.')
    }
  }

  // Screen-reader announcement of the agent's state — one persistent polite live
  // region so SR users hear the transitions (generating / stopped / failed) exactly
  // once each, without the per-token noise that announcing the transcript would cause.
  // Uses only existing status strings; clears to silence on a normal completion.
  const latestMessage = chat.messages[chat.messages.length - 1]
  const agentAnnouncement = chat.running
    ? text.generating
    : latestMessage?.role === 'assistant' && latestMessage.status === 'interrupted'
      ? text.stopped
      : latestMessage?.role === 'assistant' && latestMessage.status === 'error'
        ? text.responseFailed
        : ''

  // Composer growth reduces the transcript's layout space. Follow the last message
  // only for a reader who was already following, preserving deliberate scrollback.
  useEffect(() => {
    const composer = composerWrapRef.current
    const pane = paneRef.current
    if (composer === null || pane === null) return
    let frame = 0
    const apply = (): void => {
      if (frame !== 0) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const transcript = transcriptRef.current
        if (stickToBottom && transcript !== null) transcript.scrollTop = transcript.scrollHeight
      })
    }
    apply()
    if (typeof ResizeObserver !== 'function') return () => { if (frame !== 0) cancelAnimationFrame(frame) }
    const observer = new ResizeObserver(apply)
    observer.observe(composer)
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [chat.messages.length, chat.running, stickToBottom])

  return (
    <div className="agent-workspace">
      {/* The conversation list is part of THIS workspace: it reads the same
          controller the transcript does, so there is one source of truth. */}
      <AgentRail text={text} chat={chat}
        onRename={chat.renameSession} onArchive={chat.archiveSession} onDelete={chat.deleteSession}
        onLoadMore={chat.loadMoreSessions} hasMore={chat.sessionsHasMore} isLoading={chat.sessionsLoading}
        searchQuery={chat.sessionsQuery} onSearchChange={chat.setSessionsQuery} />
      <main ref={paneRef} className="chat-pane" id="stage-main" tabIndex={-1} data-agent-active={chat.running}>
        <ActivityAtmosphere active={chat.running} family="message" />
      <p className="visually-hidden" role="status" aria-live="polite">{agentAnnouncement}</p>
      <p className="visually-hidden" role="status" aria-live="polite">{copiedId !== null ? text.copied : ''}</p>
      <header className="chat-header">
        <div className="session-switcher">
          {renaming && activeSession ? (
            <form
              className="rename-form"
              onSubmit={(event) => {
                event.preventDefault()
                void chat.renameSession(activeSession.id, renameValue)
                setRenaming(false)
              }}
            >
              <input
                value={renameValue}
                aria-label={text.rename}
                autoFocus
                onChange={(event) => setRenameValue(event.target.value)}
                onBlur={() => setRenaming(false)}
              />
            </form>
          ) : (
            <button
              ref={sessionTitleRef}
              className="session-title"
              onClick={(event) => {
                event.stopPropagation()
                setSessionMenuOpen((open) => !open)
                setOverflowOpen(false)
              }}
              aria-haspopup="menu"
              aria-expanded={sessionMenuOpen}
            >
              {activeSession?.title ?? text.newChat}
              <ChevronDown size={15} />
            </button>
          )}
          {sessionPresence.present && (
            <HeaderMenu open={sessionMenuOpen} onClose={(restore) => { setSessionMenuOpen(false); if (restore) sessionTitleRef.current?.focus() }}
              triggerRef={sessionTitleRef} labelledBy={text.conversations} className="session-menu">
              <button
                role="menuitem"
                onClick={() => {
                  chat.startNewSession()
                  setSessionMenuOpen(false)
                }}
              >
                {text.newChat}
              </button>
              <div className="session-menu-label">{text.conversations}</div>
              {chat.sessions.length === 0 && <p className="session-menu-empty">{text.sessionsEmpty}</p>}
              {chat.sessions.map((session) => (
                <button
                  key={session.id}
                  role="menuitem"
                  data-active={session.id === chat.activeSessionId}
                  onClick={() => {
                    void chat.selectSession(session.id)
                    setSessionMenuOpen(false)
                  }}
                >
                  {session.title ?? text.newChat}
                </button>
              ))}
              {chat.sessionsHasMore && <button role="menuitem" disabled={chat.sessionsLoading} onClick={() => void chat.loadMoreSessions()}>{text.historyLoadMore}</button>}
              <div className="session-menu-divider" role="separator" />
              <button
                role="menuitem"
                className="session-menu-archived"
                onClick={() => {
                  setArchivedOpen(true)
                  setSessionMenuOpen(false)
                }}
              >
                <Archive size={13} /> {text.archivedChats}
              </button>
            </HeaderMenu>
          )}
        </div>
        <div className="chat-header-actions">
          <button className="icon-action" aria-label={text.searchChats} title={text.searchChats} onClick={() => setSearchOpen((open) => !open)}>
            <Search size={15} />
          </button>
          {activeSession && (
            <div className="overflow-wrap">
              <button ref={overflowTriggerRef} className="icon-action" aria-label={text.conversationActions} title={text.conversationActions} aria-haspopup="menu" aria-expanded={overflowOpen} onClick={(event) => {
                event.stopPropagation()
                setOverflowOpen((open) => !open)
                setSessionMenuOpen(false)
              }}>
                <MoreHorizontal size={16} />
              </button>
              {overflowPresence.present && (
                <HeaderMenu open={overflowOpen} onClose={(restore) => { setOverflowOpen(false); if (restore) overflowTriggerRef.current?.focus() }}
                  triggerRef={overflowTriggerRef} labelledBy={text.conversationActions} className="session-menu overflow-menu">
                  <button role="menuitem" onClick={() => { setRenameValue(activeSession.title ?? ''); setRenaming(true); setOverflowOpen(false) }}>
                    <Pencil size={13} /> {text.rename}
                  </button>
                  <button role="menuitem" onClick={() => {
                    const id = activeSession.id
                    const title = activeSession.title ?? text.newChat
                    setOverflowOpen(false)
                    void chat.archiveSession(id).then(ok => { if (ok) setArchivedInfo({ id, title }) })
                  }}>
                    <Archive size={13} /> {text.archive}
                  </button>
                  <button role="menuitem" onClick={() => { void chat.exportSession(activeSession.id, 'markdown'); setOverflowOpen(false) }}>
                    <Download size={13} /> {text.exportMarkdown}
                  </button>
                  <button role="menuitem" onClick={() => { void chat.exportSession(activeSession.id, 'text'); setOverflowOpen(false) }}>
                    <Download size={13} /> {text.exportText}
                  </button>
                  <button role="menuitem" className="danger-item" onClick={() => {
                    if (window.confirm(text.deleteChatConfirm.replace('{title}', activeSession.title ?? text.newChat))) {
                      void chat.deleteSession(activeSession.id)
                    }
                    setOverflowOpen(false)
                  }}>
                    <Trash2 size={13} /> {text.deleteChat}
                  </button>
                </HeaderMenu>
              )}
            </div>
          )}
          <button className="language-button" onClick={toggleLanguage}>
            {language === 'en' ? 'हिंदी' : 'EN'}
          </button>
          <span className="privacy-chip">
            <ShieldCheck size={14} />
            {text.localFirst}
          </span>
        </div>
      </header>

      {searchOpen && (
        <div className="chat-search-bar">
          <Search size={14} />
          <input
            ref={searchInputRef}
            value={searchQuery}
            placeholder={text.searchChats}
            aria-label={text.searchChats}
            spellCheck={false}
            onKeyDown={(event) => {
              // Esc dismisses the search bar from within the field, restoring the
              // pre-search view. Handling it here (not in the global keydown) keeps
              // the shell's Esc-stops-a-running-task binding untouched.
              if (event.key === 'Escape') {
                event.preventDefault()
                setSearchOpen(false)
                setSearchQuery('')
                chat.clearSearch()
              }
            }}
            onChange={(event) => {
              const value = event.target.value
              setSearchQuery(value)
              if (searchTimerRef.current !== undefined) window.clearTimeout(searchTimerRef.current)
              searchTimerRef.current = window.setTimeout(() => { void chat.search(value) }, 160)
            }}
          />
          <button onClick={() => { setSearchOpen(false); setSearchQuery(''); chat.clearSearch() }} aria-label={text.closeSearch}>
            <X size={14} />
          </button>
        </div>
      )}
      {chat.searchHits.length > 0 && (
        <div className="search-hits">
          {chat.searchHits.map((hit) => (
            <button key={hit.messageId} onClick={() => void chat.selectSession(hit.sessionId)}>
              <span className="search-hit-head">
                <strong>{hit.sessionTitle ?? text.newChat}</strong>
                <time
                  className="search-hit-date"
                  dateTime={new Date(hit.createdAt).toISOString()}
                  title={formatDateTime(hit.createdAt)}
                >
                  {formatDay(hit.createdAt)}
                </time>
              </span>
              <small>{highlightSnippet(hit.snippet, searchQuery)}</small>
            </button>
          ))}
        </div>
      )}
      {searchOpen && searchQuery.trim().length > 0 && chat.searchHits.length === 0 && (
        <p className="search-empty">{text.noSearchResults}</p>
      )}

      {chat.messages.length === 0 ? (
        <section className="empty-chat">
          <div className="welcome-brand" aria-label="SXCLAW" role="img"><BrandMark /></div>
          <h1>{text.greeting}</h1>
          <p>{text.subtitle}</p>
          <div className="starter-grid">
            {STARTER_PROMPTS.map((starter) => (
              <button key={starter.key} onClick={() => { setDraft(text[starter.key]); composerRef.current?.focus() }}>
                <span className="starter-icon" aria-hidden="true"><starter.icon size={16} /></span>
                <span className="starter-copy">{text[starter.key]}</span>
                <ChevronRight size={15} aria-hidden="true" className="starter-chev" />
              </button>
            ))}
          </div>
          {/* First-open status line (PRD §79: "Model ready · Computer access
              off."). Both halves reflect real state — the model half from the
              usable-provider list, the computer half from the live snapshot — so
              this never advertises readiness the app doesn't have (RULE B). */}
          <p className="empty-status">
            {chat.usableProviders.length > 0 ? text.emptyStatusModelReady : text.emptyStatusModelSetup}
            {' · '}
            {computerAccessOff ? text.emptyStatusComputerOff : text.emptyStatusComputerOn}
          </p>
        </section>
      ) : (
        <section
          className="transcript"
          ref={transcriptRef}
          onScroll={(event) => {
            const node = event.currentTarget
            setStickToBottom(node.scrollHeight - node.scrollTop - node.clientHeight < 48)
          }}
        >
          <div className="transcript-inner">
            {chat.messagesHasMore && <button disabled={chat.messagesLoading} onClick={() => {
              const node = transcriptRef.current
              const height = node?.scrollHeight ?? 0
              const top = node?.scrollTop ?? 0
              setStickToBottom(false)
              void chat.loadMoreMessages().then(() => requestAnimationFrame(() => {
                if (node !== null && node === transcriptRef.current) node.scrollTop = top + node.scrollHeight - height
              }))
            }}>{chat.messagesLoading ? text.historyLoading : 'Load older messages'}</button>}
            {chat.messages.map((message, index) => {
              const previous = chat.messages[index - 1]
              const showDay = previous === undefined || !sameDay(previous.createdAt, message.createdAt)
              // Clickable options the assistant offered (a ```choose block).
              const choiceSet =
                message.role === 'assistant' && message.status === 'completed'
                  ? parseChoices(message.content)
                  : null
              // A settled assistant reply can always be regenerated — regenerate()
              // forks a fresh sibling from the preceding user turn and needs no
              // existing content. This is the ONLY recovery for a reply that FAILED
              // or was STOPPED before any text streamed; without it an empty
              // error/interrupted turn is a dead end with no way forward.
              const settled = message.status !== 'streaming'
              const canRegenerate =
                message.role === 'assistant' &&
                settled &&
                (message.content.length > 0 || message.status === 'error' || message.status === 'interrupted')
              if (message.role === 'tool') {
                return (
                  <Fragment key={message.id}>
                    {showDay && <div className="day-separator">{formatDay(message.createdAt)}</div>}
                    <div className="spine-row" data-role="tool">
                      <SpineGlyph role="tool" status={message.status} />
                      <ToolCallCard {...splitToolContent(message.content)} status={message.status} category={message.toolCategory} labels={toolLabels} />
                    </div>
                  </Fragment>
                )
              }
              return (
                <Fragment key={message.id}>
                {showDay && <div className="day-separator">{formatDay(message.createdAt)}</div>}
                <article className="message-row spine-row" data-role={message.role} data-streaming={message.status === 'streaming' || undefined}>
                  <SpineGlyph role={message.role === 'user' ? 'user' : 'assistant'} status={message.status} />
                  <div className="message-author">
                    <span>{message.role === 'user' ? text.you : text.assistant}</span>
                    <time
                      className="message-time"
                      dateTime={new Date(message.createdAt).toISOString()}
                      title={formatDateTime(message.createdAt)}
                    >
                      {formatTime(message.createdAt)}
                    </time>
                  </div>
                  <div className="message-bubble">
                    {editingId === message.id ? (
                      <div className="message-edit">
                        <textarea
                          aria-label={text.edit}
                          value={editValue}
                          autoFocus
                          rows={3}
                          onChange={(event) => setEditValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              setEditingId(null)
                            }
                            if (event.key === 'Enter' && !event.shiftKey) {
                              event.preventDefault()
                              const value = editValue
                              setEditingId(null)
                              void chat.edit(message.id, value)
                            }
                          }}
                        />
                        <div className="message-edit-actions">
                          <button
                            disabled={editValue.trim().length === 0 || chat.running}
                            onClick={() => {
                              const value = editValue
                              setEditingId(null)
                              void chat.edit(message.id, value)
                            }}
                          >
                            {text.saveEdit}
                          </button>
                          <button className="ghost" onClick={() => setEditingId(null)}>
                            {text.cancelEdit}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {message.content.length > 0 ? (
                          renderMarkdown(choiceSet !== null ? choiceSet.prose : message.content, { copy: text.copy, copied: text.copied })
                        ) : (
                          message.status === 'streaming' && (
                            <span className="bubble-working" aria-hidden>
                              <RunningArc size={14} />
                              <span className="atelier-wait-dot" />
                              <span className="atelier-wait-dot" />
                              <span className="atelier-wait-dot" />
                            </span>
                          )
                        )}
                        {message.status === 'streaming' && message.content.length > 0 && (
                          <span className="bubble-caret" aria-hidden="true" />
                        )}
                        {choiceSet !== null && (
                          <div className="choice-picker" role="group" aria-label={text.choicesLabel}>
                            {choiceSet.choices.map((choice) => (
                              <button
                                key={choice}
                                type="button"
                                className="choice-chip"
                                disabled={chat.running}
                                onClick={() => { void chat.send(choice) }}
                              >{choice}</button>
                            ))}
                            <button
                              type="button"
                              className="choice-chip other"
                              onClick={() => composerRef.current?.focus()}
                            >{text.choiceOther}</button>
                          </div>
                        )}
                        {message.status === 'streaming' && (
                          <small className="message-status">{text.generating}</small>
                        )}
                        {message.status === 'interrupted' && (
                          <small className="message-status warn">{text.stopped}</small>
                        )}
                        {message.status === 'error' && (
                          <small className="message-status error">{text.responseFailed}</small>
                        )}
                        {message.status === 'error' && chat.messageErrors[message.id] !== undefined && (
                          <small className="message-status error-detail">{chat.messageErrors[message.id]}</small>
                        )}
                        {(message.branchCount > 1 ||
                          (settled && message.content.length > 0) ||
                          canRegenerate) && (
                          <div className="message-actions">
                            {message.branchCount > 1 && (
                              <div className="branch-nav" role="group" aria-label={`${String(message.branchIndex)} / ${String(message.branchCount)}`}>
                                <button
                                  aria-label={text.previousResponse}
                                  disabled={message.branchIndex <= 1 || chat.running}
                                  onClick={() => void chat.navigateBranch(message.id, 'previous')}
                                >
                                  <ChevronLeft size={12} />
                                </button>
                                <span>{message.branchIndex} / {message.branchCount}</span>
                                <button
                                  aria-label={text.nextResponse}
                                  disabled={message.branchIndex >= message.branchCount || chat.running}
                                  onClick={() => void chat.navigateBranch(message.id, 'next')}
                                >
                                  <ChevronRight size={12} />
                                </button>
                              </div>
                            )}
                            {settled && message.content.length > 0 && (
                              <button onClick={() => void copyMessage(message.id, message.content)}>
                                {copiedId === message.id ? <Check key="c" size={12} className="glyph-success" /> : <Copy key="o" size={12} />}
                                {copiedId === message.id ? text.copied : text.copy}
                              </button>
                            )}
                            {canRegenerate && (
                              <button onClick={() => void chat.regenerate(message.id)} disabled={chat.running}>
                                <RefreshCw size={12} /> {message.content.length > 0 ? text.regenerate : text.tryAgain}
                              </button>
                            )}
                            {message.role === 'user' && (
                              <button
                                onClick={() => {
                                  setEditingId(message.id)
                                  setEditValue(message.content)
                                }}
                                disabled={chat.running}
                              >
                                <Pencil size={12} /> {text.edit}
                              </button>
                            )}
                            {message.role === 'assistant' &&
                              message.tokensIn !== null &&
                              message.tokensOut !== null && (
                                <span
                                  className="message-usage"
                                  title={text.codeUsageTokens}
                                  aria-label={`${text.codeUsageTokens}: ${formatUsage(text.codeUsageInOut, message.tokensIn, message.tokensOut)}`}
                                >
                                  <Gauge size={12} aria-hidden />
                                  {formatUsage(text.codeUsageInOut, message.tokensIn, message.tokensOut)}
                                </span>
                              )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </article>
                </Fragment>
              )
            })}
          </div>
          {chat.running ? (
            <button
              className="follow-toggle"
              data-active={stickToBottom}
              aria-pressed={stickToBottom}
              onClick={() => {
                if (stickToBottom) { setStickToBottom(false); return }
                const node = transcriptRef.current
                if (node !== null) node.scrollTop = node.scrollHeight
                setStickToBottom(true)
              }}
            >
              <ArrowDown size={13} /> {stickToBottom ? text.following : text.follow}
            </button>
          ) : (!stickToBottom && (
            <button className="jump-latest" onClick={() => {
              const node = transcriptRef.current
              if (node !== null) node.scrollTop = node.scrollHeight
              setStickToBottom(true)
            }}>
              <ArrowDown size={14} /> {text.jumpToLatest}
            </button>
          ))}
        </section>
      )}

      {/* rc43: the composer is a FLEX SIBLING of the transcript, not a child of the
           scrolling container — during streaming the transcript auto-follows and a
           composer anchored inside it physically moved, so the Stop click missed
           (reported: reply completes after pressing Stop). */}
      <div className="composer-wrap" ref={composerWrapRef}>
        {chat.profile === 'computer' && <ComputerChatTask open={computerFlowOpen} submitOnReady={submitOnReady} onSubmitted={() => setSubmitOnReady(false)} commandRef={computerCommand} hasFiles={Boolean(attachments.length || references.length)} onDraft={setDraft} draft={attachments.length || references.length ? '' : draft}
          models={chat.usableProviders} modelRef={chat.selectedProviderId} readOnly={chat.permissionMode === 'read-only'}
          onStarted={sent => setDraft(current => current === sent ? '' : current)} onClose={() => setComputerFlowOpen(false)} />}
        <div className="composer-context">
        {offline && (
          <div className="composer-offline" role="status">
            <WifiOff size={13} aria-hidden />
            <span><strong>{text.statusOffline}</strong> {text.statusOfflineHint}</span>
          </div>
        )}
        {chat.error !== null ? (
          // §31: a real failure renders the full error-anatomy card (What → Why → What
          // SXCLAW tried → expandable copyable Details). Keyed on what\u0000why so a fresh,
          // different failure remounts the node and the §44.2 hard-failure shake replays
          // even while a banner is already up. No onAction/actionLabel is passed here: most
          // chat errors are UNKNOWN with no catalog actions and the composer owns no real
          // handler for them, so the card shows no action row rather than a dead button.
          <ErrorAnatomy
            key={`${chat.error.what}\u0000${chat.error.why}`}
            error={chat.error}
            chrome={errorChrome}
            onDismiss={chat.dismissError}
          />
        ) : chat.notice !== null ? (
          // A notice is a plain, non-alarming status string: it keeps the lightweight banner
          // and keys to a constant (via no key) so it never replays an animation.
          <div className="chat-notice" role="status">
            <AlertTriangle size={13} />
            <span>{chat.notice}</span>
            <button onClick={chat.dismissError} aria-label={text.dismiss}>×</button>
          </div>
        ) : null}
        {archivedInfo !== null && (
          <div className="chat-undo-bar" role="status">
            <Archive size={13} aria-hidden />
            <span>{text.chatArchived.replace('{title}', archivedInfo.title)}</span>
            <button className="chat-undo-action" onClick={() => {
              const id = archivedInfo.id
              void chat.unarchiveSession(id).then(ok => { if (ok) { setArchivedInfo(null); void chat.selectSession(id) } })
            }}>{text.chatUndo}</button>
            <button className="chat-undo-dismiss" onClick={() => { setArchivedInfo(null) }} aria-label={text.dismiss}>×</button>
          </div>
        )}
        {referencePicker && <div role="group" aria-label="Choose explicit file context">
          <p>Only the selected snapshot is attached. No project scan or automatic active-file upload.</p>
          {Object.entries(referenceFiles).slice(0, 100).map(([path, entry]) => <button key={path} disabled={references.length >= 8 || entry.content.length > 200_000} onClick={() => {
            setReferences(current => [...current.filter(item => item.kind !== 'file' || item.name !== path), { id: crypto.randomUUID(), kind: 'file', name: path, content: entry.content }])
            setReferencePicker(false)
          }}>{path}</button>)}
          {referenceSelection !== null && <button disabled={references.length >= 8 || referenceSelection.text.length > 200_000} onClick={() => { setReferences(current => [...current, { id: crypto.randomUUID(), kind: 'selection', name: referenceSelection.path, content: referenceSelection.text }]); setReferencePicker(false) }}>Attach editor selection</button>}
          {Object.keys(referenceFiles).length === 0 && <p>Open a file in the IDE, or use the attachment picker.</p>}
          <button onClick={() => setReferencePicker(false)}>{text.cancelEdit}</button>
        </div>}
        {references.length > 0 && <div className="attachment-chips" role="list">
          {references.map(reference => <span key={reference.id} role="listitem"><FileText size={12} />{reference.name}
            <button aria-label={text.removeAttachment.replace('{name}', reference.name)} onClick={() => setReferences(current => current.filter(item => item.id !== reference.id))}><X size={11} /></button>
          </span>)}
        </div>}
        {attachments.length > 0 && (
          <div className="attachment-chips" role="list">
            {attachments.map((attachment, index) => (
              <span key={`${attachment.name}-${String(index)}`} role="listitem">
                {attachment.mimeType.startsWith('image/')
                  ? <ImageIcon size={12} aria-hidden />
                  : <FileText size={12} aria-hidden />}
                <span className="attachment-chip-name">{attachment.name}</span>
                <span className="attachment-chip-size">{formatBytes(attachment.bytes.byteLength)}</span>
                <button aria-label={text.removeAttachment.replace('{name}', attachment.name)} onClick={() => setAttachments((current) => current.filter((_, item) => item !== index))}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {attachmentNotice !== null && (
          <div className="chat-error" role="alert">
            <AlertTriangle size={13} />
            <span>{attachmentNotice}</span>
            <button onClick={() => setAttachmentNotice(null)} aria-label={text.dismiss}>×</button>
          </div>
        )}
        {voice.error !== null && (
          <div className="chat-error" role="alert">
            <AlertTriangle size={13} />
            <span>{voice.error}</span>
          </div>
        )}
        {voice.ttsSupported && voice.enabled && (
          <div className="voice-picker">
            <label>
              {text.voiceLabel}
              <NativeSelect
                value={voice.voiceUri ?? ''}
                onChange={(event) => voice.setVoiceUri(event.target.value)}
              >
                {voice.voices.length === 0 && <option value="">—</option>}
                {voice.voices.map((option) => (
                  <option key={option.uri} value={option.uri}>{option.label}</option>
                ))}
              </NativeSelect>
            </label>
            <label>
              {text.voiceSttLanguage}
              <NativeSelect
                value={voice.sttLang ?? ''}
                onChange={(event) => voice.setSttLang(event.target.value === '' ? null : event.target.value)}
              >
                <option value="">{text.voiceSttAuto}</option>
                <option value="hi-IN">हिन्दी (hi-IN)</option>
                <option value="en-IN">English — India (en-IN)</option>
                <option value="en-US">English — US (en-US)</option>
              </NativeSelect>
            </label>
            <div className="voice-tones" role="radiogroup" aria-label={text.voiceLabel}>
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
            {voice.speaking && (
              <div className="voice-controls" role="group" aria-label={text.voiceLabel}>
                <button type="button" onClick={voice.paused ? voice.resumeSpeaking : voice.pauseSpeaking}>
                  {voice.paused ? <Play size={13} aria-hidden /> : <Pause size={13} aria-hidden />}
                  {voice.paused ? text.voiceResume : text.voicePause}
                </button>
                <button type="button" onClick={voice.stopSpeaking}>
                  <Square size={13} aria-hidden /> {text.voiceStopSpeaking}
                </button>
              </div>
            )}
          </div>
        )}
        </div>
        <div className="composer">
          {slashOpen && (
            <div id="composer-slash-listbox" className="skill-picker" role="listbox" aria-label={text.skills}>
              {slashSkills.map((skill, index) => (
                <button
                  key={skill.id}
                  id={`composer-slash-option-${String(index)}`}
                  type="button"
                  role="option"
                  aria-selected={index === activeSkillIndex}
                  data-active={index === activeSkillIndex}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    setDraft(`/${skill.manifest.slash ?? ''} `)
                    composerRef.current?.focus()
                  }}
                >
                  <strong>/{skill.manifest.slash}</strong>
                  <small>{skill.manifest.title}</small>
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={composerRef}
            aria-label={text.composerLabel}
            role={slashOpen ? 'combobox' : undefined}
            aria-expanded={slashOpen ? true : undefined}
            aria-haspopup={slashOpen ? 'listbox' : undefined}
            aria-controls={slashOpen ? 'composer-slash-listbox' : undefined}
            aria-autocomplete={slashOpen ? 'list' : undefined}
            aria-activedescendant={slashOpen ? `composer-slash-option-${String(activeSkillIndex)}` : undefined}
            placeholder={text.placeholder}
            rows={2}
            value={draft}
            onFocus={() => setComposerFocused(true)}
            onBlur={() => setComposerFocused(false)}
            onChange={(event) => {
              setDraft(event.target.value)
              if (draftOrigin !== undefined) setDraftOrigin(undefined)
              // Typing leaves history-recall mode: from here ↑/↓ edit text again.
              if (historyCursor !== null) setHistoryCursor(null)
            }}
            onKeyDown={(event) => {
              if (slashSkills.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                event.preventDefault()
                setSkillIndex((current) => {
                  const next = event.key === 'ArrowDown' ? current + 1 : current - 1
                  return (next + slashSkills.length) % slashSkills.length
                })
                return
              }
              // Shell-history recall (PRD §509/§905). ↑ enters history only from
              // caret-at-start so it never hijacks caret movement inside a
              // multi-line draft; once navigating, ↑/↓ walk the list and ↓ off
              // the newest restores what was being typed.
              if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && slashSkills.length === 0) {
                const el = event.currentTarget
                if (event.key === 'ArrowUp') {
                  if (historyCursor === null) {
                    if (el.selectionStart !== 0 || el.selectionEnd !== 0 || briefHistory.length === 0) return
                    draftBackupRef.current = draft
                    event.preventDefault()
                    setHistoryCursor(0)
                    setDraft(briefHistory[0] ?? '')
                    return
                  }
                  event.preventDefault()
                  const next = Math.min(historyCursor + 1, briefHistory.length - 1)
                  setHistoryCursor(next)
                  setDraft(briefHistory[next] ?? '')
                  return
                }
                if (historyCursor === null) return
                event.preventDefault()
                if (historyCursor === 0) {
                  setHistoryCursor(null)
                  setDraft(draftBackupRef.current)
                  return
                }
                const next = historyCursor - 1
                setHistoryCursor(next)
                setDraft(briefHistory[next] ?? '')
                return
              }
              // ⌘↩ / Ctrl+↩ is the unified "commit this work" chord (PRD §794/§796/
              // §806 "⌘↩ Start"): it submits the brief from anywhere in the composer,
              // matching the Command Line and Steer so the chord means the same thing
              // app-wide. It wins over slash-completion (below) so a commit is never
              // swallowed; submit() self-guards (canSend), so an empty/blocked draft
              // does nothing. Plain ↩ still submits and ⇧↩ still inserts a newline.
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                submit()
                return
              }
              if ((event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) && slashSkills[activeSkillIndex]?.manifest.slash) {
                event.preventDefault()
                setDraft(`/${slashSkills[activeSkillIndex]?.manifest.slash ?? ''} `)
                return
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-toolbar">
            <div className="composer-input-tools">
              <input
                ref={fileInputRef}
                type="file"
                hidden
                multiple
                onChange={(event) => {
                  void addFiles(event.target.files)
                  event.currentTarget.value = ''
                }}
              />
              <button
                className="icon-action"
                aria-label={text.attachments}
                title={text.attachments}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={18} />
              </button>
              <button className="composer-chip" onClick={() => setReferencePicker(open => !open)} aria-expanded={referencePicker}>@file</button>
              {voice.sttSupported && (
                <button
                  className="icon-action"
                  data-active={voice.listening}
                  aria-label={voice.starting ? text.voiceStarting : voice.listening ? text.voiceListening : text.voiceListen}
                  title={voice.starting ? text.voiceStarting : voice.listening ? text.voiceListening : text.voiceListen}
                  onClick={() => {
                    if (voice.listening || voice.starting) {
                      voice.stopListening()
                      return
                    }
                    voice.startListening((spoken) => {
                      setDraft((current) => (current.trim().length === 0 ? spoken : `${current} ${spoken}`))
                      composerRef.current?.focus()
                    })
                  }}
                >
                  <Mic size={18} />
                </button>
              )}
              {voice.ttsSupported && (
                <button
                  className="icon-action"
                  data-active={voice.enabled}
                  aria-label={voice.enabled ? text.voiceDisable : text.voiceEnable}
                  title={voice.enabled ? text.voiceDisable : text.voiceEnable}
                  onClick={() => voice.setEnabled(!voice.enabled)}
                >
                  {voice.enabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>
              )}
            </div>
            <div className="composer-model">
              {chat.usableProviders.length === 0 ? (
                <button
                  type="button"
                  className="composer-chip"
                  title={text.needsProvider}
                  onClick={openModelSetup}
                >
                  <AlertTriangle size={12} className="model-warn" aria-hidden />
                  {text.modelSetup}
                </button>
              ) : (
                <ModelMenu
                  groups={groupedProviders}
                  selectedId={chat.selectedProviderId}
                  onSelect={(id) => chat.selectProvider(id)}
                  labels={{ select: text.modelSelect }}
                />
              )}
            </div>
            {chat.running ? (
              <button
                className="send-button stop"
                // onClick alone is not enough during a streaming turn: the pane
                // re-renders on every delta and the physical click can retarget
                // (down on the toolbar, up on the button), which drops the click
                // event entirely — the reported "Stop does nothing". pointerup on
                // the button IS the user's press-and-release intent, and stop() is
                // idempotent, so both paths are wired.
                onPointerUp={() => void chat.stop()}
                onClick={() => void chat.stop()}
                aria-keyshortcuts="Control+."
                aria-label={text.stop}
                title={`${text.stop} (Ctrl+.)`}
              >
                <Square size={14} />
              </button>
            ) : (
              <button
                className="send-button"
                data-ready={canSend}
                disabled={!canSend}
                onClick={submit}
                aria-keyshortcuts="Enter Control+Enter"
                aria-label={text.send}
                title={text.send}
              >
                <ArrowUp size={18} />
              </button>
            )}
            <div className="composer-preferences">
              <button type="button" className="computer-mode-button" aria-pressed={chat.profile === 'computer'}
                onClick={() => {
                  const enabled = chat.profile !== 'computer'
                  setComputerFlowOpen(false)
                  setSubmitOnReady(false)
                  chat.selectProfile(enabled ? 'computer' : 'chat')
                }}><Monitor size={16} aria-hidden="true" />Computer Use</button>
              {chat.profile === 'computer' ? <button type="button" className="computer-mode-button" aria-label="Operator settings" title="Operator settings" aria-expanded={computerFlowOpen} onClick={() => setComputerFlowOpen(value => !value)}><SlidersHorizontal size={16} /></button> : <>
              <label className="composer-chip mode-chip" title={text.chatModeLabel}>
                <ShieldCheck size={14} aria-hidden />
                <span className="sr-only">{text.chatModeLabel}</span>
                <NativeSelect
                  aria-label={text.chatModeLabel}
                  value={CHAT_SECTION_PROFILES.includes(chat.profile as (typeof CHAT_SECTION_PROFILES)[number]) ? chat.profile : 'chat'}
                  onChange={(event) => {
                    const profile = event.target.value as ChatProfile
                    setComputerFlowOpen(false)
                    chat.selectProfile(profile)
                  }}
                >
                  {/* Conversation, read-only planning and Computer Use: the code/debug
                      profiles are IDE surfaces (per the product split), and a stale
                      persisted code/debug selection reads as plain chat here. */}
                  {CHAT_SECTION_PROFILES.filter(profile => profile !== 'computer').map((profile) => (
                    <option key={profile} value={profile}>{PROFILE_LABELS[profile]}</option>
                  ))}
                </NativeSelect>
              </label>
              <label className="composer-chip mode-chip" title={text.permissionModeLabel}>
                <LockKeyhole size={14} aria-hidden />
                <span className="sr-only">{text.permissionModeLabel}</span>
                <NativeSelect
                  aria-label={text.permissionModeLabel}
                  value={chat.permissionMode}
                  onChange={(event) => chat.selectPermissionMode(event.target.value as PermissionMode)}
                >
                  {CHAT_PERMISSION_MODES.map((mode) => (
                    <option key={mode} value={mode}>{text[CHAT_PERMISSION_LABEL[mode]]}</option>
                  ))}
                </NativeSelect>
              </label>
              <ReasoningControl value={chat.reasoning} capabilities={selectedProvider?.reasoningCapabilities} onChange={chat.selectReasoning} disabled={chat.running} />
              </>}
            </div>
          </div>
        </div>
        {recentVisible && (
          <div className="composer-recent" role="listbox" aria-label={text.recentBriefs}>
            <div className="composer-recent-head">
              <History size={12} />
              <span>{text.recentBriefs}</span>
              <kbd className="code-palette-kbd">↑</kbd>
            </div>
            {briefHistory.slice(0, 3).map((brief, index) => (
              <button
                key={`recent-${String(index)}`}
                type="button"
                role="option"
                aria-selected={false}
                className="composer-recent-item"
                title={brief}
                onMouseDown={(event) => {
                  // preventDefault keeps the textarea focused through the click,
                  // mirroring the slash picker, so the fill lands and the caret stays.
                  event.preventDefault()
                  setDraft(brief)
                  composerRef.current?.focus()
                }}
              >
                {brief}
              </button>
            ))}
          </div>
        )}
        <small className="composer-note">
          {chat.usableProviders.length === 0 ? text.needsProvider : text.sendHint}
        </small>
      </div>


      <ArchivedChatsDialog
        open={archivedOpen}
        onClose={() => setArchivedOpen(false)}
        labels={{
          ...text,
          title: text.archivedChats,
          empty: text.archivedEmpty,
          restore: text.restore,
          restoreLabel: text.archivedRestoreLabel,
          delete: text.deleteChat,
          deleteLabel: text.archivedDeleteLabel,
          deleteConfirm: text.deleteChatConfirm,
          close: text.dismiss,
          untitled: text.newChat
        }}
        loadPage={chat.listArchivedSessionsPage}
        onRestore={chat.unarchiveSession}
        onDelete={chat.deleteSession}
      />
      </main>
    </div>
  )
}

/** The chat header's two dropdown menus (session switcher and conversation
 * actions) share one surface contract: the same dropdown presence motion as
 * the app's Select/Menu primitives, focus on the first item when opened,
 * ArrowUp/Down between items, and Escape closing back into the trigger. The
 * items stay plain buttons owned by the callers — this wrapper only owns the
 * motion and keyboard behaviour, so menu contents keep their real handlers. */
function HeaderMenu(props: {
  open: boolean
  onClose: (restore: boolean) => void
  triggerRef: RefObject<HTMLButtonElement | null>
  labelledBy: string
  className?: string
  children: ReactNode
}): React.JSX.Element | null {
  const presence = useDropdownPresence(props.open)
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (props.open) surfaceRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not([disabled])')?.focus()
  }, [props.open])
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      props.onClose(true)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
    const items = [...(surfaceRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not([disabled])') ?? [])]
    if (items.length === 0) return
    event.preventDefault()
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'ArrowDown' ? current + 1 : event.key === 'ArrowUp' ? current - 1 : event.key === 'Home' ? 0 : items.length - 1
    items[(next + items.length) % items.length]?.focus()
  }
  if (!presence.present) return null
  return (
    <div ref={surfaceRef} role="menu" aria-label={props.labelledBy} className={props.className ?? 'session-menu'}
      data-ap-dropdown-popup="true" data-state={presence.phase} style={presence.motionStyle}
      inert={!props.open} aria-hidden={!props.open || undefined}
      onClick={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
      {props.children}
    </div>
  )
}
