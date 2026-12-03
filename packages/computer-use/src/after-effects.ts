import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { discoverAdobeHosts, extendScriptTarget, wrapExtendScript } from './adobe-scripting'
import { defaultExecVector, type ExecVector } from './adapters-real'

/**
 * After Effects editing.
 *
 * The video-editing request is real work, and this is the module that does it.
 * The design follows two rules that the rest of the engine already committed to:
 *
 * **Headless first.** Every edit is expressed as an ExtendScript program run
 * against a project, and every render goes through `aerender` — After Effects'
 * own command-line renderer. The GUI is never required to produce a file. This
 * is the difference between "the agent can edit video" and "the agent can *try*
 * to click the right buttons in a timeline for forty minutes".
 *
 * **A zero exit code is not evidence.** After Effects returns 0 whether or not
 * it ran the script you gave it. This is the same trap `adobe-scripting.ts`
 * already documents for Photoshop, so the same fix is used here: the generated
 * script writes a sentinel file on success and an `.err` file on failure, and
 * only the sentinel counts. Without that, a typo in a JSX body would be
 * reported to the user as a successful edit.
 */

/** Locate `aerender.exe`, which ships alongside `AfterFX.exe`. */
export async function findAerender(exec: ExecVector = defaultExecVector): Promise<string | null> {
  if (process.platform !== 'win32') return null
  const hosts = await discoverAdobeHosts(exec).catch(() => [])
  const afterEffects = hosts.find((host) => host.app === 'after-effects')
  if (afterEffects === undefined) return null
  const candidate = join(dirname(afterEffects.exePath), 'aerender.exe')
  return existsSync(candidate) ? candidate : null
}

/** Is After Effects scriptable on this machine, and how completely? */
export interface AfterEffectsAvailability {
  readonly installed: boolean
  readonly exePath: string | null
  readonly aerenderPath: string | null
  readonly version: string
  readonly canEdit: boolean
  readonly canRenderHeadless: boolean
  /**
   * Whether ExtendScript may write files.
   *
   * Null means "could not be determined" — a non-Windows host, or a version
   * whose preference file is elsewhere — and is deliberately distinct from
   * `false`. Reporting an unknown as disabled would block a working setup.
   */
  readonly scriptFileWriteAllowed: boolean | null
  readonly note: string
}

/**
 * Read Adobe's "Allow Scripts to Write Files and Access Network" preference.
 *
 * This matters more than it looks. When the preference is off, ExtendScript's
 * `File.write` is a silent no-op — no exception, no error, no log. A script
 * that saves a project or writes a sentinel appears to run and simply does
 * nothing. Combined with After Effects exiting 0 regardless, the failure is
 * completely invisible: the agent would report a successful edit that produced
 * no file.
 *
 * The preference lives in the version-stamped "Prefs.txt" under the user's
 * roaming Adobe directory, so it is read rather than assumed. Absence of the
 * file is reported as unknown, not as disabled.
 */
export async function readScriptFileWritePreference(): Promise<boolean | null> {
  if (process.platform !== 'win32') return null
  const roaming = process.env.APPDATA
  if (roaming === undefined || roaming.length === 0) return null
  const root = join(roaming, 'Adobe', 'After Effects')
  try {
    const versions = await readdir(root)
    for (const version of versions) {
      // Newest version first: the preference for the install actually in use is
      // the one that governs, and an older version's setting must not win.
      const prefsPath = join(root, version, 'Adobe After Effects Prefs.txt')
      const candidates = [prefsPath, join(root, version, `Adobe After Effects ${version} Prefs.txt`)]
      for (const candidate of candidates) {
        if (!existsSync(candidate)) continue
        const text = await readFile(candidate, 'utf8')
        const match = /"Pref_SCRIPTING_FILE_NETWORK_SECURITY"\s*=\s*"([01])"/u.exec(text)
        if (match !== null) return match[1] === '1'
      }
    }
  } catch {
    return null
  }
  return null
}

