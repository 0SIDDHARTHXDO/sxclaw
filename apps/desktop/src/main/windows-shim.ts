/**
 * Windows Node-based `.cmd` shims: launch the real script, not the batch wrapper.
 *
 * npm (and pnpm/yarn equivalents) write a `.cmd` file whose body ends with something like
 *   "%_prog%"  "%dp0%\..\eslint\bin\eslint.js" %*
 * Spawning that file with shell:false fails (ENOENT), and running it through cmd.exe
 * requires brittle command-line quoting. Instead we parse ONLY this documented shape:
 * a single quoted `%dp0%\<relative>.js|.mjs|.cjs` target, canonicalize it, require it to
 * stay inside the shim's install root, and launch it with Electron-as-Node
 * (`ELECTRON_RUN_AS_NODE=1`) using an argv array. No shell interpolation ever happens.
 *
 * Anything else — malformed, ambiguous (0 or >1 targets), missing, out of root, or a
 * native launcher — returns null, and the caller falls back to an honest direct spawn
 * (which fails with a typed error rather than pretending to work).
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'

const MAX_SHIM_BYTES = 64 * 1024
const TARGET_PATTERN = /"?%dp0%[\\/]([^"%]+?\.(?:c?js|mjs))"/giu

export interface ResolvedNodeShim {
  /** The real Node script the shim launches. */
  readonly script: string
}

/** The Node script behind a supported npm-style `.cmd` shim, or null when unsupported. */
export function resolveNodeShim(shimPath: string): ResolvedNodeShim | null {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/iu.test(shimPath)) return null
  let text: string
  try {
    const info = statSync(shimPath)
    if (!info.isFile() || info.size > MAX_SHIM_BYTES) return null
    text = readFileSync(shimPath, 'utf8')
  } catch {
    return null
  }
  const matches = [...text.matchAll(TARGET_PATTERN)]
  const unique = new Set(matches.map((match) => match[1] ?? '').filter((value) => value.length > 0))
  // Ambiguous shims (several different targets) are refused, never guessed.
  if (unique.size !== 1) return null
  const relativeTarget = [...unique][0]!
  const shimDir = dirname(shimPath)
  const candidate = resolve(shimDir, relativeTarget.replace(/\\/gu, '/'))
  if (!isAbsolute(candidate) || !existsSync(candidate)) return null
  let realScript: string
  try {
    if (!statSync(candidate).isFile()) return null
    realScript = realpathSync(candidate)
  } catch {
    return null
  }
  // The target must stay inside the shim's package install root (`<root>/node_modules/.bin`
  // → `<root>/node_modules`). A shim that points elsewhere is out of bounds.
  let installRoot: string
  try {
    installRoot = realpathSync(resolve(shimDir, '..'))
  } catch {
    return null
  }
  const normalizedRoot = installRoot.endsWith(sep) ? installRoot : `${installRoot}${sep}`
  if (!realScript.startsWith(normalizedRoot)) return null
  return { script: realScript }
}

/** True when the file is a Windows batch shim. */
export const isWindowsShim = (file: string): boolean =>
  process.platform === 'win32' && /\.(cmd|bat)$/iu.test(file)

/** Spawn description for a shim: Electron as Node with the script + original args. */
export function nodeShimSpawn(script: string, args: readonly string[]): { file: string; args: string[]; env: Record<string, string> } {
  return {
    file: process.execPath,
    args: [script, ...args],
    env: { ELECTRON_RUN_AS_NODE: '1' }
  }
}
