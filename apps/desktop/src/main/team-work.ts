import { constants } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { publicPage } from './operator-reader'
import { hasWorkerSlot, maxParallelWorkers, maxTeamTasks, replacementAllowed, scheduleWorkers } from './team-scheduler'

const id = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s), 'Reserved ID')
const jobId = z.string().uuid()
const publicUrl = z.string().max(1024).transform((input, ctx) => {
  try {
    return publicPage(input).href
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Choose a public HTTPS page without a query, fragment or credentials.' })
    return z.NEVER
  }
})
const specialist = z.boolean().optional()
const task = z
  .object({
    id,
    kind: z.enum(['page', 'research', 'draft', 'review', 'inspect', 'photo', 'video', 'vision','storyboard','subtitles']),
    instruction: z.string().trim().min(1).max(700),
    after: z.array(id).max(maxTeamTasks - 1).default([]),
    source: id.optional(),
    url: publicUrl.optional(),
    specialist,
    start: z.number().finite().min(0).max(86400).optional(),
    seconds: z.number().finite().min(0.1).max(7200).optional(),
    width: z.number().int().min(16).max(4096).optional(),
    height: z.number().int().min(16).max(4096).optional(),
    fit: z.enum(['contain', 'cover']).default('contain'),
    crop: z.object({
      x: z.number().int().min(0).max(32768), y: z.number().int().min(0).max(32768),
      width: z.number().int().min(16).max(16384), height: z.number().int().min(16).max(16384)
    }).strict().optional(),
    rotate: z.enum(['left', 'right']).optional(),
    grayscale: z.boolean().optional(),
    brightness: z.number().finite().min(-0.5).max(0.5).optional(),
    contrast: z.number().finite().min(0.5).max(2).optional(),
    saturation: z.number().finite().min(0).max(2).optional(),
    sharpen: z.number().finite().min(0).max(1.5).optional(),
    flip: z.enum(['horizontal', 'vertical']).optional(),
    normalizeAudio: z.boolean().optional(),
    cues:z.array(z.object({start:z.number().finite().min(0),end:z.number().finite().positive(),text:z.string().trim().min(1).max(160)}).strict()).max(40).optional(),
    caption: z.string().trim().max(160).optional(),
    captionPosition: z.enum(['top', 'center', 'bottom']).default('bottom')
  })
  .strict()
export type TeamTask = z.infer<typeof task>

// A compound request expands before validation and approval. Every destination,
// model hand-off and artifact appears in the same plan as hand-authored tasks.
const comparison = z.object({
  id: id.max(24),
  kind: z.literal('compare'),
  urls: z.array(publicUrl).min(2).max(20)
    .refine((urls) => new Set(urls).size === urls.length, 'Provide different public pages.'),
  instruction: z.string().trim().min(1).max(700),
  after: z.array(id).max(maxTeamTasks - 1).default([]),
  specialist
}).strict()

function expand(t: TeamTask | z.infer<typeof comparison>): TeamTask[] {
  if (t.kind !== 'compare') return [t]
  const pages: TeamTask[] = t.urls.map((url, index) => ({
    id: t.id + '-src' + (index + 1), kind: 'page', url, fit: 'contain', captionPosition: 'bottom', after: t.after,
    instruction: 'Read the public document in an isolated browser.'
  }))
  const sources = pages.map((page) => page.id)
  return [
    ...pages,
    { id: t.id, kind: 'draft', after: sources, fit: 'contain', captionPosition: 'bottom', instruction: t.instruction },
    {
      id: t.id + '-check', kind: 'review', after: [t.id, ...sources], fit: 'contain', captionPosition: 'bottom',
      specialist: t.specialist,
      instruction: 'Check the comparison against each source, list unverified claims, differences and omitted sources. Cite source IDs.'
    }
  ]
}