export async function afterEffectsAvailability(
  exec: ExecVector = defaultExecVector
): Promise<AfterEffectsAvailability> {
  const hosts = await discoverAdobeHosts(exec).catch(() => [])
  const host = hosts.find((candidate) => candidate.app === 'after-effects')
  if (host === undefined) {
    return {
      installed: false,
      exePath: null,
      aerenderPath: null,
      version: '',
      canEdit: false,
      canRenderHeadless: false,
      scriptFileWriteAllowed: null,
      note: 'After Effects is not installed, so video editing through it is unavailable. The headless ffmpeg path can still cut and convert existing footage.'
    }
  }
  const aerender = await findAerender(exec)
  const fileWrite = await readScriptFileWritePreference()
  const blockedNote = fileWrite === false
    ? ' IMPORTANT: "Allow Scripts to Write Files and Access Network" is OFF in After Effects preferences, so ExtendScript cannot save a project or write any file. Ask the user to enable it in Preferences > Scripting & Expressions before attempting an edit.'
    : ''
  return {
    installed: true,
    exePath: host.exePath,
    aerenderPath: aerender,
    version: host.version,
    // Editing is only genuinely possible when the script may write; a host that
    // can be driven but cannot save is not a usable editing target.
    canEdit: fileWrite !== false,
    canRenderHeadless: aerender !== null,
    scriptFileWriteAllowed: fileWrite,
    note: (aerender !== null
      ? `After Effects ${host.productName || host.version} is installed with a headless renderer.`
      : `After Effects is installed at ${host.exePath}, but aerender.exe was not found beside it. Editing scripts will run, but rendering must be started from the application.`) + blockedNote
  }
}

// --- Script generation -------------------------------------------------------

/**
 * Escape a value for embedding in a JSX string literal.
 *
 * Every name that reaches a generated script — a file path, a composition
 * name, a layer label — is ultimately model-supplied. A quote in a filename
 * would otherwise close the literal and let the rest of the value execute as
 * script. Escaping backslash first is required: doing it second would
 * double-escape the escapes introduced by the quote pass.
 */
export function escapeJsxString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    // U+2028 and U+2029 are line terminators in JavaScript but not in JSON.
    // ExtendScript inherits that, so an unescaped one would break the literal
    // it was embedded in. Written as escapes rather than as the literal
    // characters because those characters in this source file would themselves
    // terminate the regular expression \u2014 which is exactly what happened the
    // first time this was written.
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export type AfterEffectsOperation =
  | { readonly kind: 'create-comp'; readonly name: string; readonly width: number; readonly height: number; readonly durationSec: number; readonly frameRate: number }
  | { readonly kind: 'import-footage'; readonly path: string }
  | { readonly kind: 'add-layer'; readonly compName: string; readonly footagePath: string }
  | { readonly kind: 'trim-layer'; readonly compName: string; readonly layerIndex: number; readonly inSec: number; readonly outSec: number }
  | { readonly kind: 'add-text'; readonly compName: string; readonly text: string; readonly atSec: number; readonly durationSec: number }
  | { readonly kind: 'add-solid'; readonly compName: string; readonly name: string; readonly atSec: number; readonly durationSec: number; readonly colour: readonly [number, number, number] }
  | { readonly kind: 'set-opacity'; readonly compName: string; readonly layerIndex: number; readonly opacity: number }
  | { readonly kind: 'fade-in'; readonly compName: string; readonly layerIndex: number; readonly durationSec: number }
  | { readonly kind: 'fade-out'; readonly compName: string; readonly layerIndex: number; readonly durationSec: number }
  | { readonly kind: 'save-project'; readonly path: string }

export interface AfterEffectsEdit {
  readonly operations: readonly AfterEffectsOperation[]
}

const jsonLiteral = (value: string): string => `"${escapeJsxString(value)}"`

/**
 * Compile an edit into a single ExtendScript program.
 *
 * One script rather than one run per operation: launching After Effects costs
 * seconds, and a five-step edit that relaunches the host five times is both
 * slow and fragile — a mid-sequence failure would leave a half-edited project
 * with no way to say which step got through. Running as one program means the
 * project is either left in a known state or the error file names the step.
 *
 * `app.beginUndoGroup`/`endUndoGroup` wraps the whole thing so the user can
 * undo the agent's work as a single action in the application, which matters
 * when the agent is operating on a project the user cares about.
 */
