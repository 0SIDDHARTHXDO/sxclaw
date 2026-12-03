/**
 * Bounded `.vscode/launch.json` reader (Session N).
 *
 * Supported adapter families are the ones SXCLAW genuinely ships:
 *   - Node/pwa-node: `launch` (built-in inspector) and `attach` to a validated
 *     loopback inspector endpoint.
 *   - Python/debugpy: `launch` with program, args, cwd, env, pythonPath,
 *     stopOnEntry and preLaunchTask.
 *
 * Other debugger types, attach for adapters without a verified attach path,
 * source maps and arbitrary runtime executables are refused by name. The parser
 * never starts a debugger and never invents a program.
 */

import { basename, isAbsolute, resolve } from 'node:path'
import { parseJsoncLoose } from './extension-jsonc'

export type VscodeLaunchLanguage = 'node' | 'python' | 'native'

export interface VscodeLaunchConfig {
  readonly name: string
  readonly type: string
  readonly request: 'launch' | 'attach'
  readonly language: VscodeLaunchLanguage
  readonly program: string
  readonly args: readonly string[]
  readonly cwd: string | undefined
  readonly env: Readonly<Record<string, string>>
  readonly stopOnEntry: boolean
  readonly preLaunchTask: string | null
  readonly pythonPath: string | null
  readonly justMyCode: boolean
  readonly port: number | null
  readonly url: string | null
}

export interface VscodeLaunchSkip {
  readonly name: string
  readonly reason: string
}

export interface VscodeLaunchParseResult {
  readonly configs: readonly VscodeLaunchConfig[]
  readonly skipped: readonly VscodeLaunchSkip[]
}

const MAX_ENV = 50
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '0:0:0:0:0:0:0:1'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const substitute = (value: string, root: string): string | null => {
  const next = value
    .split('${workspaceFolder}').join(root.replace(/\\/gu, '/'))
    .split('${workspaceFolderBasename}').join(basename(root))
  if (/\$\{[^}]+\}/u.test(next)) return null
  return next
}

const absolutePath = (value: string, root: string): string | null => {
  const expanded = substitute(value, root)
  if (expanded === null) return null
  return isAbsolute(expanded) ? resolve(expanded) : resolve(root, expanded)
}

const parsePort = (value: unknown): number | null => {
  if (typeof value === 'string' && /^\d+$/u.test(value)) value = Number(value)
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65_535
    ? value
    : null
}

const parseAttachUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length === 0 || value.length > 500) return null
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'ws:') return null
    if (parsed.username !== '' || parsed.password !== '') return null
    const host = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
    if (!LOOPBACK_HOSTS.has(host)) return null
    if (parsed.port === '' || parsed.pathname.length <= 1) return null
    return parsed.toString()
  } catch {
    return null
  }
}

const parseEnv = (
  value: unknown,
  root: string
): { env: Readonly<Record<string, string>> } | { reason: string } => {
  if (value === undefined) return { env: {} }
  if (!isRecord(value)) return { reason: 'env must be an object.' }
  const entries = Object.entries(value)
  if (entries.length > MAX_ENV) return { reason: `env has more than ${MAX_ENV} entries.` }
  const env: Record<string, string> = {}
  for (const [key, raw] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,80}$/u.test(key) || typeof raw !== 'string' || raw.length > 4_000) {
      return { reason: `Environment variable "${key}" is invalid.` }
    }
    if (key.toUpperCase().startsWith('SXCLAW_TOOL_EXECUTABLE_')) return { reason: 'Toolchain executable selection is main-owned and cannot be set by launch metadata.' }
    const expanded = substitute(raw, root)
    if (expanded === null) return { reason: `Environment variable "${key}" contains an unsupported variable.` }
    if (expanded.includes('\0')) return { reason: `Environment variable "${key}" contains an invalid character.` }
    env[key] = expanded
  }
  return { env }
}

