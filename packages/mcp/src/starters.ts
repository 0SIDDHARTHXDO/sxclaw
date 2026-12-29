import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { delimiter, isAbsolute, join, relative, sep } from 'node:path'
import { stat, open, realpath } from 'node:fs/promises'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema
} from '@modelcontextprotocol/sdk/types.js'
import { getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { resolveWorkspacePath, webFetchTool, htmlToText, assertSafeUrl } from '@openassist/tools'
import { z } from 'zod'

type StarterHost = {
  root: string
  browser?: (url: string, signal: AbortSignal) => Promise<{ title: string; html: string }>
}
const exec = promisify(execFile)
const filename = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) =>
      !isAbsolute(value) &&
      !/[:\0]|(?:^|[\\/])(?:\.{2}|\.git|\.ssh|\.env[^\\/]*|\.npmrc)(?:$|[\\/])|\.(?:key|pem|pfx)$/i.test(
        value
      )
  )
const publicUrl = z
  .string()
  .url()
  .max(2000)
  .regex(/^https:\/\//)
const repoPart = z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,80}$/)
const file = async (root: string, path: string) => {
  const target = resolveWorkspacePath(root, filename.parse(path))
  const resolved = await realpath(target)
  resolveWorkspacePath(root, resolved)
  const info = await stat(resolved)
  if (!info.isFile() || info.nlink !== 1) throw Error('Choose a regular file.')
  return resolved
}
const read = async (root: string, path: string) => {
  const fd = await open(await file(root, path), 'r')
  try {
    const buffer = Buffer.alloc(32001)
    const { bytesRead } = await fd.read(buffer)
    const text = buffer.toString('utf8', 0, Math.min(32000, bytesRead))
    if (text.includes('\0')) throw Error('Choose a text file.')
    return text + (bytesRead > 32000 ? '\n[truncated]' : '')
  } finally {
    await fd.close()
  }
}

function starter<T extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: T,
  run: (args: z.infer<z.ZodObject<T>>, host: StarterHost, signal: AbortSignal) => Promise<string>
) {
  const schema = z.object(shape).strict()
  const { $schema, ...json } = z.toJSONSchema(schema)
  return {
    spec: {
      name,
      description,
      inputSchema: { ...json, type: 'object' as const },
      annotations: { readOnlyHint: true }
    },
    run: (raw: unknown, host: StarterHost, signal: AbortSignal) => run(schema.parse(raw), host, signal)
  }
}

async function command(cmd: string, args: string[], root: string, signal: AbortSignal) {
  // On Windows, spawning a bare name can prefer an executable in the project.
  const project = await realpath(root)
  const program = process.platform === 'win32' ? cmd + '.exe' : cmd
  let executable: string | undefined
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir) || dir.startsWith('\\\\')) continue
    const path = await realpath(join(dir, program)).catch(() => undefined)
    if (!path) continue
    const rel = relative(project, path)
    if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) continue
    if ((await stat(path)).isFile()) {
      executable = path
      break
    }
  }
  if (!executable) throw Error('The local command is unavailable.')
  const { stdout } = await exec(executable, args, {
    cwd: root,
    signal,
    timeout: 10000,
    windowsHide: true,
    maxBuffer: 64000,
    env: {
      ...getDefaultEnvironment(),
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null'
    }
  })
  return stdout.trim() || 'No changes.'
}
async function fetchText(url: string, signal: AbortSignal) {
  const result = await webFetchTool.execute(webFetchTool.parseInput({ url }), { signal, workspaceRoot: '' })
  return result.content
}

