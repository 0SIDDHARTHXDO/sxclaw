import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import {
  PromptListChangedNotificationSchema,
  ResourceListChangedNotificationSchema,
  ToolListChangedNotificationSchema
} from '@modelcontextprotocol/sdk/types.js'
import Ajv from 'ajv/dist/2020.js'
import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation/types.js'
import type { ValidateFunction } from 'ajv'
import { z } from 'zod'
import { integrationServerSchema, type IntegrationServer } from '@openassist/shared-contracts'
import { assertSafeUrl } from '@openassist/tools'
import { starterTransport } from './starters'

type Host = Parameters<typeof starterTransport>[1]
type Kind = 'tool' | 'resource' | 'prompt'
type Args = Record<string, unknown>
type Entry = { name: string; description: string; readOnly: boolean; schema: string }
const options = (signal?: AbortSignal) => ({ timeout: 15000, ...(signal ? { signal } : {}) })
export const digest = (data: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(data) ?? 'undefined')
    .digest('hex')
const safeName = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9_.:/-]+$/)
export const agentName = (id: string, name: string, identity: string) =>
  ('mcp_' + id + '_' + name).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 46) +
  '_' +
  digest([id, name, identity]).slice(0, 16)

const compiler = new Ajv({ strict: false, validateFormats: false, ownProperties: true, addUsedSchema: false })
export function checkInputSchema(schema: unknown, builtin = false): ValidateFunction {
  const serialized = JSON.stringify(schema)
  if (
    !schema ||
    typeof schema !== 'object' ||
    serialized.length > 24000 ||
    (!builtin && /"(?:pattern|patternProperties|\$data|\$dynamicRef|\$recursiveRef)"\s*:/.test(serialized))
  ) {
    throw Error('Unsupported or excessive tool schema.')
  }
  // Reject cyclic/remote references before compiling untrusted schemas.
  const visit = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object') return
    if (depth > 20 || Object.hasOwn(node, '$ref')) throw Error('Unsupported nested schema or reference.')
    for (const value of Object.values(node)) visit(value, depth + 1)
  }
  visit(schema, 0)
  try {
    return compiler.compile(schema)
  } finally {
    compiler.removeSchema(schema)
  }
}

export async function createMcpTransport(
  config: IntegrationServer,
  host: Host,
  token?: string
): Promise<Transport> {
  const { target, args, transport } = integrationServerSchema.parse(config)
  if (transport === 'builtin') return starterTransport(target, host)
  if (transport === 'stdio') {
    if (
      !isAbsolute(target) ||
      /^[/\\]{2}/.test(target) ||
      (process.platform === 'win32' && !/\.exe$/i.test(target))
    )
      throw Error('Select an absolute local executable path.')
    return new StdioClientTransport({
      command: target,
      args,
      cwd: host.root,
      stderr: 'ignore',
      maxBufferSize: 2 * 1024 * 1024
    })
  }
  const endpoint = new URL(target)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) await assertSafeUrl(endpoint.href)
  return new StreamableHTTPClientTransport(endpoint, {
    requestInit: { redirect: 'error', ...(token ? { headers: { Authorization: 'Bearer ' + token } } : {}) },
    fetch: async (url, init) => {
      if (new URL(url).href !== endpoint.href) throw Error('Unexpected MCP destination.')
      const response = await fetch(url, { ...init, redirect: 'error', credentials: 'omit' })
      if (!response.body) return response
      let size = 0
      const bounded = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength
            if (size > 4 * 1024 * 1024) throw Error('MCP stream exceeded the response limit.')
            controller.enqueue(chunk)
          }
        })
      )
      return new Response(bounded, { headers: response.headers, status: response.status })
    }
  })
}
async function collect<T>(
  load: (p: { cursor?: string }) => Promise<{ rows: T[]; next?: string | undefined }>
) {
  const all: T[] = []
  let cursor: string | undefined
  for (let page = 0; page < 20; page++) {
    const { rows, next } = await load(cursor === undefined ? {} : { cursor })
    all.push(...rows)
    if (all.length > 256) throw Error('Server catalog exceeds 256 entries.')
    if (next === undefined) return all
    cursor = next
  }
  throw Error('MCP pagination did not finish.')
}

