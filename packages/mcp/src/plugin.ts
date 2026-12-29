import { lstat, readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { integrationServerSchema, type IntegrationServer } from '@openassist/shared-contracts'

const id = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/)
const paths = z.union([z.string(), z.array(z.string()).max(32)]).transform((p) => [p].flat())
const manifestSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(100),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:[-+][a-z0-9.+-]+)?$/i)
    .default('1.0.0'),
  description: z.string().max(600).default('Local plugin'),
  skills: paths.optional(),
  commands: paths.optional(),
  panels: z
    .array(z.object({ title: z.string().min(1).max(100), text: z.string().max(4000) }).strict())
    .max(6)
    .optional(),
  settings: z.record(id, z.boolean()).optional(),
  assets: paths.optional(),
  mcpServers: z.unknown().optional(),
  permissions: z.array(z.enum(['instructions', 'tools', 'panels'])).optional()
})
export type Instruction = { name: string; description: string; body: string; automatic: boolean }
export type Plugin = {
  ruleFile?: 'AGENTS.md' | 'CLAUDE.md'
  id: string
  name: string
  version: string
  description: string
  warnings: string[]
  instructions: Instruction[]
  suggestions: IntegrationServer[]
  panels: { title: string; text: string }[]
  settings: Record<string, boolean>
  assets: { name: string; data: string }[]
}
const identifier = (text: string) =>
  id.parse(
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
  )
