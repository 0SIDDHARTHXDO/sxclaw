import type { AppSettings } from '@openassist/shared-contracts'
import { setMotionPreference } from './motion/useMotionMode'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { markStartup } from './startup-trace'
import { createPortal } from 'react-dom'
import { ChatPane } from './components/ChatPane'
import { ApprovalHost } from './components/ApprovalHost'
import { FirstRunSetup } from './environment/FirstRunSetup'
import { FirstRunChecklist } from './environment/FirstRunChecklist'
import { useApprovalStore } from './approvals/approvalStore'
import { CommandMenu } from './components/CommandMenu'
import { useCommandMenu } from './components/command-menu-store'
import { OperatorWorkspace } from './components/ComputerChatTask'
import { ComputerWorkspaceView } from './components/ComputerWorkspaceView'
import { IconRail } from './components/IconRail'
// PERF: the CODE section (xterm, language tooling, every IDE panel) is the heaviest
// surface in the app. Loading it on demand keeps its JS out of the entry chunk, so
// the Agent shell starts faster and CODE pays its cost only when opened.
const CodeWorkspaceView = lazy(() =>
  import('./code/CodeWorkspaceView').then((module) => ({ default: module.CodeWorkspaceView }))
)
import { RightPanel } from './components/RightPanel'
import { ModelSetupDialog } from './components/ModelSetupDialog'
import { ShortcutSheet } from './components/ShortcutSheet'
import { StatusStrip } from './components/StatusStrip'
import { Toaster } from './components/Toaster'
import { ToolchainBanner } from './components/ToolchainBanner'
import { TrustBar } from './components/TrustBar'
import { InstallProgressPopup } from './InstallProgressPopup'
import { Download, LoaderCircle } from 'lucide-react'
import { WorkspaceTrustFlow } from './code/WorkspaceTrustFlow'
import { useToasts } from './components/toast-store'
import { useActivity } from './components/activity-store'
import { en } from './locales/en'
import { hi } from './locales/hi'
import { useShellStore } from './store'
import { inQuietHours } from './quiet-hours'
import { useEnvironmentStore } from './environment/environmentStore'
import { getWindowDirtyCount, saveAllWindow } from './window-close-bridge'

