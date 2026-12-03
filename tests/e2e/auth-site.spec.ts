/**
 * The SXCLAW auth website, driven in a real browser. The built site is served
 * locally WITH its production security headers (parsed from dist/_headers, so a
 * CSP mistake that would break the live pages fails here), and Supabase's
 * endpoints are intercepted — no network, no real account. What this proves:
 * the callback page hands the app exactly the code/error it should and scrubs
 * the URL; the reset page sets a password through Supabase's real endpoint
 * shape and handles expired links and Supabase refusals.
 */
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
// @ts-expect-error — plain ESM build script without type declarations
import { buildSite } from '../../auth-site/build.mjs'

const SUPABASE = 'https://sxclaw-test.supabase.co'
const KEY = 'sb_publishable_testkey_0123456789abcdef'
const CODE = '6f1c2a5e-8f0e-4bd8-9a31-2c1b7e9d0a11'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8'
}

let dist = ''
let server: Server
let base = ''

/** Netlify/Cloudflare `_headers` → [pathPrefix, headers][] (only `/x/*` patterns are used). */
function parseHeaders(file: string): Array<[string, Record<string, string>]> {
  const rules: Array<[string, Record<string, string>]> = []
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/u)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/u.test(line)) {
      rules.push([line.trim().replace(/\*$/u, ''), {}])
      continue
    }
    const [name, ...value] = line.trim().split(':')
    const current = rules.at(-1)
    if (current !== undefined && name !== undefined) current[1][name] = value.join(':').trim()
  }
  return rules
}

test.beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'sxclaw-auth-site-'))
  buildSite({ outDir: dist, supabaseUrl: SUPABASE, publishableKey: KEY })
  const rules = parseHeaders(join(dist, '_headers'))
  server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname)
    let file = normalize(join(dist, path))
    if (!file.startsWith(dist)) {
      response.writeHead(403).end()
      return
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) {
      response.writeHead(404).end('not found')
      return
    }
    for (const [prefix, headers] of rules) {
      if (path.startsWith(prefix)) for (const [name, value] of Object.entries(headers)) response.setHeader(name, value)
    }
    response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
    response.end(readFileSync(file))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  base = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
})

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(dist, { recursive: true, force: true })
})

/** Console errors and uncaught exceptions — CSP violations show up here. */
function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    // Headless Chromium has no handler for the app scheme; that one is expected.
    if (message.type() === 'error' && !message.text().includes('axiom://')) errors.push(message.text())
  })
  return errors
}

test('callback: a Google code goes to the app, and the code leaves the address bar', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto(`${base}/auth/callback?flow=google&code=${CODE}`)
  await expect(page.locator('#title')).toHaveText(/Signing you in to SXCLAW/)
  await expect(page.locator('#open-app')).toHaveAttribute('href', `axiom://auth-callback?flow=google&code=${CODE}`)
  await expect(page.locator('#open-app')).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  await page.waitForTimeout(400)
  expect(errors).toEqual([])
})

test('callback: the code is delivered to the running app over loopback, so no app link is needed', async ({ page }) => {
  const errors = watchErrors(page)
  let delivered = ''
  await page.route('http://127.0.0.1:47832/**', async (route) => {
    delivered = route.request().url()
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"signedIn":true}' })
  })
  await page.goto(`${base}/auth/callback?flow=google&code=${CODE}&port=47832`)
  // The receiver owns the completion, so the page stops telling the user to
  // click "Open SXCLAW" — the exact instruction that did nothing before.
  await expect(page.locator('#title')).toHaveText(/Signed in to SXCLAW/)
  await expect(page.locator('#card')).toHaveAttribute('data-tone', 'success')
  await expect(page.locator('#open-app')).toBeHidden()
  expect(delivered).toBe(`http://127.0.0.1:47832/auth/callback?flow=google&code=${CODE}`)
  expect(errors).toEqual([])
})

test('callback: an app that cannot be reached falls back to the axiom:// link', async ({ page }) => {
  await page.route('http://127.0.0.1:47832/**', (route) => route.abort('connectionrefused'))
  await page.goto(`${base}/auth/callback?flow=google&code=${CODE}&port=47832`)
  await expect(page.locator('#title')).toHaveText(/Signing you in to SXCLAW/)
  await expect(page.locator('#open-app')).toHaveAttribute('href', `axiom://auth-callback?flow=google&code=${CODE}`)
  await expect(page.locator('#open-app')).toBeVisible()
})

test('callback: a cancelled Google consent is explained and reported to the app', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto(`${base}/auth/callback?flow=google&error=access_denied&error_description=The+user+denied+access`)
  await expect(page.locator('#title')).toHaveText(/cancelled/i)
  await expect(page.locator('#card')).toHaveAttribute('data-tone', 'warning')
  await expect(page.locator('#open-app')).toHaveAttribute('href', 'axiom://auth-callback?flow=google&error=access_denied')
  await expect(page.locator('body')).not.toContainText('The user denied access')
  expect(errors).toEqual([])
})

test('callback: a confirmed sign-up email says so', async ({ page }) => {
  await page.goto(`${base}/auth/callback?flow=signup&code=${CODE}`)
  await expect(page.locator('#title')).toHaveText('Email confirmed')
  await expect(page.locator('#card')).toHaveAttribute('data-tone', 'success')
})