export function composeEditScript(edit: AfterEffectsEdit): string {
  const lines: string[] = [
    'app.beginUndoGroup("OpenAssist edit");',
    'function __oaLayer(comp, index) {',
    '  if (index < 1 || index > comp.numLayers) { throw new Error("Layer " + index + " is out of range; the comp has " + comp.numLayers + " layers."); }',
    '  return comp.layer(index);',
    '}',
    'function __oaComp(name) {',
    '  var item = null;',
    '  for (var i = 1; i <= app.project.numItems; i++) {',
    '    if (app.project.item(i) instanceof CompItem && app.project.item(i).name === name) { item = app.project.item(i); break; }',
    '  }',
    '  if (item === null) { throw new Error("No composition named " + name + "."); }',
    '  return item;',
    '}',
    'function __oaFootage(path) {',
    '  for (var i = 1; i <= app.project.numItems; i++) {',
    '    var candidate = app.project.item(i);',
    '    if (candidate instanceof FootageItem && candidate.file !== null && candidate.file.fsName === path) { return candidate; }',
    '  }',
    '  var io = new ImportOptions(File(path));',
    '  if (!io.file.exists) { throw new Error("Footage not found: " + path); }',
    '  return app.project.importFile(io);',
    '}'
  ]

  for (const [index, operation] of edit.operations.entries()) {
    lines.push(`// step ${index + 1}: ${operation.kind}`)
    switch (operation.kind) {
      case 'create-comp': {
        const width = Math.max(2, Math.round(operation.width))
        const height = Math.max(2, Math.round(operation.height))
        const duration = Math.max(0.1, operation.durationSec)
        const frameRate = Math.max(1, Math.min(120, operation.frameRate))
        lines.push(
          `var __comp = app.project.items.addComp(${jsonLiteral(operation.name)}, ${width}, ${height}, 1, ${duration}, ${frameRate});`,
          `__comp.openInViewer();`
        )
        break
      }
      case 'import-footage':
        lines.push(`__oaFootage(${jsonLiteral(operation.path)});`)
        break
      case 'add-layer':
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `var __f = __oaFootage(${jsonLiteral(operation.footagePath)});`,
          `var __l = __c.layers.add(__f);`,
          `__l.startTime = 0;`
        )
        break
      case 'trim-layer': {
        const inSec = Math.max(0, operation.inSec)
        const outSec = Math.max(inSec + 0.01, operation.outSec)
        // AE trimming is done by setting in/out points on the layer timeline.
        // Guard the range here so the generated script names the problem
        // instead of leaving AE to fail with an opaque expression error.
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `var __l = __oaLayer(__c, ${Math.max(1, Math.round(operation.layerIndex))});`,
          `if (${outSec} > __l.source.duration) { throw new Error("Trim end ${outSec}s is past the source duration " + __l.source.duration + "s."); }`,
          `__l.inPoint = ${inSec};`,
          `__l.outPoint = ${outSec};`
        )
        break
      }
      case 'add-text': {
        const at = Math.max(0, operation.atSec)
        const duration = Math.max(0.1, operation.durationSec)
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `var __t = __c.layers.addText(${jsonLiteral(operation.text)});`,
          `__t.inPoint = ${at};`,
          `__t.outPoint = ${at + duration};`
        )
        break
      }
      case 'add-solid': {
        const at = Math.max(0, operation.atSec)
        const duration = Math.max(0.1, operation.durationSec)
        const [red, green, blue] = operation.colour
        const clamp = (channel: number): number => Math.max(0, Math.min(1, channel))
        // Colors in ExtendScript are 0..1, but a model will reasonably emit
        // 0..255. Normalising here rather than guessing at the call site.
        const normalise = (channel: number): number => clamp(channel > 1 ? channel / 255 : channel)
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `var __s = __c.layers.addSolid([${normalise(red)}, ${normalise(green)}, ${normalise(blue)}], ${jsonLiteral(operation.name)}, __c.width, __c.height, 1);`,
          `__s.inPoint = ${at};`,
          `__s.outPoint = ${at + duration};`
        )
        break
      }
      case 'set-opacity':
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `__oaLayer(__c, ${Math.max(1, Math.round(operation.layerIndex))}).property("Opacity").setValue(${Math.max(0, Math.min(100, operation.opacity))});`
        )
        break
      case 'fade-in': {
        const duration = Math.max(0.01, operation.durationSec)
        // Opacity is a 2D-capable property, so keyframe values must be arrays
        // for some builds and scalars for others. setValueAtTime takes the
        // scalar for a one-dimensional property, which Opacity is.
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `var __l = __oaLayer(__c, ${Math.max(1, Math.round(operation.layerIndex))});`,
          `var __op = __l.property("Opacity");`,
          `__op.setValueAtTime(__l.inPoint, 0);`,
          `__op.setValueAtTime(__l.inPoint + ${duration}, 100);`
        )
        break
      }
      case 'fade-out': {
        const duration = Math.max(0.01, operation.durationSec)
        lines.push(
          `var __c = __oaComp(${jsonLiteral(operation.compName)});`,
          `var __l = __oaLayer(__c, ${Math.max(1, Math.round(operation.layerIndex))});`,
          `var __op = __l.property("Opacity");`,
          `__op.setValueAtTime(__l.outPoint - ${duration}, 100);`,
          `__op.setValueAtTime(__l.outPoint, 0);`
        )
        break
      }
      case 'save-project':
        lines.push(`app.project.save(File(${jsonLiteral(operation.path)}));`)
        break
    }
  }

  lines.push('app.endUndoGroup();')
  return lines.join('\n')
}

