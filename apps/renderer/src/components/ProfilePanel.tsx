import type { AuthStatus, ProfileAccent, ProfileInterest, UserProfile } from '@openassist/shared-contracts'
import {
  AtSign,
  BadgeCheck,
  Braces,
  Brain,
  Briefcase,
  Cake,
  Check,
  Database,
  Loader2,
  LogOut,
  type LucideIcon,
  Palette,
  PenLine,
  Plug,
  Sparkles,
  Telescope,
  UserRound,
  Workflow
} from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { profileErrorToSx, type ProfileOp } from './settingsErrorModel'
import { authErrorText, EMAIL_RESEND_COOLDOWN_SECONDS, isRateLimited } from '../auth-messages'
import { ACCENT_OPTIONS, accentByKey, applyAccent } from '../accent'
import { fill } from '../fill-template'
import { useCooldown } from '../useCooldown'

type LocalizedText = Record<keyof typeof en, string>

/**
 * The interest catalogue shared by onboarding and the profile editor. Kept in
 * one place so the label and icon for each interest never drift between the two
 * surfaces. The `id`s match `profileInterestSchema` exactly. `labelKey` resolves
 * against the active locale so both surfaces render the localized name.
 */
export const INTEREST_OPTIONS: ReadonlyArray<{ id: ProfileInterest; labelKey: keyof typeof en; icon: LucideIcon }> = [
  { id: 'coding', labelKey: 'interestCoding', icon: Braces },
  { id: 'ai', labelKey: 'interestAi', icon: Brain },
  { id: 'apis', labelKey: 'interestApis', icon: Plug },
  { id: 'automation', labelKey: 'interestAutomation', icon: Workflow },
  { id: 'design', labelKey: 'interestDesign', icon: Palette },
  { id: 'research', labelKey: 'interestResearch', icon: Telescope },
  { id: 'writing', labelKey: 'interestWriting', icon: PenLine },
  { id: 'data', labelKey: 'interestData', icon: Database },
  { id: 'business', labelKey: 'interestBusiness', icon: Briefcase },
  { id: 'other', labelKey: 'interestOther', icon: Sparkles }
]

const INTEREST_LABEL = new Map(INTEREST_OPTIONS.map((option) => [option.id, option.labelKey]))