const storedPlan = z
  .array(task)
  .min(1)
  .max(maxTeamTasks)
  .superRefine((tasks, c) => {
    const seen = new Set<string>()
    for (const t of tasks) {
      if (seen.has(t.id) || t.after.some((d) => !seen.has(d)) || new Set(t.after).size !== t.after.length)
        c.addIssue({
          code: 'custom',
          message: 'Use unique task IDs and declare dependencies before their consumers.'
        })
      if ((t.kind === 'page') !== !!t.url || (t.kind === 'page' && t.source))
        c.addIssue({ code: 'custom', message: 'Only page workers accept a URL. Provide one HTTPS page per worker.' })
      if (t.specialist && !['draft', 'review'].includes(t.kind))
        c.addIssue({ code: 'custom', message: 'Only writing and review workers can request another text model.' })
      if (['inspect', 'photo', 'video', 'vision','storyboard','subtitles'].includes(t.kind) && !t.source)
        c.addIssue({ code: 'custom', message: 'A media worker needs a named input or earlier media output.' })
      if (t.source?.startsWith('output-') && !t.after.includes(t.source.slice(7)))
        c.addIssue({ code: 'custom', message: 'Include the referenced output in after.' })
      if (t.crop && t.kind === 'video' && Object.values(t.crop).some(v => v % 2 !== 0))
        c.addIssue({ code: 'custom', message: 'Use even crop dimensions and offsets for video.' })
      if (![t.crop, t.brightness, t.contrast, t.saturation, t.sharpen, t.flip].every(v => v === undefined) &&
          t.kind !== 'photo' && t.kind !== 'video')
        c.addIssue({ code: 'custom', message: 'Only photo and video workers can transform an image.' })
      if (t.grayscale && t.saturation !== undefined && t.saturation !== 0)
        c.addIssue({ code: 'custom', message: 'Choose grayscale or color saturation.' })
      if (!!t.width !== !!t.height || (t.kind === 'video' && ((t.width ?? 0) % 2 || (t.height ?? 0) % 2)))
        c.addIssue({
          code: 'custom',
          message: 'Specify width and height together, with even video dimensions.'
        })
      if(t.cues?.length && (t.caption || !['video','subtitles'].includes(t.kind) || t.cues.some((cue,i)=>cue.end<=cue.start || (i>0 && cue.start < t.cues![i-1]!.end))))c.addIssue({code:'custom',message:'Use ordered, nonoverlapping timed captions for video, or a single static caption.'})
      if(t.kind==='subtitles' && !t.cues?.length) c.addIssue({code:'custom',message:'Provide timed captions to export subtitles.'})
      if(['subtitles','storyboard'].includes(t.kind) && [t.caption,t.start,t.seconds,t.width,t.height,t.rotate,t.grayscale,t.normalizeAudio].some(x=>x!==undefined))
        c.addIssue({code:'custom',message:'Storyboards and subtitles use the complete original timeline.'})
      if (t.kind === 'review' && !t.after.length)
        c.addIssue({ code: 'custom', message: 'Review needs at least one earlier result.' })
      seen.add(t.id)
    }
  })
export const teamPlan = z.array(z.union([task, comparison])).min(1).max(maxTeamTasks)
  .transform((tasks,ctx) => {
    const result = storedPlan.safeParse(tasks.flatMap(expand))
    if (result.success) return result.data
    for (const issue of result.error.issues) ctx.addIssue({code:'custom',path:issue.path,message:issue.message})
    return z.NEVER
  })