export const parseVscodeLaunch = (text: string, root: string): VscodeLaunchParseResult => {
  const parsed = parseJsoncLoose(text)
  if (!isRecord(parsed) || !Array.isArray(parsed['configurations'])) {
    return { configs: [], skipped: [{ name: 'launch.json', reason: 'The configurations array is missing or invalid.' }] }
  }
  const configs: VscodeLaunchConfig[] = []
  const skipped: VscodeLaunchSkip[] = []
  for (const entry of parsed['configurations'].slice(0, 50)) {
    if (!isRecord(entry)) { skipped.push({ name: '(unnamed)', reason: 'A configuration is not an object.' }); continue }
    const name = typeof entry['name'] === 'string' && entry['name'].trim().length > 0
      ? entry['name'].trim().slice(0, 120)
      : '(unnamed)'
    const type = typeof entry['type'] === 'string' ? entry['type'] : ''
    const request = entry['request']
    const language: VscodeLaunchLanguage | null =
      type === 'node' || type === 'pwa-node'
        ? 'node'
        : type === 'python' || type === 'debugpy'
          ? 'python'
          : type === 'lldb-dap' || type === 'gdb'
            ? 'native'
            : null
    if (language === null) {
      skipped.push({ name, reason: `Debugger type "${type || '(missing)'}" is not supported; Node, Python and explicit lldb-dap/gdb launch configurations are mapped.` })
      continue
    }
    if (request !== 'launch' && request !== 'attach') {
      skipped.push({ name, reason: `Request "${String(request)}" is not supported.` })
      continue
    }
    if (language === 'native' && request !== 'launch') {
      skipped.push({ name, reason: 'Native attach is not implemented; use an explicit launch target.' })
      continue
    }
    if (language === 'native' && ['debuggerPath', 'miDebuggerPath', 'setupCommands', 'sourceFileMap', 'sourceMap', 'initCommands', 'preRunCommands', 'postRunCommands'].some((key) => entry[key] !== undefined)) {
      skipped.push({ name, reason: 'Native debugger executables are selected in Environment; debugger commands and source mappings are not supported by this launch subset.' })
      continue
    }
    if (language === 'python' && entry['url'] !== undefined) {
      skipped.push({ name, reason: 'Python attach accepts a loopback port, not an inspector URL.' })
      continue
    }
    const connect = isRecord(entry['connect']) ? entry['connect'] : null
    if (language === 'python') {
      const rawHost = entry['host'] ?? connect?.['host']
      if (rawHost !== undefined) {
        const host = typeof rawHost === 'string' ? rawHost.toLowerCase() : ''
        if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
          skipped.push({ name, reason: 'Python attach accepts only a loopback host (127.0.0.1, localhost or ::1).' })
          continue
        }
      }
      const rawPort = entry['port'] ?? connect?.['port']
      if (rawPort !== undefined && entry['port'] === undefined && connect !== null) {
        entry['port'] = rawPort
      }
    }
    if (entry['sourceMaps'] === true || entry['sourceMapPathOverrides'] !== undefined) {
      skipped.push({ name, reason: 'Source-map debugging is not verified for this adapter and was refused.' })
      continue
    }
    if (entry['runtimeExecutable'] !== undefined || entry['runtimeArgs'] !== undefined) {
      skipped.push({ name, reason: 'runtimeExecutable/runtimeArgs are not supported by the managed runtime; use program and args.' })
      continue
    }
    if (entry['console'] !== undefined && entry['console'] !== 'internalConsole' && entry['console'] !== 'integratedTerminal') {
      skipped.push({ name, reason: `Console "${String(entry['console'])}" is not supported; use internalConsole.` })
      continue
    }
    const preLaunchTask = typeof entry['preLaunchTask'] === 'string' && entry['preLaunchTask'].trim().length > 0
      ? entry['preLaunchTask'].trim().slice(0, 120)
      : null
    const env = parseEnv(entry['env'], root)
    if ('reason' in env) { skipped.push({ name, reason: env.reason }); continue }

    if (request === 'attach') {
      const port = parsePort(entry['port'])
      const url = language === 'python' ? null : parseAttachUrl(entry['url'])
      if (language === 'python') {
        if (port === null) {
          skipped.push({ name, reason: 'Python attach needs an explicit loopback debugpy port (try 5678).' })
          continue
        }
      } else if ((port === null) === (url === null)) {
        skipped.push({ name, reason: 'Node attach needs exactly one valid loopback inspector port or ws:// URL.' })
        continue
      }
      configs.push({
        name,
        type,
        request,
        language,
        program: '',
        args: [],
        cwd: undefined,
        env: env.env,
        stopOnEntry: false,
        preLaunchTask,
        pythonPath: null,
        justMyCode: true,
        port,
        url
      })
      continue
    }

    if (typeof entry['program'] !== 'string' || entry['program'].trim().length === 0 || entry['program'].length > 1_024) {
      skipped.push({ name, reason: 'A launch configuration needs a program.' })
      continue
    }
    const program = absolutePath(entry['program'], root)
    if (program === null) { skipped.push({ name, reason: 'The program contains an unsupported variable.' }); continue }
    if (language === 'python' && !program.toLowerCase().endsWith('.py')) {
      skipped.push({ name, reason: 'The Python launch mapping needs a .py program.' })
      continue
    }
    const args: string[] = []
    if (entry['args'] !== undefined) {
      if (!Array.isArray(entry['args']) || entry['args'].length > 64 || entry['args'].some((arg) => typeof arg !== 'string' || arg.length > 1_000)) {
        skipped.push({ name, reason: 'args must be an array of strings (max 64).' })
        continue
      }
      let failed = false
      for (const raw of entry['args'] as string[]) {
        const expanded = substitute(raw, root)
        if (expanded === null) { skipped.push({ name, reason: 'An argument contains an unsupported variable.' }); failed = true; break }
        args.push(expanded)
      }
      if (failed) continue
    }
    let cwd: string | undefined
    if (entry['cwd'] !== undefined) {
      if (typeof entry['cwd'] !== 'string' || entry['cwd'].length === 0 || entry['cwd'].length > 1_024) {
        skipped.push({ name, reason: 'cwd must be a path string.' })
        continue
      }
      const expanded = absolutePath(entry['cwd'], root)
      if (expanded === null) { skipped.push({ name, reason: 'cwd contains an unsupported variable.' }); continue }
      cwd = expanded
    }
    let pythonPath: string | null = null
    const rawPython = entry['pythonPath'] ?? entry['python']
    if (rawPython !== undefined) {
      if (typeof rawPython !== 'string' || rawPython.length === 0 || rawPython.length > 1_024) {
        skipped.push({ name, reason: 'pythonPath must be a path string.' })
        continue
      }
      const expanded = absolutePath(rawPython, root)
      if (expanded === null) { skipped.push({ name, reason: 'pythonPath contains an unsupported variable.' }); continue }
      pythonPath = expanded
    }
    configs.push({
      name,
      type,
      request,
      language,
      program,
      args,
      cwd,
      env: env.env,
      stopOnEntry: entry['stopOnEntry'] === true,
      preLaunchTask,
      pythonPath,
      justMyCode: entry['justMyCode'] !== false,
      port: null,
      url: null
    })
  }
  return { configs, skipped }
}