/** Whole years from a `YYYY-MM-DD` string, or null if unparseable/future. */
export function ageFromDateOfBirth(dob: string | null): number | null {
  if (dob === null) return null
  const parts = dob.split('-').map((value) => Number.parseInt(value, 10))
  const [year, month, day] = parts
  if (year === undefined || month === undefined || day === undefined) return null
  const birth = new Date(year, month - 1, day)
  if (Number.isNaN(birth.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - year
  const hadBirthday = now.getMonth() + 1 > month || (now.getMonth() + 1 === month && now.getDate() >= day)
  if (!hadBirthday) age -= 1
  return age >= 0 && age < 130 ? age : null
}

/**
 * Up to two uppercase initials from a display name, for the monogram shown when
 * there is no avatar image (local accounts). Falls back to empty so the caller
 * can render its generic glyph instead.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter((word) => word.length > 0)
  if (words.length === 0) return ''
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : ''
  return (first + last).toUpperCase()
}

interface ProfilePanelProps {
  readonly auth: AuthStatus | undefined
  readonly text: LocalizedText
}

/**
 * The profile surface in the right sidebar. Reads the on-device profile, shows
 * the signed-in identity (or a local-only badge), and lets the user edit their
 * display name, date of birth, headline, and interests inline. Everything here
 * is local — editing never touches Supabase.
 */
export function ProfilePanel({ auth, text }: ProfilePanelProps): React.JSX.Element {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [headline, setHeadline] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [interests, setInterests] = useState<ProfileInterest[]>([])
  const [accent, setAccent] = useState<ProfileAccent>('volt')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<OpError<ProfileOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : profileErrorToSx(error, text)

  const hydrate = useCallback((next: UserProfile): void => {
    setProfile(next)
    setDisplayName(next.displayName)
    setHeadline(next.headline ?? '')
    setDateOfBirth(next.dateOfBirth ?? '')
    setInterests([...next.interests])
    setAccent(next.accent)
    // Keep the live app skin in step with the stored choice whenever the panel
    // hydrates — harmless if the startup gate already applied it (idempotent).
    applyAccent(next.accent)
  }, [])

  const ownerId = auth?.state === 'signed-in' ? auth.user.id : null
  useEffect(() => {
    let active = true
    setEditing(false)
    setProfile(null)
    void window.desktopApi.profile.get().then((result) => {
      if (!active) return
      if (result.ok) {
        if (result.ownerId === undefined || result.ownerId === ownerId) hydrate(result.data)
      }
      else setError(opError('load', result.error))
    })
    return () => { active = false }
  }, [hydrate, ownerId])

  const saveProfile = async (): Promise<void> => {
    if (!profile || saving || !displayName.trim()) return
    setSaving(true)
    try {
    const result = await window.desktopApi.profile.update({
      expectedUserId: ownerId,
      displayName: displayName.trim(), headline: headline.trim() || null,
      dateOfBirth: dateOfBirth || null, interests, accent
    })
    if (result.ok) {
      hydrate(result.data)
      window.dispatchEvent(new Event('sxclaw:profile-saved'))
      setEditing(false)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 1600)
      setError(null)
    } else {
      setError(opError('save', result.error))
    }
    } finally { setSaving(false) }
  }

  const toggleInterest = (id: ProfileInterest): void => {
    const next = interests.includes(id) ? interests.filter((value) => value !== id) : [...interests, id]
    setInterests(next)

  }

  // Picking an accent re-skins the app instantly (optimistic) and persists it;
  // if the write fails the error surfaces and the next hydrate corrects the skin.
  const chooseAccent = (id: ProfileAccent): void => {
    setAccent(id)

  }

  // Left/Right/Up/Down rove the swatches like native radios (moving selects, and
  // wraps at the ends); Home/End jump to the first/last. Selecting applies the
  // accent as it moves so the whole app previews live under the keyboard.
  const onAccentKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const nextAccent = accentByKey(event.key, accent)
    if (nextAccent === null) return
    event.preventDefault()
    chooseAccent(nextAccent)
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-accent-id="${nextAccent}"]`)?.focus()
  }

  const signedIn = auth?.state === 'signed-in'
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)
  const avatarUrl = signedIn && auth.user.avatarUrl !== failedAvatar ? auth.user.avatarUrl : null
  const email = signedIn ? auth.user.email : null
  const age = ageFromDateOfBirth(profile?.dateOfBirth ?? null)
  const initials = initialsOf(profile?.displayName ?? displayName)

  // A gentle "how filled-in is this profile" signal over the four enriching
  // fields (a customized name, a headline, a birth date, at least one interest).
  // Derived, never stored — it just nudges and celebrates completion.
  const completionParts = [
    (profile?.displayName ?? '').trim().length > 0 && (profile?.displayName ?? '') !== text.profDefaultName,
    (profile?.headline ?? '').trim().length > 0,
    (profile?.dateOfBirth ?? '').length > 0,
    (profile?.interests.length ?? 0) > 0
  ]
  const completed = completionParts.filter(Boolean).length
  const completionPct = Math.round((completed / completionParts.length) * 100)

  return <>
    <div className="panel-section-title">
      <div><small>{text.profEyebrow}</small><h2>{text.profTitle}</h2></div>
      {saved && <span className="profile-saved" role="status" aria-live="polite"><Check size={13} /> {text.profSaved}</span>}
    </div>

    <section className="profile-hero">
      <div className="profile-hero-banner" aria-hidden />
      <div className="profile-hero-body">
        <div className="profile-avatar">
          {avatarUrl !== null && avatarUrl !== undefined
            ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailedAvatar(avatarUrl)} />
            : initials.length > 0
              ? <span className="profile-monogram">{initials}</span>
              : <UserRound size={30} />}
        </div>
        <div className="profile-identity-copy">
          <strong>{profile?.displayName ?? text.profDefaultName}</strong>
          {profile?.headline ? <span className="profile-headline">{profile.headline}</span> : null}
          <small>
            {signedIn
              ? <><BadgeCheck size={13} /> {email ?? text.profSignedInGoogle}</>
              : text.profLocalAccount}
            {age !== null ? ` · ${fill(text.profAgeYrs, { age: String(age) })}` : ''}
          </small>
        </div>
      </div>
      <div className="profile-completion">
        <div className="profile-completion-head">
          <span>{completionPct >= 100 ? text.profCompletionDone : fill(text.profCompletion, { percent: String(completionPct) })}</span>
          {completionPct >= 100 ? <Sparkles size={12} aria-hidden /> : null}
        </div>
        <div
          className="profile-meter"
          role="progressbar"
          aria-label={text.profCompletionLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={completionPct}
        >
          <span className="profile-meter-fill" style={{ width: `${completionPct}%` }} />
        </div>
      </div>
    </section>

    {!editing && profile && <div className="profile-overview">
      <dl className="profile-facts">
        <dt>{text.profDisplayName}</dt><dd>{profile.displayName}</dd>
        {profile.headline && <><dt>{text.profHeadline}</dt><dd>{profile.headline}</dd></>}
        {profile.dateOfBirth && <><dt>{text.profDob}</dt><dd>{profile.dateOfBirth}</dd></>}
        <dt>{text.profInterestsQuestion}</dt><dd>{profile.interests.map(id => text[INTEREST_LABEL.get(id)!]).join(' · ') || '—'}</dd></dl>
      <button className="secondary-button" onClick={() => setEditing(true)}><PenLine size={15}/>{text.profEditProfile}</button>
    </div>}
    {editing && <fieldset className="profile-edit-form" disabled={saving}>
    <legend>{text.profEditProfile}</legend>
    <section className="profile-appearance">
      <span className="section-label profile-appearance-label"><Palette size={13} /> {text.profAppearance}</span>
      <p className="panel-description">{text.profAccentHint}</p>
      <div className="accent-row" role="radiogroup" aria-label={text.profAccentLabel} onKeyDown={onAccentKeyDown}>
        {ACCENT_OPTIONS.map((option) => {
          const active = option.id === accent
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={text[option.labelKey]}
              title={text[option.labelKey]}
              data-accent-id={option.id}
              data-active={active}
              tabIndex={active ? 0 : -1}
              className="accent-swatch"
              style={{ background: option.swatch }}
              onClick={() => chooseAccent(option.id)}
            >
              {active ? <Check size={13} aria-hidden /> : null}
            </button>
          )
        })}
      </div>
    </section>

    <section className="profile-fields">
      <label className="profile-field">
        <span>{text.profDisplayName}</span>
        <input
          value={displayName}
          maxLength={80}
          onChange={(event) => setDisplayName(event.target.value)}
          placeholder={text.profDisplayNamePlaceholder}
        />
      </label>

      <label className="profile-field">
        <span>{text.profHeadline} <em>{text.profOptional}</em></span>
        <input
          value={headline}
          maxLength={120}
          onChange={(event) => setHeadline(event.target.value)}
          placeholder={text.profHeadlinePlaceholder}
        />
      </label>

      <label className="profile-field">
        <span><Cake size={13} /> {text.profDob} <em>{text.profOptional}</em></span>
        <input
          type="date"
          value={dateOfBirth}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(event) => {
            setDateOfBirth(event.target.value)
          }}
        />
      </label>
    </section>

    <section className="profile-interests">
      <span className="section-label">{text.profInterestsQuestion}</span>
      <p className="panel-description">{text.profInterestsHint}</p>
      <div className="interest-grid">
        {INTEREST_OPTIONS.map(({ id, labelKey, icon: Icon }) => {
          const active = interests.includes(id)
          return (
            <button
              key={id}
              type="button"
              className="interest-chip"
              data-active={active}
              aria-pressed={active}
              onClick={() => toggleInterest(id)}
            >
              <Icon size={15} />
              <span>{text[labelKey]}</span>
              {active && <Check size={13} className="interest-check" />}
            </button>
          )
        })}
      </div>
      {interests.length > 0 && (
        <p className="profile-interest-summary">
          {interests.map((id) => { const key = INTEREST_LABEL.get(id); return key ? text[key] : id }).join(' · ')}
        </p>
      )}
    </section>

    <div className="profile-edit-actions">
      <button className="secondary-button" onClick={() => { if (profile) hydrate(profile); setEditing(false); setError(null) }}>{text.profCancelEdit}</button>
      <button className="primary-button" disabled={saving || !displayName.trim()} onClick={() => void saveProfile()}>{text.profSaveProfile}</button>
    </div></fieldset>}
    {errorRecord !== null && (
      <ErrorAnatomy
        key={`${errorRecord.what}\u0000${errorRecord.why}`}
        error={errorRecord}
        chrome={errorChrome}
      />
    )}

    {signedIn && <ChangeEmailSection currentEmail={email} text={text} />}

    {signedIn && (
      <button
        className="profile-signout"
        onClick={() => { void window.desktopApi.auth.signOut() }}
      >
        <LogOut size={15} /> {text.profSignOut}
      </button>
    )}
  </>
}

/**
 * The account's sign-in email and the change-email flow. The change itself is
 * authorized by Supabase against the signed-in session (the main process sends
 * the user's own access token); the address only changes after the user opens
 * the confirmation link Supabase emails. Until then this shows it as pending.
 */
function ChangeEmailSection({ currentEmail, text }: { currentEmail: string | null; text: LocalizedText }): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [cooldown, startCooldown] = useCooldown()

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setError(null)
    setInfo(null)
    const trimmed = newEmail.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(text.authInvalidEmail)
      return
    }
    setBusy(true)
    try {
      const result = await window.desktopApi.auth.changeEmail({ email: trimmed })
      if (result.ok) {
        setInfo(result.pendingEmail !== undefined ? fill(text.profEmailPending, { email: result.pendingEmail }) : text.profEmailChanged)
        setEditing(false)
        setNewEmail('')
        startCooldown(EMAIL_RESEND_COOLDOWN_SECONDS)
      } else {
        setError(authErrorText(result.error.code, text))
        if (isRateLimited(result.error.code)) startCooldown(EMAIL_RESEND_COOLDOWN_SECONDS)
      }
    } catch {
      setError(text.authGenericError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="profile-email" aria-label={text.profEmailSection}>
      <span className="section-label">{text.profEmailSection}</span>
      <div className="profile-email-row">
        <strong title={currentEmail ?? undefined}>{currentEmail ?? text.profSignedInGoogle}</strong>
        {!editing && (
          <button
            type="button"
            className="secondary-button"
            disabled={cooldown > 0}
            onClick={() => { setEditing(true); setError(null); setInfo(null) }}
          >
            <AtSign size={13} /> {cooldown > 0 ? fill(text.authWaitSeconds, { seconds: String(cooldown) }) : text.profChangeEmail}
          </button>
        )}
      </div>
      {editing && (
        <form className="profile-fields" onSubmit={(event) => void submit(event)} noValidate>
          <label className="profile-field">
            <span>{text.profNewEmail}</span>
            <input
              type="email"
              autoComplete="email"
              inputMode="email"
              value={newEmail}
              maxLength={320}
              disabled={busy}
              onChange={(event) => setNewEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <p className="panel-description">{text.profEmailChangeHint}</p>
          <div className="profile-email-actions">
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? <Loader2 size={13} className="spin" /> : null} {text.profSendConfirmation}
            </button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => { setEditing(false); setError(null) }}>
              {text.cancelEdit}
            </button>
          </div>
        </form>
      )}
      {error !== null && <div className="inline-error" role="alert">{error}</div>}
      {info !== null && <p className="auth-notice" role="status">{info}</p>}
    </section>
  )
}
