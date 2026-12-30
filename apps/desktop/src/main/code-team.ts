import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, lstat, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, isAbsolute, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { SecretRedactor } from '@openassist/sentinel'
import { resolveWorkspacePath } from '@openassist/tools'
import type { CodePatchOp } from '@openassist/shared-contracts'
import type { ToolDefinition } from '@openassist/providers'
import { checkTeamImports } from './code-team-contracts'
import { parseScript } from './code-project-lens'
import { ensureRepository, localGit } from './code-engineering-git'

export const teamTool: ToolDefinition = {
  name: 'parallel_develop',
  description: 'Delegate 2–8 distinct files in isolated worktrees, up to four workers concurrently. Use create:true only for new files in existing folders. List prerequisite job paths in dependsOn to pass their checked candidates to a later worker, e.g. API before client and tests. No cycles. One approved batch, one combined proposal.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['jobs'],
    properties: { jobs: { type: 'array', minItems: 2, maxItems: 8, items: {
      type: 'object', additionalProperties: false, required: ['path', 'task'],
      properties: { path: { type: 'string', maxLength: 240 }, task: { type: 'string', maxLength: 800 }, create: { type: 'boolean' },
        role: {type:'string',enum:['frontend','backend','database','test','integration','architect','debugger','reviewer']},
        dependsOn: {type:'array',maxItems:3, items:{type:'string',maxLength:240}} }
    } } }
  }
}

const redact = new SecretRedactor()
const assignment = z.object({ path: z.string().min(1).max(240), task: z.string().trim().min(1).max(800), create: z.boolean().optional(),
  role: z.enum(['frontend','backend','database','test','integration','architect','debugger','reviewer']).optional(),
  dependsOn: z.array(z.string().min(1).max(240)).max(3).optional() }).strict()
type Assignment = z.infer<typeof assignment>
const answer = z.object({ edits: z.array(z.object({
  find: z.string().min(1).max(32_000), replace: z.string().max(32_000)
}).strict()).min(1).max(24) }).strict()

export function parseJobs(input: unknown): Assignment[] {
  const parsed = z.object({ jobs: z.array(assignment).min(2).max(8) }).strict().safeParse(input)
  if (!parsed.success) throw new Error('Provide 2–8 separate file assignments with path and task.')
  const owns = new Set<string>()
  for (const { path, task } of parsed.data.jobs) {
    if (path.split('/').some(part => !/^[\p{L}\p{N}_@][\p{L}\p{N}._@ -]*$/u.test(part) || /[. ]$/.test(part) ||
          /^(?:con|nul|aux|prn|lpt\d|com\d|node_modules|vendor|secrets?|credentials?|id_rsa)(?:[._-]|$)/i.test(part)) ||
        !/\.(?:[cm]?[jt]sx?|css|html|vue|svelte|json|py|rs|go|cs|java|kt|cpp|cxx|cc|hpp|c|h|rb|dart|swift|sql|php)$/i.test(path) ||
        redact.redactText(path + '\n' + task) !== path + '\n' + task) throw new Error('Only non-sensitive workspace source paths and assignments are allowed.')
    const key = path.normalize('NFC').toLowerCase()
    if ([...owns].some(other => key === other || key.startsWith(other + '/') || other.startsWith(key + '/'))) throw new Error('File ownership conflict. Assign each file to one worker only.')
    owns.add(key)
  }
  schedule(parsed.data.jobs)
  return parsed.data.jobs
}

export function schedule(jobs: Assignment[]) {
  const done = new Set<string>()
  const waves: number[][] = []
  while (done.size < jobs.length) {
    const ready = jobs.flatMap((job,i) => !done.has(job.path) &&
      (job.dependsOn ?? []).every(path => done.has(path)) ? [i] : []).slice(0,4)
    if (!ready.length) throw new Error('Every dependency must name another job in this batch. Remove cycles and duplicate paths.')
    for (const i of ready) done.add(jobs[i]!.path)
    waves.push(ready)
  }
  return waves
}

