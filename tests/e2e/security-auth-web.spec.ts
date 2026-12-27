import { test, expect, type Page } from 'playwright/test'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

const origin = 'https://sxclaw.test'
const root = join(process.cwd(), 'website')
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

// All requests are intercepted. Use the actual Vercel assets and route policies.
async function fixture(page: Page, redirect = false) {
  const calls: string[] = []
  const blocked: string[] = []
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === origin) {
      const path = url.pathname
      if (path === '/auth/reset' || path === '/auth/callback') {
        const rule = config.headers.find(item => item.source === path + '(.*)')!
        const headers = Object.fromEntries(rule.headers.map(item => [item.key, item.value]))
        return route.fulfill({ path: join(root, 'public', path, 'index.html'), headers })
      }
      if (/^\/auth\/(callback|reset)\/[\w-]+\.(js|css)$/.test(path) || path === '/assets/mark.svg' || path === '/assets/inter.woff2') {
        return route.fulfill({ path: join(root, 'public', path) })
      }
    }
    if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/auth/v1/')) {
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS' }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      calls.push(req.method() + ' ' + url.pathname)
      expect(req.headers()['referer']).toBeUndefined()
      if (redirect) return route.fulfill({ status: 307, headers: { ...headers, location: '/auth/v1/unexpected' } })
      if (url.pathname.endsWith('/verify')) {
        expect(req.postDataJSON()).toEqual({ type: 'recovery', token_hash: 'a'.repeat(64) })
        return route.fulfill({ headers, json: { access_token: 'fixture-access' } })
      }
      expect(req.headers()['authorization']).toBe('Bearer fixture-access')
      return route.fulfill({ headers, json: {} })
    }
    blocked.push(url.pathname)
    return route.abort()
  })
  return { calls, blocked }
}

test('public auth pages scrub expired callback data without exposing server details', async ({ page }) => {
  const { calls, blocked } = await fixture(page)
  for (const path of ['/auth/callback', '/auth/reset']) {
    const res = await page.goto(origin + path + '?error_code=otp_expired&error_description=private-fixture')
    expect(res?.headers()['cache-control']).toBe('no-store')
    expect(res?.headers()['referrer-policy']).toBe('no-referrer')
    await expect(page).toHaveURL(origin + path)
    await expect(page.locator('#card')).not.toContainText('private-fixture')
    await expect(page.locator('#reset-form')).not.toBeVisible()
  }
  expect(calls).toEqual([])
  expect(blocked).toEqual([])
})

for (const redirect of [false, true]) {
  test('public password recovery ' + (redirect ? 'rejects HTTP redirects' : 'verifies once and closes the recovery session'), async ({ page }) => {
    const { calls, blocked } = await fixture(page, redirect)
    await page.goto(origin + '/auth/reset#type=recovery&token_hash=' + 'a'.repeat(64))
    await expect(page).toHaveURL(origin + '/auth/reset')
    await page.locator('#password').fill('Fixture-only-1122!')
    await page.locator('#confirm').fill('Fixture-only-1122!')
    await page.locator('#submit').click()
    if (redirect) {
      await expect(page.locator('#form-error')).toBeVisible()
      expect(calls).toEqual(['POST /auth/v1/verify'])
    } else {
      await expect(page.locator('#title')).toHaveText('Password updated')
      expect(calls).toEqual(['POST /auth/v1/verify', 'PUT /auth/v1/user', 'POST /auth/v1/logout'])
      await expect(page.locator('#password')).toHaveValue('')
    }
    expect(blocked).toEqual([])
  })
}

test('public auth pages deliver only the pending Google handoff to loopback', async ({ page }) => {
  const { calls, blocked } = await fixture(page)
  const ticket = 'b'.repeat(64)
  const code = 'fixture-google-code'
  const target = 'http://127.0.0.1:49155/auth/return'
  await page.route(target + '**', async route => {
    expect(route.request().headers()['referer']).toBeUndefined()
    return route.fulfill({ contentType: 'text/html', body: '<p>Local handoff</p>' })
  })
  await page.goto(origin + '/auth/callback?flow=google&port=49155&ticket=' + ticket + '&code=' + code + '&extra=ignored')
  await expect(page).toHaveURL(target + '?ticket=' + ticket + '&code=' + code + '&flow=google')
  expect(calls).toEqual([])
  expect(blocked).toEqual([])
})

test('public password recovery clears private fields when the page is left', async ({ page }) => {
  const { calls, blocked } = await fixture(page)
  await page.goto(origin + '/auth/reset#type=recovery&token_hash=' + 'a'.repeat(64))
  await page.locator('#password').fill('Temporary-fixture-42!')
  await page.locator('#confirm').fill('Temporary-fixture-42!')
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true})))
  await expect(page.locator('#reset-form')).toBeHidden()
  await expect(page.locator('#password')).toHaveValue('')
  await expect(page.locator('#confirm')).toHaveValue('')
  expect(calls).toEqual([])
  expect(blocked).toEqual([])
})

test('public password recovery refuses an unexpected configuration before collecting passwords', async ({ page }) => {
  const { calls, blocked } = await fixture(page)
  await page.route(origin + '/auth/reset/config.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.SXCLAW_AUTH_CONFIG={supabaseUrl:"https://unrelated.invalid", publishableKey:"fixture"}'
  }))
  await page.goto(origin + '/auth/reset#type=recovery&token_hash=' + 'a'.repeat(64))
  await expect(page).toHaveURL(origin + '/auth/reset')
  await expect(page.locator('#card')).toHaveAttribute('data-tone','warning')
  await expect(page.locator('#reset-form')).toBeHidden()
  expect(calls).toEqual([])
  expect(blocked).toEqual([])
})
