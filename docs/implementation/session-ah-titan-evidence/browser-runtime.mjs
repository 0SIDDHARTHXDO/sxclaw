import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { BrowserWorker } from '../../../packages/browser/src/index.ts'

const output = path.resolve('docs/implementation/session-ah-titan-evidence/browser-runtime-01.json')
const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'" })
  response.end('<!doctype html><title>AH browser fixture</title><label>Fixture text<input id="fixture-text"></label><button id="apply">Apply to fixture</button><p id="result">waiting</p><input id="password" type="password"><script>document.querySelector("#apply").onclick=()=>document.querySelector("#result").textContent=document.querySelector("#fixture-text").value</script>')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
if (!address || typeof address === 'string') throw new Error('No fixture address')
const origin = `http://127.0.0.1:${address.port}`
const worker = new BrowserWorker({ guardUrl: async url => {
  if (new URL(url).origin !== origin) throw new Error('Outside the owned fixture origin')
} })
const startedAt = new Date().toISOString()
let result
try {
  const opened = await worker.open(origin)
  if (opened.title !== 'AH browser fixture') throw new Error('Wrong fixture')
  await worker.type('#fixture-text', 'verified-local-browser-action')
  const clicked = await worker.click('#apply')
  if (!clicked.html.includes('<p id="result">verified-local-browser-action</p>')) throw new Error('Action result missing')
  let credentialDenied = false
  try { await worker.type('#password', 'fake-fixture-value') } catch (error) { credentialDenied = error.code === 'FORBIDDEN_FIELD' }
  if (!credentialDenied) throw new Error('Credential field was not refused')
  result = { passed: true, startedAt, finishedAt: new Date().toISOString(), title: opened.title, result: 'verified-local-browser-action', credentialDenied, scope: 'Real installed Chromium via production BrowserWorker. Owned loopback fixture only; injected origin guard. Not main-process permission/SSRF or model-driven task acceptance.' }
} catch (error) {
  result = { passed: false, startedAt, finishedAt: new Date().toISOString(), error: String(error) }
  process.exitCode = 1
} finally {
  await worker.close()
  await new Promise(resolve => server.close(resolve))
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
}
console.log(JSON.stringify(result))