function applyWorkerEdits(source: string, response: string, create = false): string {
  let edits
  try {
    if (response.length > 96_000) throw new Error()
    const json: unknown = JSON.parse(response.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
    if (create) {
      const { content } = z.object({ content: z.string().max(48_000) }).strict().parse(json)
      if (!content.trim() || content.includes('\0') || redact.redactText(content) !== content) throw new Error()
      return content
    }
    edits = answer.parse(json).edits
  } catch { throw new Error('Worker returned invalid edit JSON. No edits were merged.') }
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const spans = edits.map(edit => {
    const find = edit.find.replace(/\r?\n/g, eol)
    const at = source.indexOf(find)
    if (at < 0 || at !== source.lastIndexOf(find)) throw new Error('Worker edit must match exactly one original span.')
    return { at, end: at + find.length, replace: edit.replace.replace(/\r?\n/g, eol) }
  }).sort((a,b) => b.at - a.at)
  let result = source, end = source.length
  for (const span of spans) {
    if (span.end > end) throw new Error('Overlapping edits in one worker result.')
    result = result.slice(0, span.at) + span.replace + result.slice(span.end)
    end = span.at
  }
  if (!result.trim() || result === source || result.includes('\0') || result.length > 96_000 || redact.redactText(result) !== result) {
    throw new Error('Worker result is empty, unchanged, sensitive, or exceeds the size limit.')
  }
  return result
}

type FileData = { content: string; hash: string; secretGuarded: boolean }
// Window-local recovery for a partially completed team request. No credential,
// message, source path or worker response is persisted to the user profile.
export class TeamCheckpoints {
  readonly #rows = new Map<string, {response: string; expires: number}>()
  constructor(private readonly now = Date.now) {}
  clear() { this.#rows.clear() }
  read(key: string) {
    const row = this.#rows.get(key)
    if (!row || row.expires <= this.now()) {
      this.#rows.delete(key)
      return undefined
    }
    return row.response
  }
  remember(key: string, response: string) {
    if (response.length > 96_000 || redact.redactText(response) !== response) return
    this.#rows.delete(key)
    if (this.#rows.size >= 8) this.#rows.delete(this.#rows.keys().next().value!)
    this.#rows.set(key, { response, expires: this.now() + 10 * 60 * 1000 })
  }
  remove(keys: string[]) { for (const key of keys) this.#rows.delete(key) }
}

type TeamOptions = {
  recovery?: { store: TeamCheckpoints; scope: string }
  root: string; signal: AbortSignal; jobs: Assignment[]
  read: (path: string) => Promise<FileData>
  guard: () => Promise<void>
  generate: (job: Assignment, source: string, signal: AbortSignal, dependencies: {path:string;content:string}[]) => Promise<string>
  progress: (label: string) => void
}

async function assertNewPath(root: string, path: string, signal: AbortSignal) {
  const full = join(root, path)
  if (await realpath(dirname(full)) !== dirname(full)) throw new Error('Create files only inside an existing non-linked project folder.')
  const existing = await lstat(full).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (existing || await localGit(root, ['ls-files', '--cached', '-z', '--', path], signal)) {
    throw new Error('Creation conflict. A file or Git entry already exists for ' + path)
  }
  try {
    await localGit(root, ['check-ignore', '--no-index', '-q', '--', path], signal)
  } catch (error) {
    if ((error as { code?: number }).code === 1) return
    throw error
  }
  throw new Error('Team cannot create ignored paths.')
}

/** No checkout, hooks, shell commands or project scripts. Each disposable worktree
 * gets only its assigned disk snapshot. The live repository receives no writes. */
export async function runFileTeam(options: TeamOptions) {
  const { root, jobs, signal } = options
  // Validate the complete dependency graph before allocating worktrees.
  const order = schedule(jobs).flat()
  await options.guard()
  const realRoot = await realpath(root)
  const tempParent = await realpath(tmpdir())
  const rel = relative(realRoot, tempParent)
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) throw new Error('Git worktrees require a temporary directory outside the project.')
  await ensureRepository(root, signal)
  const head = (await localGit(root, ['rev-parse', '--verify', 'HEAD^{commit}'], signal)).trim()
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) throw new Error('Commit a baseline before using Team.')
  const originals = new Map<string, FileData>()
  for (const { path, create } of jobs) {
    await options.guard()
    const absolute = resolveWorkspacePath(realRoot, path)
    if (create) {
      await assertNewPath(realRoot, path, signal)
      continue
    }
    const info = await lstat(absolute)
    if (!info.isFile() || info.nlink !== 1 || await realpath(absolute) !== join(realRoot, path)) throw new Error('Links and special files are excluded.')
    const entry = await localGit(root, ['ls-files', '--stage', '-z', '--', path], signal)
    if (!/^100(?:644|755) [a-f0-9]+ 0\t/.test(entry) || entry.slice(entry.indexOf('\t') + 1) !== path + '\0') {
      throw new Error('Each worker needs an existing tracked file without unresolved conflicts.')
    }
    const file = await options.read(path)
    if (file.secretGuarded || !file.content || file.content.length > 48_000 || file.content.includes('\0') ||
      redact.redactText(file.content) !== file.content) throw new Error('A selected file is guarded, empty, sensitive or exceeds 48,000 characters.')
    originals.set(path, file)
  }
  const recovery = options.recovery
  const used: string[] = []
  const batchKey = recovery && JSON.stringify([recovery.scope, realRoot, head, jobs,
    [...originals].map(([path, file]) => [path, file.hash])])
  const temp = await mkdtemp(join(tempParent, 'sxclaw-team-'))
  const dirs: string[] = []
  const stop = new AbortController()
  const shared = AbortSignal.any([signal, stop.signal])
  let firstFailure: unknown
  try {
    // Only Git metadata registration is serial. Inference and candidate checking overlap.
    for (let i = 0; i < jobs.length; i++) {
      await options.guard()
      const dir = join(temp, 'work-' + i)
      await localGit(root, ['worktree', 'add', '--quiet', '--detach', '--no-checkout', dir, head])
      dirs.push(dir)
    }
    const checked = new Map<string, string>()
    const runOne = async (index: number) => {
      const job = jobs[index]!
      try {
        const source = job.create ? '' : originals.get(job.path)!.content
        const file = join(dirs[index]!, job.path)
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, source, { flag: 'wx' })
        await options.guard()
        shared.throwIfAborted()
        options.progress((job.role ?? 'Worker') + ' ' + (index + 1) + ' · ' + job.path)
        const dependencies = [...new Set(job.dependsOn)].map(path => ({path,content:checked.get(path)!}))
        if (dependencies.reduce((size, file) => size + file.content.length, 0) > 48_000) {
          throw new Error('Prerequisite files exceed 48,000 characters. Use fewer dependencies or smaller jobs.')
        }
        const key = createHash('sha256').update(JSON.stringify([batchKey, index, source, dependencies])).digest('hex')
        used.push(key)
        const cached = recovery?.store.read(key)
        if (cached !== undefined) options.progress('Rechecking saved candidate · ' + job.path)
        const response = cached ?? await options.generate(job, source, shared, dependencies)
        shared.throwIfAborted()
        const result = applyWorkerEdits(source, response, job.create)
        await writeFile(file, result)
        const content = await readFile(file, 'utf8')
        if (content !== result) throw new Error('Worktree readback failed.')
        const script = /\.[cm]?[jt]sx?$/i.test(job.path)
        const json = /\.json$/i.test(job.path)
        try {
          if (script) parseScript(job.path, content)
          if (json) JSON.parse(content)
        } catch { throw new Error('Candidate syntax check failed for ' + job.path) }
        options.progress((script || json ? 'Syntax checked · ' : 'Edit spans checked · ') + job.path)
        shared.throwIfAborted()
        if (cached === undefined) recovery?.store.remember(key, response)
        checked.set(job.path, content)
      } catch (error) {
        firstFailure ??= error
        stop.abort()
        throw error
      }
    }
    // Start a dependent as soon as its own checked inputs exist. Prefer the
    // longest remaining chain so independent slow tasks don't block a pipeline.
    const depth = new Map<string,number>()
    for (const index of order.slice().reverse()) {
      const job = jobs[index]!
      for (const dep of job.dependsOn ?? []) {
        depth.set(dep, Math.max(depth.get(dep) ?? 0, 1 + (depth.get(job.path) ?? 0)))
      }
    }
    const pending = new Set(order.sort((a,b) => (depth.get(jobs[b]!.path) ?? 0) - (depth.get(jobs[a]!.path) ?? 0)))
    const active = new Map<number, Promise<void>>()
    try {
      while (pending.size || active.size) {
        if (firstFailure !== undefined) throw firstFailure
        shared.throwIfAborted()
        for (const index of pending) {
          if (active.size === 4) break
          if (jobs[index]!.dependsOn?.some(path => !checked.has(path))) continue
          pending.delete(index)
          const task = runOne(index).catch(() => {
            // runOne records the original error and signals sibling cancellation.
          }).finally(() => { active.delete(index) })
          active.set(index, task)
        }
        if (!active.size) throw new Error('No worker can satisfy the remaining dependencies.')
        await Promise.race(active.values())
        if (firstFailure !== undefined) throw firstFailure
        shared.throwIfAborted()
        options.progress('Checked ' + checked.size + '/' + jobs.length + ' files · ' + active.size + ' active')
      }
      if (firstFailure !== undefined) throw firstFailure
      shared.throwIfAborted()
    } finally {
      // Never delete a worktree while an in-flight worker is using it.
      if (active.size) stop.abort()
      await Promise.allSettled(active.values())
    }
    await options.guard()
    checkTeamImports(new Map([...originals].map(([path, file]) => [path, file.content])), checked)
    options.progress('Checked local named imports across proposed files')
    if ((await localGit(root, ['rev-parse', 'HEAD'], signal)).trim() !== head) throw new Error('Git HEAD changed during parallel work. Review the new baseline.')
    for (const job of jobs) if (job.create) await assertNewPath(realRoot, job.path, signal)
    for (const [path, before] of originals) {
      const after = await options.read(path)
      if (before.hash !== after.hash || after.secretGuarded) throw new Error('File changed during parallel work. Re-read ' + path + ' before proposing edits.')
    }
    recovery?.store.remove(used)
    return { originals, ops: jobs.map((job):CodePatchOp => ({
      op: job.create ? 'CREATE_FILE' : 'REPLACE_FILE', path: job.path, content:checked.get(job.path)!
    })) }
  } finally {
    if (signal.aborted) recovery?.store.remove(used)
    let failed = false
    for (const dir of dirs.reverse()) {
      try { await localGit(root, ['worktree', 'remove', '--force', dir]) } catch { failed = true }
    }
    await rm(temp, { recursive: true, force: true, maxRetries: 4 })
    if (failed) throw new Error('Temporary worktree cleanup failed. Check git worktree list before another run.')
  }
}
