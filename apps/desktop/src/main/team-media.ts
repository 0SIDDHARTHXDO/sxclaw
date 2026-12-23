import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile, readdir, access } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { defaultExecVector, type ExecVector } from '@openassist/computer-use'
import type { WorkerInput } from './team-work'

type Run = (program: 'ffmpeg' | 'ffprobe', args: string[], signal: AbortSignal) => Promise<string>
const formats: Record<string, string> = {
  '.mp4': 'mov',
  '.mov': 'mov',
  '.m4v': 'mov',
  '.wav': 'wav',
  '.mp3': 'mp3',
  '.png': 'png_pipe',
  '.jpg': 'jpeg_pipe',
  '.jpeg': 'jpeg_pipe',
  '.webm': 'matroska',
  '.mkv': 'matroska'
}
export const mediaTypes = Object.keys(formats).map((k) => k.slice(1))
export async function resolveTools(exec: ExecVector = defaultExecVector) {
  for (const binary of ['ffmpeg', 'ffprobe'])
    if ((await exec(binary, ['-version'], { timeoutMs: 4000 }).catch(() => null))?.code !== 0) {
      const packages = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages')
      const dirs = (await readdir(packages).catch(() => [])).filter((n) => n.startsWith('Gyan.FFmpeg_'))
      for (const dir of dirs) {
        const home = join(packages, dir)
        for (const version of await readdir(home)) {
          const bin = join(home, version, 'bin')
          if (
            await Promise.all(
              ['ffmpeg', 'ffprobe'].map((n) =>
                access(join(bin, n + '.exe')).then(
                  () => true,
                  () => false
                )
              )
            ).then((r) => r.every(Boolean))
          )
            return bin
        }
      }
      throw Error('FFmpeg and FFprobe are required for media workers. Install Gyan.FFmpeg and retry.')
    }
  return ''
}
export function mediaRunner(bin: string): Run {
  return async (program, args, signal) => {
    signal.throwIfAborted()
    const result = await defaultExecVector(bin ? join(bin, program + '.exe') : program, args, {
      signal,
      timeoutMs: 600000
    })
    signal.throwIfAborted()
    if (result.code !== 0) throw Error(program + ' failed: ' + result.stderr.trim().slice(-650))
    return result.stdout || result.stderr
  }
}
const quoteFilter = (value: string) => value.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''")
export function captionFont() {
  return "fontfile='" + quoteFilter(join(process.env.SystemRoot ?? 'C:/Windows', 'Fonts', 'arial.ttf')) + "':"
}
function inputArgs(source: string) {
  const format = formats[extname(source).toLowerCase()]
  if (!format) throw Error('Unsupported media format. Choose PNG, JPEG, MP4, MOV, MKV, WebM, WAV or MP3.')
  return ['-protocol_whitelist', 'file,pipe', '-f', format, '-i', source]
}
async function probe(path: string, run: Run, signal: AbortSignal) {
  const raw = await run(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=index,codec_type,width,height:format=duration',
      '-of',
      'json',
      ...inputArgs(path)
    ],
    signal
  )
  const data = JSON.parse(raw) as {
    streams: { codec_type: string; width?: number; height?: number }[]
    format: { duration?: string }
  }
  const v = data.streams.find((s) => s.codec_type === 'video')
  const w = v?.width ?? 0,
    h = v?.height ?? 0
  if (w * h > 48_000_000) throw Error('Source exceeds the 48 megapixel decode limit.')
  return {
    width: w,
    height: h,
    audio: data.streams.some((s) => s.codec_type === 'audio'),
    subs: data.streams.some((s) => s.codec_type === 'subtitle'),
    duration: Number(data.format?.duration) || 0
  }
}
export async function previewFrames(source: string, run: Run, signal: AbortSignal) {
  const data = await probe(source, run, signal)
  if (!data.width) throw Error('Visual review needs a photo or video.')
  const dir = await mkdtemp(join(tmpdir(), 'sxclaw-preview-'))
  try {
    const frames: string[] = []
    for (const fraction of data.duration ? [0.1, 0.5, 0.9] : [0]) {
      const out = join(dir, frames.length + '.jpg')
      await run(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          ...(data.duration ? ['-ss', String(data.duration * fraction)] : []),
          ...inputArgs(source),
          '-map',
          '0:v:0',
          '-frames:v',
          '1',
          '-vf',
          'scale=640:640:force_original_aspect_ratio=decrease',
          '-q:v',
          '4',
          out
        ],
        signal
      )
      frames.push((await readFile(out)).toString('base64'))
    }
    return frames
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
export async function mediaWorker(
  input: WorkerInput,
  run: Run,
  localRead?: (source: string, mode: 'speech' | 'ocr', signal: AbortSignal) => Promise<string>
) {
  const { source, task, signal, output } = input
  if (!source) throw Error('Select the source media first.')
  const metadata = await probe(source, run, signal)
  if (task.kind === 'subtitles') {
    const stamp=(s:number)=>new Date(Math.round(s*1000)).toISOString().slice(11,23).replace('.',',')
    if (!task.cues?.length || !metadata.duration) throw Error('Choose timed captions and a source with a duration.')
    const body = task.cues.map(({start,end,text},i)=>{
      if (end>metadata.duration || end>=86400 || Math.round(start*1000)>=Math.round(end*1000) ||
          /[\x00-\x1F]|-->/.test(text)) throw Error('Check caption '+(i+1)+' timing and use a single line of plain text.')
      return [String(i+1),stamp(start)+' --> '+stamp(end),text].join('\r\n')
    }).join('\r\n\r\n')+'\r\n'
    signal.throwIfAborted()
    await writeFile(output,body,{flag:'wx'})
    if(await readFile(output,'utf8')!==body) throw Error('Subtitle verification failed.')
    return 'Verified '+task.cues.length+' editable SRT captions against the original duration.'
  }
  if (task.kind === 'storyboard') {
    if (!metadata.width || metadata.duration < 1 || metadata.duration>7200)
      throw Error('Select a video between one second and two hours for a storyboard.')
    const filters=['fps=12/'+metadata.duration,'scale=320:180:force_original_aspect_ratio=decrease',
      'pad=320:180:(ow-iw)/2:(oh-ih)/2','setsar=1','tile=4x3:nb_frames=12:padding=4:margin=4:color=0x202023']
    await run('ffmpeg',['-nostdin','-v','error','-n',...inputArgs(source),'-an','-vf',filters.join(','),'-frames:v','1',output],signal)
    const result=await probe(output,run,signal)
    if (result.width!==1300 || result.height!==556) throw Error('Storyboard dimensions could not be verified.')
    return 'Verified 1300×556 storyboard. Read across rows. Frame interval ≈ '+(metadata.duration/12).toFixed(3)+' seconds.'
  }
  if (task.kind === 'inspect') {
    const notes = [JSON.stringify(metadata)]
    const sampleSeconds = Math.min(metadata.duration, 600)
    if (metadata.subs) {
      try {
        notes.push(
          'Timed subtitles:\n' +
            (
              await run(
                'ffmpeg',
                [
                  '-nostdin',
                  '-v',
                  'error',
                  ...inputArgs(source),
                  '-t',
                  '600',
                  '-map',
                  '0:s:0',
                  '-f',
                  'webvtt',
                  'pipe:1'
                ],
                signal
              )
            ).slice(0, 48000)
        )
      } catch (err) {
        signal.throwIfAborted()
        notes.push('Subtitle extraction unavailable: ' + String(err).slice(0, 250))
      }
    }
    if (metadata.audio && sampleSeconds > 0) {
      const log = await run(
        'ffmpeg',
        [
          '-nostdin',
          '-hide_banner',
          '-nostats',
          ...inputArgs(source),
          '-t',
          String(sampleSeconds),
          '-vn',
          '-af',
          'silencedetect=noise=-35dB:d=0.5',
          '-f',
          'null',
          '-'
        ],
        signal
      )
      notes.push(
        'Silence analysis for first ' +
          sampleSeconds +
          ' seconds:\n' +
          (log
            .match(/silence_(?:start|end): [\d.]+/g)
            ?.slice(0, 100)
            .join('\n') || 'No silence intervals detected.')
      )
    }
    if (metadata.width && metadata.duration) {
      const log = await run(
        'ffmpeg',
        [
          '-nostdin',
          '-hide_banner',
          '-nostats',
          ...inputArgs(source),
          '-t',
          String(sampleSeconds),
          '-an',
          '-vf',
          "fps=2,scale=160:-2,select='gt(scene,0.35)',showinfo",
          '-f',
          'null',
          '-'
        ],
        signal
      )
      notes.push(
        'Approximate scene-change seconds (2 samples/second): ' +
          (log
            .match(/pts_time:[\d.]+/g)
            ?.slice(0, 100)
            .join(', ') || 'none')
      )
    }
    if (localRead && ((metadata.audio && !metadata.subs) || (metadata.width && !metadata.duration))) {
      const dir = await mkdtemp(join(tmpdir(), 'sxclaw-read-'))
      try {
        const audio = metadata.audio,
          path = join(dir, audio ? 'speech.wav' : 'image.png')
        await run(
          'ffmpeg',
          [
            '-nostdin',
            '-v',
            'error',
            ...inputArgs(source),
            ...(audio
              ? ['-t', '120', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le']
              : ['-frames:v', '1', '-vf', 'scale=2400:2400:force_original_aspect_ratio=decrease']),
            path
          ],
          signal
        )
        notes.push(
          (audio
            ? 'Windows offline speech (first 120 seconds, estimated text and timestamps):\n'
            : 'Windows OCR:\n') + (await localRead(path, audio ? 'speech' : 'ocr', signal))
        )
      } catch (e) {
        signal.throwIfAborted()
        notes.push('Local recognition unavailable: ' + String(e).slice(0, 280))
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    }
    await writeFile(output, notes.join('\n\n'), { flag: 'wx' })
    return 'Reopened source and inspected streams. ' + notes.join('\n').slice(0, 1700)
  }
  const video = task.kind === 'video'
  if (!metadata.width) throw Error('A visual input is required.')
  const start = task.start ?? 0
  if (metadata.duration && start >= metadata.duration) throw Error('Start time exceeds the source duration.')
  const duration = Math.min(task.seconds ?? metadata.duration - start, metadata.duration - start)
  if (video && duration <= 0) throw Error('A video export needs a source with a duration.')
  const filters: string[] = []
  if (task.crop) {
    const { x, y, width, height } = task.crop
    if (x + width > metadata.width || y + height > metadata.height)
      throw Error('Crop exceeds the original image. Inspect source dimensions before retrying.')
    filters.push('crop=' + [width, height, x, y].join(':') + ':exact=1')
  }
  if (task.rotate) filters.push('transpose=' + (task.rotate === 'left' ? 'cclock' : 'clock'))
  if (task.width && task.height) {
    const size = task.width + ':' + task.height
    filters.push(
      'scale=' + size + ':force_original_aspect_ratio=' + (task.fit === 'cover' ? 'increase' : 'decrease')
    )
    filters.push(
      (task.fit === 'cover' ? 'crop=' : 'pad=') +
        size +
        (task.fit === 'contain' ? ':(ow-iw)/2:(oh-ih)/2' : '')
    )
  }
  if (task.flip) filters.push(task.flip === 'horizontal' ? 'hflip' : 'vflip')
  if (task.brightness !== undefined || task.contrast !== undefined || task.saturation !== undefined) {
    const color = [task.brightness ?? 0, task.contrast ?? 1, task.saturation ?? 1].map(v => v.toFixed(4))
    filters.push('eq=brightness=' + color[0] + ':contrast=' + color[1] + ':saturation=' + color[2])
  }
  if (task.sharpen) filters.push('unsharp=5:5:' + task.sharpen.toFixed(4) + ':5:5:0')
  if (task.grayscale) filters.push('hue=s=0')
  const captionFiles:string[]=[]
  try {
    const overlays=task.caption?[{text:task.caption,start:0,end:0}]:task.cues??[]
    for (const cue of overlays) {
      if(cue.end>duration && video)throw Error('A subtitle extends past the end of the output clip.')
      const caption=join(tmpdir(),'sxclaw-caption-'+randomUUID()+'.txt')
      await writeFile(caption,cue.text,{flag:'wx'})
      captionFiles.push(caption)
      const y =
        task.captionPosition === 'top'
          ? 'h*0.09'
          : task.captionPosition === 'center'
            ? '(h-th)/2'
            : 'h-th-h*0.09'
      filters.push(
        'drawtext=' +
          captionFont() +
          "textfile='" +
          quoteFilter(caption) +
          "':expansion=none:fontsize=h/20:fontcolor=white:borderw=2:x=(w-tw)/2:y=" +
          y + (cue.end ? ":enable='gte(t,"+cue.start+")*lt(t,"+cue.end+")'" : '')
      )
    }
    const opts = [
      '-nostdin',
      '-v',
      'error',
      '-n',
      ...(start ? ['-ss', String(start)] : []),
      ...inputArgs(source),
      '-map',
      '0:v:0'
    ]
    if (filters.length) opts.push('-vf', filters.join(','))
    if (video) {
      opts.push(
        '-t',
        String(duration),
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart'
      )
      if (metadata.audio && task.normalizeAudio) opts.push('-af', 'loudnorm=I=-16:TP=-1.5:LRA=11')
    } else opts.push('-frames:v', '1', '-c:v', 'png')
    await run('ffmpeg', [...opts, output], signal)
    const result = await probe(output, run, signal)
    if (
      !result.width ||
      (task.crop && !task.width && (result.width !== (task.rotate ? task.crop.height : task.crop.width) ||
        result.height !== (task.rotate ? task.crop.width : task.crop.height))) ||
      (task.width && result.width !== task.width) ||
      (task.height && result.height !== task.height) ||
      (video && (Math.abs(result.duration - duration) > 0.45 || result.audio !== metadata.audio))
    )
      throw Error('Reopened export failed its size, duration or audio verification.')
    return (
      'Reopened ' +
      basename(output).split('.').at(-1) +
      ' export: ' +
      result.width +
      '×' +
      result.height +
      (video
        ? ', ' + result.duration.toFixed(2) + ' seconds, audio ' + (result.audio ? 'present' : 'absent')
        : '')
    )
  } finally {
    await Promise.all(captionFiles.map(path=>rm(path,{force:true})))
  }
}