// Each server offers a small, reviewed operation. There is no arbitrary shell, SQL or write primitive.
const starters = {
  files: starter(
    'read_text',
    'Read a project text file up to 32 KB.',
    { path: filename },
    ({ path }, { root }) => read(root, path)
  ),
  docs: starter('read_readme', 'Read README.md in the active project.', {}, (_, host) =>
    read(host.root, 'README.md')
  ),
  git: starter('status', 'Show local Git branch and changed paths.', {}, (_, { root }, signal) =>
    command(
      'git',
      [
        '--no-pager',
        '--no-optional-locks',
        '-c',
        'core.fsmonitor=false',
        'status',
        '--short',
        '--branch',
        '--ignore-submodules=all'
      ],
      root,
      signal
    )
  ),
  github: starter(
    'repository',
    'Read public GitHub repository metadata.',
    { owner: repoPart, repo: repoPart },
    ({ owner, repo }, _, signal) => fetchText('https://api.github.com/repos/' + owner + '/' + repo, signal)
  ),
  sqlite: starter(
    'schema',
    'List table and view names in a project SQLite database.',
    { path: filename },
    async ({ path }, { root }) => {
      if (!/\.(?:db|sqlite|sqlite3)$/i.test(path)) throw Error('Choose a SQLite database.')
      const sqlite = process.getBuiltinModule('node:sqlite')
      if (!sqlite) throw Error('SQLite is unavailable.')
      const db = new sqlite.DatabaseSync(await file(root, path), { readOnly: true, allowExtension: false })
      try {
        db.exec('PRAGMA trusted_schema=OFF')
        return JSON.stringify(
          db.prepare("SELECT type,name FROM sqlite_schema WHERE type IN ('table','view') LIMIT 200").all()
        )
      } finally {
        db.close()
      }
    }
  ),
  browser: starter(
    'inspect_page',
    'Open a public HTTPS page in an isolated browser and read its text.',
    { url: publicUrl },
    async ({ url }, host, signal) => {
      if (!host.browser) throw Error('Browser unavailable.')
      await assertSafeUrl(url)
      const page = await host.browser(url, signal)
      return page.title + '\n' + htmlToText(page.html).slice(0, 20000)
    }
  ),
  docker: starter(
    'containers',
    'List local running Docker containers and status.',
    {},
    (_, { root }, signal) =>
      command(
        'docker',
        [
          '--host',
          process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock',
          'ps',
          '--format',
          '{{.Names}} {{.Status}}'
        ],
        root,
        signal
      )
  ),
  terminal: starter(
    'version',
    'Check a local CLI version without running project scripts.',
    { program: z.enum(['node', 'git', 'rustc', 'python', 'java']) },
    ({ program }, { root }, signal) => command(program, ['--version'], root, signal)
  ),
  http: starter('get', 'Read public HTTPS text or JSON.', { url: publicUrl }, ({ url }, _, signal) =>
    fetchText(url, signal)
  )
}
export async function starterTransport(id: string, host: StarterHost) {
  if (!Object.hasOwn(starters, id)) throw Error('Unknown starter server.')
  const tool = starters[id as keyof typeof starters]
  const docs = id === 'docs'
  const server = new Server(
    { name: 'sxclaw-' + id, version: '1.0.0' },
    { capabilities: { tools: {}, ...(docs ? { resources: {}, prompts: {} } : {}) } }
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [tool.spec] }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    if (params.name !== tool.spec.name) throw Error('Unknown tool.')
    return { content: [{ type: 'text', text: await tool.run(params.arguments ?? {}, host, signal) }] }
  })
  if (docs) {
    const uri = 'sxclaw://project/readme'
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: [{ name: 'README.md', uri }]
    }))
    server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
      if (params.uri !== uri) throw Error('Unknown resource.')
      return { contents: [{ uri, text: await read(host.root, 'README.md') }] }
    })
    server.setRequestHandler(ListPromptsRequestSchema, async () => ({
      prompts: [{ name: 'onboard', description: 'Explain project setup and tests.' }]
    }))
    server.setRequestHandler(GetPromptRequestSchema, async ({ params }) => {
      if (params.name !== 'onboard') throw Error('Unknown prompt.')
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Read the project README, explain setup, and identify the test command. Flag missing prerequisites.'
            }
          }
        ]
      }
    })
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  return clientTransport
}
