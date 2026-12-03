/**
 * Toolchain discovery (arreui E5.2).
 *
 * "Every candidate is recorded with its path, source, and a fingerprint (realpath +
 * size + mtime). Discovery only lists candidates. It doesn't make them trusted."
 *
 * That last sentence is the whole design rule of this file. Discovery produces
 * `unverified` candidates and nothing else; only the Probe Engine (E5.3) can promote a
 * candidate to `healthy`. A candidate that was found but never probed is `unverified`,
 * and the UI shows it that way (ER1).
 *
 * The lookup order is the PRD's priority order, verbatim:
 *   1. the SXCLAW store
 *   2. version managers already in use (nvm, fnm, pyenv, uv, rustup, SDKMAN, asdf/mise)
 *   3. PATH entries
 *   4. standard install locations per OS
 *   5. on Windows, registry-registered installs
 *
 * A candidate found earlier in the list wins over a later one for the same tool, but
 * EVERY candidate is kept: the Runtime Manager (E16) lists all of them so the user can
 * choose.
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import {
  envToolchainSchema,
  type EnvToolchain,
  type EnvToolchainSource,
  type EnvToolId
} from '@openassist/shared-contracts'

/** The executable names each tool is looked for under, per platform. */
const TOOL_EXECUTABLES: Readonly<Record<EnvToolId, Readonly<Record<string, readonly string[]>>>> = {
  git: {
    win32: ['git.exe'],
    darwin: ['git'],
    linux: ['git']
  },
  node: {
    win32: ['node.exe'],
    darwin: ['node'],
    linux: ['node']
  },
  python: {
    win32: ['python.exe', 'python3.exe'],
    darwin: ['python3', 'python'],
    linux: ['python3', 'python']
  },
  jdk: {
    win32: ['javac.exe'],
    darwin: ['javac'],
    linux: ['javac']
  },
  go: {
    win32: ['go.exe'],
    darwin: ['go'],
    linux: ['go']
  },
  rust: {
    win32: ['cargo.exe', 'rustc.exe'],
    darwin: ['cargo', 'rustc'],
    linux: ['cargo', 'rustc']
  },
  dotnet: {
    win32: ['dotnet.exe'],
    darwin: ['dotnet'],
    linux: ['dotnet']
  },
  'c-compiler': {
    win32: ['cl.exe', 'gcc.exe', 'clang.exe'],
    darwin: ['clang', 'cc'],
    linux: ['gcc', 'cc', 'clang']
  },
  php: {
    win32: ['php.exe'],
    darwin: ['php'],
    linux: ['php']
  },
  ruby: {
    win32: ['ruby.exe'],
    darwin: ['ruby'],
    linux: ['ruby']
  }
}

export interface DiscoveryOptions {
  /** The environment to read (PATH, HOME, version-manager roots). */
  readonly env?: NodeJS.ProcessEnv
  /** The SXCLAW toolchain store root. */
  readonly storeRoot?: string | null
  /**
   * Directory trees whose executables are PROJECT shims, not machine toolchains
   * (rc43 X-SAFE fix): the open workspace's node_modules/.bin lands FIRST on a
   * composed PATH, and probing whatever it shadows executes untrusted project
   * code. Discovery skips every candidate under these roots; the workspace's
   * own build flow may still run its tools through the guarded runtime.
   */
  readonly excludeDirectories?: readonly string[]
  /** The platform to scan for. Defaults to the host platform. */
  readonly platform?: NodeJS.Platform
  /** The home directory; defaults to the OS home. */
  readonly homeDirectory?: string
  /** Which tools to look for. Defaults to every tool. */
  readonly tools?: readonly EnvToolId[]
}

/**
 * The candidate's fingerprint: realpath + size + mtime of the executable (E5.2).
 * A change here means the file behind a candidate was replaced or updated, which is
 * one of the E5.4 re-probe triggers.
 */
export function fingerprintExecutable(path: string): string | null {
  try {
    const resolved = realpathSync(path)
    const stats = statSync(resolved)
    const hash = createHash('sha256')
    hash.update(`${resolved}\0${stats.size}\0${stats.mtimeMs}`)
    return hash.digest('hex')
  } catch {
    return null
  }
}

/** The stable id of a candidate: the tool plus a hash of its path. */
export function toolchainId(tool: EnvToolId, path: string): string {
  const hash = createHash('sha256').update(path).digest('hex').slice(0, 12)
  return `${tool}-${hash}`
}

