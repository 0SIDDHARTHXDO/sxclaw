/**
 * Deterministic streaming provider fixture in its own process.
 *
 * The Playwright test process can be busy enough to delay its timers; running
 * the provider here keeps the 60 ms cadence independent of that harness load.
 * The verification probe answers immediately; the chat stream emits exactly 100
 * chunks. No credentials are involved and the server binds loopback only.
 */
import { createServer } from 'node:http'

const requests = []
let chunksWritten = 0
let firstChunkAt = null
let lastChunkAt = null

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/stats') {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ requests, chunksWritten, firstChunkAt, lastChunkAt }))
    return
  }
  if (request.method === 'GET' && (request.url ?? '').includes('/models')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'stream-fixture', name: 'Stream Fixture', context_window: 32_768 }] }))
    return
  }
  let body = ''
  request.on('data', (chunk) => { body += chunk.toString('utf8') })
  request.on('end', () => {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const payload = JSON.parse(body || '{}')
    const verification = payload.messages?.length === 1 && payload.messages[0]?.content === 'Reply with the single word OK.'
    requests.push({ verification, model: payload.model ?? null, path: request.url ?? '' })
    if (verification) {
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
      return
    }
    let index = 0
    const timer = setInterval(() => {
      index += 1
      chunksWritten += 1
      firstChunkAt ??= Date.now()
      lastChunkAt = Date.now()
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `chunk-${index} ` } }] })}\n\n`)
      if (index >= 100) {
        clearInterval(timer)
        response.end('data: [DONE]\n\n')
      }
    }, 60)
    response.on('close', () => clearInterval(timer))
  })
})

server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  if (address === null || typeof address === 'string') process.exit(1)
  process.stdout.write(`${JSON.stringify({ port: address.port })}\n`)
})

process.on('SIGTERM', () => server.close(() => process.exit(0)))
process.on('SIGINT', () => server.close(() => process.exit(0)))
