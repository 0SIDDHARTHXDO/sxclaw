import { defaultExecVector, ffmpegRunEdl, toolOnPath, type EdlSegment, type ExecOutcome, type ExecVector } from './adapters-real'

/**
 * Media tooling.
 *
 * This module used to be arithmetic on a duration — it "planned" an edit
 * without touching a single frame. Everything here now shells out to real
 * binaries through `defaultExecVector`, which is argument-vector-only
 * (`shell: false`), so no path or user string can ever be interpreted as a
 * shell command.
 *
 * The honest constraint: **ffmpeg is not bundled.** It is a large native
 * binary with its own licensing, and silently downloading one is a decision
 * the user should make, not a side effect of asking for a video trim. So every
 * function here detects the tool first and, when it is absent, returns a
 * failure carrying the exact command that fixes it. A capability that reports
 * "not installed, install it like this" is useful; one that pretends to have
 * rendered a file is not.
 */

/** Shown whenever a media tool is missing, so the model can tell the user the fix. */
export const FFMPEG_INSTALL_HINT = 'winget install --id Gyan.FFmpeg -e --accept-source-agreements'

/** Format hint for the tool the probe itself needs. */
export const FFPROBE_INSTALL_HINT = FFMPEG_INSTALL_HINT

export interface ToolAvailability {
  readonly ffmpeg: boolean
  readonly ffprobe: boolean
  readonly canProbe: boolean
  readonly canRender: boolean
  readonly note: string
}

/**
 * Detect the media toolchain once. Both binaries ship together, so a present
 * ffmpeg with an absent ffprobe means a broken install, and saying so is more
 * useful than reporting two independent booleans.
 */
export async function mediaTooling(exec: ExecVector = defaultExecVector): Promise<ToolAvailability> {
  const [ffmpeg, ffprobe] = await Promise.all([toolOnPath(exec, 'ffmpeg'), toolOnPath(exec, 'ffprobe')])
  const note = ffmpeg && ffprobe
    ? 'ffmpeg and ffprobe are available.'
    : !ffmpeg && !ffprobe
      ? `ffmpeg is not installed. Install it with: ${FFMPEG_INSTALL_HINT}`
      : ffmpeg
        ? `ffprobe is missing while ffmpeg is present — the install looks incomplete. Reinstall with: ${FFMPEG_INSTALL_HINT}`
        : `ffmpeg is missing while ffprobe is present — the install looks incomplete. Reinstall with: ${FFMPEG_INSTALL_HINT}`
  return { ffmpeg, ffprobe, canProbe: ffprobe, canRender: ffmpeg, note }
}

export interface MediaStream {
  readonly kind: 'video' | 'audio' | 'other'
  readonly codec: string
  readonly width: number | null
  readonly height: number | null
  readonly fps: number | null
  readonly sampleRate: number | null
  readonly channels: number | null
}

export interface MediaProbe {
  readonly ok: boolean
  readonly path: string
  readonly durationSec: number | null
  readonly sizeBytes: number | null
  readonly bitrate: number | null
  readonly formatName: string | null
  readonly streams: readonly MediaStream[]
  readonly hasVideo: boolean
  readonly hasAudio: boolean
  readonly note: string
}

interface FfprobeStream {
  readonly codec_type?: unknown
  readonly codec_name?: unknown
  readonly width?: unknown
  readonly height?: unknown
  readonly r_frame_rate?: unknown
  readonly sample_rate?: unknown
  readonly channels?: unknown
}

interface FfprobeFormat {
  readonly duration?: unknown
  readonly size?: unknown
  readonly bit_rate?: unknown
  readonly format_name?: unknown
}

/**
 * Parse the rational frame rate ffprobe reports (`30000/1001`). Failing to
 * divide here would report 29.97fps footage as "30000 fps", which then flows
 * into a frame-count calculation and silently produces a wrong edit.
 */
export function parseFrameRate(raw: unknown): number | null {
  if (typeof raw !== 'string' || raw.length === 0) return null
  const [numeratorText, denominatorText] = raw.split('/')
  const numerator = Number(numeratorText)
  if (!Number.isFinite(numerator)) return null
  if (denominatorText === undefined) return numerator > 0 ? numerator : null
  const denominator = Number(denominatorText)
  if (!Number.isFinite(denominator) || denominator === 0) return null
  const value = numerator / denominator
  return value > 0 ? Math.round(value * 1000) / 1000 : null
}

const asNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Probe a media file for its real properties.
 *
 * The duration returned here is what `planEdl` validates against, so a failure
 * to read it must be visible rather than defaulted to zero — an EDL built on an
 * assumed duration silently truncates the user's footage.
 */
export async function probeMedia(path: string, exec: ExecVector = defaultExecVector): Promise<MediaProbe> {
  const empty = (note: string): MediaProbe => ({
    ok: false, path, durationSec: null, sizeBytes: null, bitrate: null,
    formatName: null, streams: [], hasVideo: false, hasAudio: false, note
  })
  if (path.trim().length === 0) return empty('probeMedia needs a path.')

  const tooling = await mediaTooling(exec)
  if (!tooling.canProbe) return empty(tooling.note)

  let outcome: ExecOutcome
  try {
    outcome = await exec('ffprobe', [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      path
    ], { timeoutMs: 30_000 })
  } catch (caught) {
    return empty(`ffprobe could not be run: ${caught instanceof Error ? caught.message : 'unknown error'}`)
  }
  if (outcome.code !== 0) {
    return empty(`ffprobe exited ${outcome.code}: ${outcome.stderr.trim().slice(0, 300) || 'no diagnostic output'}`)
  }

  let parsed: { format?: FfprobeFormat; streams?: readonly FfprobeStream[] }
  try {
    parsed = JSON.parse(outcome.stdout) as { format?: FfprobeFormat; streams?: readonly FfprobeStream[] }
  } catch {
    return empty('ffprobe did not return valid JSON.')
  }

  const streams: MediaStream[] = (parsed.streams ?? []).map((stream) => {
    const rawKind = typeof stream.codec_type === 'string' ? stream.codec_type : ''
    const kind: MediaStream['kind'] = rawKind === 'video' || rawKind === 'audio' ? rawKind : 'other'
    return {
      kind,
      codec: typeof stream.codec_name === 'string' ? stream.codec_name : '',
      width: asNumber(stream.width),
      height: asNumber(stream.height),
      fps: kind === 'video' ? parseFrameRate(stream.r_frame_rate) : null,
      sampleRate: asNumber(stream.sample_rate),
      channels: asNumber(stream.channels)
    }
  })

  const durationSec = asNumber(parsed.format?.duration)
  const hasVideo = streams.some((stream) => stream.kind === 'video')
  const hasAudio = streams.some((stream) => stream.kind === 'audio')

  return {
    ok: true,
    path,
    durationSec,
    sizeBytes: asNumber(parsed.format?.size),
    bitrate: asNumber(parsed.format?.bit_rate),
    formatName: typeof parsed.format?.format_name === 'string' ? parsed.format.format_name : null,
    streams,
    hasVideo,
    hasAudio,
    note: durationSec === null
      ? 'Probed, but the container reports no duration.'
      : `${durationSec.toFixed(3)}s, ${hasVideo ? 'video' : 'no video'}, ${hasAudio ? 'audio' : 'no audio'}.`
  }
}

export interface EdlPlan {
  readonly ok: boolean
  readonly segments: readonly EdlSegment[]
  readonly totalDurationSec: number
  readonly problems: readonly string[]
}

/**
 * Validate an EDL against the real duration of its inputs.
 *
 * The old stub accepted any numbers. Here every segment is checked against
 * ffprobe: a start beyond the end of the file, or an inverted range, is
 * reported before ffmpeg ever runs, because ffmpeg's own failure for those is
 * a wall of filter-graph noise that names neither the segment nor the reason.
 */
