import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const src = new URL('../apps/renderer/src/components/privacy.json', import.meta.url)
const destination = new URL('../website/public/privacy.html', import.meta.url)
const notice = JSON.parse(await readFile(src, 'utf8'))
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
assert.match(notice.contact, /^[\w.+-]+@[\w.-]+\.[a-z]+$/i)
const output = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Privacy policy · SXCLAW</title>
  <link rel="icon" href="/assets/mark.svg">
  <link rel="stylesheet" href="/privacy.css">
</head>
<body>
  <header>
    <a href="/"><img src="/assets/mark.svg" alt="" width="32" height="32"> SXCLAW</a>
    <a href="#contact">Contact</a>
  </header>
  <main>
    <small>Updated ${escape(notice.date)}</small>
    <h1>Privacy policy</h1>
    <p class="intro">${escape(notice.intro)}</p>
${notice.sections.map(([title, body], i) => `    <section${i === notice.sections.length - 1 ? ' id="contact"' : ''}>
      <h2>${escape(title)}</h2>
      <p>${escape(body)}</p>
    </section>`).join('\n')}
    <a href="mailto:${notice.contact}">${notice.contact}</a>
  </main>
  <footer><a href="/">← Back to SXCLAW</a></footer>
</body>
</html>
`
if (process.argv.includes('--check')) assert.equal((await readFile(destination, 'utf8')).replaceAll('\r\n', '\n'), output)
else await writeFile(destination, output)
