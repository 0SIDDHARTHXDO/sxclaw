import { lstat, open, realpath } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { z } from 'zod'

const limit = 16 * 1024
const location = '.sxclaw/rules.json'
const pathKey = (value: string) => value.normalize('NFC').replaceAll('\\', '/').split('/')
  .filter(part => part && part !== '.').map(part => part.replace(/[. ]+$/, '')).join('/').toLowerCase()
const rulePath = z.string().trim().min(1).max(240).refine(path =>
  !/[\\:*?"<>|\x00-\x1f]/.test(path) && path.replace(/\/$/, '').split('/').every(part => part && !/[. ]$/.test(part)))
const schema = z.object({
  domains: z.array(z.object({
    words: z.array(z.string().trim().regex(/^[\p{L}\p{N}_-]{2,40}$/u)).min(1).max(12),
    paths: z.array(rulePath).min(1).max(12)
  }).strict()).max(32).optional(),
  protectedPaths: z.array(rulePath).max(100).default([]),
  allowDelete: z.boolean().default(true),
  maxFilesPerPatch: z.number().int().min(1).max(64).default(64),
  requireTestsFor: z.array(rulePath).max(100).default([])
}).strict()

type Rules = z.infer<typeof schema>
type Target = { path: string; to?: string | null; remove?: boolean }
const matches = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')
const blocked = (why: string) => new Error('Project rules · ' + why + ' Check ' + location + '.')

// Local data only. A repository can narrow the allowed patch, never add privileges,
// shell commands, provider instructions or approval exceptions.
export async function readProjectRules(root: string): Promise<Rules | null> {
  const folder = join(root, '.sxclaw')
  const file = join(root, location)
  let found = false
  try {
    const directory = await lstat(folder)
    if (directory.isSymbolicLink() || !directory.isDirectory()) throw blocked('Expected a local .sxclaw folder.')
    const info = await lstat(file)
    found = true
    if (!info.isFile() || info.nlink !== 1 || info.size > limit) throw blocked('Use a regular rules file under 16 KB.')
    if (relative(await realpath(root), await realpath(file)).replaceAll('\\', '/') !== location) throw blocked('Linked rules are not supported.')
    const handle = await open(file, 'r')
    try {
      const current = await handle.stat()
      if (info.dev !== current.dev || info.ino !== current.ino || !current.isFile() || current.nlink !== 1 || current.size > limit) {
        throw blocked('Rules changed during access. Retry.')
      }
      const bytes = Buffer.alloc(limit + 1)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
      if (bytesRead !== current.size) throw blocked('Rules changed during access. Retry.')
      const parsed = schema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead))))
      if (!parsed.success) throw blocked('Invalid field ' + String(parsed.error.issues[0]?.path[0] ?? 'or unknown option') + '.')
      return parsed.data
    } finally { await handle.close() }
  } catch (error) {
    if (!found && (error as NodeJS.ErrnoException).code === 'ENOENT') return null
    if (error instanceof Error && error.message.startsWith('Project rules · ')) throw error
    throw blocked('Cannot read the rules. Use valid UTF-8 JSON.')
  }
}

export function checkProjectRules(rules: Rules | null, targets: Target[]) {
  const protectedPaths = [location, ...(rules?.protectedPaths ?? []).map(pathKey)]
  const paths = new Set<string>()
  for (const target of targets) {
    if (rules && !rules.allowDelete && target.remove) throw blocked('File deletion is disabled.')
    for (const path of [target.path, target.to]) {
      if (!path) continue
      const key = pathKey(path)
      if (!key || key.split('/').includes('..') || protectedPaths.some(p => matches(key, p) || matches(p, key))) {
        throw blocked('A protected path cannot be edited by this agent.')
      }
      paths.add(key)
    }
  }
  if (!rules) return
  if (paths.size > rules.maxFilesPerPatch) throw blocked('Limit this change to ' + rules.maxFilesPerPatch + ' file paths.')
  if (rules.requireTestsFor.some(prefix => [...paths].some(path => matches(path, pathKey(prefix)))) &&
      !targets.some(target => !target.remove && !target.to &&
        /(?:^|\/)(?:tests?|__tests__|spec)\/.+|(?:^|\/)test_[^/]+\.py$|(?:\.test|\.spec|_test|Tests?)\.[a-z0-9]+$/i.test(target.path))) {
    throw blocked('Include a corresponding test file in this change.')
  }
}
