import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { teamWork, teamPlan, type WorkerInput } from './team-work'
import { captionFont, mediaRunner, resolveTools, mediaWorker, previewFrames } from './team-media'
import { executeWorker, recognize } from './team-workers'
import type { ModelAdapter } from '@openassist/providers'
let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sxclaw-team-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})
const signal = new AbortController().signal
function ports() {
  return {
    signal,
    stateDir: join(root, 'plans'),
    outputDir: join(root, 'out'),
    approve: async () => true,
    ready: async () => {},
    status: vi.fn(),
    chooseSource: async () => join(root, 'example.png'),
    execute: async (input: WorkerInput) => {
      await writeFile(input.output, input.task.instruction)
      return 'File verified.'
    }
  }
}
it('runs independent workers concurrently, preserves verified siblings on failure, invalidates edits and records user assessment', async () => {
  const p = ports(),
    attempts = new Map<string, number>()
  let blocked = true,
    active = 0,
    peak = 0
  const execute = async (i: WorkerInput) => {
    active++
    peak = Math.max(active, peak)
    attempts.set(i.task.id, (attempts.get(i.task.id) ?? 0) + 1)
    try {
      await new Promise((r) => setTimeout(r, 15))
      if (i.task.id === 'research' && blocked) throw Error('Search temporarily unavailable')
      return await p.execute(i)
    } finally {
      active--
    }
  }
  const tasks = [
    { id: 'media', kind: 'photo', source: 'poster', instruction: 'Copy product' },
    { id: 'research', kind: 'research', instruction: 'Find prices' },
    { id: 'email', kind: 'draft', instruction: 'Compose client note', after: ['media', 'research'] },
    { id: 'check', kind: 'review', after: ['email'], instruction: 'Check sources' }
  ]
  await writeFile(join(root, 'example.png'), 'first')
  const failed = await teamWork({ operation: 'start', tasks }, { ...p, execute })
  expect(failed.ok).toBe(false)
  expect(peak).toBe(2)
  const { job_id, folder } = JSON.parse(failed.note)
  expect((await readdir(folder)).filter((name) => !name.startsWith('delivery-')).length).toBe(1)
  blocked = false
  const resume = () => teamWork({ operation: 'resume', job_id }, { ...p, execute })
  expect((await resume()).ok).toBe(true)
  expect(attempts.get('media')).toBe(1)
  expect((await resume()).ok).toBe(true)
  expect(attempts.get('email')).toBe(1)
  await writeFile(join(root, 'example.png'), 'new content')
  await resume()
  expect(attempts.get('media')).toBe(2)
  const job = JSON.parse(await readFile(join(p.stateDir, job_id + '.json'), 'utf8'))
  await writeFile(join(folder, job.receipts.email.file), 'tampered')
  await resume()
  expect(attempts.get('email')).toBe(2)
  expect(JSON.parse((await teamWork({ operation: 'list' }, p)).note)[0].id).toBe(job_id)
  expect(
    JSON.parse(
      (await teamWork({ operation: 'feedback', job_id, decision: 'accepted', baseline_seconds: 180 }, p)).note
    ).observedSpeedRatio
  ).toBeGreaterThan(0)
})
it('rejects dependency cycles, invalid output references, unapproved requests and resuming an arbitrary path', async () => {
  const p = ports()
  expect(teamPlan.safeParse([{ id: 'a', kind: 'draft', instruction: 'draft', after: ['a'] }]).success).toBe(
    false
  )
  expect(
    teamPlan.safeParse([{ id: 'a', kind: 'photo', source: 'output-other', instruction: 'edit' }]).success
  ).toBe(false)
  await expect(teamWork({ operation: 'resume', job_id: '../test' }, p)).rejects.toThrow()
  await expect(
    teamWork(
      { operation: 'start', tasks: [{ id: 'a', kind: 'draft', instruction: 'draft' }] },
      { ...p, approve: async () => false }
    )
  ).rejects.toThrow('cancelled')
  expect(await readdir(p.stateDir)).toEqual([])
})
it.skipIf(process.env.SXCLAW_TEST_FFMPEG !== '1')(
  'runs actual photo and video editing, OCR, scene analysis, visual review, source-backed writing and output verification',
  async () => {
    const run = mediaRunner(await resolveTools())
    const poster = join(root, 'poster.png'),
      clip = join(root, 'source.mp4')
    await run(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=white:s=640x360',
        '-vf',
        'drawtext=' + captionFont() + "text='PRODUCT 123':fontcolor=black:fontsize=56:x=20:y=140",
        '-frames:v',
        '1',
        poster
      ],
      signal
    )
    await run(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=160x120:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440',
        '-t',
        '2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        clip
      ],
      signal
    )
    const capture = async (id: string, kind: string, source: string, extra: Record<string, unknown> = {}) => {
      const task = teamPlan.parse([
        { id, kind, source: 'input', instruction: 'Check the export', ...extra }
      ])[0]!
      return {
        task,
        source,
        inputs: [],
        signal,
        output: join(root, id + (kind === 'video' ? '.mp4' : kind === 'photo' ? '.png' : '.txt'))
      }
    }
    const photo = await capture('print', 'photo', poster, {
      width: 320,
      height: 180,
      grayscale: true,
      caption: 'Sale 15%: today!',
      captionPosition: 'top'
    })
    const color = await capture('color', 'photo', poster, {
      brightness: -0.15, contrast: 1.15, saturation: 1.1, sharpen: 0.6, flip: 'horizontal'
    })
    const cropped = await capture('crop', 'photo', poster, { crop: { x: 12, y: 20, width: 280, height: 180 }, rotate: 'left' })
    expect(await mediaWorker(cropped, run)).toContain('180×280')
    const overflow = await capture('overflow', 'photo', poster, { crop: { x: 600, y: 0, width: 100, height: 200 } })
    await expect(mediaWorker(overflow, run)).rejects.toThrow('Crop exceeds')
    const sourceBefore = await readFile(poster)
    expect(await mediaWorker(color, run)).toContain('640×360')
    expect((await readFile(color.output)).equals(sourceBefore)).toBe(false)
    expect(await readFile(poster)).toEqual(sourceBefore)
    const video = await capture('short', 'video', clip, {
      start: 0.1,
      seconds: 1,
      width: 128,
      height: 192,
      fit: 'cover',
      cues:[{start:0.1,end:0.6,text:"Verified caption"}],
      normalizeAudio: true
    })
    expect(await mediaWorker(photo, run)).toContain('320×180')
    expect(await mediaWorker(video, run)).toContain('audio present')
    const inspect = await capture('ocr', 'inspect', poster)
    await mediaWorker(inspect, run, recognize)
    const ocr = await readFile(inspect.output, 'utf8')
    expect(ocr).toMatch(/PRODUCT/i)
    const analysis = await capture('cuts', 'inspect', clip)
    await mediaWorker(analysis, run)
    expect(await readFile(analysis.output, 'utf8')).toContain('scene-change seconds')
    const frames = await previewFrames(video.output, run, signal)
    expect(frames.length).toBe(3)
    let reviewed = 0
    const adapter: ModelAdapter = {
      id: 'review',
      label: 'Test',
      baseUrl: 'local',
      listModels: async () => [],
      async *streamChat(req) {
        if (req.messages.some((m) => Array.isArray(m.content))) {
          reviewed++
          expect(req.messages[1]?.content.length).toBe(4)
        }
        yield { type: 'text_delta', text: 'Reviewed the supplied evidence.' }
        yield { type: 'finish', reason: 'stop' }
      }
    }
    const model = { adapter, model: 'fixture' }
    const config = {
      model,
      preferences: '',
      media: async () => run,
      vision: async () => model,
      search: async () => 'Vendor record https://example.test/price'
    }
    const visual = await capture('review', 'vision', video.output)
    await executeWorker(visual, config)
    expect(reviewed).toBe(1)
    const task = teamPlan.parse([
      { id: 'search', kind: 'research', instruction: 'Find the vendor price' }
    ])[0]!
    const research = { ...visual, task, output: join(root, 'references.txt') }
    await executeWorker(research, config)
    expect(await readFile(research.output, 'utf8')).toContain('https://example.test/price')
    await expect(
      executeWorker(
        { ...research, output: join(root, 'none.txt') },
        { ...config, search: async () => 'No sources' }
      )
    ).rejects.toThrow('no source URL')
  },
  120000
)

it('checks bounded photo and video adjustments before any media job starts', () => {
  const media = { id: 'sample', kind: 'photo', source: 'source', instruction: 'Edit a copy' }
  for (const adjustment of [
    { brightness: 0.9 }, { contrast: -1 }, { saturation: 4 }, { sharpen: Infinity },
    { flip: 'other' }, { grayscale: true, saturation: 1.2 }, { kind: 'research', contrast: 1.2 }
  ]) expect(teamPlan.safeParse([{ ...media, ...adjustment }]).success).toBe(false)
  expect(teamPlan.safeParse([{ ...media, kind: 'video', flip: 'vertical', saturation: 0 }]).success).toBe(true)
})
