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
import { z } from 'zod'

const id = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s), 'Reserved ID')
const jobId = z.string().uuid()
const task = z
  .object({
    id,
    kind: z.enum(['page', 'research', 'draft', 'review', 'inspect', 'photo', 'video', 'vision']),
    instruction: z.string().trim().min(1).max(700),
    after: z.array(id).max(7).default([]),
    source: id.optional(),
    url: z.string().url().max(1024).optional(),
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
export const teamPlan = z
  .array(task)
  .min(1)
  .max(8)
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
      if (['inspect', 'photo', 'video', 'vision'].includes(t.kind) && !t.source)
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
      if(t.cues?.length && (t.caption || t.kind!=='video' || t.cues.some((cue,i)=>cue.end<=cue.start || (i>0 && cue.start < t.cues![i-1]!.end))))c.addIssue({code:'custom',message:'Use ordered, nonoverlapping timed captions for video, or a single static caption.'})
      if (t.kind === 'review' && !t.after.length)
        c.addIssue({ code: 'custom', message: 'Review needs at least one earlier result.' })
      seen.add(t.id)
    }
  })
const receipt = z.object({
  file: z.string().regex(/^[a-z][a-z0-9-]{0,31}-[a-f0-9-]{36}\.(txt|png|mp4)$/),
  sha256: z.string().length(64),
  inputs: z.string().length(64),
  note: z.string().max(2400),
  durationMs: z.number()
})
const record = z.object({
  id: jobId,
  created: z.number(),
  tasks: teamPlan,
  sources: z.record(z.string(), z.string()),
  baseline: z.number().positive().optional(),
  runs: z.number().default(0),
  totalMs: z.number().default(0),
  feedback: z.enum(['accepted', 'revise']).optional(),
  receipts: z.record(z.string(), receipt),
  failures: z.record(z.string(), z.string())
})
type Job = z.infer<typeof record>
export type WorkerInput = {
  task: TeamTask
  source?: string
  inputs: { id: string; file: string; note: string }[]
  output: string
  signal: AbortSignal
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
function ext(t: TeamTask) {
  return t.kind === 'video' ? 'mp4' : t.kind === 'photo' ? 'png' : 'txt'
}
function message(err: unknown) {
  return (err instanceof Error ? err.message : 'Worker failed').slice(0, 500)
}
export async function teamWork(args: Record<string, unknown>, p: Ports) {
  await mkdir(p.stateDir, { recursive: true })
  const read = async (key: string) =>
    record.parse(JSON.parse(await readFile(join(p.stateDir, jobId.parse(key) + '.json'), 'utf8')))
  if (args.operation === 'list') {
    const keys = (await readdir(p.stateDir)).filter(
      (n) => jobId.safeParse(n.slice(0, -5)).success && n.endsWith('.json')
    )
    const jobs = await Promise.all(
      keys.map(async (key) => {
        const j = await read(key.slice(0, -5))
        return {
          id: j.id,
          created: j.created,
          workers: j.tasks.map((t) => t.id),
          saved: Object.keys(j.receipts).length,
          total: j.tasks.length
        }
      })
    )
    return { ok: true, note: JSON.stringify(jobs.sort((a, b) => b.created - a.created).slice(0, 20)) }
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
    const verified = Object.keys(j.failures).length === 0 && Object.keys(j.receipts).length === j.tasks.length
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
        t.after.length ? 'after ' + t.after.join(', ') : undefined,
        t.crop ? 'crop ' + JSON.stringify(t.crop) : undefined, t.flip, t.rotate, t.grayscale ? 'grayscale' : undefined,
        ...(['brightness', 'contrast', 'saturation', 'sharpen'] as const)
          .filter(key => t[key] !== undefined).map(key => key + ' ' + t[key]),
        t.width && t.height ? t.width + '×' + t.height : undefined,
        t.seconds ? t.seconds + ' seconds' : undefined,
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
      'Run this team plan? Public pages are read in isolation. Their content can be shared with the selected model. Research queries go to your search provider. Draft and review workers use the selected model. Files are saved in ' +
        folder +
        '.\n' +
        plan
    ))
  )
    throw Error('Team work cancelled.')
  for (const name of new Set(
    j.tasks.map((t) => t.source).filter((s): s is string => !!s && !s.startsWith('output-'))
  )) {
    if (!j.sources[name]) j.sources[name] = await p.chooseSource(name)
  }
  await mkdir(folder, { recursive: true })
  if (relative(folder, await realpath(folder)) !== '') throw Error('The delivery folder has moved.')
  j.runs++
  delete j.feedback
  await save(file, j)
  const completed = new Set<string>(),
    failed = new Set<string>(),
    active = new Map<string, Promise<void>>(),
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
      tmp = join(folder, '.' + unique + '.' + suffix),
      name = t.id + '-' + unique + '.' + suffix
    try {
      await p.ready()
      const dependencies = t.after.map((id) => ({
        id,
        file: join(folder, j.receipts[id]!.file),
        note: j.receipts[id]!.note
      }))
      const source = t.source?.startsWith('output-')
        ? dependencies.find((d) => d.id === t.source!.slice(7))?.file
        : t.source
          ? j.sources[t.source]
          : undefined
      const fingerprint = await digestInputs()
      async function digestInputs() {
        return createHash('sha256')
          .update(
            JSON.stringify([
              t,
              source ? await digest(source, p.signal) : null,
              t.after.map((id) => j.receipts[id]!.sha256)
            ])
          )
          .digest('hex')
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
      const note = await p.execute({
        task: t,
        ...(source ? { source } : {}),
        inputs: dependencies,
        output: tmp,
        signal: p.signal
      })
      await p.ready()
      if (source && (await digestInputs()) !== fingerprint)
        throw Error('Input changed during processing. Resume this job to retry.')
      const hash = await digest(tmp, p.signal)
      if ((await lstat(tmp)).size === 0) throw Error('Worker created an empty artifact.')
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
        durationMs: Date.now() - began
      }
      delete j.failures[t.id]
      completed.add(t.id)
    } catch (err) {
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
      for (const t of j.tasks) {
        if (active.size >= 3) break
        if (completed.has(t.id) || failed.has(t.id) || active.has(t.id)) continue
        if (t.after.some((id) => failed.has(id))) {
          failed.add(t.id)
          j.failures[t.id] = 'An earlier worker failed.'
          delete j.receipts[t.id]
          continue
        }
        if (t.after.every((id) => completed.has(id))) {
          const run = work(t).finally(() => {
            active.delete(t.id)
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
  return {
    ok: failed.size === 0,
    note: JSON.stringify({
      job_id: j.id,
      folder,
      elapsedMs: Date.now() - start,
      workers: j.tasks.map((t) => ({
        id: t.id,
        file: j.receipts[t.id]?.file,
        verification: j.receipts[t.id]?.note,
        error: j.failures[t.id]
      }))
    })
  }
}