const receipt = z.object({
  file: z.string().regex(/^[a-z][a-z0-9-]{0,31}-[a-f0-9-]{36}\.(txt|png|mp4|srt)$/),
  sha256: z.string().length(64),
  inputs: z.string().length(64),
  note: z.string().max(2400),
  durationMs: z.number(),
  attempts: z.number().int().min(1).max(2).optional()
})
const record = z.object({
  id: jobId,
  created: z.number(),
  tasks: storedPlan,
  sources: z.record(z.string(), z.string()),
  baseline: z.number().positive().optional(),
  runs: z.number().default(0),
  totalMs: z.number().default(0),
  // Set only after every file and the delivery report have been committed.
  deliveredRun: z.number().int().positive().optional(),
  feedback: z.enum(['accepted', 'revise']).optional(),
  receipts: z.record(z.string(), receipt),
  failures: z.record(z.string(), z.string())
})
type Job = z.infer<typeof record>
export type WorkerInput = {
  task: TeamTask
  source?: string
  inputs: { id: string; file: string; note: string; sha256?: string }[]
  output: string
  signal: AbortSignal
  attempt?: number
}
type Ports = {
  stateDir: string
  outputDir: string
  signal: AbortSignal
  chooseSource: (name: string) => Promise<string>
  approve: (description: string) => Promise<boolean>
  execute: (input: WorkerInput) => Promise<string>
  status: (text: string) => void
  ready: () => Promise<void>
}
async function digest(file: string, signal: AbortSignal) {
  const stat = await lstat(file)
  if (!stat.isFile() || stat.isSymbolicLink() || relative(file, await realpath(file)) !== '')
    throw Error('Input or output is no longer a regular local file.')
  const h = createHash('sha256')
  for await (const chunk of createReadStream(file, { signal })) h.update(chunk)
  return h.digest('hex')
}
async function save(path: string, j: Job) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(j), 'utf8')
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}
function workerFingerprint(task: TeamTask, sourceHash: string | null, dependencies: string[]) {
  return createHash('sha256').update(JSON.stringify([task, sourceHash, dependencies])).digest('hex')
}

// A slow independent worker may finish long after this worker returned.
// Recheck original inputs as well as outputs at both delivery and feedback.
async function verifyReceipt(job: Job, task: TeamTask, folder: string, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted()
  const receipt = job.receipts[task.id]
  if (!receipt) return false
  try {
    const dependencies = task.after.map(id => job.receipts[id]!.sha256)
    const sourceHash = !task.source ? null : task.source.startsWith('output-')
      ? job.receipts[task.source.slice(7)]!.sha256
      : await digest(job.sources[task.source]!, signal)
    return receipt.inputs === workerFingerprint(task, sourceHash, dependencies) &&
      receipt.sha256 === await digest(join(folder, receipt.file), signal)
  } catch {
    signal.throwIfAborted()
    return false
  }
}

