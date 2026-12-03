import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { discoverAdobeHosts, extendScriptTarget, wrapExtendScript } from './adobe-scripting'
import { defaultExecVector, type ExecVector } from './adapters-real'
import type { AdobeHostApp } from './scripting-gates'

/**
 * Run a script against an installed Adobe host.
 *
 * This is the generic escape hatch behind the structured `after_effects_edit`
 * and the Photoshop helpers: when the model needs an operation nobody wrote a
 * wrapper for, it writes the script itself. That makes it the most powerful
 * tool in the set, and the safety gate treats it accordingly — the body is
 * scanned for destructive content before it is ever written to disk.
 *
 * The verification contract is `adobe-scripting.ts`'s, unchanged and for the
 * same reason: **every Adobe host exits 0 whether or not it ran the script.**
 * A host that opens, ignores the file, and closes reports success. So the run
 * is judged by the sentinel file the wrapped script writes at its end, and a
 * failure is reported from the `.err` file the script writes in its catch
 * block, because Adobe's own message is more useful than an exit code.
 */

export interface AdobeScriptResult {
  readonly ok: boolean
  readonly note: string
}

const KNOWN_APPS: readonly AdobeHostApp[] = ['photoshop', 'premiere-pro', 'after-effects', 'illustrator', 'indesign']

export function isKnownAdobeApp(value: string): value is AdobeHostApp {
  return (KNOWN_APPS as readonly string[]).includes(value)
}

export async function runAdobeScript(
  appName: string,
  body: string,
  exec: ExecVector = defaultExecVector,
  options: { readonly timeoutMs?: number; readonly signal?: AbortSignal } = {}
): Promise<AdobeScriptResult> {
  if (!isKnownAdobeApp(appName)) {
    return { ok: false, note: `Unknown Adobe application "${appName}". Known hosts: ${KNOWN_APPS.join(', ')}.` }
  }
  if (body.trim().length === 0) {
    return { ok: false, note: 'The script body is empty.' }
  }

  const hosts = await discoverAdobeHosts(exec).catch(() => [])
  const host = hosts.find((candidate) => candidate.app === appName)
  if (host === undefined) {
    return { ok: false, note: `${appName} is not installed, so no script can be run against it.` }
  }

  const directory = await mkdtemp(join(tmpdir(), 'openassist-adobe-'))
  const scriptPath = join(directory, 'script.jsx')
  const sentinelPath = join(directory, 'done.sentinel')
  try {
    await writeFile(scriptPath, wrapExtendScript(body, sentinelPath, extendScriptTarget(appName)), 'utf8')

    /**
     * Per-host entry-point flags.
     *
     * These differ and the difference is not cosmetic: `-s` takes script TEXT
     * while `-r` takes a script FILE. Passing a path to `-s` hands the host a
     * filename to evaluate as script, which does nothing and exits 0. For
     * After Effects the file flag is `-r`. Premiere has no `-noui`; the other
     * hosts accept `-r` for a file.
     *
     * `probeExtendScriptEntryPoints` exists to verify this per version rather
     * than trust a table, and should be preferred when a host is being set up
     * for the first time.
     */
    const vector = appName === 'after-effects'
      ? ['-noui', '-r', scriptPath]
      : ['-r', scriptPath]

    const outcome = await exec(host.exePath, vector, {
      timeoutMs: options.timeoutMs ?? 240_000,
      ...(options.signal === undefined ? {} : { signal: options.signal })
    }).catch((caught: unknown) => ({
      code: -1,
      stdout: '',
      stderr: caught instanceof Error ? caught.message : `${appName} could not be launched`
    }))

    const errorPath = `${sentinelPath}.err`
    if (existsSync(errorPath)) {
      const message = await readFile(errorPath, 'utf8').catch(() => '')
      return { ok: false, note: `${appName} reported an error: ${message.trim().slice(0, 800) || 'no detail provided'}` }
    }
    if (!existsSync(sentinelPath)) {
      return {
        ok: false,
        note: `${appName} exited ${outcome.code} without running the script. It may need to be launched once manually, or the entry-point flag may differ on this version. ${outcome.stderr.trim().slice(-300)}`
      }
    }
    return { ok: true, note: `The script ran in ${appName} and reported success.` }
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
  }
}
