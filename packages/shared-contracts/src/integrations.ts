import { z } from 'zod'

const key = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/)
const label = z.string().trim().min(1).max(100)
const name = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9_.:/-]+$/)
const scope = z.enum(['project', 'global'])
export const starterIds = [
  'files',
  'git',
  'github',
  'sqlite',
  'browser',
  'docker',
  'terminal',
  'http',
  'docs'
] as const
export const integrationServerSchema = z
  .object({
    id: key,
    title: label,
    scope,
    plugin: key.optional(),
    transport: z.enum(['stdio', 'http', 'builtin']),
    target: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .regex(/^[^\0\r\n]+$/),
    args: z
      .array(
        z
          .string()
          .max(2048)
          .regex(/^[^\0\r\n]*$/)
      )
      .max(32),
    enabled: z.boolean(),
    access: z.enum(['read', 'review']),
    allowed: z.array(name).max(200)
  })
  .strict()
  .superRefine((s, ctx) => {
    const check = (ok: boolean, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', message })
    }
    if (s.transport !== 'stdio') check(!s.args.length, 'Only local programs take arguments.')
    if (s.transport === 'builtin') check(z.enum(starterIds).safeParse(s.target).success, 'Unknown starter.')
    if (s.transport === 'http') {
      const url = URL.parse(s.target)
      check(
        !!url &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          (url.protocol === 'https:' ||
            (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))),
        'Use HTTPS or loopback HTTP without credentials, query or fragment.'
      )
    }
  })
export type IntegrationServer = z.infer<typeof integrationServerSchema>
const selection = { id: key, scope }
export const integrationInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict(),
  z
    .object({
      action: z.literal('save'),
      server: integrationServerSchema,
      token: z
        .string()
        .max(4096)
        .regex(/^[\x21-\x7e]*$/)
        .optional()
    })
    .strict(),
  z
    .object({
      action: z.enum(['connect', 'disconnect', 'refresh', 'remove', 'enable', 'disable', 'ping']),
      ...selection
    })
    .strict(),
  z
    .object({
      action: z.literal('invoke'),
      ...selection,
      kind: z.enum(['tool', 'resource', 'prompt']),
      name: z.string().min(1).max(2048),
      json: z.string().max(16000)
    })
    .strict(),
  z.object({ action: z.literal('import'), scope }).strict(),
  z
    .object({ action: z.enum(['enablePlugin', 'disablePlugin', 'removePlugin', 'rollback']), ...selection })
    .strict(),
  z.object({ action: z.literal('setting'), ...selection, field: key, value: z.boolean() }).strict(),
  z.object({ action: z.enum(['resume', 'dismiss']), job: z.uuid() }).strict()
])
const entry = z.object({
  name: z.string(),
  description: z.string(),
  readOnly: z.boolean(),
  schema: z.string()
})
export const integrationStateSchema = z.object({
  project: z.string().nullable(),
  trusted: z.boolean(),
  servers: z.array(
    z.object({
      config: integrationServerSchema,
      secret: z.boolean(),
      connected: z.boolean(),
      error: z.string(),
      tools: z.array(entry),
      resources: z.array(entry),
      prompts: z.array(entry)
    })
  ),
  plugins: z.array(
    z.object({
      ...selection,
      name: label,
      version: z.string(),
      description: z.string(),
      enabled: z.boolean(),
      previous: z.string().nullable(),
      warnings: z.array(z.string()),
      commands: z.array(z.string()),
      suggestions: z.array(integrationServerSchema),
      instructions: z.array(z.object({ description: z.string(), body: z.string(), automatic: z.boolean() })),
      panels: z.array(z.object({ title: label, text: z.string() })),
      settings: z.record(key, z.boolean()),
      assets: z.array(z.object({ name: z.string(), data: z.string() }))
    })
  ),
  events: z.array(z.object({ at: z.number(), subject: z.string(), result: z.string() })),
  jobs: z.array(z.object({ id: z.uuid(), label: z.string() })),
  output: z.string().optional()
})
export const integrationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: integrationStateSchema }),
  z.object({ ok: z.literal(false), error: z.string() })
])
export type IntegrationInput = z.infer<typeof integrationInputSchema>
export type IntegrationState = z.infer<typeof integrationStateSchema>
export type IntegrationResult = z.infer<typeof integrationResultSchema>