/** Standard install locations per OS (E5.2 step 4). */
function standardLocations(tool: EnvToolId, platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  const programFiles = env.ProgramFiles ?? env['PROGRAMFILES'] ?? 'C:\\Program Files'
  const programFilesX86 = env['ProgramFiles(x86)'] ?? env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)'
  const localAppData = env.LOCALAPPDATA ?? env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
  switch (tool) {
    case 'git':
      return platform === 'win32'
        ? [join(programFiles, 'Git', 'cmd', 'git.exe'), join(programFilesX86, 'Git', 'cmd', 'git.exe'), join(localAppData, 'Programs', 'Git', 'cmd', 'git.exe')]
        : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git']
    case 'node':
      return platform === 'win32'
        ? [join(programFiles, 'nodejs', 'node.exe'), join(localAppData, 'Programs', 'nodejs', 'node.exe')]
        : ['/usr/local/bin/node', '/opt/homebrew/bin/node', '/usr/bin/node']
    case 'python':
      return platform === 'win32'
        ? [join(localAppData, 'Programs', 'Python', 'Python313', 'python.exe'), join(localAppData, 'Programs', 'Python', 'Python312', 'python.exe'), join(programFiles, 'Python313', 'python.exe')]
        : ['/usr/bin/python3', '/usr/local/bin/python3', '/opt/homebrew/bin/python3']
    case 'jdk':
      return platform === 'win32'
        ? [join(programFiles, 'Eclipse Adoptium', 'jdk-21', 'bin', 'javac.exe'), join(programFiles, 'Java', 'jdk-21', 'bin', 'javac.exe')]
        : ['/usr/lib/jvm/default-java/bin/javac']
    case 'go':
      return platform === 'win32'
        ? [join(programFiles, 'Go', 'bin', 'go.exe')]
        : ['/usr/local/go/bin/go', '/opt/homebrew/bin/go', '/usr/bin/go']
    case 'rust':
      return platform === 'win32'
        ? [join(home, '.cargo', 'bin', 'cargo.exe')]
        : [join(home, '.cargo', 'bin', 'cargo'), '/usr/local/bin/cargo']
    case 'dotnet':
      return platform === 'win32'
        ? [join(programFiles, 'dotnet', 'dotnet.exe')]
        : ['/usr/local/share/dotnet/dotnet', '/usr/bin/dotnet', '/opt/homebrew/bin/dotnet']
    case 'c-compiler':
      return platform === 'win32'
        ? [join(programFiles, 'Microsoft Visual Studio', '2022', 'BuildTools', 'VC', 'Tools', 'MSVC')]
        : ['/usr/bin/cc', '/usr/bin/gcc', '/usr/bin/clang']
    case 'php':
      return platform === 'win32'
        ? [join(programFiles, 'PHP', 'php.exe')]
        : ['/usr/local/bin/php', '/opt/homebrew/bin/php', '/usr/bin/php']
    case 'ruby':
      return platform === 'win32'
        ? [join(programFiles, 'Ruby', 'bin', 'ruby.exe')]
        : ['/usr/local/bin/ruby', '/opt/homebrew/bin/ruby', '/usr/bin/ruby']
  }
}

/**
 * Version-manager locations (E5.2 step 2). These are the roots the well-known version
 * managers use; SXCLAW never installs a version manager, it only reads what the user
 * already has.
 */
function versionManagerLocations(tool: EnvToolId, home: string, platform: NodeJS.Platform): { readonly source: EnvToolchainSource, readonly roots: readonly string[] }[] {
  const suffix = platform === 'win32' ? '.exe' : ''
  switch (tool) {
    case 'node':
      return [
        { source: 'version-manager', roots: [join(home, '.nvm', 'versions', 'node')] },
        { source: 'version-manager', roots: [join(home, '.fnm', 'node-versions')] },
        { source: 'version-manager', roots: [join(home, '.volta', 'tools', 'image', 'node')] },
        { source: 'version-manager', roots: [join(home, '.asdf', 'installs', 'nodejs')] },
        { source: 'version-manager', roots: [join(home, '.local', 'share', 'mise', 'installs', 'node')] }
      ]
    case 'python':
      return [
        { source: 'version-manager', roots: [join(home, '.pyenv', 'versions')] },
        { source: 'version-manager', roots: [join(home, '.local', 'share', 'uv', 'python')] },
        { source: 'version-manager', roots: [join(home, '.asdf', 'installs', 'python')] },
        { source: 'version-manager', roots: [join(home, '.local', 'share', 'mise', 'installs', 'python')] }
      ]
    case 'jdk':
      return [{ source: 'version-manager', roots: [join(home, '.sdkman', 'candidates', 'java')] }]
    case 'rust':
      return [{ source: 'version-manager', roots: [join(home, '.rustup', 'toolchains')] }]
    default:
      return [{ source: 'version-manager', roots: [] }]
  }
}

