import { MAX_DESKTOP_SESSION_MINUTES } from '@openassist/shared-contracts'
import { NativeSelect } from "../primitives/Select"
import type { AppSettings, ComputerUseEngineReport, ComputerUseSnapshot, GatewayHealth, Provider, TelegramStatus } from '@openassist/shared-contracts'
import {
  Bot,
  RefreshCw,
  Computer,
  Monitor,
  Moon,
  Gauge,
  HardDrive,
  HeartPulse,
  KeyRound,
  LockKeyhole,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  Settings2,
  ShieldCheck,
  Sun,
  Users
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { defaultAppSettings } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import {
  channelsErrorToSx,
  computerUseErrorToSx,
  type ChannelsOp,
  type ComputerUseOp
} from './settingsErrorModel'
import { useShellStore } from '../store'
import { ProviderSettings } from './ProviderSettings'
import { SearchProviderSettings } from './SearchProviderSettings'

type LocalizedText = Record<keyof typeof en, string>

const channels = [
  ['Telegram', 'Bot token', MessageCircle],
  ['Discord', 'Bot token', MessageSquare],
  ['WhatsApp', 'QR linked device', MessageCircle],
  ['Slack', 'Socket Mode', MessagesSquare],
  ['Microsoft Teams', 'Azure Bot', Users],
  ['Google Chat', 'Cloud app', MessageSquare],
  ['Signal', 'signal-cli', ShieldCheck],
  ['LINE', 'Messaging API', MessageCircle],
  ['Feishu / Lark', 'WebSocket', MessageSquare],
  ['Mattermost', 'Server + bot', MessageSquare],
  ['QQ Bot', 'Open platform', MessageSquare],
  ['WeCom', 'Enterprise app', Users],
  ['Matrix', 'Homeserver', MessageSquare]
] as const

export function engineCopy(health: GatewayHealth | null, text: LocalizedText): string {
  if (health === null) return text.offline
  if (health.state === 'running') return text.engineOnline
  if (health.state === 'starting') return text.engineStarting
  if (health.state === 'draining') return text.engineDraining
  if (health.state === 'crash_loop') return text.engineCrashLoop
  return text.notStarted
}

// The learned-skill lifecycle status is a human classification shown beside the
// already localized "confidence"/"trials" labels, so it is localized too rather
// than left as a raw English enum (RULE B / R5). The Record is keyed off the
// schema's OWN status union, so adding a lifecycle value fails tsc here until it
// gets a label — the enum can never silently ship a raw token to the UI.
type ComputerUseSkillStatus = ComputerUseEngineReport['skills'][number]['status']

function skillStatusLabel(status: ComputerUseSkillStatus, text: LocalizedText): string {
  const labels: Record<ComputerUseSkillStatus, string> = {
    draft: text.computerUseSkillDraft,
    candidate: text.computerUseSkillCandidate,
    validated: text.computerUseSkillValidated,
    promoted: text.computerUseSkillPromoted,
    quarantined: text.computerUseSkillQuarantined
  }
  return labels[status]
}

export function HomeStatusCard({ text }: { text: LocalizedText }): React.JSX.Element {
  // The status card's "Set up a model" now opens the shared registration dialog.
  // Before, it only flipped the right panel's tab — invisible while that panel was
  // collapsed (the default on a narrow window), so the click looked like a no-op.
  const openModelSetup = useShellStore((state) => state.openModelSetup)
  const [health, setHealth] = useState<GatewayHealth | null>(null)
  const [providers, setProviders] = useState<readonly Provider[]>([])
  const [preventSleep, setPreventSleep] = useState(false)
  const [heartbeatEnabled, setHeartbeatEnabled] = useState(false)
  const [retentionDays, setRetentionDays] = useState(14)
  const [retentionMb, setRetentionMb] = useState(2_048)
  const [cleanupPreview, setCleanupPreview] = useState<{ candidates: number; freeableBytes: number } | null>(null)

  useEffect(() => {
    void window.desktopApi.gateway.health().then((result) => { if (result.ok) setHealth(result.data) })
    void window.desktopApi.providers.list().then((result) => { if (result.ok) setProviders(result.data) })
    void window.desktopApi.app.getSettings().then((result) => {
      if (!result.ok) return
      setPreventSleep(result.data.preventSleep)
      setRetentionDays(result.data.checkpointRetentionDays)
      setRetentionMb(result.data.checkpointRetentionMb)
    })
    void window.desktopApi.heartbeat.get().then((result) => { if (result.ok) setHeartbeatEnabled(result.data.enabled) })
    void window.desktopApi.app.checkpointCleanupPreview().then((result) => { if (result.ok) setCleanupPreview(result.data) })
    return window.desktopApi.gateway.onEvent((event) => {
      if (event.type === 'health') setHealth(event.health)
      if (event.type === 'heartbeat_changed') setHeartbeatEnabled(event.heartbeat.enabled)
    })
  }, [])

  const currentModel = providers.find((provider) => provider.enabled && provider.configured && provider.defaultModel)?.defaultModel
  const online = health?.state === 'running'

  return (
    <section className="status-card">
      <div className="card-heading">
        <span>{text.gateway}</span>
        <span className={online ? 'ok-status' : 'warning-status'}>{engineCopy(health, text)}</span>
      </div>
      <div className="model-row">
        <span className="model-icon"><Computer size={18} /></span>
        <div>
          <small>{text.currentModel}</small>
          <strong>{currentModel ?? text.noModel}</strong>
        </div>
        <button onClick={openModelSetup}>{text.modelSetup}</button>
      </div>
      <div className="toggle-row">
        <span><Computer size={16} />{text.preventSleep}</span>
        <button
          role="switch"
          aria-label={text.preventSleep}
          aria-checked={preventSleep}
          data-active={preventSleep}
          onClick={() => {
            const next = !preventSleep
            setPreventSleep(next)
            void window.desktopApi.app.updateSettings({ preventSleep: next }).then((result) => {
              if (!result.ok) setPreventSleep(!next)
            })
          }}
        ><i /></button>
      </div>
      <div className="toggle-row">
        <span><HeartPulse size={16} />{text.heartbeat}</span>
        <button
          role="switch"
          aria-label={text.heartbeat}
          aria-checked={heartbeatEnabled}
          data-active={heartbeatEnabled}
          onClick={() => {
            const next = !heartbeatEnabled
            setHeartbeatEnabled(next)
            void window.desktopApi.heartbeat.setEnabled(next).then((result) => {
              if (result.ok) setHeartbeatEnabled(result.data.enabled)
              else setHeartbeatEnabled(!next)
            })
          }}
        ><i /></button>
      </div>

      {/* §17.4: retention for unreferenced checkpoint blobs (0 = no limit for that rule). */}
      <div className="toggle-row">
        <span><HardDrive size={16} />{text.checkpointRetention}</span>
        <div className="retention-inputs">
          <input
            type="number"
            min={0}
            max={3_650}
            value={retentionDays}
            aria-label={text.checkpointRetentionDays}
            onChange={(event) => setRetentionDays(Math.max(0, Math.min(3_650, Number(event.target.value) || 0)))}
            onBlur={() => { void window.desktopApi.app.updateSettings({ checkpointRetentionDays: retentionDays }) }}
          />
          <small>{text.checkpointRetentionDaysShort}</small>
          <input
            type="number"
            min={0}
            max={1_048_576}
            value={retentionMb}
            aria-label={text.checkpointRetentionMb}
            onChange={(event) => setRetentionMb(Math.max(0, Math.min(1_048_576, Number(event.target.value) || 0)))}
            onBlur={() => { void window.desktopApi.app.updateSettings({ checkpointRetentionMb: retentionMb }) }}
          />
          <small>{text.checkpointRetentionMbShort}</small>
        </div>
      </div>
      {/* §17.4 pre-eviction warning + an explicit, user-triggered cleanup. */}
      <div className="toggle-row">
        <span>{cleanupPreview !== null && cleanupPreview.candidates > 0
          ? text.checkpointCleanupWarning
              .replace('{count}', String(cleanupPreview.candidates))
              .replace('{size}', `${(cleanupPreview.freeableBytes / (1024 * 1024)).toFixed(1)} ${text.checkpointRetentionMbShort}`)
          : text.checkpointCleanupIdle}</span>
        <button
          type="button"
          className="code-secondary-button"
          onClick={() => {
            void window.desktopApi.app.checkpointCleanup().then((result) => {
              if (!result.ok) return
              void window.desktopApi.app.checkpointCleanupPreview().then((preview) => { if (preview.ok) setCleanupPreview(preview.data) })
            })
          }}
        >
          {text.checkpointCleanupNow}
        </button>
      </div>
      <p className="made-by">Made with ❤️ by Siddharth</p>
    </section>
  )
}

function telegramStateLabel(status: TelegramStatus | null, text: LocalizedText): string {
  if (status === null) return text.telegramLoading
  if (status.lastError !== null) return status.lastError
  if (status.ownerPaired && status.connected) return text.telegramPaired
  if (status.configured && status.pairingRequired) return text.telegramWaitingPair
  if (status.configured) return text.telegramConnectedBot
  return text.telegramNotConfigured
}

export function ChannelsComingLater({ text }: { text: LocalizedText }): React.JSX.Element {
  const [status, setStatus] = useState<TelegramStatus | null>(null)
  const [token, setToken] = useState('')
  const [allowlistId, setAllowlistId] = useState('')
  const [allowlistKind, setAllowlistKind] = useState<'user' | 'group'>('user')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<OpError<ChannelsOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : channelsErrorToSx(error, text)

  const apply = (result: { ok: true; data: TelegramStatus } | { ok: false; error: { message: string } }, op: ChannelsOp): void => {
    if (result.ok) {
      setStatus(result.data)
      setError(null)
      if (result.data.configured) setToken('')
    } else {
      setError(opError(op, result.error))
    }
  }

  useEffect(() => {
    void window.desktopApi.telegram.getStatus().then((result) => apply(result, 'status'))
  }, [])

  const run = async (op: ChannelsOp, work: () => Promise<{ ok: true; data: TelegramStatus } | { ok: false; error: { message: string } }>): Promise<void> => {
    setBusy(true)
    try {
      apply(await work(), op)
    } finally {
      setBusy(false)
    }
  }

  const remaining = channels.filter(([name]) => name !== 'Telegram')

  return (
    <>
      <div className="panel-section-title"><div><small>{text.channelsEyebrow}</small><h2>{text.channels}</h2></div></div>
      <p className="panel-description">{text.telegramIntro}</p>
      <section className="telegram-setup" data-configured={status?.configured === true}>
        <header>
          <span className="channel-icon"><MessageCircle size={17} /></span>
          <span>
            <strong>Telegram</strong>
            <small>{telegramStateLabel(status, text)}</small>
          </span>
          <em data-state={status?.state ?? 'unconfigured'}>{status?.connected ? text.connected : (status?.state ?? text.telegramNotConfigured)}</em>
        </header>
        {status?.botUsername !== null && status?.botUsername !== undefined && (
          <p className="telegram-bot">@{status.botUsername}</p>
        )}
        {status?.pairingCode !== null && status?.pairingCode !== undefined && (
          <div className="pairing-code">
            <small>{text.telegramPairingHint}</small>
            <strong>{status.pairingCode}</strong>
          </div>
        )}
        {!status?.configured && (
          <label className="settings-field">
            {text.telegramToken}
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              placeholder="123456789:AA..."
              onChange={(event) => setToken(event.target.value)}
            />
          </label>
        )}
        <div className="channel-actions">
          {!status?.configured && (
            <button
              type="button"
              className="small-primary"
              disabled={busy || token.trim().length === 0}
              onClick={() => void run('configure', () => window.desktopApi.telegram.configure({ botToken: token.trim() }))}
            >{text.telegramConnect}</button>
          )}
          {status?.configured && status.pairingRequired && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run('pair', () => window.desktopApi.telegram.startPairing())}
            >{text.telegramNewCode}</button>
          )}
          {status?.configured && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(text.telegramDisconnectConfirm)) return
                void run('disconnect', () => window.desktopApi.telegram.disconnect())
              }}
            >{text.telegramDisconnect}</button>
          )}
        </div>
        {status?.ownerPaired && (
          <div className="telegram-allowlist">
            <h3>{text.telegramAllowlist}</h3>
            {status.allowlist.length === 0 && <small>{text.telegramAllowlistEmpty}</small>}
            {status.allowlist.map((peer) => (
              <div key={`${peer.kind}:${peer.id}`} className="allowlist-row">
                {/* The SAME user/group concept is localized in the add-form picker
                    below (telegramUser/telegramGroup); showing it raw here left this
                    list reading a bare English enum (RULE B / R5). The id is a raw
                    Telegram identifier and stays literal (law 9). */}
                <span>{peer.kind === 'user' ? text.telegramUser : text.telegramGroup} {peer.id}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('allowlist', () => window.desktopApi.telegram.removeAllowlist(peer))}
                >{text.telegramRemove}</button>
              </div>
            ))}
            <div className="allowlist-add">
              <NativeSelect aria-label={text.telegramChatType} value={allowlistKind} onChange={(event) => setAllowlistKind(event.target.value as 'user' | 'group')}>
                <option value="user">{text.telegramUser}</option>
                <option value="group">{text.telegramGroup}</option>
              </NativeSelect>
              <input
                value={allowlistId}
                aria-label={text.telegramChatId}
                placeholder={text.telegramChatId}
                onChange={(event) => setAllowlistId(event.target.value)}
              />
              <button
                type="button"
                disabled={busy || allowlistId.trim().length === 0}
                onClick={() => {
                  const id = allowlistId.trim()
                  setAllowlistId('')
                  void run('allowlist', () => window.desktopApi.telegram.addAllowlist({ kind: allowlistKind, id }))
                }}
              >{text.telegramAdd}</button>
            </div>
          </div>
        )}
        {errorRecord !== null && (
          <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
        )}
      </section>
      <div className="panel-callout">
        <ShieldCheck size={17} />
        <span><strong>{text.channelsClosed}</strong><small>{text.telegramOtherLater}</small></span>
      </div>
      <div className="channel-list">
        {remaining.map(([name, method, Icon]) => (
          <button key={name} type="button" disabled>
            <span className="channel-icon"><Icon size={17} /></span>
            <span><strong>{name}</strong><small>{method}</small></span>
            <em>{text.channelComingLater}</em>
          </button>
        ))}
      </div>
    </>
  )
}

