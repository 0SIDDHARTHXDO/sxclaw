import { BrandMark } from './BrandMark'
import type { AuthStatus, ProfileInterest, UserProfile } from '@openassist/shared-contracts'
import { ArrowRight, Cake, Check, Loader2, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { markStartup } from '../startup-trace'
import { useShellStore } from '../store'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { onboardingErrorToSx, type OnboardingOp } from './settingsErrorModel'
import { INTEREST_OPTIONS, ageFromDateOfBirth } from './ProfilePanel'
import { applyAccent } from '../accent'
import { fill } from '../fill-template'

type LocalizedText = Record<keyof typeof en, string>

/**
 * Sits between a signed-in user and the app. Reads the on-device profile once;
 * if a fresh email signup was just confirmed and no saved profile exists,
 * it collects a name, an optional date of birth, and interests before letting the
 * app open. Everything captured here is local — it never touches Supabase.
 *
 * A profile read that fails never blocks the app: we let the user through rather
 * than trap them behind a broken gate.
 */
export function OnboardingGate({ auth, children }: { auth: AuthStatus | undefined; children: React.ReactNode }): React.JSX.Element {
  const language = useShellStore((state) => state.language)
  const text = language === 'en' ? en : hi
  // `undefined` while the first read is in flight; `null` once we've decided to
  // let the user through without (or after) onboarding.
  const [profile, setProfile] = useState<UserProfile | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    // M37: bracket the profile IPC that stands between "the auth gate let us through"
    // and "the shell renders". No profile data is recorded — only the two timestamps.
    markStartup('onboarding-profile-requested')
    void window.desktopApi.profile
      .get()
      .then((result) => { markStartup('onboarding-profile-settled'); return result })
      .then((result) => {
        if (!active) return
        if (result.ok && result.ownerId !== undefined && auth?.state === 'signed-in' && result.ownerId !== auth.user.id) {
          setProfile(null)
          return
        }
        // Re-skin the whole app to the stored accent the moment the profile
        // loads at startup, before the Stage paints — not only when the profile
        // panel is later opened.
        if (result.ok) applyAccent(result.data.accent)
        setProfile(result.ok && result.offerSetup ? result.data : null)
      })
      .catch(() => {
        if (active) setProfile(null)
      })
    return () => {
      active = false
    }
  }, [])

  if (profile === undefined) {
    markStartup('onboarding-splash')
    return (
      <div className="auth-splash" role="status" aria-live="polite">
        <div className="auth-brand-orb"><BrandMark /></div>
        <Loader2 size={18} className="spin" />
        <span>{text.onbLoading}</span>
      </div>
    )
  }

  if (profile === null || profile.onboardingComplete) {
    markStartup('onboarding-children-rendered')
    return <>{children}</>
  }

  return <Onboarding auth={auth} initial={profile} onDone={(next) => setProfile(next)} />
}

interface OnboardingProps {
  readonly auth: AuthStatus | undefined
  readonly initial: UserProfile
  readonly onDone: (profile: UserProfile) => void
}

function Onboarding({ auth, initial, onDone }: OnboardingProps): React.JSX.Element {
  const language = useShellStore((state) => state.language)
  const text = language === 'en' ? en : hi
  const signedInName = auth?.state === 'signed-in' ? auth.user.name : null
  const [displayName, setDisplayName] = useState(initial.displayName || signedInName || '')
  const [dateOfBirth, setDateOfBirth] = useState(initial.dateOfBirth ?? '')
  const [interests, setInterests] = useState<ProfileInterest[]>([...initial.interests])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<OpError<OnboardingOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : onboardingErrorToSx(error, text)

  const toggleInterest = (id: ProfileInterest): void => {
    setInterests((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]))
  }

  const finish = async (): Promise<void> => {
    const name = displayName.trim()
    if (name.length === 0) {
      setError(opError('validate', text.onbNeedName))
      return
    }
    setBusy(true)
    setError(null)
    const result = await window.desktopApi.profile.update({
      expectedUserId: auth?.state === 'signed-in' ? auth.user.id : null,
      displayName: name,
      dateOfBirth: dateOfBirth.length > 0 ? dateOfBirth : null,
      interests,
      onboardingComplete: true
    })
    setBusy(false)
    if (result.ok) onDone(result.data)
    else setError(opError('save', result.error))
  }

  const age = ageFromDateOfBirth(dateOfBirth.length > 0 ? dateOfBirth : null)
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className="onboarding-screen">
      <div className="onboarding-card">
        <header className="onboarding-head">
          <div className="auth-brand-orb"><BrandMark /></div>
          <h1>{signedInName ? fill(text.onbWelcomeNamed, { name: signedInName.split(' ')[0] ?? signedInName }) : text.onbWelcome}</h1>
          <p>{text.onbIntro}</p>
        </header>

        <label className="onboarding-field">
          <span>{text.onbNameLabel}</span>
          <input
            value={displayName}
            maxLength={80}
            autoFocus
            placeholder={text.onbNamePlaceholder}
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </label>

        <label className="onboarding-field">
          <span><Cake size={14} /> {text.profDob} <em>{text.profOptional}</em></span>
          <input
            type="date"
            value={dateOfBirth}
            max={today}
            onChange={(event) => setDateOfBirth(event.target.value)}
          />
          {age !== null ? <small className="onboarding-age">{fill(text.onbAge, { age: String(age) })}</small> : null}
        </label>

        <div className="onboarding-field">
          <span><Sparkles size={14} /> {text.profInterestsQuestion} <em>{text.onbPickAny}</em></span>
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
        </div>

        {errorRecord !== null && (
          <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
        )}

        <button type="button" className="auth-primary onboarding-continue" disabled={busy} onClick={() => void finish()}>
          {busy ? <Loader2 size={16} className="spin" /> : null}
          {text.onbContinue}
          {!busy ? <ArrowRight size={16} /> : null}
        </button>
      </div>
    </div>
  )
}
