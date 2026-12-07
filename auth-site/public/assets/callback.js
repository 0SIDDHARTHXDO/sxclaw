// SXCLAW auth website — /auth/callback. See auth-return.js for the rules.
import {
  appLinkFor,
  describeDelivered,
  describeReturn,
  readAuthReturn,
  readLoopbackPort
} from './auth-return.js'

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

function render() {
  const view = describeReturn(result)
  const link = appLinkFor(result)
  const card = document.getElementById('card')
  card.dataset.tone = view.tone
  card.dataset.kind = result.kind
  document.getElementById('title').textContent = view.title
  document.getElementById('body').textContent = view.body

  const open = document.getElementById('open-app')
  if (link !== null) {
    open.href = link
    open.hidden = false
  }
  document.getElementById('status').textContent = view.title

  if (!view.openApp || link === null) return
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
  if (open !== null) open.hidden = true
}

function openApp(link) {
  window.location.assign(link)
}