/**
 * The dedicated Computer Use operator model. This choice is the fix for the
 * "the model it's set to use can't see the screen" refusal: the desktop agent
 * uses EXACTLY this model, never a borrowed chat default. The list shows every
 * configured model; a text-only pick is allowed but labelled, because the run
 * reports the real capability error if the provider disagrees.
 */
function OperatorModelField({ text, snapshot, apply }: {
  text: LocalizedText
  snapshot: ComputerUseSnapshot | null
  apply: (result: { ok: true; data: ComputerUseSnapshot } | { ok: false; error: { message: string } }, op: ComputerUseOp) => void
}): React.JSX.Element {
  const [providers, setProviders] = useState<readonly Provider[]>([])
  useEffect(() => {
    const load = (): void => { void window.desktopApi.providers.list().then((result) => { if (result.ok) setProviders(result.data) }) }
    load()
    window.addEventListener('openassist:providers-changed', load)
    return () => window.removeEventListener('openassist:providers-changed', load)
  }, [])
  void snapshot
  // Every enabled+configured provider's default model first, then its catalog.
  const choices = providers.filter((provider) => provider.enabled && provider.configured).flatMap((provider) => {
    const ids = new Set([provider.defaultModel, ...provider.models.map((model) => model.id)].filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    return [...ids].map((id) => ({ ref: `${provider.id}/${id}`, label: `${provider.label} · ${id}` }))
  })
  const current = snapshot?.operatorModel ?? null
  return (
    <div className="settings-field">
      <span><strong>{text.computerUseOperatorModel}</strong></span>
      <NativeSelect
        aria-label={text.computerUseOperatorModel}
        value={current ?? ''}
        onChange={(event) => {
          const ref = event.target.value
          void window.desktopApi.computerUse.updateSettings({ operatorModel: ref === '' ? null : ref }).then((result) => apply(result, 'settings'))
        }}
      >
        <option value="">{choices.length === 0 ? text.computerUseOperatorNone : text.computerUseOperatorChoose}</option>
        {choices.map((choice) => (
          <option key={choice.ref} value={choice.ref}>{choice.label}</option>
        ))}
      </NativeSelect>
      <small>{text.computerUseOperatorHint}</small>
    </div>
  )
}

function ComputerUseSettings({ text }: { text: LocalizedText }): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<ComputerUseSnapshot | null>(null)
  const [frame, setFrame] = useState<{ pngBase64: string | null; width: number; height: number; capturedAt: number | null } | null>(null)
  const [previewFrame, setPreviewFrame] = useState<{ pngBase64: string | null; width: number; height: number; capturedAt: number | null } | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [guidance, setGuidance] = useState('')
  const [guidanceSent, setGuidanceSent] = useState(false)
  const [task, setTask] = useState('')
  const [taskMinutes, setTaskMinutes] = useState(10)
  const [taskSteps, setTaskSteps] = useState(80)
  const [error, setError] = useState<OpError<ComputerUseOp> | null>(null)
  const [note, setNote] = useState('')
  const [noteSaved, setNoteSaved] = useState(false)
  const [noteLoaded, setNoteLoaded] = useState(false)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : computerUseErrorToSx(error, text)

  useEffect(() => {
    const refresh = async (): Promise<void> => {
      const [status, view] = await Promise.all([
        window.desktopApi.computerUse.getStatus(),
        window.desktopApi.computerUse.getView()
      ])
      if (status.ok) setSnapshot(status.data)
      if (view.ok) setFrame(view.data)
    }
    void refresh()
    const unsubscribe = window.desktopApi.computerUse.onEvent((event) => {
      if (event.type === 'status') {
        setSnapshot(event.snapshot)
        if (event.snapshot.state !== 'idle' && event.snapshot.state !== 'disabled') void window.desktopApi.computerUse.getView().then((result) => {
          if (result.ok) setFrame(result.data)
        })
      }
    })
    return unsubscribe
  }, [])

  // Seed the standing-note editor once from the persisted value, then leave it
  // under the user's control so their typing is never clobbered by a refresh.
  useEffect(() => {
    if (!noteLoaded && snapshot !== null) {
      setNote(snapshot.standingNote)
      setNoteLoaded(true)
    }
  }, [snapshot, noteLoaded])

  const apply = (result: { ok: true; data: ComputerUseSnapshot } | { ok: false; error: { message: string } }, op: ComputerUseOp): void => {
    if (result.ok) {
      setSnapshot(result.data)
      setError(null)
    } else {
      setError(opError(op, result.error))
    }
  }

  const running = snapshot != null && ['running', 'planning', 'paused', 'awaiting_user', 'recovering', 'consent'].includes(snapshot.state)

  const previewScreen = (): void => {
    setPreviewBusy(true)
    void window.desktopApi.computerUse.previewScreen().then((result) => {
      setPreviewBusy(false)
      if (result.ok) setPreviewFrame(result.data)
      else setError(opError('view', result.error))
    })
  }

  const sendGuidance = (): void => {
    const trimmed = guidance.trim()
    if (trimmed.length === 0) return
    void window.desktopApi.computerUse.guide({ text: trimmed }).then((result) => {
      if (result.ok) {
        setGuidance('')
        setGuidanceSent(true)
        window.setTimeout(() => setGuidanceSent(false), 2_500)
      } else setError(opError('guide', result.error))
    })
  }

  return (
    <>
      <p>{text.computerUseIntro}</p>
      <OperatorModelField text={text} snapshot={snapshot} apply={apply} />
      <div className="toggle-row">
        <span><LockKeyhole size={16} />{text.computerUseMaster}</span>
        <button
          role="switch"
          aria-label={text.computerUseMaster}
          aria-checked={snapshot?.enabled === true}
          data-active={snapshot?.enabled === true}
          disabled={snapshot === null}
          onClick={() => {
            const next = snapshot?.enabled !== true
            void window.desktopApi.computerUse.updateSettings({ enabled: next }).then((result) => apply(result, 'settings'))
          }}
        ><i /></button>
      </div>
      <div className="setting-row"><span><strong>{text.computerUseStop}</strong><small>{text.computerUseStopHint}</small></span><span className="kbd-pair"><kbd>Esc</kbd><kbd>F4</kbd></span></div>
      <div className="settings-field">
        <span><strong>{text.computerUsePreview}</strong></span>
        <div className="channel-actions">
          <button
            type="button"
            disabled={snapshot?.enabled !== true || previewBusy}
            onClick={previewScreen}
          >{previewBusy ? text.computerUsePreviewBusy : text.computerUsePreview}</button>
        </div>
        <small>{text.computerUsePreviewHint}</small>
        {previewFrame?.pngBase64 !== null && previewFrame?.pngBase64 !== undefined && (
          <div className="computer-use-frame" aria-label={text.computerUseFrameLabel}>
            <img src={`data:image/png;base64,${previewFrame.pngBase64}`} alt={text.computerUseFrameAlt} />
          </div>
        )}
      </div>
      {frame?.pngBase64 !== null && frame?.pngBase64 !== undefined && <div className="computer-use-frame" aria-label={text.computerUseFrameLabel}><img src={`data:image/png;base64,${frame.pngBase64}`} alt={text.computerUseFrameAlt} /></div>}
      <div className="setting-row">
        <span><strong>{text.computerUseState}</strong><small>{snapshot?.currentAction ?? snapshot?.state ?? text.computerUseIdle}</small></span>
        <em>{snapshot?.platformSupported === false ? text.computerUseWindowsOnly : `${snapshot?.step ?? 0}/${snapshot?.maxSteps ?? 40}`}</em>
      </div>
      <div className="settings-field">
        <span><strong>{text.computerUseAutonomy}</strong></span>
        <div className="autonomy-picker" role="radiogroup" aria-label={text.computerUseAutonomy}>
          {[0, 1, 2, 3].map((level) => (
            <button
              key={level}
              type="button"
              role="radio"
              data-level={level}
              aria-checked={(snapshot?.autonomyLevel ?? 0) === level}
              data-active={(snapshot?.autonomyLevel ?? 0) === level}
              disabled={snapshot?.enabled !== true || running}
              onClick={() => void window.desktopApi.computerUse.updateSettings({ autonomyLevel: level }).then((result) => apply(result, 'settings'))}
            >
              {level === 0
                ? text.computerUseAutonomy0
                : level === 1
                  ? text.computerUseAutonomy1
                  : level === 2
                    ? text.computerUseAutonomy2
                    : text.computerUseAutonomy3}
            </button>
          ))}
        </div>
        <small>{text.computerUseAutonomyHint}</small>
      </div>
      <div className="settings-field">
        <span><strong>{text.computerUseApps}</strong></span>
        <div className="autonomy-picker" role="radiogroup" aria-label={text.computerUseApps}>
          {(['all', 'ask'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={(snapshot?.appAccessMode ?? 'all') === mode}
              data-active={(snapshot?.appAccessMode ?? 'all') === mode}
              disabled={snapshot?.enabled !== true || running}
              onClick={() => void window.desktopApi.computerUse.updateSettings({ appAccessMode: mode }).then((result) => apply(result, 'settings'))}
            >
              {mode === 'all' ? text.computerUseAppsAll : text.computerUseAppsAsk}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-field">
        <span><strong>{text.computerUseNote}</strong></span>
        <textarea
          className="standing-note"
          value={note}
          aria-label={text.computerUseNote}
          placeholder={text.computerUseNotePlaceholder}
          disabled={snapshot?.enabled !== true}
          rows={3}
          onChange={(event) => {
            setNote(event.target.value)
            setNoteSaved(false)
          }}
        />
        <div className="channel-actions">
          <button
            type="button"
            disabled={snapshot?.enabled !== true || note === (snapshot?.standingNote ?? '')}
            onClick={() => void window.desktopApi.computerUse.updateSettings({ standingNote: note }).then((result) => {
              apply(result, 'settings')
              if (result.ok) setNoteSaved(true)
            })}
          >{noteSaved ? text.computerUseNoteSaved : text.computerUseSaveNote}</button>
          {noteSaved && <span className="visually-hidden" role="status" aria-live="polite">{text.computerUseNoteSaved}</span>}
        </div>
        <small>{text.computerUseNoteHint}</small>
      </div>
      <label className="settings-field">
        {text.computerUseTask}
        <input
          value={task}
          placeholder={text.computerUseTaskHint}
          disabled={snapshot?.enabled !== true || running}
          onChange={(event) => setTask(event.target.value)}
        />
      </label>
      <div className="settings-field">
        <label>Task time limit (minutes)<input type="number" min={1} max={MAX_DESKTOP_SESSION_MINUTES} value={taskMinutes} disabled={running} onChange={(event) => setTaskMinutes(Math.max(1, Math.min(MAX_DESKTOP_SESSION_MINUTES, Number(event.target.value) || 1)))} /></label>
        <label>Maximum action steps<input type="number" min={1} max={200} value={taskSteps} disabled={running} onChange={(event) => setTaskSteps(Math.max(1, Math.min(200, Number(event.target.value) || 1)))} /></label>
        <small>Primary screen only. Screen sharing and app actions still require your selected permissions. Stop, Esc or F4 cancels immediately.</small>
      </div>
      <div className="channel-actions">
        <button
          type="button"
          className="small-primary"
          disabled={snapshot?.enabled !== true || running || task.trim().length === 0}
          onClick={() => void window.desktopApi.computerUse.start({ task: task.trim(), maxDurationMs: taskMinutes * 60_000, maxSteps: taskSteps }).then((result) => apply(result, 'start'))}
        >{text.computerUseStart}</button>
        <button
          type="button"
          disabled={!running}
          onClick={() => void window.desktopApi.computerUse.control({ action: snapshot?.state === 'paused' ? 'resume' : 'pause' }).then((result) => apply(result, 'control'))}
        >{snapshot?.state === 'paused' ? text.computerUseResume : text.computerUsePause}</button>
        <button
          type="button"
          disabled={!running}
          onClick={() => void window.desktopApi.computerUse.control({ action: 'stop' }).then((result) => apply(result, 'control'))}
        >{text.computerUseAbort}</button>
      </div>
      {running && (
        <div className="settings-field">
          <span><strong>{text.computerUseGuideLabel}</strong></span>
          <div className="channel-actions">
            <input
              value={guidance}
              aria-label={text.computerUseGuideLabel}
              placeholder={text.computerUseGuidePlaceholder}
              onChange={(event) => setGuidance(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') sendGuidance() }}
            />
            <button type="button" disabled={guidance.trim().length === 0} onClick={sendGuidance}>{text.computerUseGuideSend}</button>
          </div>
          <small role="status">{guidanceSent ? text.computerUseGuideSent : text.computerUseGuideHint}</small>
        </div>
      )}
      {snapshot?.summary !== null && snapshot?.summary !== undefined && <small>{snapshot.summary}</small>}
      {errorRecord !== null && (
        <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
      )}
      <ComputerUseEngine text={text} />
    </>
  )
}

/**
 * What the engine can reach, what is locked, and what it has learned.
 *
 * Read-only on purpose. The heavy capabilities depend on software that may or
 * may not be installed, and the point of showing this is to stop a user (or the
 * agent) planning around a capability that is not there — so every row states
 * the measurement and, when something is missing, the exact command that fixes
 * it. Nothing here is inferred or rounded up to "probably fine".
 */
function ComputerUseEngine({ text }: { text: LocalizedText }): React.JSX.Element {
  const [report, setReport] = useState<ComputerUseEngineReport | null>(null)
  const [error, setError] = useState<OpError<ComputerUseOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : computerUseErrorToSx(error, text)

  useEffect(() => {
    void window.desktopApi.computerUse.getEngineReport().then((result) => {
      if (result.ok) setReport(result.data)
      else setError(opError('report', result.error))
    })
  }, [])

  return (
    <div className="engine-report">
      <h4><Gauge size={15} /> {text.computerUseEngineTitle}</h4>
      <p className="engine-intro">{text.computerUseEngineIntro}</p>
      {errorRecord !== null && (
        <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
      )}
      {report !== null && (
        <>
          <div className="engine-tier">
            <span>{text.computerUseEngineTier}</span>
            <strong>{report.unlocked ? text.computerUseEngineUnlocked : text.computerUseEngineLocked}</strong>
            <small>{report.reason}</small>
          </div>
          <ul className="engine-capabilities">
            {report.capabilities.map((capability) => (
              <li key={capability.family} className={capability.available ? 'engine-ok' : 'engine-off'}>
                <span className="engine-family">
                  {capability.family}
                  <em>{capability.available ? text.computerUseEngineAvailable : text.computerUseEngineUnavailable}</em>
                </span>
                {/* The note is the useful half: it names versions found, or the
                    exact command that installs the missing piece. */}
                <small>{capability.note}</small>
              </li>
            ))}
          </ul>
          {report.lockedTools.length > 0 && (
            <details className="engine-locked">
              <summary>{text.computerUseEngineLockedTools} ({report.lockedTools.length})</summary>
              <p>{report.lockedTools.join(', ')}</p>
            </details>
          )}
          <div className="engine-skills">
            <strong>{text.computerUseEngineSkills}</strong>
            {report.skills.length === 0
              ? <small>{text.computerUseEngineNoSkills}</small>
              : (
                <ul>
                  {report.skills.map((skill) => (
                    <li key={skill.id}>
                      <span>{skill.name}</span>
                      <em>
                        {skillStatusLabel(skill.status, text)} · {text.computerUseEngineConfidence} {skill.confidence.toFixed(2)} ·{' '}
                        {skill.trialCount} {text.computerUseEngineTrials}
                      </em>
                      <button
                        type="button"
                        className="skill-forget"
                        title={text.computerUseEngineForget}
                        aria-label={`${text.computerUseEngineForget}: ${skill.name}`}
                        onClick={() => void window.desktopApi.computerUse.forgetSkill({ skillId: skill.id }).then((result) => {
                          if (result.ok) setReport(result.data)
                        })}
                      >{text.computerUseEngineForget}</button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
          {/* Egress is rendered from the ledger's OWN sentences, not from the
              counts. The ledger writes "your screen content was sent" in words
              a non-engineer reads plainly; re-composing that here from numbers
              would let the UI state a softer version of the same fact, and the
              renderer has no way to know which phrasing is the honest one. */}
          <div className="engine-egress" data-screen-left={report.egress.screenLeftMachine ? 'yes' : 'no'}>
            <strong>{text.computerUseEgressTitle}</strong>
            <p className="engine-intro">{text.computerUseEgressIntro}</p>
            {report.egress.lines.map((line) => (
              <small key={line}>{line}</small>
            ))}
            {report.egress.screenLeftMachine && (
              <small className="engine-warning">
                {text.computerUseEgressScreen}
                {report.egress.totalImages > 0 && ` · ${report.egress.totalImages} ${text.computerUseEgressImages}`}
              </small>
            )}
            {report.egress.anyEgress && !report.egress.screenLeftMachine && (
              <small>{text.computerUseEgressNoScreen}</small>
            )}
            {/* Telemetry is asserted on its own, because "off by default" is a
                product promise and a user must be able to check it rather than
                trust it. The check is against the ledger, not the setting. */}
            {report.egress.byCategory.every((row) => row.category !== 'telemetry') && (
              <small>{text.computerUseEgressTelemetryOff}</small>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function ApplicationSettings({ text, about = false, permissions }: { text: LocalizedText; about?: boolean; permissions?: React.ReactNode }): React.JSX.Element {
  const language = useShellStore((state) => state.language)
  const themePreference = useShellStore((state) => state.themePreference)
  const setThemePreference = useShellStore((state) => state.setThemePreference)
  const toggleLanguage = useShellStore((state) => state.toggleLanguage)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [info, setInfo] = useState<{ version: string } | null>(null)
  const [updateMessage, setUpdateMessage] = useState<string | null>(null)
  const [resetValue, setResetValue] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    void window.desktopApi.app.getSettings().then((result) => { if (result.ok) setSettings(result.data) })
    void window.desktopApi.app.getInfo().then((result) => { if (result.ok) setInfo(result.data) })
  }, [])

  const patch = async (next: Partial<AppSettings>): Promise<void> => {
    const result = await window.desktopApi.app.updateSettings(next)
    if (result.ok) {
      setSettings(result.data)
      window.dispatchEvent(new Event('openassist:settings-changed'))
    }
  }

  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [category, setCategory] = useState('models')
  const categories = [
    ['models', text.settingsModels], ['computer', text.computerUseTitle], ['agent', text.settingsAgent],
    ['account', text.settingsAccount], ['appearance', text.settingsAppearance], ['notifications', text.settingsNotifications],
    ['permissions', text.settingsPermissions], ['advanced', text.settingsAdvanced]
  ] as const

  return (
    <div className="settings-groups">
      {about ? (<>      <section>
        <h3>{text.settingsAbout}</h3>
        <div className="setting-row"><span><strong>SXCLAW</strong><small>v{info?.version ?? '—'}</small></span></div>
        <button
          className="setting-link"
          disabled={checkingUpdate} aria-busy={checkingUpdate}
          onClick={() => {
            setCheckingUpdate(true)
            setUpdateMessage(text.settingsCheckingUpdate)
            void window.desktopApi.app.checkUpdates().then((result) => {
              setUpdateMessage(result.ok ? result.data.message : result.error.message)
              window.dispatchEvent(new Event('sxclaw:update-checked'))
            }).catch(() => setUpdateMessage(text.authGenericError)).finally(() => setCheckingUpdate(false))
          }}
        ><RefreshCw className={checkingUpdate ? 'spin' : undefined} size={16} aria-hidden="true" /><span><strong>{text.checkUpdates}</strong><small>{text.settingsUpdatesHint}</small></span></button>
        {updateMessage !== null && <small role="status" aria-live="polite">{updateMessage}</small>}
        {notice !== null && <small role="status" aria-live="polite">{notice}</small>}
        <p className="made-by">Made with ❤️ by Siddharth</p>
      </section>
</>) : <>
      <nav className="settings-categories" aria-label={text.settings}>
        {categories.map(([id,label]) => <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>{label}</button>)}
      </nav>
      {category === 'models' && <>
      <ProviderSettings text={text} />
      <SearchProviderSettings text={text} />
      </>}
      {category === 'computer' && <>
      <section>
        <h3><ShieldCheck size={15} /> {text.computerUseTitle}</h3>
        <ComputerUseSettings text={text} />
      </section>
      </>}
      {category === 'agent' && <>
      <section>
        <h3><Bot size={15} /> {text.settingsAgent}</h3>
        <p className="panel-description">{text.settingsAgentIntro}</p>
        <div className="settings-field">
          <span><strong>{text.agentVerbosity}</strong></span>
          <div className="autonomy-picker" role="radiogroup" aria-label={text.agentVerbosity}>
            {(['concise', 'standard', 'detailed'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={(settings?.agentVerbosity ?? 'standard') === value}
                data-active={(settings?.agentVerbosity ?? 'standard') === value}
                disabled={settings === null}
                onClick={() => void patch({ agentVerbosity: value })}
              >
                {value === 'concise' ? text.agentVerbosityConcise : value === 'standard' ? text.agentVerbosityStandard : text.agentVerbosityDetailed}
              </button>
            ))}
          </div>
          <small>{text.agentVerbosityHint}</small>
        </div>
        <div className="settings-field">
          <span><strong>{text.agentClarify}</strong></span>
          <div className="autonomy-picker" role="radiogroup" aria-label={text.agentClarify}>
            {(['rarely', 'whenUnsure', 'often'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={(settings?.agentClarify ?? 'whenUnsure') === value}
                data-active={(settings?.agentClarify ?? 'whenUnsure') === value}
                disabled={settings === null}
                onClick={() => void patch({ agentClarify: value })}
              >
                {value === 'rarely' ? text.agentClarifyRarely : value === 'whenUnsure' ? text.agentClarifyWhenUnsure : text.agentClarifyOften}
              </button>
            ))}
          </div>
          <small>{text.agentClarifyHint}</small>
        </div>
        <div className="settings-field">
          <span><strong>{text.agentVerification}</strong></span>
          <div className="autonomy-picker" role="radiogroup" aria-label={text.agentVerification}>
            {(['basic', 'thorough'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={(settings?.agentVerification ?? 'thorough') === value}
                data-active={(settings?.agentVerification ?? 'thorough') === value}
                disabled={settings === null}
                onClick={() => void patch({ agentVerification: value })}
              >
                {value === 'basic' ? text.agentVerificationBasic : text.agentVerificationThorough}
              </button>
            ))}
          </div>
          <small>{text.agentVerificationHint}</small>
        </div>
        {/* §29 "per-setting reset": restore only this section to the shipped defaults. */}
        <div className="settings-field">
          <button
            type="button"
            className="code-secondary-button"
            disabled={settings === null}
            onClick={() => {
              void patch({
                agentVerbosity: defaultAppSettings.agentVerbosity,
                agentClarify: defaultAppSettings.agentClarify,
                agentVerification: defaultAppSettings.agentVerification
              }).then(() => setNotice(text.settingsResetAgentDone))
            }}
          >
            {text.settingsResetAgent}
          </button>
          {notice === text.settingsResetAgentDone && (
            <small className="visually-hidden" aria-live="polite">{notice}</small>
          )}
        </div>
      </section>
      </>}
      {category === 'account' && <>
      <section>
        <h3><Settings2 size={15} /> {text.settingsAccount}</h3>
        <label className="settings-field">
          {text.displayName}
          <input
            value={settings?.displayName ?? ''}
            onChange={(event) => setSettings((current) => current === null ? current : { ...current, displayName: event.target.value })}
            onBlur={() => { if (settings) void patch({ displayName: settings.displayName }) }}
          />
        </label>
        <label className="schedule-checkbox">
          <input
            type="checkbox"
            checked={settings?.launchAtLogin ?? false}
            onChange={(event) => void patch({ launchAtLogin: event.target.checked })}
          />
          {text.launchAtLogin}
        </label>
      </section>
      </>}
      {category === 'appearance' && <>
      <section>
        <h3>{text.settingsAppearance}</h3>
        <div className="settings-field">
          <span id="settings-theme-label">{text.settingsTheme}</span>
          {/* Reference appearance row: the SAME three values as the previous select,
              now a segmented sun/moon/monitor control (§9 component consistency). */}
          <div className="theme-segmented" role="radiogroup" aria-labelledby="settings-theme-label">
            {([
              ['light', text.statusThemeLight, Sun],
              ['dark', text.statusThemeDark, Moon],
              ['system', text.settingsThemeSystem, Monitor]
            ] as const).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={themePreference === value}
                data-active={themePreference === value}
                aria-label={label}
                title={label}
                tabIndex={themePreference === value ? 0 : -1}
                onClick={() => setThemePreference(value)}
              >
                <Icon size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <button className="setting-link" onClick={toggleLanguage}><span><strong>{text.railLanguage}</strong><small>{language === 'en' ? 'English' : 'हिन्दी'}</small></span></button>
        <label className="settings-field">
          {text.fontSize}
          <NativeSelect value={settings?.fontSize ?? 'm'} onChange={(event) => void patch({ fontSize: event.target.value as AppSettings['fontSize'] })}>
            <option value="s">{text.settingsFontSmall}</option>
            <option value="m">{text.settingsFontMedium}</option>
            <option value="l">{text.settingsFontLarge}</option>
          </NativeSelect>
        </label>
        <label className="settings-field">
          {text.chatDensity}
          <NativeSelect value={settings?.chatDensity ?? 'comfortable'} onChange={(event) => void patch({ chatDensity: event.target.value as AppSettings['chatDensity'] })}>
            <option value="comfortable">{text.settingsDensityComfortable}</option>
            <option value="compact">{text.settingsDensityCompact}</option>
          </NativeSelect>
        </label>
        <label className="settings-field">
          {text.settingsMotion}
          <NativeSelect value={settings?.motionPreference ?? 'system'} onChange={(event) => void patch({ motionPreference: event.target.value as AppSettings['motionPreference'] })}>
            <option value="system">{text.settingsMotionSystem}</option>
            <option value="full">{text.settingsMotionFull}</option>
            <option value="reduced">{text.settingsMotionReduced}</option>
          </NativeSelect>
        </label>
      </section>
      </>}
      {category === 'notifications' && <>
      <section>
        <h3>{text.settingsNotifications}</h3>
        <label className="schedule-checkbox">
          <input type="checkbox" checked={settings?.notificationsEnabled ?? true} onChange={(event) => void patch({ notificationsEnabled: event.target.checked })} />
          {text.settingsEnableNotifications}
        </label>
        <label className="schedule-checkbox">
          <input type="checkbox" checked={settings?.notifyScheduleCompleted ?? true} onChange={(event) => void patch({ notifyScheduleCompleted: event.target.checked })} />
          {text.settingsNotifyCompleted}
        </label>
        <label className="schedule-checkbox">
          <input type="checkbox" checked={settings?.notifyScheduleFailed ?? true} onChange={(event) => void patch({ notifyScheduleFailed: event.target.checked })} />
          {text.settingsNotifyFailed}
        </label>
        <label className="schedule-checkbox">
          <input type="checkbox" checked={settings?.quietHoursEnabled ?? false} onChange={(event) => void patch({ quietHoursEnabled: event.target.checked })} />
          {text.settingsQuietHours}
        </label>
        {(settings?.quietHoursEnabled ?? false) && (
          <div className="quiet-hours-range">
            <label className="settings-field">
              {text.settingsQuietHoursFrom}
              <input
                type="time"
                value={settings?.quietHoursFrom ?? '22:00'}
                onChange={(event) => { if (event.target.value !== '') void patch({ quietHoursFrom: event.target.value }) }}
              />
            </label>
            <label className="settings-field">
              {text.settingsQuietHoursTo}
              <input
                type="time"
                value={settings?.quietHoursTo ?? '07:00'}
                onChange={(event) => { if (event.target.value !== '') void patch({ quietHoursTo: event.target.value }) }}
              />
            </label>
          </div>
        )}
        <small>{text.settingsQuietHoursHint}</small>
      </section>
      </>}
      {category === 'advanced' && <>
      <section>
        <h3>{text.settingsAdvanced}</h3>
        <button className="setting-link" onClick={() => void window.desktopApi.app.openLogs()}><span><strong>{text.openLogs}</strong><small>{text.settingsLogsHint}</small></span></button>
        <button className="setting-link" onClick={() => void window.desktopApi.app.exportLogs()}><span><strong>{text.exportLogs}</strong><small>{text.settingsExportLogsHint}</small></span></button>
        <p>{text.resetConfirmHint}</p>
        <div className="reset-row">
          <input value={resetValue} onChange={(event) => setResetValue(event.target.value)} placeholder="RESET" aria-label={text.resetConfirmHint} />
          <button
            className="danger-button"
            disabled={resetValue !== 'RESET'}
            onClick={() => {
              void window.desktopApi.app.reset({ confirmation: 'RESET' }).then((result) => {
                setNotice(result.ok ? text.settingsResetDone : result.error.message)
                setResetValue('')
              })
            }}
          >{text.resetApp}</button>
        </div>
      </section>
      </>}
      {category === 'permissions' && permissions}
      </>}
      <section className="danger-note"><KeyRound size={16} /><span><strong>{text.settingsKeysLocal}</strong><small>{text.settingsKeysLocalHint}</small></span></section>
    </div>
  )
}
