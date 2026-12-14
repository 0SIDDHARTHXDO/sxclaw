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