/** The store layout: `<storeRoot>/<tool>/<version>/...`. */
function storeRoots(storeRoot: string | null, tool: EnvToolId): string[] {
  if (storeRoot === null || storeRoot.length === 0) return []
  return [join(storeRoot, tool)]
}

/** Every executable under `root` whose name matches one of `names`, at a bounded depth. */
function findExecutables(root: string, names: readonly string[], maxDepth: number): string[] {
  const found: string[] = []
  const visit = (directory: string, depth: number): void => {
    if (depth > maxDepth) return
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(directory, entry.name)
      if (entry.isDirectory()) visit(full, depth + 1)
      else if (entry.isFile() && names.includes(entry.name)) found.push(full)
    }
  }
  visit(root, 0)
  return found
}

/** A directory on PATH, if it exists. */
function pathDirectories(env: NodeJS.ProcessEnv): string[] {
  const raw = env.PATH ?? env.Path ?? ''
  return raw.split(delimiter).filter((entry) => entry.length > 0)
}

/**
 * npm shim directories are PROJECT scope, not machine toolchains: a composed
 * PATH can carry a workspace's node_modules/.bin FIRST, and "probing" whatever
 * it shadows executes untrusted project code (the rc43 X-SAFE sentinel hit).
 * Real machine JDKs/SDKs never live in a node_modules/.bin, so discovery skips
 * those directories everywhere, regardless of workspace-open timing.
 */
const NODE_MODULES_BIN = /[\\/]node_modules[\\/]\.bin([\\/]|$)/i

/**
 * Discover toolchain candidates.
 *
 * Every returned candidate has `health: 'unverified'` — discovery makes no claim
 * about whether the tool works (ER1). The Probe Engine is what fills that in.
 */
export function discoverToolchains(options: DiscoveryOptions = {}): EnvToolchain[] {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const home = options.homeDirectory ?? homedir()
  const tools = options.tools ?? (Object.keys(TOOL_EXECUTABLES) as EnvToolId[])

  const candidates: EnvToolchain[] = []
  const seen = new Set<string>()

  const push = (tool: EnvToolId, path: string, source: EnvToolchainSource): void => {
    const key = `${tool}\0${path}`
    if (seen.has(key)) return
    seen.add(key)
    const candidate = envToolchainSchema.parse({
      id: toolchainId(tool, path),
      tool,
      // The version is what the PROBE parses; discovery never guesses it.
      version: null,
      source,
      path,
      arch: null,
      fingerprint: fingerprintExecutable(path),
      health: 'unverified',
      lastProbeId: null,
      installedByJobId: null,
      note: null
    })
    candidates.push(candidate)
  }

  for (const tool of tools) {
    const names = TOOL_EXECUTABLES[tool][platform] ?? TOOL_EXECUTABLES[tool].linux ?? []
    if (names.length === 0) continue

    // 1. The SXCLAW store.
    for (const root of storeRoots(options.storeRoot ?? null, tool)) {
      for (const path of findExecutables(root, names, 4)) push(tool, path, 'store')
    }

    // 2. Version managers already in use.
    for (const { source, roots } of versionManagerLocations(tool, home, platform)) {
      for (const root of roots) {
        for (const path of findExecutables(root, names, 4)) push(tool, path, source)
      }
    }

    // 3. PATH entries — npm shim directories are project scope and never scanned.
    for (const directory of pathDirectories(env).filter((entry) => !NODE_MODULES_BIN.test(entry))) {
      for (const name of names) {
        const candidate = join(directory, name)
        if (existsSync(candidate)) push(tool, candidate, 'path')
      }
    }

    // 4. Standard install locations.
    for (const location of standardLocations(tool, platform, env, home)) {
      if (existsSync(location) && names.some((name) => location.endsWith(name))) push(tool, location, 'standard')
    }
  }

  // X-SAFE rc43: skip candidates under the excluded trees (the open workspace
  // shim directories). Probing them would EXECUTE untrusted project code.
  const excluded = (options.excludeDirectories ?? []).map((root) => root.toLowerCase())
  if (excluded.length === 0) return candidates
  return candidates.filter((candidate) => {
    const lowered = candidate.path.toLowerCase()
    return !excluded.some((root) => lowered.startsWith(root))
  })
}
