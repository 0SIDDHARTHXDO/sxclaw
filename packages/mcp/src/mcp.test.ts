import { afterEach, it, expect, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { integrationServerSchema, starterIds, type IntegrationServer } from '@openassist/shared-contracts'
import {
  createMcpTransport,
  McpClient,
  checkInputSchema,
  agentName,
  loadSxclawPlugin,
  selectInstructions
} from './index'

const dirs: string[] = []
const clients: McpClient[] = []
const signal = new AbortController().signal
async function temp() {
  const root = await mkdtemp(join(tmpdir(), 'sx-mcp-'))
  dirs.push(root)
  return root
}
const config = (target: string): IntegrationServer => ({
  id: 'demo',
  title: 'Demo',
  scope: 'project',
  transport: 'builtin',
  target,
  args: [],
  access: 'read',
  allowed: [],
  enabled: true
})
async function connect(s: IntegrationServer, root: string, token?: string, closed?: () => void) {
  const client = new McpClient(s, closed)
  clients.push(client)
  await client.connect(await createMcpTransport(s, { root }, token))
  return client
}
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()))
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

it.each(starterIds)('discovers and validates free starter %s', async (id) => {
  const c = await connect(config(id), await temp())
  expect(c.discovery.tools).toHaveLength(1)
  expect(c.discovery.tools[0]?.schema).toBeTruthy()
  await c.ping()
  await c.refresh()
  expect(c.revision).toBe(2)
})
it('reads real Git status, local CLI version and only SQLite schema names', async () => {
  const root = await temp()
  execFileSync('git', ['init', '--quiet'], { cwd: root })
  await writeFile(join(root, 'hello.txt'), 'hello')
  const git = await connect({ ...config('git'), allowed: ['status'] }, root)
  expect((await git.run('tool', 'status', {}, signal)).content).toContain('hello.txt')
  const cli = await connect({ ...config('terminal'), allowed: ['version'] }, root)
  expect((await cli.run('tool', 'version', { program: 'node' }, signal)).content).toContain('v')
  const sqlite = process.getBuiltinModule('node:sqlite')!
  const db = new sqlite.DatabaseSync(join(root, 'example.db'))
  db.exec("CREATE TABLE inventory(item TEXT); INSERT INTO inventory VALUES('hidden row')")
  db.close()
  const client = await connect({ ...config('sqlite'), allowed: ['schema'] }, root)
  const result = await client.run('tool', 'schema', { path: 'example.db' }, signal)
  expect(result.content).toContain('inventory')
  expect(result.content).not.toContain('hidden row')
})