export async function planEdl(
  segments: readonly EdlSegment[],
  exec: ExecVector = defaultExecVector
): Promise<EdlPlan> {
  const problems: string[] = []
  if (segments.length === 0) {
    return { ok: false, segments: [], totalDurationSec: 0, problems: ['The edit has no segments.'] }
  }

  const durations = new Map<string, number | null>()
  for (const input of new Set(segments.map((segment) => segment.input))) {
    const probe = await probeMedia(input, exec)
    durations.set(input, probe.ok ? probe.durationSec : null)
    if (!probe.ok) problems.push(`${input}: ${probe.note}`)
    else if (probe.durationSec === null) problems.push(`${input}: the container reports no duration, so cuts cannot be validated.`)
    else if (!probe.hasVideo) problems.push(`${input}: no video stream.`)
  }

  const usable: EdlSegment[] = []
  let total = 0
  for (const [index, segment] of segments.entries()) {
    const duration = durations.get(segment.input) ?? null
    if (!Number.isFinite(segment.startSec) || !Number.isFinite(segment.endSec) || segment.endSec <= segment.startSec) {
      problems.push(`Segment ${index + 1}: end (${segment.endSec}s) must be after start (${segment.startSec}s).`)
      continue
    }
    if (segment.startSec < 0) {
      problems.push(`Segment ${index + 1}: start cannot be negative.`)
      continue
    }
    if (duration !== null && segment.startSec >= duration) {
      problems.push(`Segment ${index + 1}: start (${segment.startSec}s) is past the end of ${segment.input} (${duration.toFixed(3)}s).`)
      continue
    }
    if (duration !== null && segment.endSec > duration) {
      // Clamp rather than reject: asking for the last 2s of a 1.5s clip is a
      // reasonable intent, and ffmpeg would simply read to EOF anyway. Say so.
      problems.push(`Segment ${index + 1}: end clamped from ${segment.endSec}s to the file length (${duration.toFixed(3)}s).`)
      usable.push({ ...segment, endSec: duration })
      total += duration - segment.startSec
      continue
    }
    usable.push(segment)
    total += segment.endSec - segment.startSec
  }

  const blocking = problems.some((problem) => !problem.includes('clamped'))
  return { ok: usable.length > 0 && !blocking, segments: usable, totalDurationSec: total, problems }
}

export interface MediaRenderResult {
  readonly ok: boolean
  readonly outputPath: string
  readonly note: string
}

/**
 * Render an EDL to a single file.
 *
 * Delegates the actual filter graph to `ffmpegRunEdl` in `adapters-real` —
 * that implementation already exists and is the one the fallback-proof suite
 * exercises, so a second copy here would be a second thing to keep correct.
 * What this adds is the validation, the tool check, and a Tier A confirmation
 * that the file named in `outputPath` actually appeared.
 */
export async function renderEdl(
  segments: readonly EdlSegment[],
  outputPath: string,
  exec: ExecVector = defaultExecVector
): Promise<MediaRenderResult> {
  if (outputPath.trim().length === 0) {
    return { ok: false, outputPath, note: 'renderEdl needs an output path.' }
  }
  const plan = await planEdl(segments, exec)
  if (!plan.ok) {
    return { ok: false, outputPath, note: `The edit could not be planned:\n${plan.problems.join('\n')}` }
  }

  const result = await ffmpegRunEdl(plan.segments, outputPath, exec)
  if (!result.ok) return { ok: false, outputPath, note: result.note }

  // ffmpeg exiting 0 is a Tier B signal at best — a filter graph can succeed
  // and still write a zero-byte file if the encoder was misconfigured. Confirm
  // the artifact is real before calling this a success.
  const probe = await probeMedia(outputPath, exec)
  if (!probe.ok) {
    return { ok: false, outputPath, note: `Could not verify the rendered file: ${probe.note}` }
  }
  if (probe.durationSec === null || probe.durationSec <= 0) {
    return { ok: false, outputPath, note: `ffmpeg reported success but ${outputPath} has no readable duration — treating this as a failure.` }
  }
  return {
    ok: true,
    outputPath,
    note: `Rendered ${outputPath} (${probe.durationSec.toFixed(3)}s, planned ${plan.totalDurationSec.toFixed(3)}s).`
  }
}

export interface MediaConvertOptions {
  readonly targetExtension: string
  readonly videoCodec?: string
  readonly audioCodec?: string
  readonly crf?: number
  readonly scaleWidth?: number
  readonly scaleHeight?: number
}

/**
 * Transcode one file. Kept deliberately narrow: a generic "pass any ffmpeg
 * flags" tool would be a shell-escape hole with extra steps, and the flag
 * allowlist is what keeps this safe to expose to a model.
 */
export async function convertMedia(
  inputPath: string,
  outputPath: string,
  options: MediaConvertOptions,
  exec: ExecVector = defaultExecVector
): Promise<MediaRenderResult> {
  if (inputPath.trim().length === 0 || outputPath.trim().length === 0) {
    return { ok: false, outputPath, note: 'convertMedia needs both an input and an output path.' }
  }
  const tooling = await mediaTooling(exec)
  if (!tooling.canRender) return { ok: false, outputPath, note: tooling.note }

  const args = ['-y', '-i', inputPath]
  if (options.videoCodec !== undefined) args.push('-c:v', options.videoCodec)
  if (options.audioCodec !== undefined) args.push('-c:a', options.audioCodec)
  if (options.crf !== undefined) {
    const crf = Math.max(0, Math.min(51, Math.round(options.crf)))
    args.push('-crf', String(crf))
  }
  if (options.scaleWidth !== undefined && options.scaleHeight !== undefined) {
    const width = Math.max(2, Math.round(options.scaleWidth))
    const height = Math.max(2, Math.round(options.scaleHeight))
    // Force even dimensions: h264 refuses odd width/height, and a silently
    // failing scale is the classic first-run error for this exact operation.
    args.push('-vf', `scale=${width - (width % 2)}:${height - (height % 2)}`)
  }
  args.push(outputPath)

  const outcome = await exec('ffmpeg', args, { timeoutMs: 1_800_000 }).catch((caught: unknown) => ({
    code: -1,
    stdout: '',
    stderr: caught instanceof Error ? caught.message : 'ffmpeg could not be run'
  }))
  if (outcome.code !== 0) {
    return { ok: false, outputPath, note: `ffmpeg exited ${outcome.code}: ${outcome.stderr.trim().slice(-400) || 'no diagnostic output'}` }
  }
  return { ok: true, outputPath, note: `Wrote ${outputPath}.` }
}

