/**
 * Interleaved startup A/B harness (Milestone 32).
 *
 * Runs TWO builds of the same app alternately in one session — never "all of A,
 * then all of B" — because that is exactly the design that let a machine drift look
 * like a code regression in the M27–31 numbers.
 *
 * Protocol
 *  - For each sample index i, the ORDER alternates: even i runs A then B, odd i runs
 *    B then A (ABBA / balanced). Every run gets its own isolated profile.
 *  - One discarded warm-up per build before recording.
 *  - Same measurement boundaries as `measure-baseline.mjs`: t0 before
 *    `electron.launch()`, t1 when the auth gate's "Continue offline" is actionable;
 *    a second interval times that click to `.app-shell`.
 *  - `--trace` turns on the renderer's startup trace; each run's
 *    `<profile>/logs/startup.jsonl` is then read for the internal milestones. Traced
 *    and untraced runs are never mixed in one comparison.
 *
 * Usage
 *   node scripts/measure-startup-ab.mjs --a <rootA> --b <rootB> [--samples 8]
 *        [--label name] [--trace]
 *
 * Writes docs/perf/startup-ab-<date>-<label>.json and .md.
 */

import { _electron as electron } from 'playwright'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, totalmem, release, version as osVersion, platform, arch, tmpdir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { pbkdf2Sync } from 'node:crypto'

const args = process.argv.slice(2)
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback
}
const hasFlag = (name) => args.includes(`--${name}`)

const repoRoot = resolve(import.meta.dirname, '..')
const electronBinary = join(
  repoRoot,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron'
)
const rootA = resolve(argValue('a', repoRoot))
const rootB = resolve(argValue('b', ''))
const samples = Math.max(2, Number(argValue('samples', 8)))
const label = String(argValue('label', 'startup-ab')).replace(/[^A-Za-z0-9._-]/gu, '-')
const trace = hasFlag('trace')
const today = new Date().toISOString().slice(0, 10)
const outDir = join(repoRoot, 'docs', 'perf')
const now = () => performance.now()
const rounded = (value) => Math.round(value * 10) / 10

/** A build identity that cannot be confused with another: the entry chunk's size+hash. */
function buildIdentity(root) {
  const assets = join(root, 'out', 'renderer', 'assets')
  let entries = []
  try {
    entries = readdirSync(assets).filter((name) => /^index-.*\.js$/u.test(name))
  } catch {
    return { root, entry: null, bytes: null, sha256: null, totalAssetsBytes: null }
  }
  const entry = entries.sort((left, right) => statSync(join(assets, left)).size - statSync(join(assets, right)).size)[0]
  if (entry === undefined) return { root, entry: null, bytes: null, sha256: null, totalAssetsBytes: null }
  const path = join(assets, entry)
  const bytes = readFileSync(path)
  const total = readdirSync(assets).reduce((sum, name) => sum + statSync(join(assets, name)).size, 0)
  return {
    root,
    entry,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    totalAssetsBytes: total
  }
}

const CLOSE_OFFLINE = /continue offline/iu

async function launch(root, profile) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry) => entry[1] !== undefined && entry[0] !== 'npm_config_allow_scripts'
    )
  )
  const env = { ...inherited, OPENASSIST_E2E: '1' }
  if (trace) env.OPENASSIST_STARTUP_TRACE = '1'
  const start = now()
  const app = await electron.launch({
    executablePath: electronBinary,
    args: [`--user-data-dir=${profile}`, root],
    env,
    timeout: 120_000
  })
  const page = await app.firstWindow({ timeout: 120_000 })
  return { app, page, start }
}

function calibrate() {
  const started = now()
  pbkdf2Sync('sxclaw-calibration', 'fixed-salt', 20_000, 32, 'sha256')
  return rounded(now() - started)
}

