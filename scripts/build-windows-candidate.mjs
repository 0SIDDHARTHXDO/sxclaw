import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { finalizeWindowsFeed } from './finalize-windows-feed.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const evidence = resolve(process.argv[2] ?? join(root, 'docs/implementation/session-ab-evidence/local-build'))
const configPath = join(root, 'electron-builder.rc.yml')
const configSource = readFileSync(configPath, 'utf8')
const config = parse(configSource)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a numeric Windows release version')
const output = resolve(root, config.directories.output.replace('${version}', version))
if (existsSync(output)) throw new Error(`Candidate output already exists. Preserve the previous build and use a new package version: ${output}`)
const disk = statfsSync(root)
if (disk.bavail * disk.bsize < 6 * 1024 ** 3) throw new Error('At least 6 GiB free is required for a candidate build; no cleanup was performed.')
mkdirSync(evidence, { recursive: true })

/** Minimal .env reader (KEY=VALUE lines, `#` comments, optional matching quotes). */
const parseDotEnv = (text) => {
  const parsed = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1)
    parsed[key] = value
  }
  return parsed
}

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(?:WIN_)?CSC_|^(?:AZURE_|APPLE_|GH_TOKEN$|GITHUB_TOKEN$)|^ELECTRON_RUN_AS_NODE$|^ELECTRON_RENDERER_URL$/.test(key)
))
Object.assign(env, { CSC_IDENTITY_AUTO_DISCOVERY: 'false' })

// HOSTED AUTH: the installer ships the PUBLIC, client-safe Supabase identifiers
// (project URL + publishable key) and the auth-site origin from .env, so
// sign-in / Google / forgot-password work inside the packaged app. RLS — not key
// secrecy — is the security model for these values; the service_role key must
// never appear here. A build that blanks them ships an app whose gate renders
// ONLY "Continue offline" (no sign-in form at all) — the exact defect this
// script's earlier explicit-empty override produced, which is why the produced
// bundle is verified below and the build refuses to continue without them.
const dotenvPath = join(root, '.env')
const dotenvEnv = existsSync(dotenvPath) ? parseDotEnv(readFileSync(dotenvPath, 'utf8')) : {}
for (const key of ['MAIN_VITE_SUPABASE_URL', 'MAIN_VITE_SUPABASE_PUBLISHABLE_KEY', 'MAIN_VITE_AUTH_SITE_URL']) {
  const value = process.env[key] ?? dotenvEnv[key]
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing ${key} in .env (and process env); the packaged app would ship with hosted auth disabled. Refusing to build.`)
  }
  env[key] = value
}
const supabaseHost = new URL(env.MAIN_VITE_SUPABASE_URL).host
const receipts = []
async function run(label, args) {
  const startedAt = new Date().toISOString()
  const started = performance.now()
  // A failed attempt leaves `${label}.log` behind; the exclusive create must not
  // make every retry of the same evidence dir fail before the build even starts.
  let log = join(evidence, `${label}.log`)
  if (existsSync(log)) log = join(evidence, `${label}-${new Date().toISOString().replace(/[:.]/gu, '-')}.log`)
  const stream = createWriteStream(log, { flags: 'wx' })
  const exit = await new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.pipe(stream, { end: false })
    child.stderr.pipe(stream, { end: false })
    child.once('error', reject)
    child.once('close', resolveExit)
  })
  await new Promise(resolveEnd => stream.end(resolveEnd))
  receipts.push({ label, command: [process.execPath, ...args], startedAt, finishedAt: new Date().toISOString(), durationMs: performance.now() - started, exit, log })
  writeFileSync(join(evidence, 'commands.json'), JSON.stringify(receipts, null, 2) + '\n')
  console.log(`${label}: exit ${exit}`)
  if (exit !== 0) throw new Error(`${label} failed; see ${log}`)
}
const npmCli = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
if (!existsSync(npmCli)) throw new Error('Cannot resolve the installed npm CLI beside Node; no tool will be downloaded.')
await run('production-build', [npmCli, 'run', 'build'])

// SHIP GATE: the built main bundle must actually carry the hosted-auth
// identifiers. An earlier candidate pipeline compiled them out and the packaged
// app rendered only "Continue offline" — verify the bundle, not the intent.
const mainBundle = readFileSync(join(root, 'out', 'main', 'index.js'), 'utf8')
if (!mainBundle.includes(supabaseHost) || !mainBundle.includes(new URL(env.MAIN_VITE_AUTH_SITE_URL).host)) {
  throw new Error('The built main bundle does not carry the hosted-auth identifiers (Supabase URL / auth-site origin); sign-in would be disabled in the packaged app. Refusing to package.')
}

await run('prepare-electron-runtime', ['scripts/prepare-electron-package-runtime.mjs'])
if (readFileSync(configPath, 'utf8') !== configSource || JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version !== version) {
  throw new Error('Candidate configuration changed during compilation. Restart this build before packaging.')
}
await run('package-win', ['node_modules/electron-builder/cli.js', '--config', 'electron-builder.rc.yml',
  `-c.directories.output=${output}`, '--win', 'nsis', '--x64', '--publish', 'never'])
await finalizeWindowsFeed(output, version)
console.log(`Unsigned local candidate (installer + win-unpacked): ${output}`)