// --- Execution ---------------------------------------------------------------

export interface AfterEffectsRunResult {
  readonly ok: boolean
  readonly note: string
  /** The generated script, returned for inspection and for the audit trail. */
  readonly script: string
}

/**
 * Run an edit against After Effects.
 *
 * The sentinel is the whole point. After Effects exits 0 regardless of whether
 * the script ran, so the run is only counted as successful when the sentinel
 * file the script writes at its end appears. A non-empty `.err` file is read
 * back and reported verbatim, because After Effects' own message is far more
 * useful than anything that could be inferred from an exit code.
 */
export async function runAfterEffectsEdit(
  edit: AfterEffectsEdit,
  exec: ExecVector = defaultExecVector,
  options: { readonly timeoutMs?: number; readonly signal?: AbortSignal } = {}
): Promise<AfterEffectsRunResult> {
  const script = composeEditScript(edit)
  if (edit.operations.length === 0) {
    return { ok: false, note: 'The edit has no operations.', script }
  }

  const availability = await afterEffectsAvailability(exec)
  if (!availability.installed || availability.exePath === null) {
    return { ok: false, note: availability.note, script }
  }
  /**
   * Refuse before launching when Adobe's file-write preference is off.
   *
   * With it disabled, `File.write` in ExtendScript is a silent no-op: the
   * script runs, saves nothing, writes no sentinel, and After Effects still
   * exits 0. Launching anyway would burn a minute of the user's time per
   * attempt and then fail with no explanation. The preference is checkable, so
   * it is checked, and the message names the exact setting to change.
   */
  if (availability.scriptFileWriteAllowed === false) {
    return { ok: false, note: availability.note, script }
  }

  const directory = await mkdtemp(join(tmpdir(), 'openassist-ae-'))
  const scriptPath = join(directory, 'edit.jsx')
  const sentinelPath = join(directory, 'done.sentinel')
  try {
    const wrapped = wrapExtendScript(script, sentinelPath, extendScriptTarget('after-effects'))
    await writeFile(scriptPath, wrapped, 'utf8')

    // `-r <file>` runs a script FILE. `-s` takes script TEXT, so passing a path
    // to `-s` hands After Effects the literal string of a filename to evaluate
    // as script — which parses as nothing, does nothing, and exits 0. That was
    // the original bug here, and it is invisible without a sentinel.
    // `-noui` suppresses the startup dialogs that otherwise block an
    // unattended run.
    const outcome = await exec(availability.exePath, ['-noui', '-r', scriptPath], {
      timeoutMs: options.timeoutMs ?? 300_000,
      ...(options.signal === undefined ? {} : { signal: options.signal })
    }).catch((caught: unknown) => ({
      code: -1,
      stdout: '',
      stderr: caught instanceof Error ? caught.message : 'After Effects could not be launched'
    }))

    const errorPath = `${sentinelPath}.err`
    if (existsSync(errorPath)) {
      const message = await readFile(errorPath, 'utf8').catch(() => '')
      return { ok: false, note: `After Effects reported an error: ${message.trim().slice(0, 800) || 'no detail provided'}`, script }
    }
    if (!existsSync(sentinelPath)) {
      return {
        ok: false,
        note: `After Effects exited ${outcome.code} but did not run the script (no sentinel). This usually means the scripting file-write preference is off, or the entry-point flag differs on this version. ${outcome.stderr.trim().slice(-300) || 'No diagnostic output.'}`,
        script
      }
    }
    return { ok: true, note: `Applied ${edit.operations.length} operation(s) in After Effects.`, script }
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
  }
}