export class McpClient {
  readonly #sdk = new Client(
    { name: 'SXCLAW', version: '1.0.0' },
    {
      capabilities: {},
      jsonSchemaValidator: {
        getValidator<T>(schema: JsonSchemaType) {
          const validate = checkInputSchema(schema)
          return (data: unknown) =>
            validate(data)
              ? { valid: true as const, data: data as T, errorMessage: undefined }
              : { valid: false as const, data: undefined, errorMessage: 'Unsupported server result.' }
        }
      }
    }
  )
  #secret: string | undefined
  #closed = false
  #revision = 0
  #refreshTimer?: ReturnType<typeof setTimeout>
  #validators = new Map<string, ValidateFunction>()
  #transport: Transport | undefined
  discovery: { tools: Entry[]; prompts: Entry[]; resources: Entry[] } = {
    tools: [],
    resources: [],
    prompts: []
  }
  constructor(
    readonly config: IntegrationServer,
    readonly onClose: () => void = () => {}
  ) {
    const refresh = () => {
      clearTimeout(this.#refreshTimer)
      this.#refreshTimer = setTimeout(() => void this.refresh().catch(() => this.close()), 120)
    }
    this.#sdk.setNotificationHandler(ToolListChangedNotificationSchema, refresh)
    this.#sdk.setNotificationHandler(ResourceListChangedNotificationSchema, refresh)
    this.#sdk.setNotificationHandler(PromptListChangedNotificationSchema, refresh)
    this.#sdk.onclose = () => {
      this.#closed = true
      clearTimeout(this.#refreshTimer)
      this.onClose()
    }
  }
  get revision() {
    return this.#revision
  }
  get connected() {
    return !!this.#transport && !this.#closed && this.#revision > 0
  }
  async connect(transport: Transport, signal?: AbortSignal, token?: string) {
    this.#secret = token
    if (this.#closed || this.#transport) throw Error('Use a fresh MCP connection.')
    this.#transport = transport
    try {
      await this.#sdk.connect(transport, options(signal))
      await this.refresh(signal)
    } catch (err) {
      await this.close()
      throw err
    }
  }
  async refresh(signal?: AbortSignal) {
    const caps = this.#sdk.getServerCapabilities()
    if (!caps || this.#closed) throw Error('Server disconnected.')
    const opts = options(signal)
    const revision = this.#revision
    const [tools, resources, prompts] = await Promise.all([
      caps.tools
        ? collect(async (p) => {
            const r = await this.#sdk.listTools(p, opts)
            return { rows: r.tools, next: r.nextCursor }
          })
        : [],
      caps.resources
        ? collect(async (p) => {
            const r = await this.#sdk.listResources(p, opts)
            return { rows: r.resources, next: r.nextCursor }
          })
        : [],
      caps.prompts
        ? collect(async (p) => {
            const r = await this.#sdk.listPrompts(p, opts)
            return { rows: r.prompts, next: r.nextCursor }
          })
        : []
    ])
    const metadata = JSON.stringify([tools, resources, prompts])
    if (metadata.length > 600000 || (this.#secret && metadata.includes(this.#secret)))
      throw Error('Unsafe server metadata.')
    for (const list of [tools.map((t) => t.name), resources.map((r) => r.uri), prompts.map((p) => p.name)]) {
      if (new Set(list).size !== list.length) throw Error('Duplicate server entry.')
    }
    const validators = new Map<string, ValidateFunction>()
    const discovery = {
      tools: tools.map((t) => {
        const name = safeName.parse(t.name)
        if (validators.has(name)) throw Error('Duplicate MCP tool name.')
        let description = (t.description || name).slice(0, 440)
        let schema = JSON.stringify(t.inputSchema)
        try {
          validators.set(name, checkInputSchema(t.inputSchema, this.config.transport === 'builtin'))
        } catch {
          schema = ''
          description = 'Unsupported input schema. This tool is unavailable.'
        }
        return { name, description, readOnly: t.annotations?.readOnlyHint === true, schema }
      }),
      resources: resources.map((r) => ({
        name: r.uri,
        description: (r.description || r.name).slice(0, 440),
        readOnly: true,
        schema: ''
      })),
      prompts: prompts.map((p) => ({
        name: p.name,
        description: (p.description || p.name).slice(0, 440),
        readOnly: true,
        schema: JSON.stringify(p.arguments ?? [])
      }))
    }
    if (this.#closed || revision !== this.#revision) return
    if (JSON.stringify(discovery).length > 600000) throw Error('Server catalog too large.')
    this.#validators = validators
    this.discovery = discovery
    this.#revision++
  }
  async ping(signal?: AbortSignal) {
    await this.#sdk.ping(options(signal))
  }
  validate(kind: Kind, name: string, args: Args) {
    if (!this.connected || JSON.stringify(args).length > 16000)
      throw Error('Invalid request or disconnected server.')
    const { tools, prompts, resources } = this.discovery
    const entry = (kind === 'tool' ? tools : kind === 'resource' ? resources : prompts).find(
      (t) => t.name === name
    )
    if (!entry) throw Error('Unknown MCP item.')
    if (kind === 'tool') {
      if (!this.config.allowed.includes(name) || (this.config.access === 'read' && !entry.readOnly))
        throw Error('Tool disabled by policy.')
      if (!this.#validators.get(name)?.(args)) throw Error('Arguments do not match the tool schema.')
    }
    if (kind === 'resource' && Object.keys(args).length) throw Error('Resources take no arguments.')
    if (kind === 'prompt') {
      const fields = JSON.parse(entry.schema) as { name: string; required?: boolean }[]
      if (
        fields.some((f) => f.required && !Object.hasOwn(args, f.name)) ||
        Object.keys(args).some((k) => !fields.some((f) => f.name === k) || typeof args[k] !== 'string')
      )
        throw Error('Check prompt arguments.')
    }
    return entry
  }
  async run(kind: Kind, name: string, args: Args, signal: AbortSignal) {
    this.validate(kind, name, args)
    signal.throwIfAborted()
    const opts = { signal, timeout: 180000 }
    if (kind === 'tool') {
      const r = await this.#sdk.callTool({ name, arguments: args }, undefined, opts)
      return {
        content: JSON.stringify(r.structuredContent ?? r.content).slice(0, 24000),
        isError: !!r.isError
      }
    }
    const data =
      kind === 'prompt'
        ? await this.#sdk.getPrompt({ name, arguments: args as Record<string, string> }, opts)
        : await this.#sdk.readResource({ uri: name }, opts)
    return { content: JSON.stringify(data).slice(0, 24000), isError: false }
  }
  async close() {
    clearTimeout(this.#refreshTimer)
    this.#closed = true
    this.#secret = undefined
    await this.#sdk.close().catch(() => undefined)
  }
}
