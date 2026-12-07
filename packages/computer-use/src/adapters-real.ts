/**
 * Real adapter backends (Phase 11), verified-first order per CIDE §48.
 * Every backend spawns an argument vector — never a shell string — and every
 * capability here has a generic fallback: the AdapterRegistry proves it with
 * forceDisabled runs (§27). Unavailable tools are reported honestly as
 * structured errors, never simulated success.
 */

import { spawn } from 'node:child_process'
import { stripSensitiveEnvKeys } from '@openassist/shared-contracts'
import type { AdapterCapability, AdapterResult } from './adapters'

export interface ExecOutcome {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

export interface ExecOptions {
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  /** Extra environment for the child. Needed by hosts whose SDK we launch ourselves. */
  readonly env?: Readonly<Record<string, string>>
}

export type ExecVector = (command: string, args: readonly string[], options?: ExecOptions) => Promise<ExecOutcome>

/** Default exec: no shell, argument vectors only, bounded runtime. */
export const defaultExecVector: ExecVector = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    // The environment is passed as process options, never through a shell: this
    // exec vector takes argument vectors only, so `VAR=value cmd` has nowhere to
    // live. A merged env is built here so callers that need one (Resolve's SDK
    // discovery variables) do not have to shell out to set it.
    // The environment is sanitised whether or not the caller supplied extras. Before
    // this, a caller that passed NO `env` left the child inheriting `process.env` in
    // full - so any provider credential the user had exported reached the command.
    // The merge order is inherited-then-extras, and the credential rule is applied
    // LAST, so an extra can never reintroduce a key the rule withholds.
    const child = spawn(command, args, {
      shell: false,
      windowsHide: true,
      env: stripSensitiveEnvKeys({ ...process.env, ...(options.env ?? {}) })
    })
    const timer = options.timeoutMs === undefined ? null : setTimeout(() => {
      child.kill()
      reject(new Error(`Command ${command} timed out after ${options.timeoutMs}ms.`))
    }, options.timeoutMs)
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 512_000) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 256_000) stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      if (timer !== null) clearTimeout(timer)
      reject(error)
    })
    child.on('exit', (code) => {
      if (timer !== null) clearTimeout(timer)
      resolve({ code: code ?? -1, stdout, stderr })
    })
    options.signal?.addEventListener('abort', () => child.kill(), { once: true })
  })

/**
 * Is a tool on PATH? Exported because the media module needs the same probe,
 * and two implementations of "shell out to `where` and read the exit code"
 * would be two places to get the Windows/Unix difference wrong.
 */
export async function toolOnPath(exec: ExecVector, tool: string): Promise<boolean> {
  const probe = await exec('where', [tool], { timeoutMs: 5_000 }).catch(() => null)
  return probe !== null && probe.code === 0
}

// --- VS Code ---------------------------------------------------------------

export async function vscodeCapabilities(exec: ExecVector = defaultExecVector): Promise<AdapterCapability[]> {
  const available = await toolOnPath(exec, 'code')
  return [
    { kind: 'vscode', name: 'open-workspace', available },
    { kind: 'vscode', name: 'install-extension', available }
  ]
}

export async function vscodeOpenWorkspace(workspacePath: string, exec: ExecVector = defaultExecVector): Promise<AdapterResult> {
  if (workspacePath.trim().length === 0) return { ok: false, usedAdapter: true, fallback: false, note: 'Workspace path is required.' }
  const outcome = await exec('code', ['--reuse-window', workspacePath], { timeoutMs: 15_000 })
  return {
    ok: outcome.code === 0,
    usedAdapter: true,
    fallback: false,
    note: outcome.code === 0 ? `Opened ${workspacePath} in VS Code.` : `VS Code CLI failed: ${outcome.stderr.slice(0, 200)}`
  }
}

// --- Blender (bpy) ----------------------------------------------------------

export async function blenderCapabilities(exec: ExecVector = defaultExecVector): Promise<AdapterCapability[]> {
  const available = await toolOnPath(exec, 'blender')
  return [{ kind: 'blender', name: 'run-bpy-script', available }]
}

export async function blenderRunScript(scriptPath: string, exec: ExecVector = defaultExecVector): Promise<AdapterResult> {
  if (scriptPath.trim().length === 0) return { ok: false, usedAdapter: true, fallback: false, note: 'Script path is required.' }
  const outcome = await exec('blender', ['--background', '--factory-startup', '--python', scriptPath], { timeoutMs: 120_000 })
  return {
    ok: outcome.code === 0,
    usedAdapter: true,
    fallback: false,
    note: outcome.code === 0 ? 'Blender script completed.' : `Blender failed: ${outcome.stderr.slice(0, 200)}`
  }
}

// --- GIMP (script-fu batch) --------------------------------------------------

export async function gimpCapabilities(exec: ExecVector = defaultExecVector): Promise<AdapterCapability[]> {
  const available = await toolOnPath(exec, 'gimp-2.10') || await toolOnPath(exec, 'gimp')
  return [{ kind: 'gimp', name: 'run-script-fu', available }]
}