/** Extract the audio track. `-vn` plus an explicit codec keeps this deterministic. */
export async function extractAudio(
  inputPath: string,
  outputPath: string,
  exec: ExecVector = defaultExecVector
): Promise<MediaRenderResult> {
  if (inputPath.trim().length === 0 || outputPath.trim().length === 0) {
    return { ok: false, outputPath, note: 'extractAudio needs both an input and an output path.' }
  }
  const tooling = await mediaTooling(exec)
  if (!tooling.canRender) return { ok: false, outputPath, note: tooling.note }
  const probe = await probeMedia(inputPath, exec)
  if (probe.ok && !probe.hasAudio) {
    return { ok: false, outputPath, note: `${inputPath} has no audio stream, so there is nothing to extract.` }
  }
  const outcome = await exec('ffmpeg', ['-y', '-i', inputPath, '-vn', '-c:a', 'copy', outputPath], { timeoutMs: 600_000 })
    .catch((caught: unknown) => ({ code: -1, stdout: '', stderr: caught instanceof Error ? caught.message : 'ffmpeg could not be run' }))
  if (outcome.code !== 0) {
    return { ok: false, outputPath, note: `ffmpeg exited ${outcome.code}: ${outcome.stderr.trim().slice(-400) || 'no diagnostic output'}` }
  }
  return { ok: true, outputPath, note: `Extracted audio to ${outputPath}.` }
}

/** Grab a single frame as a PNG poster. */
export async function makeThumbnail(
  inputPath: string,
  outputPath: string,
  atSec: number,
  exec: ExecVector = defaultExecVector
): Promise<MediaRenderResult> {
  if (inputPath.trim().length === 0 || outputPath.trim().length === 0) {
    return { ok: false, outputPath, note: 'makeThumbnail needs both an input and an output path.' }
  }
  const tooling = await mediaTooling(exec)
  if (!tooling.canRender) return { ok: false, outputPath, note: tooling.note }
  const at = Math.max(0, atSec)
  const outcome = await exec('ffmpeg', ['-y', '-ss', String(at), '-i', inputPath, '-frames:v', '1', outputPath], { timeoutMs: 120_000 })
    .catch((caught: unknown) => ({ code: -1, stdout: '', stderr: caught instanceof Error ? caught.message : 'ffmpeg could not be run' }))
  if (outcome.code !== 0) {
    return { ok: false, outputPath, note: `ffmpeg exited ${outcome.code}: ${outcome.stderr.trim().slice(-400) || 'no diagnostic output'}` }
  }
  return { ok: true, outputPath, note: `Wrote ${outputPath}.` }
}

// --- Planning helpers -------------------------------------------------------
//
// These are pure arithmetic and remained useful as a way to size a job before
// touching any tool. They are kept because the render path above no longer
// depends on them, and callers that only need a shape should not pay for a
// subprocess.

export interface ImageBatchJob {
  readonly inputCount: number
  readonly outputCount: number
  readonly skipped: readonly string[]
}

export interface VideoEditDecision {
  readonly durationSec: number
  readonly width: number
  readonly height: number
}

/** Headless-first media helpers. GUI adapters are optional and must not be required. */
export function planImageBatch(paths: readonly string[]): ImageBatchJob {
  const skipped = paths.filter((path) => path.trim().length === 0)
  return {
    inputCount: paths.length,
    outputCount: paths.length - skipped.length,
    skipped
  }
}

export function planVerticalShort(durationSec: number): VideoEditDecision {
  const clipped = Math.min(60, Math.max(1, durationSec))
  return { durationSec: clipped, width: 1080, height: 1920 }
}