const containsSecret = (text: string) =>
  /(?:\b(?:sk-|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{12,}|bearer\s+[\w.-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(
    text
  )
export async function loadSxclawPlugin(
  directory: string,
  scope: IntegrationServer['scope'] = 'project'
): Promise<Plugin> {
  const root = resolve(directory)
  const info = await lstat(root)
  if (!info.isDirectory() || info.isSymbolicLink()) throw Error('Choose a local plugin directory.')
  let bytes = 0,
    count = 0
  async function pathTo(entry: string, optional = false) {
    const parts = entry.replace(/^\.\//, '').replace(/\/$/, '').split('/')
    if (parts.length > 10 || parts.some((part) => !part || /[:\\\0]|[. ]$/.test(part)))
      throw Error('Unsafe plugin path.')
    let path = root
    for (const part of parts) {
      path = join(path, part)
      const st = await lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (optional && error.code === 'ENOENT') return undefined
        throw error
      })
      if (!st) return undefined
      if (st.isSymbolicLink() || (!st.isDirectory() && (!st.isFile() || st.nlink !== 1)))
        throw Error('Plugin links and special files are unsupported.')
    }
    return path
  }
  async function read(entry: string) {
    const file = (await pathTo(entry))!
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 64000 || (bytes += stat.size) > 384000)
      throw Error('Plugin file size limit exceeded.')
    return readFile(file)
  }
  const text = async (entry: string) => {
    const body = (await read(entry))
      .toString('utf8')
      .replace(/^\uFEFF/, '')
      .replaceAll('\r\n', '\n')
    if (body.includes('\0') || containsSecret(body))
      throw Error('Remove credentials or binary data from the imported files.')
    return body
  }
  const warnings = new Set<string>()
  const native = await pathTo('sxclaw.plugin.json', true)
  const claude = !native && (await pathTo('.claude-plugin/plugin.json', true))
  const standalone = !native && !claude && (await pathTo('SKILL.md', true))
  if (!native && !claude && !standalone) {
    const rules = (await pathTo('AGENTS.md', true))
      ? 'AGENTS.md'
      : (await pathTo('CLAUDE.md', true))
        ? 'CLAUDE.md'
        : null
    if (!rules || scope !== 'project')
      throw Error('Choose a plugin or SKILL.md folder. Project rules require This project scope.')
    const body = (await text(rules)).trim()
    if (!body || body.length > 4000) throw Error('Select a project rule file with 1 to 4,000 characters.')
    return {
      id: 'project-rules',
      ruleFile: rules,
      name: 'Project rules',
      description: rules + ' applies to every task in this trusted project when enabled.',
      version: '1.0.0-' + createHash('sha256').update(body).digest('hex').slice(0, 10),
      instructions: [{ name: 'rules', description: 'Project preferences', automatic: true, body }],
      panels: [],
      settings: {},
      warnings: [],
      assets: [],
      suggestions: []
    }
  }
  const parseMd = async (entry: string) => {
    const source = await text(entry)
    const block = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(source)
    const yaml = parseDocument(block?.[1] || '{}', { strict: true, uniqueKeys: true })
    if (yaml.errors.length) throw Error('Invalid Markdown metadata.')
    const meta = z.record(z.string(), z.unknown()).parse(yaml.toJS({ maxAliasCount: 0 }))
    const body = source.slice(block?.[0].length ?? 0).trim()
    if (!body) throw Error('Empty instructions.')
    for (const k of Object.keys(meta))
      if (
        ![
          'name',
          'description',
          'title',
          'version',
          'license',
          'disable-model-invocation',
          'argument-hint',
          'tags',
          'author'
        ].includes(k)
      )
        warnings.add('Ignored skill field ' + k)
    if (/!\x60/.test(body)) warnings.add('Shell interpolation is disabled.')
    return { meta, body }
  }
  const single = standalone ? await parseMd('SKILL.md') : null
  const raw = single
    ? {
        name: single.meta.name ?? basename(root),
        description: single.meta.description,
        version: single.meta.version
      }
    : (JSON.parse(await text(native ? 'sxclaw.plugin.json' : '.claude-plugin/plugin.json')) as Record<
        string,
        unknown
      >)
  const manifest = manifestSchema.parse(raw)
  for (const k of Object.keys(raw))
    if (
      !Object.hasOwn(manifest, k) &&
      !['license', 'author', 'homepage', 'repository', 'keywords'].includes(k)
    )
      warnings.add('Unsupported plugin field ' + k)
  if (await pathTo('hooks', true)) warnings.add('Hooks are disabled.')
  const plugin: Plugin = {
    id: manifest.id ?? identifier(manifest.name),
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    panels: manifest.panels ?? [],
    settings: manifest.settings ?? {},
    assets: [],
    warnings: [],
    instructions: [],
    suggestions: []
  }
  const allowed = new Set(manifest.permissions ?? ['instructions', 'tools', 'panels'])
  async function collect(path: string, command: boolean, optional: boolean) {
    if (++count > 200) throw Error('Too many plugin entries.')
    const target = await pathTo(path, optional)
    if (!target) return
    if ((await lstat(target)).isDirectory()) {
      const entries = await readdir(target, { withFileTypes: true })
      if (entries.length > 200) throw Error('Too many plugin files.')
      for (const child of entries) {
        if (child.isSymbolicLink()) throw Error('Plugin links are unsupported.')
        if (
          child.isDirectory() ||
          (command ? /\.md$/i.test(child.name) : child.name.toLowerCase() === 'skill.md')
        )
          await collect(path.replace(/\/$/, '') + '/' + child.name, command, false)
        else warnings.add('Extra skill files and scripts are inactive.')
      }
      return
    }
    if (!path.toLowerCase().endsWith('.md')) throw Error('Instructions must be Markdown.')
    const { body, meta } = single ?? (await parseMd(path))
    const fallback = command ? basename(path, '.md') : (path.split('/').at(-2) ?? plugin.id)
    const name = identifier(typeof meta.name === 'string' ? meta.name : fallback)
    if (plugin.instructions.some((i) => i.name === name)) throw Error('Conflicting plugin command /' + name)
    if (body.length > 4000) warnings.add('Only the first 4,000 characters of /' + name + ' will be used.')
    plugin.instructions.push({
      name,
      body,
      description: String(meta.description ?? name).slice(0, 500),
      automatic: !command && meta['disable-model-invocation'] !== true
    })
  }
  if (allowed.has('instructions')) {
    for (const entry of manifest.skills ?? [single ? 'SKILL.md' : 'skills'])
      await collect(entry, false, !manifest.skills)
    if (!single)
      for (const entry of manifest.commands ?? ['commands']) await collect(entry, true, !manifest.commands)
  }
  if (allowed.has('panels')) {
    for (const asset of manifest.assets ?? []) {
      if (!/\.png$/i.test(asset)) throw Error('Only PNG assets are supported.')
      const buffer = await read(asset)
      if (
        buffer.length < 24 ||
        buffer.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
        buffer.readUInt32BE(16) > 1024 ||
        buffer.readUInt32BE(20) > 1024
      )
        throw Error('Invalid plugin image.')
      plugin.assets.push({
        name: basename(asset),
        data: 'data:image/png;base64,' + buffer.toString('base64')
      })
    }
  } else plugin.panels = []

  let servers = manifest.mcpServers
  if (!servers && !single && (await pathTo('.mcp.json', true))) servers = '.mcp.json'
  if (servers && allowed.has('tools')) {
    for (const item of [servers].flat()) {
      const object = z
        .record(z.string(), z.unknown())
        .parse(typeof item === 'string' ? JSON.parse(await text(item)) : item)
      const entries = z.record(z.string(), z.unknown()).parse(object.mcpServers ?? object)
      for (const [key, entry] of Object.entries(entries)) {
        const def = z
          .object({
            command: z.string().optional(),
            args: z.array(z.string()).optional(),
            url: z.string().optional(),
            type: z.enum(['http', 'stdio']).optional()
          })
          .strict()
          .safeParse(entry)
        if (!def.success || !id.safeParse(key).success || /\$\{/.test(JSON.stringify(entry))) {
          warnings.add(
            'Configure ' + key + ' manually. Environment, header and dynamic options were not imported.'
          )
          continue
        }
        const transport = def.data.url ? 'http' : 'stdio'
        if (
          (def.data.type && def.data.type !== transport) ||
          (def.data.url && def.data.command) ||
          def.data.args?.some((v) => /(token|password|secret|api[_-]?key)\b/i.test(v))
        ) {
          warnings.add('Review the transport and remove sensitive arguments for ' + key)
          continue
        }
        const result = integrationServerSchema.safeParse({
          id: key,
          title: key,
          scope,
          transport,
          args: def.data.args ?? [],
          target: def.data.url ?? def.data.command,
          access: 'read',
          allowed: [],
          enabled: false
        })
        if (result.success) plugin.suggestions.push(result.data)
        else warnings.add('Unsupported server ' + key)
      }
    }
  }
  if (
    !plugin.instructions.length &&
    !plugin.panels.length &&
    !plugin.suggestions.length &&
    !plugin.assets.length
  )
    throw Error('No compatible plugin content found. ' + [...warnings].join(' '))
  plugin.warnings = [...warnings]
  return plugin
}

export function selectInstructions(task: string, entries: Instruction[]) {
  const slash = /^\/([\w-]+(?::[\w-]+)?)(?:\s|$)/.exec(task.trim())
  const words = new Set(task.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
  const candidates = entries
    .map((item) => {
      const terms = new Set(
        (item.name + ' ' + item.description).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
      )
      const score = slash
        ? Number(item.name === slash[1])
        : item.automatic
          ? [...terms].filter(
              (t) =>
                words.has(t) &&
                !['the', 'and', 'for', 'with', 'this', 'from', 'your', 'use', 'can', 'that'].includes(t)
            ).length
          : 0
      return { item, score }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
  if (slash && candidates.length > 1) throw Error('Ambiguous slash command. Use the plugin prefix.')
  const args = slash ? task.trim().slice(slash[0].length) : ''
  return candidates
    .slice(0, 3)
    .map(({ item }) => '/' + item.name + '\n' + item.body.replaceAll('$ARGUMENTS', () => args).slice(0, 4000))
    .join('\n\n')
}