export function App(): React.JSX.Element {
  // Bracket the authenticated shell's first render: the second startup long task
  // coincides with the shell mounting, and these two marks are what turn that
  // coincidence into a boundary (render start → effects complete).
  markStartup('app-render')
  const theme = useShellStore((state) => state.theme)
  const themePreference = useShellStore((state) => state.themePreference)
  const language = useShellStore((state) => state.language)
  const collapsed = useShellStore((state) => state.rightPanelCollapsed)
  const navigatorCollapsed = useShellStore((state) => state.navigatorCollapsed)
  const toggleNavigator = useShellStore((state) => state.toggleNavigator)
  const primarySection = useShellStore((state) => state.primarySection)
  const hydrate = useShellStore((state) => state.hydrate)
  const toggleCommandMenu = useCommandMenu((state) => state.toggleMenu)
  // Live running-task count (the same useActivity store the rail dot + status
  // strip read) — mirrored into the OS window title below.
  const runningCount = useActivity((state) => state.activeTurnIds.length)
  const text = language === 'en' ? en : hi
  // The Computer workspace owns its own section selection: it is a workspace-local
  // pane choice, not a global preference, so it must not fight the Agent panel's tab.
  const computerTab = useShellStore((state) => state.computerTab)
  const setComputerTab = useShellStore((state) => state.setComputerTab)
  const [firstRunVisible, setFirstRunVisible] = useState(false)
  const [settings, setSettings] = useState<Pick<AppSettings, 'fontSize' | 'chatDensity'>>({
    fontSize: 'm',
    chatDensity: 'comfortable'
  })
  // The app-wide "Enable notifications" master switch (Settings › Notifications =
  // AppSettings.notificationsEnabled). Kept in a ref so the always-mounted
  // notification effects read the LIVE value at fire time without re-subscribing
  // their chat.onEvent / window listeners on every toggle. Seeded true to match
  // the schema default; refreshed by loadSettings on mount AND on every
  // 'openassist:settings-changed'. When off, the shell suppresses its INTERRUPTIVE
  // rungs — completion toast (Level 1), completion OS notification (Level 3), and
  // connectivity toasts — while the AMBIENT Level-0 readouts (status strip, rail
  // dot, window-title count) stay put, since those are always-on truth, not
  // notifications one would silence. Mirrors how CODE's notification-store already
  // honours the same switch (RULE A: the setting the user sees must actually bite).
  const notificationsEnabledRef = useRef(true)
  // Live quiet-hours schedule (Settings › Notifications = AppSettings.quietHours*).
  // Same ref pattern as the master switch above: the always-mounted notification
  // effects read the LIVE window at fire time without re-subscribing on every edit.
  // Seeded to the schema defaults; refreshed by loadSettings on mount AND on every
  // 'openassist:settings-changed'. Only the INTERRUPTIVE rungs consult it; the
  // ambient Level-0 readouts stay on through quiet hours (they're ongoing truth).
  const quietHoursRef = useRef<{ enabled: boolean; from: string; to: string }>({
    enabled: false,
    from: '22:00',
    to: '07:00'
  })

  useEffect(() => window.desktopApi.providers.onChanged?.(() => {
    window.dispatchEvent(new Event('openassist:providers-changed'))
  }), [])

  // Environment startup (E5.1/E17): subscribe first so the background ensure's
  // broadcast cannot be missed, read the cached state for an instant first paint, then
  // run the fingerprint-aware ensure once. Focus re-composes the plan without probing,
  // so switching back to the app reflects a manifest changed outside it.
  // After the first commit, before the async initialisation above resolves.
  // Native window close is a genuine save boundary. Main asks this renderer for
  // the real dirty count, then offers Save All / Discard / Cancel; the CODE chunk
  // publishes the count and save-all implementation through a tiny module so the
  // shell never imports Monaco just to answer a close request.
  useEffect(() => {
    const offClose = window.desktopApi.window.onCloseRequest((request) => {
      void window.desktopApi.window.respondCloseState({
        requestId: request.requestId,
        dirtyCount: getWindowDirtyCount()
      }).catch(() => undefined)
    })
    const offSave = window.desktopApi.window.onSaveAllRequest((request) => {
      void saveAllWindow()
        .then((result) => window.desktopApi.window.respondSaveAll({ requestId: request.requestId, ...result }))
        .catch((error: unknown) => window.desktopApi.window.respondSaveAll({
          requestId: request.requestId,
          saved: [],
          failed: [{ path: '', message: error instanceof Error ? error.message : 'The files could not be saved.' }]
        }).catch(() => undefined))
    })
    return () => {
      offClose()
      offSave()
    }
  }, [])

  useEffect(() => {
    markStartup('app-effects-complete')
  }, [])

  const subscribeEnvironment = useEnvironmentStore((state) => state.subscribe)
  const loadEnvironment = useEnvironmentStore((state) => state.load)
  const ensureEnvironment = useEnvironmentStore((state) => state.ensure)
  const composeEnvironment = useEnvironmentStore((state) => state.compose)
  useEffect(() => {
    markStartup('env-init-start')
    const off = subscribeEnvironment()
    markStartup('env-subscribed')
    void loadEnvironment().then(() => markStartup('env-load-done'))
    void ensureEnvironment().then(() => markStartup('env-ensure-done'))
    const onFocus = (): void => { void composeEnvironment(null) }
    window.addEventListener('focus', onFocus)
    return () => {
      off()
      window.removeEventListener('focus', onFocus)
    }
  }, [composeEnvironment, ensureEnvironment, loadEnvironment, subscribeEnvironment])

  useEffect(() => {
    const loadSettings = (): void => {
      void window.desktopApi.app.getSettings().then((result) => {
        markStartup('settings-received')
        if (result.ok) {
          setSettings({ fontSize: result.data.fontSize, chatDensity: result.data.chatDensity })
          setMotionPreference(result.data.motionPreference)
          notificationsEnabledRef.current = result.data.notificationsEnabled
          quietHoursRef.current = {
            enabled: result.data.quietHoursEnabled,
            from: result.data.quietHoursFrom,
            to: result.data.quietHoursTo
          }
        }
      })
    }
    markStartup('settings-init-start')
    void hydrate().then(() => {
      if (window.location.hash === '#editor') useShellStore.getState().setPrimarySection('code')
    })
    loadSettings()
    markStartup('settings-requested')
    window.addEventListener('openassist:settings-changed', loadSettings)
    return () => window.removeEventListener('openassist:settings-changed', loadSettings)
  }, [hydrate])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const apply = (): void => {
      useShellStore.getState().setResolvedTheme(media.matches ? 'light' : 'dark')
    }
    if (themePreference === 'system') apply()
    if (themePreference !== 'system') return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [themePreference])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.lang = language
  }, [language, theme])

  // ⌘B / Ctrl+B toggles the Navigator (ComputersSidebar), matching the PRD shell
  // and the familiar editor sidebar shortcut. Shell-level so it works in every
  // section; the rail (IconRail) stays put.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        toggleNavigator()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleNavigator])

  // ⌘K / Ctrl+K opens the global Command Menu — the "Command Line" (PRD §P5).
  // Gated to non-CODE sections: inside CODE, ⌘K is a Monaco chord prefix and the
  // file-scoped palette (Ctrl+Shift+P) owns command entry there. Also force the
  // menu closed on entering CODE so an open overlay never lingers past unmount.
  useEffect(() => {
    if (primarySection === 'code') { useCommandMenu.getState().closeMenu(); return }
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        toggleCommandMenu()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleCommandMenu, primarySection])

  // ⌘N / Ctrl+N (new task), ⌘, / Ctrl+, (Settings) and ⌘J / Ctrl+J (toggle the
  // details panel) are shell-global OUTSIDE CODE. The command menu advertises all
  // three keybindings and appears in Agent, so the keys must actually fire there
  // (RULE B). New task routes through the same event
  // ChatPane/sidebar use, so a fresh session opens whichever section you start
  // from. ⌘J mirrors ⌘B (Navigator): a symmetric toggle for the right-hand panel.
  // Inside CODE the editor keeps ⌘, for its own settings and ⌘N/⌘J are the
  // editor's, so this handler stays out of that section.
  // ⌘1–2 / Ctrl+1–2 jump straight to the primary sections (Agent, Code)
  // — the §49.2 "⌘1–4" section-switch principle mapped to the two sections that
  // actually exist. Only these two are bound, and, like the
  // rest of this handler, they stay off inside CODE, so they are advertised only in
  // the shortcut sheet (itself non-CODE, where they truly fire) and never on the
  // always-mounted IconRail, where the key would be dead in CODE (RULE B).
  useEffect(() => {
    if (primarySection === 'code') return
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      const shell = useShellStore.getState()
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        shell.setPrimarySection('agent')
        window.dispatchEvent(new Event('openassist:new-chat'))
      } else if (event.key === ',') {
        event.preventDefault()
        shell.openPanel('settings')
      } else if (event.key.toLowerCase() === 'j') {
        event.preventDefault()
        shell.toggleRightPanel()
      } else if (event.key === '1') {
        event.preventDefault()
        shell.setPrimarySection('agent')
      } else if (event.key === '2') {
        event.preventDefault()
        shell.setPrimarySection('code')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [primarySection])

  // ? (outside a text field) or Ctrl/⌘+/ opens the keyboard shortcut sheet (PRD
  // §49.1 #7). Gated to non-CODE, matching the command menu — inside CODE the
  // editor owns text entry and Ctrl+Shift+P lists the file-scoped commands.
  useEffect(() => {
    if (primarySection === 'code') return
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      const editable = tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable === true
      const modSlash = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key === '/'
      const bareHelp = !event.ctrlKey && !event.metaKey && !event.altKey && event.key === '?' && !editable
      if (modSlash || bareHelp) {
        event.preventDefault()
        useShellStore.getState().setShortcutSheet(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [primarySection])

  // G-sequences (PRD §647 / §599): "G then letter" jumps to a location without
  // modifier gymnastics — the proven Linear/GitHub two-keystroke pattern, with
  // SXCLAW's own letter map. Active only OUTSIDE a text input/editor AND outside
  // the CODE section (there ⌘K reaches the same targets, per §599), matching how
  // every other shell shortcut is gated. Every target is a REAL wired store
  // action (setPrimarySection / setRightTab), so no chord is a dead entry
  // (RULE B). The map — advertised verbatim in the shortcut sheet's "Go to"
  // group — is: G T Tasks (Agent), G C Code, G H Home,
  // G E mEmory, G S Settings. The pending "G" is armed only briefly and is
  // cleared by any unmapped key, Esc, a modal opening, focus entering a field,
  // or a ~1.4s timeout, so a stray G never swallows the next keystroke.
  useEffect(() => {
    if (primarySection === 'code') return
    let pending = false
    let timer: number | undefined
    const clear = (): void => {
      pending = false
      if (timer !== undefined) {
        window.clearTimeout(timer)
        timer = undefined
      }
    }
    const onKey = (event: KeyboardEvent): void => {
      // A held modifier means this is some other chord (⌘K, Ctrl+1…), never a
      // G-sequence — bail and drop any half-armed sequence.
      if (event.ctrlKey || event.metaKey || event.altKey) { clear(); return }
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      const editable = tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable === true
      // Never navigate from under a text field or an open modal (command menu,
      // shortcut sheet, dialogs) — those own the keyboard while they're up.
      if (editable || document.querySelector('[aria-modal="true"]') !== null) { clear(); return }
      const key = event.key.toLowerCase()
      if (!pending) {
        if (key === 'g') {
          pending = true
          timer = window.setTimeout(clear, 1400)
        }
        return
      }
      // Second keystroke of an armed G-sequence.
      const shell = useShellStore.getState()
      // A panel tab is only a real destination when the panel is visible, so
      // expand it first — the chord never lands on nothing (mirrors CommandMenu).
      const openTab = shell.openPanel
      const run = (action: () => void): void => { clear(); event.preventDefault(); action() }
      switch (key) {
        case 't': run(() => shell.setPrimarySection('agent')); break
        case 'c': run(() => shell.setPrimarySection('code')); break
        case 'h': run(() => openTab('home')); break
        case 'e': run(() => openTab('memory')); break
        case 's': run(() => openTab('settings')); break
        // Any unmapped key (including Esc or a second G) aborts and passes through.
        default: clear()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clear()
    }
  }, [primarySection])

  // §47 F6 cycles focus across the shell's landmark regions in visual order
  // (rail → Navigator → Stage → Task panel → status bar); Shift+F6 goes backward
  // — the same "focus next/previous part" convention VS Code binds to F6, and the
  // §47 requirement ("F6 cycles regions"). Attached in the CAPTURE phase so it
  // reaches focus even from inside the Monaco editor (which would otherwise consume
  // F6), and it only ever targets regions actually mounted this section: the Task
  // panel + overlays are absent in CODE, so `querySelector` returns null and the
  // cycle simply skips them (RULE A — never focus a region that isn't on screen).
  // Bails while a modal is open so a dialog keeps its own focus trap. Every target
  // root carries tabIndex={-1} so it is a programmatic focus stop without entering
  // the Tab order; the chrome roots also paint a focus-visible ring (styles.css) so
  // a sighted keyboard user sees where they landed, while screen readers get the
  // region's landmark role + label. No modifier but Shift, so it never collides
  // with the ⌘/Ctrl chords or the G-sequences above.
  useEffect(() => {
    const REGIONS = ['.icon-rail', '.computers-sidebar', '#stage-main', '.right-panel', '.status-strip']
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      const roots = REGIONS
        .map((sel) => document.querySelector<HTMLElement>(sel))
        .filter((el): el is HTMLElement => el !== null)
      if (roots.length === 0) return
      event.preventDefault()
      const active = document.activeElement as HTMLElement | null
      const current = roots.findIndex((root) => root === active || root.contains(active))
      const step = event.shiftKey ? -1 : 1
      // From "focus outside every region", F6 lands on the first, Shift+F6 the last.
      const next = current === -1 ? (step === 1 ? 0 : roots.length - 1) : (current + step + roots.length) % roots.length
      roots[next]?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // §496/§339 "is anything running?" — a shell-level, ALWAYS-MOUNTED listener
  // that feeds useActivity from the same chat.onEvent stream useChat consumes
  // (RULE A: the exact real events, nothing fabricated). A turn is "running"
  // from its first streaming event until its terminal one ('completed'/'error').
  // This MUST live at the shell, not in ChatPane: ChatPane/useChat unmount the
  // moment you leave Agent, yet the main-process turn keeps running and keeps
  // broadcasting these events — which is precisely how the IconRail can show a
  // background-activity dot on the Agent icon while you work in another section.
  // Stable [] deps so the subscription never drops an event on a language flip.
  // The approval queues live at the shell (see approvalStore): subscribe exactly
  // once here so no section mount/unmount can drop or duplicate a consent request.
  useEffect(() => useApprovalStore.getState().subscribe(), [])

  useEffect(() => {
    return window.desktopApi.chat.onEvent((event) => {
      if (event.type === 'completed' || event.type === 'error') {
        useActivity.getState().end(event.turnId)
      } else {
        useActivity.getState().begin(event.turnId)
      }
    })
  }, [])

  // §339/§33.2 Level 0 (Ambient) extended to the OS chrome: mirror the live
  // running-task count into the window title so "is anything running?" stays
  // legible from the taskbar / Alt-Tab switcher even when SXCLAW isn't frontmost
  // — the same honest useActivity count the rail dot and status strip show (RULE
  // A), never a fabricated number. The renderer's document.title drives the
  // Electron window title (main sets none of its own, and index.html already
  // seeds "SXCLAW"). Brand + count only ("(2) SXCLAW"): no task content reaches
  // the OS chrome (no-secrets), the brand is a machine literal and the count a
  // literal number, so no locale key is involved. Plain brand again at zero.
  useEffect(() => {
    document.title = runningCount > 0 ? `(${runningCount}) SXCLAW` : 'SXCLAW'
  }, [runningCount])

  // §33.2 Level 3 (OS notifications) relies on the browser Notification grant.
  // Ask once, quietly, only if the user hasn't decided. If they decline we simply
  // never escalate to the OS — the in-app toast still covers every visible case —
  // so the OS rung is only ever offered when it is genuinely wired (RULE A).
  useEffect(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission()
    }
  }, [])

  // §33 notification LADDER + P10 "loud when it matters": the shell catches the
  // real 'completed' event for a backgrounded Agent turn (chat.onEvent — the
  // exact event useChat consumes; always-mounted here because ChatPane unmounts
  // on leaving Agent while the main-process turn keeps running and still emits it,
  // RULE A: nothing fabricated) and routes it to exactly ONE rung by where the
  // user's attention is:
  //   • App NOT frontmost → Level 3 OS notification (§33.2): you can't see any
  //     in-app surface, so the OS centre is the only channel that reaches you.
  //   • App frontmost, OUTSIDE Agent → Level 1 toast (§33.2) with a "View"
  //     jump. In Agent the result is already visible. A shell toast remains
  //     reachable while working in Computer or Code. It also covers the unfocused-
  //     but-no-OS-grant case, where it at least waits in-app.
  // Focus decides which fires, so a background completion is announced once — never
  // both an unseen toast AND an OS notification. Bursts coalesce (§33.3): the toast
  // by dedupeKey, the OS notification by a shared tag. The OS body is generic
  // wording only (no task content), so nothing sensitive reaches the OS centre.
  useEffect(() => {
    return window.desktopApi.chat.onEvent((event) => {
      if (event.type !== 'completed') return
      // Suppress the interruptive rungs when the master switch is off (Settings ›
      // Notifications) OR the current local time is inside the user's quiet-hours
      // window (§33.3) — the ambient Level-0 surfaces still reflect the turn.
      const q = quietHoursRef.current
      if (!notificationsEnabledRef.current || inQuietHours(q.enabled, q.from, q.to, new Date())) return
      const failed = event.status === 'error'
      const stopped = event.status === 'interrupted'
      const message = failed ? text.toastTaskFailed : stopped ? text.toastTaskStopped : text.toastTaskDone
      const notifiedViaOS =
        !document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted'
      if (notifiedViaOS) {
        const note = new Notification('SXCLAW', { body: message, tag: 'sxclaw-chat-complete' })
        note.onclick = () => {
          window.focus()
          useShellStore.getState().setPrimarySection('agent')
        }
        return
      }
      if (useShellStore.getState().primarySection === 'agent') return
      useToasts.getState().push({
        message,
        tone: failed ? 'danger' : 'default',
        actionLabel: text.toastView,
        onAction: () => useShellStore.getState().setPrimarySection('agent'),
        // Bursts of completions fold into one "N tasks finished" toast (§33.3).
        dedupeKey: 'chat-complete'
      })
    })
  }, [text])

  // §2295 connectivity transitions: a transient toast ANNOUNCES going offline
  // and coming back, complementing the persistent StatusStrip readout (§555) —
  // the strip is the ongoing truth, the toast is the moment-of-change notice.
  // The browser only fires 'online'/'offline' on a real transition (never on
  // load), so no initial-mount toast and no prev-state bookkeeping is needed.
  // Deliberately NO dedupeKey: the toast layer's coalesced label is worded for
  // task completions ("N tasks finished"), so a flapping link must not fold
  // into it — each transition is its own short-lived toast instead. No faked
  // paused-task count either; the honest subset of §2295.
  useEffect(() => {
    const onOffline = (): void => {
      const q = quietHoursRef.current
      if (!notificationsEnabledRef.current || inQuietHours(q.enabled, q.from, q.to, new Date())) return
      useToasts.getState().push({ message: text.toastOffline, tone: 'danger' })
    }
    const onOnline = (): void => {
      const q = quietHoursRef.current
      if (!notificationsEnabledRef.current || inQuietHours(q.enabled, q.from, q.to, new Date())) return
      useToasts.getState().push({ message: text.toastBackOnline, tone: 'default' })
    }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }, [text])

  return (
    <div className="app-shell" data-section={primarySection} data-panel-collapsed={collapsed} data-navigator-collapsed={navigatorCollapsed} data-font={settings.fontSize} data-density={settings.chatDensity}>
      {/* §47 skip-to-content: the shell's first focusable node. Off-screen until it
          takes keyboard focus (the first Tab press), then it slides in and, when
          activated, moves focus straight to the live Stage's main landmark
          (#stage-main — carried by ChatPane and the CODE root alike,
          exactly one of which is mounted at a time), letting keyboard / screen-reader
          users bypass the rail + Navigator. position:fixed keeps it out of the flex
          flow, so it never shifts the shell layout. Genuinely wired (RULE A): the
          click really focuses that element. */}
      <button
        type="button"
        className="skip-link"
        onClick={() => document.getElementById('stage-main')?.focus()}
      >
        {text.skipToContent}
      </button>
      <TrustBar text={text} />
      <IconRail text={text} />
      {/* ONE consent host for the whole shell: a prompt survives section changes and
          can be raised from Settings (e.g. a catalog install), not only from chat. */}
      <ApprovalHost text={text} />
      {/* First-run setup: the installer's bundled runtime hydrating through the real
          setup install job, with honest step progress and a retry path. Renders
          nothing when this launch has no setup job (dev runs, later launches). */}
      <FirstRunSetup text={text} onVisibilityChange={setFirstRunVisible} />
      {/* E6: the machine-tools checklist; only opens when a probed check is not green. */}
      <FirstRunChecklist text={text} />
      {primarySection === 'agent' && <ChatPane text={text} />}
      <OperatorWorkspace visible={primarySection === 'operator'} />
      {primarySection === 'computer' && (
        <ComputerWorkspaceView text={text} active={computerTab} onSelect={setComputerTab} />
      )}
      {/* The IDE mounts its own WorkspaceTrustFlow (with the passive prompt-on-mount);
          every OTHER section (Agent chat, Computer) gets this shell-level host
          that stays quiet until a trust-blocked tool run (E-WORKSPACE-UNTRUSTED) pops the
          real trust dialog right where the failure happened. */}
      {primarySection !== 'code' && <ShellTrustFlowHost text={text} suspended={firstRunVisible} />}
      {primarySection === 'code' && (
        <Suspense fallback={<div className="code-boot" aria-busy="true" />}>
          <CodeWorkspaceView text={text} setupBlocked={firstRunVisible} />
        </Suspense>
      )}
      {primarySection === 'agent' && <RightPanel text={text} />}
      {/* Mounted above every section (including CODE) so the ONE provider-registration
          form is reachable from Agent, the status card and the IDE alike. */}
      <ModelSetupDialog text={text} />
      {/* Live toolchain installs are a fact of the machine, not of a panel: this
          banner is mounted above every section so an automatic SDK install is
          always visible while it runs. */}
      <ToolchainBanner text={text} />
      {primarySection !== 'code' && <CommandMenu text={text} />}
      {primarySection !== 'code' && <ShortcutSheet text={text} />}
      <Toaster text={text} />
      <StatusStrip text={text}>
        <InstallerHost text={text} />
      </StatusStrip>
    </div>
  )
}

/** Downloads stay accessible from the status bar while the dialog opens above the shell. */
function InstallerHost({ text }: { text: Record<keyof typeof en, string> }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [activeCount, setActiveCount] = useState(0)
  useEffect(() => {
    let alive = true
    const tick = (): void => {
      void window.desktopApi.env.installJobs().then((result) => {
        if (!alive || !result.ok) return
        setActiveCount(result.data.filter((job) => !['ready', 'cancelled', 'denied', 'failed'].includes(job.state)).length)
      }).catch(() => undefined)
    }
    tick()
    const timer = window.setInterval(tick, 3_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])
  return (
    <>
      <button
        type="button"
        className="status-item status-toggle installer-launcher"
        data-active={activeCount > 0}
        aria-label={text.installerOpen}
        title={text.installerOpen}
        onClick={() => setOpen(true)}
      >
        {activeCount > 0 ? <LoaderCircle size={14} className="spin" aria-hidden /> : <Download size={14} aria-hidden />}
        {text.installerOpen}{activeCount > 0 ? ` · ${activeCount}` : ''}
      </button>
      {open && createPortal(<InstallProgressPopup text={text} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/** Shell-level home for the workspace trust flow outside the IDE. The flow itself
 *  owns its display rules: it opens when the active workspace is untrusted (unless
 *  dismissed this session) and force-opens on a trust request, which any surface's
 *  E-WORKSPACE-UNTRUSTED tool error dispatches. With no workspace there is nothing
 *  to trust and it renders nothing. */
function ShellTrustFlowHost({ text, suspended }: { text: Record<keyof typeof en, string>; suspended: boolean }): React.JSX.Element | null {
  const [workspacePath, setWorkspacePath] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const read = (): void => {
      void window.desktopApi.workspace.get().then((result) => {
        if (!alive) return
        setWorkspacePath(result.ok ? result.data.workspace?.path ?? null : null)
      })
    }
    read()
    const off = window.desktopApi.workspace.onChanged?.(() => read())
    return () => { alive = false; off?.() }
  }, [])
  if (workspacePath === null) return null
  return <WorkspaceTrustFlow text={text} workspacePath={workspacePath} autoOpen={false} suspended={suspended} />
}