test('callback: an expired email link never shows Supabase\'s raw text', async ({ page }) => {
  await page.goto(`${base}/auth/callback?flow=signup#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`)
  await expect(page.locator('#title')).toHaveText(/expired/i)
  await expect(page.locator('body')).not.toContainText('Email link is invalid')
  // Offered (not auto-opened): the app then shows "link expired — request a new one".
  await expect(page.locator('#open-app')).toHaveAttribute('href', 'axiom://auth-callback?flow=signup&error=otp_expired')
})

test('callback: implicit tokens are never forwarded; a recovery link moves to the reset page', async ({ page }) => {
  await page.goto(`${base}/auth/callback#access_token=leaky-token&type=signup`)
  await expect(page.locator('#title')).toHaveText('Email confirmed')
  await expect(page.locator('#open-app')).toBeHidden()
  expect(page.url()).not.toContain('leaky-token')

  // A fresh tab, like opening the email link (a fragment-only change on the
  // same page would not reload it).
  const recoveryTab = await page.context().newPage()
  const future = Math.floor(Date.now() / 1000) + 3600
  await recoveryTab.goto(`${base}/auth/callback#access_token=tok-123&expires_at=${future}&type=recovery`)
  await expect(recoveryTab).toHaveURL(/\/auth\/reset$/)
  await expect(recoveryTab.locator('#reset-form')).toBeVisible()
})

test('reset: sets a new password through Supabase and ends the recovery session', async ({ page }) => {
  const errors = watchErrors(page)
  const calls: Array<{ method: string; url: string; auth: string | undefined; apikey: string | undefined; body: string | null }> = []
  await page.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request()
    calls.push({ method: request.method(), url: request.url(), auth: request.headers().authorization, apikey: request.headers().apikey, body: request.postData() })
    if (request.url().endsWith('/auth/v1/user')) await route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u1"}' })
    else await route.fulfill({ status: 204 })
  })
  const future = Math.floor(Date.now() / 1000) + 3600
  await page.goto(`${base}/auth/reset#access_token=tok-123&refresh_token=r&expires_at=${future}&token_type=bearer&type=recovery`)
  await expect(page.locator('#reset-form')).toBeVisible()
  // The token is out of the address bar before the user types anything.
  expect(page.url()).toBe(`${base}/auth/reset`)

  await page.fill('#password', 'new-secret-pw-1')
  await page.fill('#confirm', 'not-the-same-1')
  await page.click('#submit')
  await expect(page.locator('#form-error')).toHaveText(/don’t match/)
  expect(calls).toHaveLength(0)

  await page.fill('#confirm', 'new-secret-pw-1')
  await page.click('#submit')
  await expect(page.locator('#title')).toHaveText('Password updated')
  await expect(page.locator('#open-app')).toHaveAttribute('href', 'axiom://auth-callback?flow=password_updated')
  expect(calls[0]).toEqual(expect.objectContaining({
    method: 'PUT',
    url: `${SUPABASE}/auth/v1/user`,
    auth: 'Bearer tok-123',
    apikey: KEY,
    body: JSON.stringify({ password: 'new-secret-pw-1' })
  }))
  expect(calls[1]).toEqual(expect.objectContaining({ method: 'POST', url: `${SUPABASE}/auth/v1/logout?scope=local`, auth: 'Bearer tok-123' }))
  // Nothing left behind in browser storage.
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  expect(errors).toEqual([])
})

test('reset: Supabase refusing the same password is explained and can be retried', async ({ page }) => {
  await page.route(`${SUPABASE}/**`, (route) => route.fulfill({
    status: 422,
    contentType: 'application/json',
    headers: { 'x-sb-error-code': 'same_password' },
    body: '{"code":"same_password","message":"New password should be different from the old password."}'
  }))
  const future = Math.floor(Date.now() / 1000) + 3600
  await page.goto(`${base}/auth/reset#access_token=tok-123&expires_at=${future}&type=recovery`)
  await page.fill('#password', 'same-old-pw-1')
  await page.fill('#confirm', 'same-old-pw-1')
  await page.click('#submit')
  await expect(page.locator('#form-error')).toHaveText(/different from your current one/)
  await expect(page.locator('#submit')).toBeEnabled()
})

test('reset: an expired reset link says so and offers no form', async ({ page }) => {
  await page.goto(`${base}/auth/reset#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`)
  await expect(page.locator('#title')).toHaveText('This reset link has expired')
  await expect(page.locator('#reset-form')).toBeHidden()
})

test('landing page and styles load under the production CSP', async ({ page }) => {
  const errors = watchErrors(page)
  const response = await page.goto(`${base}/`)
  expect(response?.headers()['content-security-policy']).toContain(`connect-src ${SUPABASE}`)
  expect(response?.headers()['referrer-policy']).toBe('no-referrer')
  await expect(page.locator('h1')).toHaveText('Your local-first AI workspace')
  const radius = await page.locator('.card').evaluate((element) => getComputedStyle(element).borderTopLeftRadius)
  expect(radius).toBe('12px')
  expect(errors).toEqual([])
})
