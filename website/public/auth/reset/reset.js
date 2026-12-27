// SXCLAW auth website — /auth/reset. Sets a new password from a Supabase
// password-recovery link. The recovery access token arrives in the URL
// fragment (never sent to this site's server), is held only in this closure,
// is removed from the address bar immediately, and is only ever sent to the
// SXCLAW Supabase project over HTTPS. Nothing is stored in the browser.
import { describeReturn, passwordUpdateError, PASSWORD_UPDATED_LINK, readRecovery, validateNewPassword } from '../callback/auth-return.js'

const config = window.SXCLAW_AUTH_CONFIG
const fragment = new URLSearchParams(window.location.hash.slice(1))
const candidate = fragment.get('token_hash') ?? ''
let tokenHash = fragment.get('type') === 'recovery' && /^[a-f0-9]{32,128}$/i.test(candidate) ? candidate : null
let recoveryToken = null
const recovery = readRecovery(window.location.href, Math.floor(Date.now() / 1000))
window.history.replaceState(null, '', window.location.pathname)

const card = document.getElementById('card')
const title = document.getElementById('title')
const body = document.getElementById('body')
const form = document.getElementById('reset-form')
const errorBox = document.getElementById('form-error')
const submit = document.getElementById('submit')
const openApp = document.getElementById('open-app')
const statusRegion = document.getElementById('status')

function show(tone, heading, text) {
  card.dataset.tone = tone
  title.textContent = heading
  body.textContent = text
  statusRegion.textContent = heading
}

if (config?.supabaseUrl !== 'https://hbaeavvobiqxrdfbclkz.supabase.co' ||
    typeof config.publishableKey !== 'string' || !config.publishableKey) {
  show('warning', 'Password reset isn’t available', 'This page isn’t configured yet. Please contact SXCLAW support.')
} else if (recovery.kind === 'error') {
  const view = describeReturn({ kind: 'error', flow: null, errorCode: recovery.errorCode })
  show('warning', recovery.errorCode === 'otp_expired' ? 'This reset link has expired' : view.title,
    'Open SXCLAW, choose “Forgot password?”, and we’ll email you a new link.')
} else if (recovery.kind === 'missing' && !tokenHash) {
  show('info', 'Reset your SXCLAW password', 'Open this page from the password-reset email SXCLAW sent you. To get one, open SXCLAW and choose “Forgot password?”.')
} else {
  show('info', 'Choose a new password', 'Pick a new password for your SXCLAW account.')
  recoveryToken = recovery.accessToken ?? null
  form.hidden = false
  document.getElementById('password').focus()
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void updatePassword()
  })
}

async function updatePassword() {
  if (submit.disabled) return
  const password = document.getElementById('password').value
  const confirmation = document.getElementById('confirm').value
  const problem = validateNewPassword(password, confirmation)
  if (problem !== null) {
    showError(problem)
    return
  }
  showError(null)
  submit.disabled = true
  submit.textContent = 'Updating…'
  const headers = { 'Content-Type': 'application/json', apikey: config.publishableKey, 'X-Supabase-Api-Version': '2024-01-01' }
  const requestPolicy = { credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' }
  try {
    if (!recoveryToken && tokenHash) {
      const verification = await fetch(config.supabaseUrl + '/auth/v1/verify', {
        method:'POST', headers, body:JSON.stringify({type:'recovery',token_hash:tokenHash}),
        ...requestPolicy, signal: AbortSignal.timeout(15000)
      })
      if (!verification.ok) {
        if ([400,401,403,422].includes(verification.status)) {
          form.reset()
          tokenHash = null
          form.hidden = true
          show('warning','This link is no longer valid','Open SXCLAW and request a fresh password reset email.')
        } else { showError('Verification is temporarily unavailable. Try again in a moment.'); resetButton() }
        return
      }
      const session = await verification.json()
      if (typeof session.access_token !== 'string' || !session.access_token) throw new Error('Missing recovery session')
      recoveryToken = session.access_token
      tokenHash = null
    }
    headers.Authorization = 'Bearer ' + recoveryToken
    const response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
      ...requestPolicy,
      method: 'PUT',
      headers,
      body: JSON.stringify({ password }),
      signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) {
      const code = response.headers.get('x-sb-error-code') ?? (await response.json().catch(() => ({}))).code ?? null
      const failure = passwordUpdateError(response.status, typeof code === 'string' ? code : null)
      showError(failure.message)
      if (failure.retry) resetButton()
      else {
        recoveryToken = null
        form.reset()
        form.hidden = true
      }
      return
    }
    // End this one-off recovery session on the server; the app signs in fresh.
    await fetch(`${config.supabaseUrl}/auth/v1/logout?scope=local`, {
      ...requestPolicy,
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(8000)
    }).catch(() => undefined)
    recoveryToken = null
    tokenHash = null
    form.reset()
    form.hidden = true
    show('success', 'Password updated', 'Your SXCLAW password has been changed. Sign in to SXCLAW with your new password.')
    openApp.href = PASSWORD_UPDATED_LINK
    openApp.hidden = false
  } catch {
    showError('Couldn’t reach SXCLAW sign-in. Check your connection and try again.')
    resetButton()
  }
}

// A back/forward cache restore must never re-open a previous recovery form.
window.addEventListener('pagehide', () => {
  form.reset()
  form.hidden = true
  recoveryToken = null
  tokenHash = null
})
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload()
})

function resetButton() {
  submit.disabled = false
  submit.textContent = 'Update password'
}

function showError(message) {
  errorBox.hidden = message === null
  errorBox.textContent = message ?? ''
}
