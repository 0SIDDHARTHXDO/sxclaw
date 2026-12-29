// Public, read-only release check. Never supplies credentials or requests mail.
import { readFile } from 'node:fs/promises'

const site = new URL('https://www.sxclawai.com/')
const files = new URL('../website/public/', import.meta.url)
const config = JSON.parse(await readFile(new URL('../website/vercel.json', import.meta.url), 'utf8'))
const headersFor = source => config.headers.find(item => item.source === source).headers
const paths = ['auth/callback', 'auth/reset', 'auth/callback/auth-return.js',
  'auth/callback/callback.js', 'auth/reset/reset.js', 'auth/reset/config.js']

for (const path of paths) {
  const page = !path.includes('.')
  const url = new URL(path, site)
  const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25_000) })
  if (!response.ok) throw new Error('Failed to read ' + path + ' (' + response.status + ')')
  if (page) {
    const policy = [...headersFor('/(.*)'), ...headersFor('/' + path + '(.*)')]
    const expected = new Map(policy.map(({key, value}) => [key, value]))
    for (const [key, value] of expected) {
      const ok = response.headers.get(key) === value
      if (!ok) {
        console.log('DIFF', path, key)
        process.exitCode = 1
      }
    }
  }
  const local = await readFile(new URL(path + (page ? '/index.html' : ''), files), 'utf8')
  const live = await response.text()
  const normalize = body => body.replace(/\r\n/g, '\n').trim()
  const ok = normalize(live) === normalize(local)
  console.log(ok ? 'MATCH' : 'DIFF', path)
  if (!ok) process.exitCode = 1
}
