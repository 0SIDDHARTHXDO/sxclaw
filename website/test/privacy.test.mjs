import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

test('the privacy page remains reachable in the standalone static deployment', async () => {
  const html = name => readFile(new URL('../public/' + name, import.meta.url), 'utf8')
  const [home, policy] = await Promise.all([html('index.html'), html('privacy.html')])
  assert.match(home, /href="\/privacy\.html"/)
  assert.match(policy, /<h1>Privacy policy<\/h1>/)
  assert.match(policy, /href="mailto:[^"]+@[^"]+"/)
  assert.match(policy, /Computer Use/)
  assert.match(policy, /Signing out/)
  assert.doesNotMatch(policy, /<script|<iframe|<form|(?:src|href)="https?:/i)
  assert.ok((await html('privacy.css')).includes(':focus-visible'))
})

test('both Vercel roots apply the same production headers and routes', async () => {
  const load = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
  const root = await load('../../vercel.json')
  const site = await load('../vercel.json')
  assert.deepEqual(root.headers, site.headers)
  assert.deepEqual(root.rewrites, site.rewrites)
})

test('Vercel keeps private auth pages out of caches and disables unnecessary hardware permissions', async () => {
  const { headers } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
  const policy = path => Object.fromEntries(headers.find(rule => rule.source === path).headers.map(h => [h.key, h.value]))
  const site = policy('/(.*)')
  for (const permission of ['camera', 'microphone', 'geolocation', 'display-capture', 'usb', 'payment']) {
    assert.ok(site['Permissions-Policy'].split(', ').includes(permission + '=()'))
  }
  assert.equal(site['X-Frame-Options'], 'DENY')
  for (const route of ['/auth/callback(.*)', '/auth/reset(.*)']) {
    const auth = policy(route)
    assert.equal(auth['Cache-Control'], 'no-store')
    assert.equal(auth['Referrer-Policy'], 'no-referrer')
    assert.ok(auth['Content-Security-Policy'].includes("frame-ancestors 'none'"))
  }
})
