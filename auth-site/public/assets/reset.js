// SXCLAW auth website — /auth/reset. Sets a new password from a Supabase
// password-recovery link. The recovery access token arrives in the URL
// fragment (never sent to this site's server), is held only in this closure,
// is removed from the address bar immediately, and is only ever sent to the
// SXCLAW Supabase project over HTTPS. Nothing is stored in the browser.
import { describeReturn, passwordUpdateError, PASSWORD_UPDATED_LINK, readRecovery, validateNewPassword } from './auth-return.js'

const config = window.SXCLAW_AUTH_CONFIG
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

if (config === undefined || typeof config.supabaseUrl !== 'string' || typeof config.publishableKey !== 'string') {
  show('warning', 'Password reset isn’t available', 'This page isn’t configured yet. Please contact SXCLAW support.')
} else if (recovery.kind === 'error') {
  const view = describeReturn({ kind: 'error', flow: null, errorCode: recovery.errorCode })
  show('warning', recovery.errorCode === 'otp_expired' ? 'This reset link has expired' : view.title,
    'Open SXCLAW, choose “Forgot password?”, and we’ll email you a new link.')
} else if (recovery.kind === 'missing') {
  show('info', 'Reset your SXCLAW password', 'Open this page from the password-reset email SXCLAW sent you. To get one, open SXCLAW and choose “Forgot password?”.')
} else {
  show('info', 'Choose a new password', 'Pick a new password for your SXCLAW account.')
  form.hidden = false
  document.getElementById('password').focus()
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void updatePassword(recovery.accessToken)
  })
}

async function updatePassword(accessToken) {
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
  const headers = {
    'Content-Type': 'application/json',
    apikey: config.publishableKey,
    Authorization: `Bearer ${accessToken}`,
    'X-Supabase-Api-Version': '2024-01-01'
  }
  try {
    const response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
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
      else form.hidden = true
      return
    }
    // End this one-off recovery session on the server; the app signs in fresh.
    await fetch(`${config.supabaseUrl}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(8000)
    }).catch(() => undefined)
    form.hidden = true
    show('success', 'Password updated', 'Your SXCLAW password has been changed. Sign in to SXCLAW with your new password.')
    openApp.href = PASSWORD_UPDATED_LINK
    openApp.hidden = false
  } catch {
    showError('Couldn’t reach SXCLAW sign-in. Check your connection and try again.')
    resetButton()
  }
}

function resetButton() {
  submit.disabled = false
  submit.textContent = 'Update password'
}

function showError(message) {
  errorBox.hidden = message === null
  errorBox.textContent = message ?? ''
}
