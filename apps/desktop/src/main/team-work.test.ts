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
it('rechecks saved work after cancellation and withholds delivery credit until verification finishes', async () => {
  const p = ports()
  const execute = vi.fn(p.execute)
  const first = await teamWork({
    operation: 'start', tasks: [{ id: 'write', kind: 'draft', instruction: 'Write a project status report' }]
  }, { ...p, execute })
  expect(first.ok,first.note).toBe(true)
  const { job_id } = JSON.parse(first.note)
  const ac = new AbortController()
  const resume = { operation: 'resume', job_id }
  await expect(teamWork(resume, {
    ...p, execute, signal: ac.signal, status: text => { if (text.includes('0/1')) ac.abort() }
  })).rejects.toThrow()
  const list = async () => JSON.parse((await teamWork({operation:'list'}, p)).note)[0]
  expect(await list()).toMatchObject({saved:1, delivered:false})
  const feedback = await teamWork({ operation:'feedback',job_id,decision:'accepted',baseline_seconds:60 },p)
  expect(JSON.parse(feedback.note).verified).toBe(false)
  expect(JSON.parse(feedback.note).observedSpeedRatio).toBeUndefined()
  expect((await teamWork(resume,{...p,execute})).ok).toBe(true)
  expect(await list()).toMatchObject({saved:1,delivered:true})
  expect(execute).toHaveBeenCalledTimes(1)
})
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
it('reviews every source and replaces a failed reader once, without retrying unrelated work',async()=>{
  const p=ports()
  const tasks=[{id:'brief',kind:'compare',instruction:'Compare features',urls:Array.from({length:20},(_,i)=>'https://example.com/docs/'+i)}]
  const order:string[]=[]
  const result=await teamWork({operation:'start',tasks},{...p,execute:async i=>{
    order.push(i.task.id)
    if(i.task.id==='brief-src2' && i.attempt===1) throw Object.assign(Error('temporary'),{code:'ETIMEDOUT'})
    if(i.task.kind==='review') expect(i.inputs).toHaveLength(21)
    return p.execute(i)
  }})
  expect(result.ok,result.note).toBe(true)
  expect(order.slice(-2)).toEqual(['brief','brief-check'])
  expect(order).toHaveLength(23)
  expect(JSON.parse(result.note).workers[1].attempts).toBe(2)
},30000)

it('withholds the entire dependent delivery when an earlier file changes during a later task',async()=>{
  const p=ports()
  const tasks=[{id:'a',kind:'draft',instruction:'Original'},{id:'b',kind:'review',after:['a'],instruction:'Read'}]
  const result=await teamWork({operation:'start',tasks},{...p,execute:async i=>{
    if(i.task.id==='b') await writeFile(i.inputs[0]!.file,'changed')
    return p.execute(i)
  }})
  expect(result.ok).toBe(false)
  expect(JSON.parse(result.note).workers[0].error).toContain('before delivery')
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
        output: join(root, id + (kind === 'video' ? '.mp4' : ['photo','storyboard'].includes(kind) ? '.png' : kind==='subtitles'?'.srt':'.txt'))
      }
    }
    const board=await capture('board','storyboard',clip)
    expect(await mediaWorker(board,run)).toContain('1300×556')
    const srt=await capture('captions','subtitles',clip,{cues:[{start:0.125,end:0.95,text:'A sample'}]})
    expect(await mediaWorker(srt,run)).toContain('1 editable SRT')
    expect(await readFile(srt.output,'utf8')).toContain('00:00:00,125 --> 00:00:00,950')
    if(process.env.SXCLAW_OFFICE_SAMPLE) for(const file of [board,srt])
      await writeFile(join(process.env.SXCLAW_OFFICE_SAMPLE,file.task.kind==='storyboard'?'storyboard.png':'captions.srt'),await readFile(file.output))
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

it('rechecks the original after a downstream worker runs and before awarding delivery credit',async()=>{
  const p=ports()
  const source=join(root,'example.png')
  await writeFile(source,'original file')
  const tasks=[{id:'primary',kind:'photo',source:'photo',instruction:'Prepare the source photo'},
    {id:'note',kind:'draft',after:['primary'],instruction:'Describe the work'}]
  const result=await teamWork({operation:'start',tasks},{...p,execute:async input=>{
    if(input.task.id==='note')await writeFile(source,'later change')
    return p.execute(input)
  }})
  expect(result.ok).toBe(false)
  const {job_id}=JSON.parse(result.note)
  const execute=vi.fn(p.execute)
  expect((await teamWork({operation:'resume',job_id},{...p,execute})).ok).toBe(true)
  expect(execute).toHaveBeenCalledTimes(2)
  await writeFile(source,'different again')
  const feedback=JSON.parse((await teamWork({operation:'feedback',job_id,decision:'accepted',baseline_seconds:120},p)).note)
  expect(feedback.verified).toBe(false)
  expect(feedback.observedSpeedRatio).toBeUndefined()
})