async function measureOnce(root) {
  const profile = await mkdtemp(join(tmpdir(), 'sxclaw-ab-profile-'))
  let app
  try {
    const launched = await launch(root, profile)
    app = launched.app
    const { page } = launched
    await page.getByRole('button', { name: CLOSE_OFFLINE }).waitFor({ state: 'visible', timeout: 120_000 })
    const firstSurfaceMs = now() - launched.start
    const clickAt = now()
    await page.getByRole('button', { name: CLOSE_OFFLINE }).click({ timeout: 60_000 })
    await page.locator('.app-shell').waitFor({ state: 'visible', timeout: 60_000 })
    const shellMs = now() - clickAt
    const internals = trace ? await readStartupLogWhenReady(profile) : null
    return { firstSurfaceMs: rounded(firstSurfaceMs), shellMs: rounded(shellMs), ok: true, internals }
  } catch (error) {
    return { firstSurfaceMs: null, shellMs: null, ok: false, error: String(error?.message ?? error).slice(0, 300) }
  } finally {
    await app?.close().catch(() => undefined)
    await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Read the milestones, waiting briefly for the renderer's 2 s report.
 *
 * The first version read once, immediately after the auth gate appeared — before the
 * report existed — and reported an empty timeline. That is a measurement bug, not a
 * finding, and it is why this waits.
 */
async function readStartupLogWhenReady(profile) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const log = await readStartupLog(profile)
    if (log?.rendererTimeline != null) return log
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return await readStartupLog(profile)
}

/** The internal milestones the instrumented build writes (last launch in the profile). */
async function readStartupLog(profile) {
  try {
    const raw = await readFile(join(profile, 'logs', 'startup.jsonl'), 'utf8')
    const records = raw.trim().split(/\r?\n/u).flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
    const lastOf = (event) => {
      let found = null
      for (const record of records) if (record.event === event) found = record
      return found
    }
    const appReady = lastOf('app_ready')
    const windowCreating = lastOf('window_creating')
    const rendererLoaded = lastOf('renderer_loaded') ?? lastOf('renderer_recovery_loaded')
    const readyToShow = lastOf('window_ready_to_show')
    const timeline = lastOf('renderer_timeline')
    const at = (record) => (record === null ? null : Date.parse(record.timestamp))
    const delta = (from, to) => (from === null || to === null ? null : to - from)
    const uptimeMs = typeof appReady?.details?.uptimeMs === 'number' ? appReady.details.uptimeMs : null
    return {
      // Electron boot: process start (timestamp − uptime) → app_ready.
      spawnToAppReadyMs: uptimeMs,
      // Main-process work that happens BEFORE the window exists (database, secure
      // storage, memory, skills, auth restore, gateway, IPC registration).
      appReadyToWindowCreatingMs: delta(at(appReady), at(windowCreating)),
      windowCreatingToRendererLoadedMs: delta(at(windowCreating), at(rendererLoaded)),
      rendererLoadedToReadyToShowMs: delta(at(rendererLoaded), at(readyToShow)),
      appReadyToReadyToShowMs: delta(at(appReady), at(readyToShow)),
      rendererTimeline: timeline?.details ?? null
    }
  } catch {
    return null
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}

function summarize(values) {
  if (values.length === 0) return { samples: [], count: 0, median: null, min: null, max: null, mean: null, spreadPct: null }
  const med = median(values)
  return {
    samples: values.map(rounded),
    count: values.length,
    median: rounded(med),
    min: rounded(Math.min(...values)),
    max: rounded(Math.max(...values)),
    mean: rounded(values.reduce((sum, value) => sum + value, 0) / values.length),
    spreadPct: rounded(((Math.max(...values) - Math.min(...values)) / med) * 100)
  }
}

const identityA = buildIdentity(rootA)
const identityB = buildIdentity(rootB)
const environment = {
  measuredAt: new Date().toISOString(),
  label,
  trace,
  protocol: 'balanced ABBA, 1 warm-up per build, alternating order per sample',
  platform: platform(),
  arch: arch(),
  os: `${osVersion()} (${release()})`,
  cpu: `${cpus()[0]?.model ?? 'unknown'} × ${cpus().length}`,
  memoryGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
  electron: JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).devDependencies.electron,
  isolation: 'isolated --user-data-dir per run, OPENASSIST_E2E=1, same Electron binary for both builds',
  buildA: identityA,
  buildB: identityB
}

console.log(`Startup A/B (${label}) — ${samples} samples per build, ${trace ? 'traced' : 'untraced'}`)
console.log(`A: ${basename(rootA)} entry ${identityA.entry} (${identityA.bytes} B, sha ${identityA.sha256})`)
console.log(`B: ${basename(rootB)} entry ${identityB.entry} (${identityB.bytes} B, sha ${identityB.sha256})`)

const runs = []
const warmupA = await measureOnce(rootA)
const warmupB = await measureOnce(rootB)
console.log(`warm-up A ${warmupA.firstSurfaceMs} ms · B ${warmupB.firstSurfaceMs} ms (discarded)`)

for (let index = 0; index < samples; index += 1) {
  const order = index % 2 === 0 ? ['A', 'B'] : ['B', 'A']
  for (const build of order) {
    const root = build === 'A' ? rootA : rootB
    const at = new Date().toISOString()
    const calibrationMs = calibrate()
    const result = await measureOnce(root)
    runs.push({ build, index, order: order.join('>'), at, calibrationMs, ...result })
    console.log(
      `${String(index).padStart(2)} ${order.join('>')} ${build}: ${result.firstSurfaceMs ?? 'FAIL'} ms` +
        ` · click→shell ${result.shellMs ?? 'FAIL'} ms${result.ok ? '' : ` (${result.error})`}`
    )
  }
}

const valuesA = runs.filter((run) => run.build === 'A' && run.ok).map((run) => run.firstSurfaceMs)
const valuesB = runs.filter((run) => run.build === 'B' && run.ok).map((run) => run.firstSurfaceMs)
const shellA = runs.filter((run) => run.build === 'A' && run.ok).map((run) => run.shellMs)
const shellB = runs.filter((run) => run.build === 'B' && run.ok).map((run) => run.shellMs)

const internalKeys = [
  'spawnToAppReadyMs',
  'appReadyToWindowCreatingMs',
  'windowCreatingToRendererLoadedMs',
  'rendererLoadedToReadyToShowMs',
  'appReadyToReadyToShowMs'
]
const internals = {}
for (const key of internalKeys) {
  const pick = (build) => runs
    .filter((run) => run.build === build && run.ok && run.internals != null)
    .map((run) => run.internals[key])
    .filter((value) => typeof value === 'number')
  internals[key] = { A: summarize(pick('A')), B: summarize(pick('B')) }
}
const rendererMarks = {}
for (const build of ['A', 'B']) {
  const withTimeline = runs.filter((run) => run.build === build && run.ok && run.internals?.rendererTimeline != null)
  for (const run of withTimeline) {
    for (const mark of run.internals?.rendererTimeline?.marks ?? []) {
      rendererMarks[mark.name] ??= { A: [], B: [] }
      rendererMarks[mark.name][build].push(mark.at)
    }
  }
}
const markSummary = Object.fromEntries(
  Object.entries(rendererMarks).map(([name, values]) => [name, { A: summarize(values.A), B: summarize(values.B) }])
)
const longTasks = runs
  .filter((run) => run.ok && run.internals?.rendererTimeline != null)
  .flatMap((run) => (run.internals?.rendererTimeline?.longTasks ?? []).map((task) => ({ build: run.build, ...task })))

const calibration = summarize(runs.map((run) => run.calibrationMs))

const summary = {
  calibration,
  firstSurface: { A: summarize(valuesA), B: summarize(valuesB) },
  clickToShell: { A: summarize(shellA), B: summarize(shellB) },
  internal: internals,
  rendererMarks: markSummary,
  longTaskCount: { A: longTasks.filter((task) => task.build === 'A').length, B: longTasks.filter((task) => task.build === 'B').length }
}

const fmt = (stat) => (stat.median === null ? '—' : `${stat.median} (${stat.min}–${stat.max}, n=${stat.count})`)
const md = `# Startup A/B — ${today} (${label})

Generated by \`scripts/measure-startup-ab.mjs\`. No number here is hand-edited.

## Builds compared

| | Root | Entry chunk | Entry bytes | sha256 (16) | All renderer assets |
|---|---|---|---|---|---|
| A | \`${identityA.root}\` | \`${identityA.entry}\` | ${identityA.bytes} | \`${identityA.sha256}\` | ${identityA.totalAssetsBytes} B |
| B | \`${identityB.root}\` | \`${identityB.entry}\` | ${identityB.bytes} | \`${identityB.sha256}\` | ${identityB.totalAssetsBytes} B |

## Environment and protocol

${environment.os} · ${environment.cpu} · ${environment.memoryGb} GB · Electron ${environment.electron}
· ${trace ? 'startup trace ON' : 'startup trace off'} · balanced ABBA order, ${samples} samples per build,
one discarded warm-up per build, isolated profile per run.

## Environment control — fixed CPU probe (PBKDF2 20k)

${summary.calibration.samples.join(' · ')} -> median **${summary.calibration.median}** ms,
range ${summary.calibration.min}-${summary.calibration.max} (${summary.calibration.spreadPct}%).
Identical work in every run and both builds: its spread is the machine's, so a startup
delta of the same order is not attributable to the code under test.

## Result — process spawn -> auth gate interactive

| Build | Samples | Median | Min–max | Spread |
|---|---|---|---|---|
| A | ${summary.firstSurface.A.samples.join(' · ')} | **${fmt(summary.firstSurface.A)}** | ${summary.firstSurface.A.spreadPct ?? '—'}% |
| B | ${summary.firstSurface.B.samples.join(' · ')} | **${fmt(summary.firstSurface.B)}** | ${summary.firstSurface.B.spreadPct ?? '—'}% |

Difference of medians: ${
  summary.firstSurface.A.median === null || summary.firstSurface.B.median === null
    ? '—'
    : `${rounded(summary.firstSurface.A.median - summary.firstSurface.B.median)} ms (A − B)`
}.

## Result — "Continue offline" click → app shell

| Build | Samples | Median |
|---|---|---|
| A | ${summary.clickToShell.A.samples.join(' · ')} | **${fmt(summary.clickToShell.A)}** |
| B | ${summary.clickToShell.B.samples.join(' · ')} | **${fmt(summary.clickToShell.B)}** |

${trace ? `## Internal milestones (from startup.jsonl)

| Milestone | A median | B median |
|---|---|---|
${Object.entries(internals).map(([key, value]) => `| ${key} | ${fmt(value.A)} | ${fmt(value.B)} |`).join('\n')}

## Renderer marks (ms since renderer time origin)

| Mark | A median | B median |
|---|---|---|
${Object.entries(markSummary).map(([name, value]) => `| ${name} | ${fmt(value.A)} | ${fmt(value.B)} |`).join('\n')}

Long tasks observed: A ${summary.longTaskCount.A}, B ${summary.longTaskCount.B}.

${longTasks.length === 0 ? '' : `### Long tasks

| Build | Start (ms) | Duration (ms) | Name | Container |
|---|---|---|---|---|
${longTasks.map((task) => `| ${task.build} | ${task.startTime} | ${task.duration} | ${task.name} | ${task.containerType} |`).join('\n')}
`}` : ''}
## Raw runs

| # | order | build | at | calibration (ms) | first surface (ms) | click→shell (ms) |
|---|---|---|---|---|---|---|
${runs.map((run) => `| ${run.index} | ${run.order} | ${run.build} | ${run.at} | ${run.calibrationMs} | ${run.firstSurfaceMs ?? 'FAIL'} | ${run.shellMs ?? 'FAIL'} |`).join('\n')}
`

await mkdir(outDir, { recursive: true })
const jsonPath = join(outDir, `startup-ab-${today}-${label}.json`)
const mdPath = join(outDir, `startup-ab-${today}-${label}.md`)
await writeFile(jsonPath, `${JSON.stringify({ environment, summary, runs }, null, 2)}\n`, 'utf8')
await writeFile(mdPath, md, 'utf8')
console.log('')
console.log(`A first-surface median ${fmt(summary.firstSurface.A)}`)
console.log(`B first-surface median ${fmt(summary.firstSurface.B)}`)
console.log(`Wrote ${jsonPath}`)
console.log(`Wrote ${mdPath}`)