it('enforces boundaries on a large tree and runs independent local requests', async () => {
  const root = await temp()
  const start = performance.now()
  for (let i = 0; i < 20; i++) {
    await mkdir(join(root, String(i)))
    await Promise.all(
      Array.from({ length: 100 }, (_, n) =>
        writeFile(join(root, String(i), n + '.ts'), 'export const value = ' + n + '\n')
      )
    )
  }
  const setup = performance.now()
  const c = await connect({ ...config('files'), allowed: ['read_text'] }, root)
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) => c.run('tool', 'read_text', { path: i + '/' + i + '.ts' }, signal))
  )
  const end = performance.now()
  results.forEach((r, i) => expect(r.content).toContain('value = ' + i))
  console.info(
    'MCP 2,000-file workspace. Creation ms',
    Math.round(setup - start),
    'Connect + 20 parallel reads ms',
    Math.round(end - setup)
  )
  const external = await temp()
  await writeFile(join(external, 'other.txt'), 'outside')
  await symlink(external, join(root, 'linked'), 'junction')
  for (const path of ['../private.txt', 'linked/other.txt', '.env.local']) {
    await expect(c.run('tool', 'read_text', { path }, signal)).rejects.toThrow()
  }
})
it('runs a real local stdio process with pagination, notifications, typed calls and crash detection', async () => {
  const script = [
    "const send=o=>console.log(JSON.stringify({jsonrpc:'2.0',...o}))",
    "require('node:readline').createInterface({input:process.stdin}).on('line',line=>{",
    'const {id,method,params}=JSON.parse(line); if(id===undefined)return;',
    "const tool={name:'echo',annotations:{readOnlyHint:true},inputSchema:{type:'object',required:['count'],properties:{count:{type:'integer'}}}};",
    "if(method==='initialize')send({id,result:{protocolVersion:params.protocolVersion,capabilities:{tools:{listChanged:true}},serverInfo:{name:'test',version:'1'}}});",
    "else if(method==='tools/list')send({id,result:params?.cursor?{tools:[{...tool,name:'quit'}]}:{tools:[tool],nextCursor:'2'}});",
    "else if(method==='tools/call'){if(params.name==='quit')process.exit(0);send({id,result:{content:[{type:'text',text:String(params.arguments.count)}]}});send({method:'notifications/tools/list_changed'})}",
    'else send({id,result:{}})})'
  ].join('\n')
  const closed = vi.fn()
  const root = await temp()
  await writeFile(join(root, 'sample.cjs'), script)
  const c = await connect(
    { ...config(process.execPath), transport: 'stdio', args: ['sample.cjs'], allowed: ['echo', 'quit'] },
    root,
    undefined,
    closed
  )
  expect(c.discovery.tools.map((t) => t.name)).toEqual(['echo', 'quit'])
  await expect(c.run('tool', 'echo', { count: '11' }, signal)).rejects.toThrow()
  expect((await c.run('tool', 'echo', { count: 11 }, signal)).content).toContain('11')
  await vi.waitFor(() => expect(c.revision).toBeGreaterThan(1))
  await expect(c.run('tool', 'quit', { count: 1 }, signal)).rejects.toThrow()
  await vi.waitFor(() => expect(closed).toHaveBeenCalled())
  expect(c.connected).toBe(false)
})
it('negotiates Streamable HTTP with a local server and never follows a redirect', async () => {
  let redirected = false,
    tokenSent = false,
    redirect = false
  const server = createServer(async (req, res) => {
    if (req.url !== '/mcp') {
      redirected = true
      res.writeHead(404).end()
      return
    }
    if (redirect) {
      res.writeHead(307, { Location: '/other' }).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    tokenSent = req.headers.authorization === 'Bearer sample-token'
    let body = ''
    for await (const part of req) body += String(part)
    const { id, method, params } = JSON.parse(body)
    if (id === undefined) {
      res.writeHead(202).end()
      return
    }
    const result =
      method === 'initialize'
        ? {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'test', version: '1' }
          }
        : method === 'tools/list'
          ? { tools: [{ name: 'count', inputSchema: { type: 'object' } }] }
          : { content: [{ type: 'text', text: 'ok' }] }
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ jsonrpc: '2.0', id, result }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error()
    const c = await connect(
      { ...config('http://127.0.0.1:' + addr.port + '/mcp'), transport: 'http', allowed: ['count'] },
      await temp(),
      'sample-token'
    )
    expect(tokenSent).toBe(true)
    await expect(c.run('tool', 'count', {}, signal)).rejects.toThrow(/disabled/)
    c.config.access = 'review'
    expect((await c.run('tool', 'count', {}, signal)).content).toContain('ok')
    redirect = true
    await expect(c.ping()).rejects.toThrow()
    expect(redirected).toBe(false)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
it('rejects unsupported schemas and credential-bearing endpoint URLs', () => {
  for (const schema of [{ $ref: 'https://example.org/schema' }, { pattern: 'abc' }])
    expect(() => checkInputSchema(schema)).toThrow()
  for (const target of ['http://example.org', 'https://u:p@example.org', 'https://example.org/?token=x'])
    expect(integrationServerSchema.safeParse({ ...config(target), transport: 'http' }).success).toBe(false)
  expect(agentName('a', 'b-c', '1')).not.toEqual(agentName('a', 'b.c', '1'))
})
it('imports Claude-style commands and server suggestions, rejects traversal and conflicts', async () => {
  const root = await temp()
  await mkdir(join(root, '.claude-plugin'))
  await mkdir(join(root, 'commands'))
  const manifest = join(root, '.claude-plugin', 'plugin.json')
  await writeFile(manifest, JSON.stringify({ name: 'demo', hooks: {} }))
  await writeFile(join(root, 'commands', 'go.md'), 'Review $ARGUMENTS')
  await writeFile(
    join(root, '.mcp.json'),
    JSON.stringify({
      mcpServers: { demo: { command: 'node', args: ['demo.js'] }, bad: { command: 'x', env: {} } }
    })
  )
  const plugin = await loadSxclawPlugin(root)
  expect(plugin.suggestions.map((s) => s.id)).toEqual(['demo'])
  expect(plugin.warnings.join(' ')).toMatch(/hooks/)
  expect(selectInstructions('/go setup', plugin.instructions)).toContain('Review setup')
  expect(selectInstructions('go setup', plugin.instructions)).toBe('')
  await writeFile(join(root, 'commands', 'more.md'), '---\nname: go\n---\nSecond')
  await expect(loadSxclawPlugin(root)).rejects.toThrow(/Conflicting/)
  await writeFile(manifest, JSON.stringify({ name: 'demo', skills: '../unsafe' }))
  await expect(loadSxclawPlugin(root)).rejects.toThrow(/Unsafe/)
})