function ext(t: TeamTask) {
  return t.kind === 'video' ? 'mp4' : t.kind === 'photo' || t.kind==='storyboard' ? 'png' : t.kind==='subtitles'?'srt':'txt'
}
function message(err: unknown) {
  return (err instanceof Error ? err.message : 'Worker failed').slice(0, 500)
}
export async function teamWork(args: Record<string, unknown>, p: Ports) {
  await p.ready()
  p.signal.throwIfAborted()
  await mkdir(p.stateDir, { recursive: true })
  const read = async (key: string) => {
    const path = join(p.stateDir, jobId.parse(key) + '.json')
    if (relative(path, await realpath(path)) !== '' || (await lstat(path)).size > 1_000_000)
      throw Error('Check the saved job file. Only regular local plans are supported.')
    const job = record.parse(JSON.parse(await readFile(path, 'utf8')))
    if (job.id !== key) throw Error('The saved job ID has changed.')
    return job
  }
  if (args.operation === 'list') {
    const keys = (await readdir(p.stateDir)).filter(
      (n) => jobId.safeParse(n.slice(0, -5)).success && n.endsWith('.json')
    )
    const jobs = await Promise.allSettled(
      keys.map(async (key) => {
        const j = await read(key.slice(0, -5))
        return {
          id: j.id,
          created: j.created,
          workers: j.tasks.map((t) => t.id),
          saved: Object.keys(j.receipts).length,
          delivered: j.deliveredRun === j.runs,
          total: j.tasks.length
        }
      })
    )
    await p.ready()
    const usable = jobs.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
    if (usable.length !== jobs.length) p.status('Skipped ' + (jobs.length - usable.length) + ' unreadable saved plans.')
    return { ok: true, note: JSON.stringify(usable.sort((a, b) => b.created - a.created).slice(0, 20)) }
  }
  if (args.operation === 'feedback') {
    const j = await read(jobId.parse(args.job_id))
    const decision = z.enum(['accepted', 'revise']).parse(args.decision)
    const baseline = z.number().positive().max(2592000).optional().parse(args.baseline_seconds)
    if (
      !(await p.approve(
        'Record your assessment as ' +
          decision +
          (baseline ? ' with a human completion time of ' + baseline + ' seconds' : '') +
          ' for ' +
          j.id +
          '?'
      ))
    )
      throw Error('Assessment cancelled.')
    j.feedback = decision
    if (baseline) j.baseline = baseline
    await save(join(p.stateDir, j.id + '.json'), j)
    let verified = j.runs > 0 && j.deliveredRun === j.runs && Object.keys(j.failures).length === 0
    for (const task of j.tasks) {
      if (!await verifyReceipt(j, task, join(p.outputDir, j.id), p.signal)) {
        verified = false
        break
      }
    }
    p.signal.throwIfAborted()
    await p.ready()
    return {
      ok: true,
      note: JSON.stringify({
        decision,
        verified,
        elapsedSeconds: j.totalMs / 1000,
        runs: j.runs,
        ...(verified && j.baseline && decision === 'accepted'
          ? { humanSeconds: j.baseline, observedSpeedRatio: j.baseline / (Math.max(1, j.totalMs) / 1000) }
          : {})
      })
    }
  }
  if (args.operation !== 'start' && args.operation !== 'resume')
    throw Error('Choose start, list, resume or feedback.')
  let j: Job
  if (args.operation === 'start') {
    const tasks = teamPlan.parse(args.tasks)
    j = {
      id: randomUUID(),
      created: Date.now(),
      totalMs: 0,
      runs: 0,
      tasks,
      sources: {},
      receipts: {},
      failures: {}
    }
  } else j = await read(jobId.parse(args.job_id))
  const folder = join(p.outputDir, j.id),
    file = join(p.stateDir, j.id + '.json')
  const plan = j.tasks
    .map((t) => {
      const settings = [
        t.source,
        t.url,
        t.specialist ? 'choose a model individually' : undefined,
        t.after.length ? 'after ' + t.after.join(', ') : undefined,
        t.crop ? 'crop ' + JSON.stringify(t.crop) : undefined, t.flip, t.rotate, t.grayscale ? 'grayscale' : undefined,
        ...(['brightness', 'contrast', 'saturation', 'sharpen'] as const)
          .filter(key => t[key] !== undefined).map(key => key + ' ' + t[key]),
        t.width && t.height ? t.width + '×' + t.height : undefined,
        t.seconds ? t.seconds + ' seconds' : undefined,
        t.cues?.length ? t.cues.length+' timed captions' : undefined,
        t.caption ? 'caption ' + JSON.stringify(t.caption) : undefined
      ].filter(Boolean)
      return (
        t.id +
        ' (' +
        t.kind +
        '): ' +
        t.instruction +
        (settings.length ? ' [' + settings.join(', ') + ']' : '')
      )
    })
    .join('\n')
  if (
    !(await p.approve(
      'Run this plan with ' + j.tasks.length + ' workers, up to ' + Math.min(maxParallelWorkers, j.tasks.length) +
        ' at a time? Public pages open in isolated, read-only sessions. Research queries go to your search provider. ' +
        'Drafts and reviews share task instructions, preferences and earlier results with your model. ' +
        'Read and writing requests can retry once after a connection failure. Other models require your approval. Files are saved in ' +
        folder +
        '.\n' +
        plan
    ))
  )
    throw Error('Team work cancelled.')
  for (const name of new Set(
    j.tasks.map((t) => t.source).filter((s): s is string => !!s && !s.startsWith('output-'))
  )) {
    await p.ready()
    if (!j.sources[name]) j.sources[name] = await p.chooseSource(name)
  }
  await p.ready()
  await mkdir(folder, { recursive: true })
  if (relative(folder, await realpath(folder)) !== '') throw Error('The delivery folder has moved.')
  j.runs++
  delete j.feedback
  delete j.deliveredRun
  await save(file, j)
  const completed = new Set<string>(),
    failed = new Set<string>(),
    active = new Map<string, Promise<void>>(),
    running = new Map<string, TeamTask>(),
    queue = scheduleWorkers(j.tasks),
    start = Date.now()
  let saving = Promise.resolve()
  const persist = () => {
    const snapshot = structuredClone(j)
    saving = saving.then(() => save(file, snapshot))
    return saving
  }
  const announce = () =>
    p.status(
      'Team · ' +
        completed.size +
        '/' +
        j.tasks.length +
        ' verified' +
        (active.size ? ' · ' + [...active.keys()].join(' + ') : '')
    )
  async function work(t: TeamTask) {
    const unique = randomUUID(),
      suffix = ext(t),
      name = t.id + '-' + unique + '.' + suffix
    let tmp = join(folder, '.' + unique + '.' + suffix)
    try {
      await p.ready()
      const dependencies = t.after.map((id) => ({
        id,
        file: join(folder, j.receipts[id]!.file),
        note: j.receipts[id]!.note,
        sha256: j.receipts[id]!.sha256
      }))
      const source = t.source?.startsWith('output-')
        ? dependencies.find((d) => d.id === t.source!.slice(7))?.file
        : t.source
          ? j.sources[t.source]
          : undefined
      const fingerprint = await digestInputs()
      async function digestInputs() {
        let sourceHash: string | null = null
        for (const d of dependencies) {
          const actual = await digest(d.file, p.signal)
          if (actual !== d.sha256)
            throw Error('Earlier output changed. Resume to rebuild its worker before continuing.')
          if (d.file === source) sourceHash = actual
        }
        return workerFingerprint(
          t, source ? sourceHash ?? await digest(source, p.signal) : null,
          t.after.map((id) => j.receipts[id]!.sha256)
        )
      }
      const previous = j.receipts[t.id]
      if (
        previous?.inputs === fingerprint &&
        (await digest(join(folder, previous.file), p.signal).catch(() => null)) === previous.sha256
      ) {
        completed.add(t.id)
        delete j.failures[t.id]
        return
      }
      const began = Date.now()
      let note: string
      let attempts = 0
      for (;;) {
        await p.ready()
        p.signal.throwIfAborted()
        try {
          note = await p.execute({
            task: t,
            ...(source ? { source } : {}),
            inputs: dependencies,
            output: tmp,
            signal: p.signal,
            attempt: ++attempts
          })
          break
        } catch (error) {
          p.signal.throwIfAborted()
          if (attempts === 2 || !replacementAllowed(t, error)) throw error
          // Discard the entire partial output. A fresh worker has no session state.
          await rm(tmp, { force: true })
          tmp = join(folder, '.' + randomUUID() + '.' + suffix)
          p.status('Team · restarting ' + t.id + ' after a temporary connection problem')
          await delay(500, undefined, { signal: p.signal })
          if (await digestInputs() !== fingerprint)
            throw Error('Input changed before retry. Resume this job to recheck the new input.')
        }
      }
      await p.ready()
      if ((source || dependencies.length) && (await digestInputs()) !== fingerprint)
        throw Error('Input changed during processing. Resume this job to retry.')
      const hash = await digest(tmp, p.signal)
      if ((await lstat(tmp)).size === 0) throw Error('Worker created an empty artifact.')
      await p.ready()
      p.signal.throwIfAborted()
      const destination = join(folder, name)
      try {
        await link(tmp, destination)
      } catch (e) {
        if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes((e as NodeJS.ErrnoException).code ?? ''))
          throw e
        await copyFile(tmp, destination, constants.COPYFILE_EXCL)
        if ((await digest(destination, p.signal)) !== hash)
          throw Error('Delivery copy failed integrity verification.')
      }
      j.receipts[t.id] = {
        file: name,
        sha256: hash,
        inputs: fingerprint,
        note: note.slice(0, 2400),
        durationMs: Date.now() - began,
        attempts
      }
      delete j.failures[t.id]
      completed.add(t.id)
    } catch (err) {
      // Interrupted verification says nothing about a previous receipt.
      // Retain it for a full input and output recheck on the next resume.
      if (p.signal.aborted) return
      failed.add(t.id)
      j.failures[t.id] = message(err)
      delete j.receipts[t.id]
    } finally {
      await rm(tmp, { force: true }).catch(() => {})
      await persist()
    }
  }
  try {
    while (completed.size + failed.size < j.tasks.length) {
      await p.ready()
      p.signal.throwIfAborted()
      for (const t of queue) {
        if (active.size >= maxParallelWorkers) break
        if (completed.has(t.id) || failed.has(t.id) || active.has(t.id)) continue
        if (t.after.some((id) => failed.has(id))) {
          failed.add(t.id)
          j.failures[t.id] = 'An earlier worker failed.'
          delete j.receipts[t.id]
          continue
        }
        if (t.after.every((id) => completed.has(id)) && hasWorkerSlot(t, running.values())) {
          running.set(t.id, t)
          const run = work(t).finally(() => {
            active.delete(t.id)
            running.delete(t.id)
            announce()
          })
          active.set(t.id, run)
          announce()
        }
      }
      if (active.size) await Promise.race(active.values())
    }
  } finally {
    await Promise.allSettled(active.values())
    j.totalMs += Date.now() - start
    await persist()
  }
  p.signal.throwIfAborted()
  // A sibling may have run for hours after an early worker finished. Reopen
  // each output before issuing a delivery report and invalidate dependants.
  for (const task of j.tasks) {
    const receipt = j.receipts[task.id]
    if (!receipt) continue
    await p.ready()
    const changed = task.after.some(id=>failed.has(id)) || !await verifyReceipt(j, task, folder, p.signal)
    p.signal.throwIfAborted()
    if (changed) {
      failed.add(task.id)
      delete j.receipts[task.id]
      j.failures[task.id] = 'Output or dependency changed before delivery. Resume to regenerate it.'
    }
  }
  await persist()
  const report = [
    'SXCLAW delivery',
    'Job ' + j.id,
    '',
    ...j.tasks.map(
      (t) =>
        t.id +
        ' | ' +
        t.instruction +
        '\n' +
        (j.failures[t.id] ?? j.receipts[t.id]?.file + '\n' + j.receipts[t.id]?.note)
    ),
    '',
    'Resume from Computer Use using job ' + j.id + '.'
  ].join('\n\n')
  await writeFile(join(folder, 'delivery-' + randomUUID() + '.txt'), report, { flag: 'wx' })
  p.signal.throwIfAborted()
  if (!failed.size && completed.size === j.tasks.length) {
    j.deliveredRun = j.runs
    await persist()
  }
  return {
    ok: failed.size === 0,
    note: JSON.stringify({
      job_id: j.id,
      folder,
      elapsedMs: Date.now() - start,
      workers: j.tasks.map((t) => ({
        id: t.id,
        role: t.kind,
        attempts: j.receipts[t.id]?.attempts,
        file: j.receipts[t.id]?.file,
        verification: j.receipts[t.id]?.note,
        error: j.failures[t.id]
      }))
    })
  }
}
