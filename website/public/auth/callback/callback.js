// SXCLAW auth website — /auth/callback. See auth-return.js for the rules.
import {
  appLinkFor,
  describeDelivered,
  describeReturn,
  readAuthReturn,
  readLoopbackPort
} from './auth-return.js'

const ticket = new URL(window.location.href).searchParams.get('ticket')
const result = readAuthReturn(window.location.href)
// The app advertises where it is listening for the code. Present only when the
// app that started this flow is still running with its receiver up.
const loopbackPort = readLoopbackPort(window.location.href)
/** How long the local receiver may take before we fall back to the app link. */
const DELIVERY_TIMEOUT_MS = 8000

// Recovery links belong to the reset page; keep the fragment (the browser never
// sends it to any server) and move there before anything else happens.
if (result.kind === 'implicit' && result.type === 'recovery') {
  window.location.replace(`/auth/reset${window.location.hash}`)
} else {
  // Take the code / tokens out of the address bar and this history entry now,
  // so they are not left behind for the back button or a copied URL.
  window.history.replaceState(null, '', window.location.pathname)
  render()
}

// A browser history restore must not leave a one-time link in a clickable button.
window.addEventListener('pagehide', () => {
  document.getElementById('open-app')?.removeAttribute('href')
})
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload()
})

function render() {
  const view = describeReturn(result)
  const link = appLinkFor(result)
  const card = document.getElementById('card')
  card.dataset.tone = view.tone
  card.dataset.kind = result.kind
  document.getElementById('title').textContent = view.title
  document.getElementById('body').textContent = view.body

  const open = document.getElementById('open-app')
  open.href = link ?? 'axiom://auth-callback'
  if (result.kind === 'code' && loopbackPort !== null) {
    document.getElementById('body').textContent = 'Keep SXCLAW open. Your desktop app is confirming the request from this browser.'
  }
  document.getElementById('status').textContent = view.title

  if (!view.openApp || link === null) return
  if (loopbackPort !== null && result.kind === 'code' && (result.flow === 'google' || result.flow === 'signup') && /^[0-9a-f]{64}$/.test(ticket ?? '')) {
    const target = new URL('/auth/return', `http://127.0.0.1:${loopbackPort}`)
    target.searchParams.set('ticket', ticket)
    target.searchParams.set('code', result.code)
    target.searchParams.set('flow', result.flow)
    open.href = target.href
    window.location.replace(target.href)
    return
  }
  if (loopbackPort !== null) {
    void deliverToApp(link, loopbackPort)
    return
  }
  // One automatic attempt; the browser shows its own "Open SXCLAW?" prompt.
  window.setTimeout(() => openApp(link), 150)
}

/**
 * Hands the code to the running app over 127.0.0.1. This is the path that works
 * when the browser cannot (or will not) open the axiom:// link. Any failure —
 * app closed, port taken, local-network access refused — falls back to that
 * link, which is exactly what this page did before.
 */
async function deliverToApp(link, port) {
  const query = link.slice(link.indexOf('?') + 1)
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS)
  try {
    const response = await fetch(`http://127.0.0.1:${port}/auth/callback?${query}`, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    })
    if (response.ok) {
      const body = await response.json().catch(() => null)
      if (body?.ok === true) showDelivered(body.signedIn === true)
      else openApp(link)
    } else openApp(link)
  } catch {
    openApp(link)
  } finally {
    window.clearTimeout(timer)
  }
}

function showDelivered(appSignedIn) {
  const view = describeDelivered(result, appSignedIn)
  const card = document.getElementById('card')
  card.dataset.tone = view.tone
  card.dataset.delivered = 'true'
  document.getElementById('title').textContent = view.title
  document.getElementById('body').textContent = view.body
  document.getElementById('status').textContent = view.title
  const open = document.getElementById('open-app')
  // The one-time code has already been consumed. Only bring the app forward.
  open.href = 'axiom://auth-callback'
  if (appSignedIn) {
    document.getElementById('body').textContent = 'Your account is connected. Return to SXCLAW on this computer. You can close this tab.'
    // The authenticated loopback handler brings the desktop app forward.
    // Keep the launch link for operating systems that restrict focus changes.
  }
}

function openApp(link) {
  window.location.assign(link)
}
