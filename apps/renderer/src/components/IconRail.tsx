import { BrandMark } from './BrandMark'
import { ReleaseUpdateButton } from './ReleaseUpdateButton'
import { createPortal } from 'react-dom'
import type { AppInfo, AppSettings, AuthStatus } from '@openassist/shared-contracts'
import { Bot, MonitorPlay, Cpu, Loader2, LogOut, MessageSquareText, Moon, PanelLeft, PanelLeftClose, SquareCode, Sun, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useShellStore, type PrimarySection } from '../store'
import { useActivity } from './activity-store'

type LocalizedText = Record<keyof typeof en, string>

type RailItem = { id: PrimarySection; labelKey: keyof typeof en; icon: typeof MessageSquareText }

const items: RailItem[] = [
  { id: 'agent', labelKey: 'statusSectionAgent', icon: MessageSquareText },
  { id: 'operator', labelKey: 'statusSectionOperator', icon: MonitorPlay },
  { id: 'computer', labelKey: 'statusSectionComputer', icon: Cpu },
  { id: 'code', labelKey: 'statusSectionCode', icon: SquareCode }
]

interface IconRailProps {
  text: LocalizedText
}

export function IconRail({ text }: IconRailProps): React.JSX.Element {
  const section = useShellStore((state) => state.primarySection)
  const setSection = useShellStore((state) => state.setPrimarySection)
  const theme = useShellStore((state) => state.theme)
  const language = useShellStore((state) => state.language)
  const toggleTheme = useShellStore((state) => state.toggleTheme)
  const toggleLanguage = useShellStore((state) => state.toggleLanguage)
  const navigatorCollapsed = useShellStore((state) => state.primarySection === 'operator' ? state.operatorSettingsCollapsed : state.navigatorCollapsed)
  const toggleNavigator = useShellStore((state) => state.toggleNavigator)
  const openPanel = useShellStore((state) => state.openPanel)
  // A background Agent turn is running (§496) — chat.onEvent turns tracked at the
  // shell (useActivity). Surfaced only on the Agent icon and only while you're
  // NOT in Agent: in-view the live transcript already shows it (mirrors the §33
  // toast gate). The dot uses the Agent hue, which P8 (§205) defines as exactly
  // "agent-active", so it's the correct — not decorative — colour.
  const agentRunning = useActivity((state) => state.activeTurnIds.length > 0)
  const [operatorRunning, setOperatorRunning] = useState(false)
  useEffect(() => {
    let stale = false
    const off = window.desktopApi.computerUse.onEvent(event => {
      if (event.type === 'status') {
        stale = true
        setOperatorRunning(Boolean(event.snapshot.sessionId || event.snapshot.liveMode))
      }
    })
    void window.desktopApi.computerUse.getStatus().then(reply => {
      if (!stale && reply.ok) setOperatorRunning(Boolean(reply.data.sessionId || reply.data.liveMode))
    }).catch(() => undefined)
    return () => { stale = true; off() }
  }, [])
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [auth, setAuth] = useState<AuthStatus>({ state: 'signed-out' })
  const [authBusy, setAuthBusy] = useState(false)
  const [profileName, setProfileName] = useState<{ id: string | null; name: string } | null>(null)
  const signedInId = auth.state === 'signed-in' ? auth.user.id : null
  useEffect(() => {
    let current = true
    let request = 0
    const refresh = () => {
      const latest = ++request
      void window.desktopApi.profile.get().then(result => {
        if (!current || latest !== request || !result.ok || result.ownerId !== signedInId) return
        setProfileName({ id: signedInId, name: result.data.displayName })
      }).catch(() => undefined)
    }
    refresh()
    window.addEventListener('sxclaw:profile-saved', refresh)
    return () => { current = false; window.removeEventListener('sxclaw:profile-saved', refresh) }
  }, [open, signedInId])
  const accountName = (profileName?.id === signedInId && profileName.name) || (auth.state === 'signed-in'
    ? auth.user.name || auth.user.email || text.profTitle
    : settings?.displayName || text.railLocalUser)
  const initial = Array.from(accountName.trim())[0]?.toLocaleUpperCase() || 'S'
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    void (async () => {
      const [appInfo, appSettings, authStatus] = await Promise.all([
        window.desktopApi.app.getInfo(),
        window.desktopApi.app.getSettings(),
        window.desktopApi.auth.getStatus()
      ])
      if (appInfo.ok) setInfo(appInfo.data)
      if (appSettings.ok) setSettings(appSettings.data)
      if (authStatus.ok) setAuth(authStatus.data)
    })()
  }, [open])

  useEffect(() => {
    return window.desktopApi.auth.onEvent((result) => {
      if (result.ok) {
        setAuth(result.data)
        if (result.data.state !== 'connecting') setAuthBusy(false)
      }
    })
  }, [])

  // The account popover is a real dialog: on open move focus into it, let Escape
  // close it, and on close restore focus to whatever opened it (the avatar
  // button). It's non-modal — the shell stays live behind it — so focus is
  // guided into it, not trapped (WCAG 2.4.3 focus order + keyboard dismissal).
  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    popoverRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previouslyFocused?.focus()
    }
  }, [open])

  return (
    <nav className="icon-rail" aria-label={text.railPrimaryNav} tabIndex={-1}>
      <div className="brand-mark" role="img" aria-label="SXCLAW" title="SXCLAW"><BrandMark /></div>
      <div className="rail-items">
        {items.map((item) => {
          const Icon = item.icon
          const label = text[item.labelKey]
          // Announce activity in another workspace without relying on colour.
          const showActivity = section !== item.id && ((item.id === 'agent' && agentRunning) ||
            (item.id === 'operator' && operatorRunning))
          const buttonLabel = showActivity ? `${label} · ${text.railTaskRunning}` : label
          return (
            <button
              className="rail-button"
              data-active={section === item.id}
              data-running={showActivity}
              key={item.id}
              onClick={() => setSection(item.id)}
              title={buttonLabel}
              aria-label={buttonLabel}
              aria-current={section === item.id ? 'page' : undefined}
            >
              <Icon size={20} strokeWidth={1.8} />
              {showActivity && <i className="rail-activity-dot" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
      <div className="rail-footer">
        <ReleaseUpdateButton text={text} />
        <button
          className="rail-button"
          data-active={navigatorCollapsed}
          onClick={toggleNavigator}
          aria-label={navigatorCollapsed ? text.railShowSidebar : text.railHideSidebar}
          aria-keyshortcuts="Control+B"
          aria-pressed={navigatorCollapsed}
          title={`${navigatorCollapsed ? text.railShowSidebar : text.railHideSidebar} (Ctrl+B)`}
        >
          {navigatorCollapsed ? <PanelLeft size={19} strokeWidth={1.8} /> : <PanelLeftClose size={19} strokeWidth={1.8} />}
        </button>
        <button className="rail-button" onClick={toggleTheme} aria-label={text.statusToggleTheme} title={text.statusToggleTheme}>
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button className="avatar-button" aria-label={text.account} title={text.account} onClick={() => setOpen(true)}>
          {auth.state === 'signed-in' && auth.user.avatarUrl !== null && auth.user.avatarUrl !== failedAvatar ? (
            <img src={auth.user.avatarUrl} onError={() => setFailedAvatar(auth.user.avatarUrl)} alt="" referrerPolicy="no-referrer" />
          ) : (
            <span className="account-initial" style={{ backgroundColor: `hsl(${(initial.codePointAt(0) ?? 0) * 47 % 360} 36% 32%)` }}>{initial}</span>
          )}
        </button>
      </div>
      {open && createPortal(
        <div className="account-popover" role="dialog" aria-label={text.account} ref={popoverRef} tabIndex={-1}>
          <header>
            <div className="account-identity">
              <strong>{accountName}</strong>
              <small>
                {auth.state === 'signed-in' && auth.user.email !== null
                  ? auth.user.email
                  : text.freeByok}
              </small>
              {info && <small>v{info.version}</small>}
            </div>
            <button aria-label={text.railCloseAccount} onClick={() => setOpen(false)}><X size={14} /></button>
          </header>

          <section className="account-auth" aria-label={text.railAccountSignIn}>
            {auth.state === 'signed-in' ? (
              <button
                className="setting-link"
                disabled={authBusy}
                onClick={() => {
                  setAuthBusy(true)
                  void window.desktopApi.auth.signOut().then((result) => {
                    if (result.ok) setAuth(result.data)
                    setAuthBusy(false)
                  })
                }}
              >
                <span><strong>{text.profSignOut}</strong><small>{text.railSignOutHint}</small></span>
                <LogOut size={15} />
              </button>
            ) : (
              <button
                className="setting-link"
                disabled={auth.state === 'connecting'}
                onClick={() => {
                  setAuthBusy(true)
                  void window.desktopApi.auth.signInWithGoogle().then((result) => {
                    if (result.ok) setAuth(result.data)
                  })
                }}
              >
                <span>
                  <strong>{text.railSignInGoogle}</strong>
                  <small>
                    {auth.state === 'connecting'
                      ? text.authGoogleConnecting
                      : text.railGoogleHint}
                  </small>
                </span>
                {auth.state === 'connecting' ? <Loader2 size={15} className="spin" /> : null}
              </button>
            )}
          </section>

          <button className="setting-link" onClick={() => { openPanel('profile'); setOpen(false) }}>
            <span><strong>{text.profTitle}</strong><small>{text.profDisplayName} · {text.profAppearance}</small></span>
          </button>
          <button className="setting-link" onClick={toggleLanguage}>
            <span><strong>{text.railLanguage}</strong><small>{language === 'en' ? 'English' : 'हिन्दी'}</small></span>
          </button>
          <label className="schedule-checkbox">
            <input
              type="checkbox"
              checked={settings?.launchAtLogin ?? false}
              onChange={(event) => {
                const launchAtLogin = event.target.checked
                setSettings((current) => current === null ? current : { ...current, launchAtLogin })
                void window.desktopApi.app.updateSettings({ launchAtLogin })
              }}
            />
            {text.launchAtLogin}
          </label>
          <button className="setting-link" aria-keyshortcuts="Control+," onClick={() => { openPanel('settings'); setOpen(false) }}>
            <span><strong>{text.railOpenSettings}</strong><small>{text.railOpenSettingsHint}</small></span>
            {section !== 'code' && <kbd className="code-palette-kbd">Ctrl+,</kbd>}
          </button>
          <button
            className="setting-link"
            onClick={() => {
              void window.desktopApi.app.openExternal('https://github.com/openassist/openassist/issues')
              setFeedback(text.railFeedbackConfigured)
            }}
          >
            <span><strong>{text.railSendFeedback}</strong><small>GitHub issues</small></span>
          </button>
          {/* Feedback confirmation. Visible copy is sighted-only (aria-hidden);
              the persistent .visually-hidden status region is the SR source so
              the announce is reliable (a conditionally-mounted live region is
              not) — matches the shell §61 #16 SR-announce arc. */}
          {feedback !== null && <small aria-hidden="true">{feedback}</small>}
          <span className="visually-hidden" role="status" aria-live="polite">{feedback ?? ''}</span>
        </div>, document.body
      )}
    </nav>
  )
}