export async function gimpRunScript(scriptPath: string, exec: ExecVector = defaultExecVector): Promise<AdapterResult> {
  if (scriptPath.trim().length === 0) return { ok: false, usedAdapter: true, fallback: false, note: 'Script path is required.' }
  const outcome = await exec('gimp-2.10', ['-i', '-b', `-`, scriptPath], { timeoutMs: 120_000 }).catch(() => null)
  const fallback = outcome === null ? await exec('gimp', ['-i', '-b', `-`, scriptPath], { timeoutMs: 120_000 }) : outcome
  return {
    ok: fallback.code === 0,
    usedAdapter: true,
    fallback: false,
    note: fallback.code === 0 ? 'GIMP script completed.' : `GIMP failed: ${fallback.stderr.slice(0, 200)}`
  }
}

// --- ffmpeg (headless video EDL) ---------------------------------------------

export interface EdlSegment {
  readonly input: string
  readonly startSec: number
  readonly endSec: number
}

/**
 * Compile an EDL to a single ffmpeg invocation: one segment per input, then
 * concat. Deterministic and headless — the GUI editor adapter is never
 * required for cuts.
 */
export async function ffmpegRunEdl(segments: readonly EdlSegment[], outputPath: string, exec: ExecVector = defaultExecVector): Promise<AdapterResult> {
  if (segments.length === 0) return { ok: false, usedAdapter: true, fallback: false, note: 'EDL has no segments.' }
  if (outputPath.trim().length === 0) return { ok: false, usedAdapter: true, fallback: false, note: 'Output path is required.' }
  if (!(await toolOnPath(exec, 'ffmpeg'))) {
    return { ok: false, usedAdapter: true, fallback: false, note: 'ffmpeg is not installed. Install it or use the generic path.' }
  }
  // Streams must be inspected before building the graph. Screen recordings often
  // have no audio, while camera footage in the same edit usually does.
  const streams = new Map<string, {width: number; height: number; audio: boolean}>()
  for (const input of new Set(segments.map(segment => segment.input))) {
    const metadata = await exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-of', 'json', '-i', input], {timeoutMs: 30_000})
    if (metadata.code !== 0) return {ok:false, usedAdapter:true, fallback:false, note:'Cannot inspect input streams: ' + metadata.stderr.slice(-300)}
    const entries = JSON.parse(metadata.stdout).streams as {codec_type:string; width?:number; height?:number}[]
    const video = entries.find(stream => stream.codec_type === 'video')
    if (!video?.width || !video.height) return {ok:false, usedAdapter:true, fallback:false, note:'No video stream in ' + input}
    streams.set(input, {width:video.width, height:video.height, audio:entries.some(stream => stream.codec_type === 'audio')})
  }
  const first = streams.get(segments[0]!.input)!
  const width = 2 * Math.ceil(first.width / 2)
  const height = 2 * Math.ceil(first.height / 2)
  const audio = [...streams.values()].some(stream => stream.audio)
  const filters: string[] = []
  const pads: string[] = []
  const args: string[] = ['-nostdin', '-hide_banner', '-v', 'error']
  segments.forEach((segment, index) => {
    const duration = String(segment.endSec - segment.startSec)
    args.push('-ss', String(segment.startSec), '-t', duration, '-i', segment.input)
    filters.push(`[${index}:v:0]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,setpts=PTS-STARTPTS[v${index}]`)
    pads.push(`[v${index}]`)
    if (audio) {
      const source = streams.get(segment.input)!.audio
        ? `[${index}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad` : 'anullsrc=r=48000:cl=stereo'
      filters.push(`${source},atrim=duration=${duration},asetpts=PTS-STARTPTS[a${index}]`)
      pads.push(`[a${index}]`)
    }
  })
  filters.push(`${pads.join('')}concat=n=${segments.length}:v=1:a=${audio ? 1 : 0}[out]${audio ? '[aout]' : ''}`)
  args.push('-filter_complex', filters.join(';'), '-map', '[out]')
  if (audio) args.push('-map', '[aout]')
  args.push('-y', outputPath)
  const outcome = await exec('ffmpeg', args, { timeoutMs: 600_000 })
  return {
    ok: outcome.code === 0,
    usedAdapter: true,
    fallback: false,
    note: outcome.code === 0 ? `Rendered ${outputPath}.` : `ffmpeg failed: ${outcome.stderr.slice(-200)}`
  }
}

// --- §27 fallback proof -------------------------------------------------------

export interface FallbackProofCase {
  readonly kind: 'vscode' | 'chromium' | 'photoshop' | 'office' | 'blender' | 'gimp' | 'resolve' | 'generic'
  readonly name: string
  executeGeneric: () => Promise<AdapterResult>
}

/**
 * The §27 acceptance check: every adapter capability passes with adapters
 * force-disabled — the generic path must succeed. Returns one line per case;
 * a failed case is a real finding, not a skipped test.
 */
export async function proveFallbacks(cases: readonly FallbackProofCase[]): Promise<{ readonly allPassed: boolean; readonly lines: readonly string[] }> {
  const lines: string[] = []
  let allPassed = true
  for (const testCase of cases) {
    try {
      const result = await testCase.executeGeneric()
      const passed = result.ok && result.fallback
      if (!passed) allPassed = false
      lines.push(`${testCase.kind}/${testCase.name}: ${passed ? 'PASS' : 'FAIL'} — ${result.note}`)
    } catch (caught) {
      allPassed = false
      lines.push(`${testCase.kind}/${testCase.name}: FAIL — ${caught instanceof Error ? caught.message : 'generic path threw'}`)
    }
  }
  return { allPassed, lines }
}