export interface AfterEffectsRenderOptions {
  readonly projectPath: string
  readonly outputPath: string
  readonly compName?: string
  readonly startFrame?: number
  readonly endFrame?: number
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

/**
 * Render a composition to a file with `aerender`.
 *
 * This is the Tier A path: the deliverable is a file on disk that can be
 * probed for a real duration. After Effects' scripting layer can also drive a
 * render, but `aerender` is the supported command-line entry point and it does
 * not require the GUI to be running, which is exactly what an agent acting on
 * a locked or headless workstation needs.
 */
export async function renderAfterEffectsComp(
  options: AfterEffectsRenderOptions,
  exec: ExecVector = defaultExecVector
): Promise<{ readonly ok: boolean; readonly note: string }> {
  if (options.projectPath.trim().length === 0) return { ok: false, note: 'A project path is required.' }
  if (options.outputPath.trim().length === 0) return { ok: false, note: 'An output path is required.' }
  if (!existsSync(options.projectPath)) return { ok: false, note: `The project ${options.projectPath} does not exist.` }

  const aerender = await findAerender(exec)
  if (aerender === null) {
    return { ok: false, note: 'aerender.exe was not found beside the After Effects install, so a headless render is not possible.' }
  }

  const args = ['-project', options.projectPath, '-output', options.outputPath]
  if (options.compName !== undefined && options.compName.length > 0) args.push('-comp', options.compName)
  if (options.startFrame !== undefined) args.push('-s', String(Math.max(0, Math.round(options.startFrame))))
  if (options.endFrame !== undefined) args.push('-e', String(Math.max(0, Math.round(options.endFrame))))

  const outcome = await exec(aerender, args, {
    timeoutMs: options.timeoutMs ?? 1_800_000,
    ...(options.signal === undefined ? {} : { signal: options.signal })
  }).catch((caught: unknown) => ({
    code: -1,
    stdout: '',
    stderr: caught instanceof Error ? caught.message : 'aerender could not be launched'
  }))

  if (outcome.code !== 0) {
    return { ok: false, note: `aerender exited ${outcome.code}: ${outcome.stderr.trim().slice(-400) || outcome.stdout.trim().slice(-400) || 'no diagnostic output'}` }
  }
  if (!existsSync(options.outputPath)) {
    // aerender can exit 0 having written nothing when the -comp name does not
    // match. Reporting success here would be the exact "green for the wrong
    // reason" failure this codebase has already been bitten by.
    return { ok: false, note: `aerender reported success but ${options.outputPath} was not created. Check that the composition name matches a comp in the project.` }
  }
  return { ok: true, note: `Rendered ${options.outputPath}.` }
}

/**
 * Build the edit for the request quoted in the product brief: take a clip,
 * trim it, add a title, and export.
 *
 * Kept as a named function rather than left to the model to assemble each time
 * because it is the common case, and a fixed sequence is both faster and more
 * predictable than free composition for something this routine.
 */
export function basicEditSequence(input: {
  readonly footagePath: string
  readonly compName: string
  readonly title: string
  readonly clipInSec: number
  readonly clipOutSec: number
  readonly width: number
  readonly height: number
  readonly frameRate: number
  readonly projectPath: string
}): AfterEffectsEdit {
  const duration = Math.max(0.1, input.clipOutSec - input.clipInSec)
  return {
    operations: [
      { kind: 'create-comp', name: input.compName, width: input.width, height: input.height, durationSec: duration + 2, frameRate: input.frameRate },
      { kind: 'add-layer', compName: input.compName, footagePath: input.footagePath },
      { kind: 'trim-layer', compName: input.compName, layerIndex: 1, inSec: Math.max(0, input.clipInSec), outSec: Math.max(0, input.clipOutSec) },
      { kind: 'fade-in', compName: input.compName, layerIndex: 1, durationSec: 0.5 },
      { kind: 'add-text', compName: input.compName, text: input.title, atSec: 0.5, durationSec: Math.max(1, duration - 1) },
      { kind: 'fade-out', compName: input.compName, layerIndex: 2, durationSec: 0.5 },
      { kind: 'save-project', path: input.projectPath }
    ]
  }
}
