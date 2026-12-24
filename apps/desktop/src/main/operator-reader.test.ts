import { it, expect } from 'vitest'
import { publicPage, readPublicPage, renderPublicDocument } from './operator-reader'

it('refuses credentials, raw addresses, queries and local destinations', async () => {
  for (const url of ['http://site.test', 'https://a:b@site.test/', 'https://site.test/?key=secret',
    'https://127.0.0.1','https://[::1]','https://site.test:8443','file:///temp/test']) expect(() => publicPage(url)).toThrow()
  await expect(readPublicPage('https://localhost/',new AbortController().signal)).rejects.toThrow()
})

it.skipIf(process.env.SXCLAW_BROWSER_QA !== '1')('reads two independent documents in headless Chromium with no scripts or subrequests', async () => {
  const checks = await Promise.all(['First','Second'].map(label => renderPublicDocument(publicPage('https://example.org/'+label),
    '<title>' + label + '</title><main>Public document</main><script>document.body.textContent="Executed"</script>',
    new AbortController().signal)))
  expect(checks[0]).toContain('First\nPublic document')
  expect(checks[1]).not.toContain('First')
  expect(checks[1]).not.toContain('Executed')
}, 60000)

it.skipIf(process.env.SXCLAW_LIVE_PAGE_QA !== '1')('reads a public HTTPS document from the live network', async()=>{
  const result = await readPublicPage('https://example.com/',new AbortController().signal)
  expect(result).toContain('Example Domain')
},60000)

it.skipIf(process.env.SXCLAW_SITE_READER_QA !== '1')('reads the production download page in an isolated browser', async () => {
  const result = await readPublicPage('https://www.sxclawai.com/', new AbortController().signal)
  const [origin, title, ...body] = result.split('\n')
  expect(origin).toBe('https://www.sxclawai.com/')
  expect(title).toMatch(/SXCLAW/i)
  expect(body.join(' ')).toMatch(/download/i)
}, 60_000)
