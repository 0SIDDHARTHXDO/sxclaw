/**
 * Reproducible performance baseline harness (Milestone 22.2).
 *
 * Two scenarios, both measured against the REAL production build (`out/` from
 * `electron-vite build`) launched through Playwright's Electron driver, with an
 * isolated `--user-data-dir` and `OPENASSIST_E2E=1` (offline, no provider):
 *
 *   A — Application startup
 *       t0 = immediately before `electron.launch()` (process spawn)
 *       t1 = the auth gate is first interactive ("Continue offline" actionable)
 *       A2, recorded separately: "Continue offline" click -> `.app-shell` visible.
 *       COLD = a brand-new profile (empty database, empty Chromium cache).
 *       WARM = the same profile launched a second time (DB + cache exist).
 *
 *   B — CODE workspace readiness
 *       t0 = immediately before the CODE nav button click
 *       t1 = the opened file's source is rendered in Monaco `.view-lines`
 *            (chunk loaded, workspace opened, tree listed, file read, Monaco
 *            initialised, first paint — not a fixed sleep)
 *       FIRST = first CODE open in this process (Monaco chunk not yet loaded)
 *       REOPEN = after "Close folder", the workspace is reopened from the real
 *                Recent row and the same file is opened again.
 *
 * Nothing here is a fixed sleep as a readiness signal, and no number is adjusted
 * after the fact. One warm-up sample per condition runs unrecorded, then
 * `SXCLAW_PERF_SAMPLES` (default 5) recorded samples per condition.
 *
 * Usage: node scripts/measure-baseline.mjs
 *   SXCLAW_PERF_SAMPLES=5   recorded samples per condition
 *   SXCLAW_PERF_LABEL=tag   label written into the result files
 *
 * Writes docs/perf/baseline-<date>-<label>.json and .md, prints the summary.
 */

import { _electron as electron } from 'playwright'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { cpus, totalmem, release, version as osVersion, platform, arch, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { pbkdf2Sync } from 'node:crypto'
import { performance } from 'node:perf_hooks'

const projectRoot = resolve(import.meta.dirname, '..')
const electronBinary = join(
  projectRoot,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron'
)
const SAMPLES = Math.max(1, Number(process.env.SXCLAW_PERF_SAMPLES ?? 5))
const LABEL = (process.env.SXCLAW_PERF_LABEL ?? 'first').replace(/[^A-Za-z0-9._-]/gu, '-')
const FORCE = process.argv.includes('--force')
const today = new Date().toISOString().slice(0, 10)
const outDir = join(projectRoot, 'docs', 'perf')

const pkg = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))

// --- Fixture workspace -------------------------------------------------------
// Small but representative: a src tree, a package.json, and a 400-line file that
// is opened by the CODE readiness scenario. Deterministic, so run-to-run variance
// comes from the app and not from the fixture.
async function makeWorkspace() {
  const dir = await mkdtemp(join(tmpdir(), 'sxclaw-perf-ws-'))
  await mkdir(join(dir, 'src', 'lib'), { recursive: true })
  await writeFile(
    join(dir, 'package.json'),
    `${JSON.stringify({ name: 'perf-fixture', version: '1.0.0', private: true }, null, 2)}\n`,
    'utf8'
  )
  await writeFile(join(dir, 'README.md'), '# Perf fixture\n', 'utf8')
  const lines = []
  for (let index = 0; index < 400; index += 1) lines.push(`export const value${index} = ${index}`)
  await writeFile(join(dir, 'src', 'main.js'), `${lines.join('\n')}\n`, 'utf8')
  for (let index = 0; index < 40; index += 1) {
    await writeFile(join(dir, 'src', 'lib', `module${index}.js`), `export const m${index} = ${index}\n`, 'utf8')
  }
  return dir
}

const now = () => performance.now()

/**
 * Fixed CPU-bound control probe (PBKDF2-SHA256, 20k iterations).
 *
 * Milestone 32 showed that the machine itself moves by ~15 % between sessions, which
 * is the same order as the startup deltas previously under discussion. Recording the
 * probe beside every sample means every report carries a reading of the machine taken
 * at the same moment as the measurement. It is a CONTROL, not a correction: no
 * startup time is adjusted by it.
 */
function calibrate() {
  const started = now()
  pbkdf2Sync('sxclaw-calibration', 'fixed-salt', 20_000, 32, 'sha256')
  return Math.round((now() - started) * 10) / 10
}

/** Failed samples are recorded (with their probe) rather than silently dropped. */
const failedSamples = []
async function capture(phase, index, run) {
  const calibrationMs = calibrate()
  try {
    const sample = await run()
    return { ...sample, calibrationMs }
  } catch (error) {
    failedSamples.push({ phase, index, calibrationMs, error: String(error?.message ?? error).slice(0, 300) })
    return null
  }
}

async function launch(profile) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry) => entry[1] !== undefined && entry[0] !== 'npm_config_allow_scripts'
    )
  )
  const app = await electron.launch({
    executablePath: electronBinary,
    args: [`--user-data-dir=${profile}`, projectRoot],
    env: { ...inherited, OPENASSIST_E2E: '1' },
    timeout: 120_000
  })
  const page = await app.firstWindow({ timeout: 120_000 })
  return { app, page }
}

const CLOSE_OFFLINE = /continue offline/iu

async function continueOffline(page) {
  await page.getByRole('button', { name: CLOSE_OFFLINE }).click({ timeout: 60_000 })
  await page.locator('.app-shell').waitFor({ state: 'visible', timeout: 60_000 })
}

// --- Scenario A --------------------------------------------------------------

/** One cold-start sample: fresh profile -> auth gate interactive -> shell. */
async function sampleStartupCold() {
  const profile = await mkdtemp(join(tmpdir(), 'sxclaw-perf-profile-cold-'))
  const t0 = now()
  let app
  try {
    const launched = await launch(profile)
    app = launched.app
    const { page } = launched
    await page.getByRole('button', { name: CLOSE_OFFLINE }).waitFor({ state: 'visible', timeout: 120_000 })
    const firstSurface = now() - t0
    const tClick = now()
    await continueOffline(page)
    const shell = now() - tClick
    return { firstSurfaceMs: firstSurface, shellMs: shell, surface: 'auth-gate' }
  } finally {
    await app?.close().catch(() => undefined)
    await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** One warm-start sample: an existing profile, launched again. */
async function sampleStartupWarm(profile) {
  const t0 = now()
  const { app, page } = await launch(profile)
  try {
    await page.getByRole('button', { name: CLOSE_OFFLINE }).waitFor({ state: 'visible', timeout: 120_000 })
    const firstSurface = now() - t0
    const tClick = now()
    await continueOffline(page)
    const shell = now() - tClick
    return { firstSurfaceMs: firstSurface, shellMs: shell, surface: 'auth-gate' }
  } finally {
    await app.close().catch(() => undefined)
  }
}

// --- Scenario B --------------------------------------------------------------

/**
 * One CODE sample inside an already-running app: open CODE, open the fixture,
 * open src/main.js, wait for its first line in Monaco. Then measure the reopen
 * path from the Recent row.
 */
async function sampleCodeReadiness(page, workspace, fileText) {
  const t0 = now()
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.locator('.code-root').waitFor({ state: 'visible', timeout: 60_000 })
  await page.evaluate(async (path) => {
    await window.desktopApi.codefs.openFolder({ path })
  }, workspace)
  await page.locator('.code-ide').waitFor({ state: 'visible', timeout: 60_000 })
  await page.locator('.code-tree').waitFor({ state: 'visible', timeout: 60_000 })
  await page.locator('.code-tree').getByText('src', { exact: true }).click()
  await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
  await page.locator('.code-monaco-host .view-lines').filter({ hasText: fileText }).first()
    .waitFor({ state: 'visible', timeout: 120_000 })
  const firstOpen = now() - t0

  // Warm path: close the folder through the real control, then reopen from the
  // Recent row (the same button a returning user clicks).
  await page.getByRole('button', { name: 'Close folder', exact: true }).click()
  await page.locator('.code-landing').waitFor({ state: 'visible', timeout: 60_000 })
  const t1 = now()
  await page.locator('.code-recent-open').first().click()
  await page.locator('.code-ide').waitFor({ state: 'visible', timeout: 60_000 })
  await page.locator('.code-tree').getByText('src', { exact: true }).click()
  await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
  await page.locator('.code-monaco-host .view-lines').filter({ hasText: fileText }).first()
    .waitFor({ state: 'visible', timeout: 120_000 })
  const reopen = now() - t1
  return { firstOpenMs: firstOpen, reopenMs: reopen }
}

// --- Scenario B (late) -------------------------------------------------------
// Same readiness definition as B, but the CODE click happens after a defined
// 5 s pause on the Agent screen — the shape of a user who reads the shell before
// opening the IDE. The pause is part of the scenario, NOT a readiness signal:
// the timer starts at the click.
async function sampleCodeLate(page, workspace, fileText, pauseMs) {
  await page.waitForTimeout(pauseMs)
  const t0 = now()
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await page.locator('.code-root').waitFor({ state: 'visible', timeout: 60_000 })
  await page.evaluate(async (path) => {
    await window.desktopApi.codefs.openFolder({ path })
  }, workspace)
  await page.locator('.code-ide').waitFor({ state: 'visible', timeout: 60_000 })
  await page.locator('.code-tree').waitFor({ state: 'visible', timeout: 60_000 })
  await page.locator('.code-tree').getByText('src', { exact: true }).click()
  await page.locator('.code-tree').getByText('main.js', { exact: true }).click()
  await page.locator('.code-monaco-host .view-lines').filter({ hasText: fileText }).first()
    .waitFor({ state: 'visible', timeout: 120_000 })
  return { firstOpenMs: now() - t0 }
}

// --- Statistics --------------------------------------------------------------

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}
const rounded = (value) => Math.round(value * 10) / 10

function summarize(samples) {
  const values = samples.map((sample) => sample.value)
  const med = median(values)
  const absoluteDeviations = values.map((value) => Math.abs(value - med))
  return {
    samples: values.map(rounded),
    count: values.length,
    min: rounded(Math.min(...values)),
    max: rounded(Math.max(...values)),
    median: rounded(med),
    mean: rounded(values.reduce((sum, value) => sum + value, 0) / values.length),
    // Median absolute deviation: robust spread, resistant to one slow sample.
    mad: rounded(median(absoluteDeviations)),
    spreadPct: rounded(((Math.max(...values) - Math.min(...values)) / med) * 100)
  }
}

async function readStartupLog(profile) {
  try {
    const raw = await readFile(join(profile, 'logs', 'startup.jsonl'), 'utf8')
    const events = raw.trim().split(/\r?\n/u).flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
    // The log accumulates across launches, so this takes the LAST app_ready and
    // the first renderer_loaded after it — i.e. the launch just measured.
    let readyAt = null
    let loadedAt = null
    for (const event of events) {
      if (event.event === 'app_ready') {
        readyAt = Date.parse(event.timestamp)
        loadedAt = null
      } else if (
        (event.event === 'renderer_loaded' || event.event === 'renderer_recovery_loaded') &&
        loadedAt === null
      ) {
        loadedAt = Date.parse(event.timestamp)
      }
    }
    if (readyAt === null || loadedAt === null) return null
    return Math.max(0, loadedAt - readyAt)
  } catch {
    return null
  }
}

// --- Main --------------------------------------------------------------------

const environment = {
  measuredAt: new Date().toISOString(),
  label: LABEL,
  platform: platform(),
  arch: arch(),
  os: `${osVersion()} (${release()})`,
  cpu: `${cpus()[0]?.model ?? 'unknown'} × ${cpus().length}`,
  memoryGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
  node: process.version,
  electron: pkg.devDependencies.electron ?? 'unknown',
  build: 'electron-vite build (out/), unpacked dev Electron binary — not the NSIS installer',
  isolation: 'isolated --user-data-dir per profile, OPENASSIST_E2E=1 (offline, no provider)',
  samplesPerCondition: SAMPLES,
  warmupPerCondition: 1
}

console.log(`SXCLAW perf baseline (${LABEL}) — ${SAMPLES} recorded samples per condition + 1 warm-up`)
console.log(`Env: ${environment.os} · ${environment.cpu} · ${environment.memoryGb} GB RAM · Node ${environment.node} · Electron ${environment.electron}`)

const coldSamples = []
const warmSamples = []
const codeSamples = []
const lateSamples = []

// A — cold: warm-up first (a discarded sample), then recorded runs.
process.stdout.write('A cold  warm-up… ')
await sampleStartupCold()
console.log('done')
for (let index = 0; index < SAMPLES; index += 1) {
  const sample = await capture('A-cold', index, () => sampleStartupCold())
  if (sample === null) continue
  coldSamples.push(sample)
  console.log(`A cold  #${index + 1}: first-surface ${rounded(sample.firstSurfaceMs)} ms · click→shell ${rounded(sample.shellMs)} ms`)
}

// A — warm: build one profile, then reuse it for the warm-up and every sample.
const warmProfile = await mkdtemp(join(tmpdir(), 'sxclaw-perf-profile-warm-'))
try {
  // Seed the warm profile once (also acts as its warm-up).
  const seeding = await launch(warmProfile)
  await seeding.page.getByRole('button', { name: CLOSE_OFFLINE }).waitFor({ state: 'visible', timeout: 120_000 })
  await continueOffline(seeding.page)
  await seeding.app.close().catch(() => undefined)
  const appReadyToRenderer = []
  for (let index = 0; index < SAMPLES; index += 1) {
    const sample = await capture('A-warm', index, () => sampleStartupWarm(warmProfile))
    if (sample === null) continue
    warmSamples.push(sample)
    const logged = await readStartupLog(warmProfile)
    if (logged !== null) appReadyToRenderer.push(logged)
    console.log(`A warm  #${index + 1}: first-surface ${rounded(sample.firstSurfaceMs)} ms · click→shell ${rounded(sample.shellMs)} ms`)
  }
  environment.startupJsonlAppReadyToRendererMs = appReadyToRenderer.map(rounded)
} finally {
  await rm(warmProfile, { recursive: true, force: true }).catch(() => undefined)
}

// B — CODE readiness: one app instance per sample, fresh profile, same fixture.
const workspace = await makeWorkspace()
const fileText = 'export const value0 = 0'
try {
  const bProfile = await mkdtemp(join(tmpdir(), 'sxclaw-perf-profile-code-'))
  try {
    // Warm-up instance (also proves the selectors before recording).
    const warm = await launch(bProfile)
    await continueOffline(warm.page)
    await sampleCodeReadiness(warm.page, workspace, fileText)
    await warm.app.close().catch(() => undefined)

    for (let index = 0; index < SAMPLES; index += 1) {
      const sample = await capture('B-code', index, async () => {
        const { app, page } = await launch(bProfile)
        try {
          await continueOffline(page)
          return await sampleCodeReadiness(page, workspace, fileText)
        } finally {
          await app.close().catch(() => undefined)
        }
      })
      if (sample === null) continue
      codeSamples.push(sample)
      console.log(`B       #${index + 1}: first CODE open ${rounded(sample.firstOpenMs)} ms · reopen ${rounded(sample.reopenMs)} ms`)
    }

    // B-late: same app, same fixture, a 5 s pause before the CODE click.
    for (let index = 0; index < SAMPLES; index += 1) {
      const sample = await capture('B-late', index, async () => {
        const { app, page } = await launch(bProfile)
        try {
          await continueOffline(page)
          return await sampleCodeLate(page, workspace, fileText, 5_000)
        } finally {
          await app.close().catch(() => undefined)
        }
      })
      if (sample === null) continue
      lateSamples.push(sample)
      console.log(`B late  #${index + 1}: CODE open after 5 s idle ${rounded(sample.firstOpenMs)} ms`)
    }
  } finally {
    await rm(bProfile, { recursive: true, force: true }).catch(() => undefined)
  }
} finally {
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
}

const calibrationOf = (samples) => summarize(samples.map((sample) => ({ value: sample.calibrationMs })))

const results = {
  environment,
  failures: failedSamples,
  scenarios: {
    'A-cold-startup': {
      definition: 'process spawn → auth gate is interactive ("Continue offline" actionable); separate: that click → .app-shell visible',
      firstSurfaceMs: summarize(coldSamples.map((sample) => ({ value: sample.firstSurfaceMs }))),
      clickToShellMs: summarize(coldSamples.map((sample) => ({ value: sample.shellMs }))),
      calibration: calibrationOf(coldSamples)
    },
    'A-warm-startup': {
      definition: 'same definitions, reusing a profile that has been launched once (database + Chromium cache present)',
      firstSurfaceMs: summarize(warmSamples.map((sample) => ({ value: sample.firstSurfaceMs }))),
      clickToShellMs: summarize(warmSamples.map((sample) => ({ value: sample.shellMs }))),
      calibration: calibrationOf(warmSamples)
    },
    'B-code-readiness': {
      definition: 'CODE nav click → opened src/main.js source rendered in Monaco .view-lines',
      firstOpenMs: summarize(codeSamples.map((sample) => ({ value: sample.firstOpenMs }))),
      reopenMs: summarize(codeSamples.map((sample) => ({ value: sample.reopenMs }))),
      calibration: calibrationOf(codeSamples)
    },
    'B-code-late': {
      definition: 'same as B, but the CODE click happens after a 5 s pause on the Agent screen (timer starts at the click)',
      firstOpenMs: summarize(lateSamples.map((sample) => ({ value: sample.firstOpenMs }))),
      calibration: calibrationOf(lateSamples)
    }
  }
}

const markdown = `# SXCLAW performance baseline — ${today} (${LABEL})

Generated by \`scripts/measure-baseline.mjs\` (re-runnable; no numbers are hand-edited).

## Environment

| Fact | Value |
|---|---|
| Measured at | ${environment.measuredAt} |
| OS | ${environment.os} |
| CPU | ${environment.cpu} |
| RAM | ${environment.memoryGb} GB |
| Node / Electron | ${environment.node} / ${environment.electron} |
| Build | ${environment.build} |
| Isolation | ${environment.isolation} |
| Samples | ${environment.samplesPerCondition} recorded per condition + ${environment.warmupPerCondition} discarded warm-up |

## Machine control — fixed CPU probe (PBKDF2 20k), recorded beside every sample

| Condition | Probe samples (ms) | Median | Range |
|---|---|---|---|
| A cold | ${results.scenarios['A-cold-startup'].calibration.samples.join(' · ')} | **${results.scenarios['A-cold-startup'].calibration.median}** | ${results.scenarios['A-cold-startup'].calibration.min}–${results.scenarios['A-cold-startup'].calibration.max} |
| A warm | ${results.scenarios['A-warm-startup'].calibration.samples.join(' · ')} | **${results.scenarios['A-warm-startup'].calibration.median}** | ${results.scenarios['A-warm-startup'].calibration.min}–${results.scenarios['A-warm-startup'].calibration.max} |
| B CODE | ${results.scenarios['B-code-readiness'].calibration.samples.join(' · ')} | **${results.scenarios['B-code-readiness'].calibration.median}** | ${results.scenarios['B-code-readiness'].calibration.min}–${results.scenarios['B-code-readiness'].calibration.max} |
| B late | ${results.scenarios['B-code-late'].calibration.samples.join(' · ')} | **${results.scenarios['B-code-late'].calibration.median}** | ${results.scenarios['B-code-late'].calibration.min}–${results.scenarios['B-code-late'].calibration.max} |

The probe is a control, not a correction: no startup time above is adjusted by it. A wide probe
median/range means the machine was changing underneath the run and the startup numbers from this
report should not be compared across sessions without it.

## Scenario A — application startup

Definition: t0 is immediately before \`electron.launch()\` (process spawn); t1 is the auth
gate first becoming interactive. The second column times the real "Continue offline" click
to \`.app-shell\` visible, which is what a local-first user waits through once.

| Condition | Samples (ms) | Median | Mean | Min | Max | MAD | Spread |
|---|---|---|---|---|---|---|---|
| A cold — first surface | ${results.scenarios['A-cold-startup'].firstSurfaceMs.samples.join(' · ')} | **${results.scenarios['A-cold-startup'].firstSurfaceMs.median}** | ${results.scenarios['A-cold-startup'].firstSurfaceMs.mean} | ${results.scenarios['A-cold-startup'].firstSurfaceMs.min} | ${results.scenarios['A-cold-startup'].firstSurfaceMs.max} | ${results.scenarios['A-cold-startup'].firstSurfaceMs.mad} | ${results.scenarios['A-cold-startup'].firstSurfaceMs.spreadPct}% |
| A cold — click → shell | ${results.scenarios['A-cold-startup'].clickToShellMs.samples.join(' · ')} | **${results.scenarios['A-cold-startup'].clickToShellMs.median}** | ${results.scenarios['A-cold-startup'].clickToShellMs.mean} | ${results.scenarios['A-cold-startup'].clickToShellMs.min} | ${results.scenarios['A-cold-startup'].clickToShellMs.max} | ${results.scenarios['A-cold-startup'].clickToShellMs.mad} | ${results.scenarios['A-cold-startup'].clickToShellMs.spreadPct}% |
| A warm — first surface | ${results.scenarios['A-warm-startup'].firstSurfaceMs.samples.join(' · ')} | **${results.scenarios['A-warm-startup'].firstSurfaceMs.median}** | ${results.scenarios['A-warm-startup'].firstSurfaceMs.mean} | ${results.scenarios['A-warm-startup'].firstSurfaceMs.min} | ${results.scenarios['A-warm-startup'].firstSurfaceMs.max} | ${results.scenarios['A-warm-startup'].firstSurfaceMs.mad} | ${results.scenarios['A-warm-startup'].firstSurfaceMs.spreadPct}% |
| A warm — click → shell | ${results.scenarios['A-warm-startup'].clickToShellMs.samples.join(' · ')} | **${results.scenarios['A-warm-startup'].clickToShellMs.median}** | ${results.scenarios['A-warm-startup'].clickToShellMs.mean} | ${results.scenarios['A-warm-startup'].clickToShellMs.min} | ${results.scenarios['A-warm-startup'].clickToShellMs.max} | ${results.scenarios['A-warm-startup'].clickToShellMs.mad} | ${results.scenarios['A-warm-startup'].clickToShellMs.spreadPct}% |

In-app counter-check from \`logs/startup.jsonl\` (warm samples, \`app_ready → renderer_loaded\`):
${(environment.startupJsonlAppReadyToRendererMs ?? []).join(' · ') || 'not available'} ms — the same
internal interval Session 10 reported as 488–517 ms (dev) and 537–745 ms (after the CODE split).

## Scenario B — CODE workspace readiness

Definition: t0 is immediately before the CODE nav click; t1 is the generated/copied
\`src/main.js\` source actually rendered in Monaco's \`.view-lines\`. That covers the lazy
chunk load, workspace open, explorer listing, file read, Monaco initialisation and first
paint. Reopen starts at the real Recent-row click after "Close folder".

| Condition | Samples (ms) | Median | Mean | Min | Max | MAD | Spread |
|---|---|---|---|---|---|---|---|
| B first CODE open | ${results.scenarios['B-code-readiness'].firstOpenMs.samples.join(' · ')} | **${results.scenarios['B-code-readiness'].firstOpenMs.median}** | ${results.scenarios['B-code-readiness'].firstOpenMs.mean} | ${results.scenarios['B-code-readiness'].firstOpenMs.min} | ${results.scenarios['B-code-readiness'].firstOpenMs.max} | ${results.scenarios['B-code-readiness'].firstOpenMs.mad} | ${results.scenarios['B-code-readiness'].firstOpenMs.spreadPct}% |
| B reopen workspace | ${results.scenarios['B-code-readiness'].reopenMs.samples.join(' · ')} | **${results.scenarios['B-code-readiness'].reopenMs.median}** | ${results.scenarios['B-code-readiness'].reopenMs.mean} | ${results.scenarios['B-code-readiness'].reopenMs.min} | ${results.scenarios['B-code-readiness'].reopenMs.max} | ${results.scenarios['B-code-readiness'].reopenMs.mad} | ${results.scenarios['B-code-readiness'].reopenMs.spreadPct}% |
| B CODE open after 5 s panel pause | ${results.scenarios['B-code-late'].firstOpenMs.samples.join(' · ')} | **${results.scenarios['B-code-late'].firstOpenMs.median}** | ${results.scenarios['B-code-late'].firstOpenMs.mean} | ${results.scenarios['B-code-late'].firstOpenMs.min} | ${results.scenarios['B-code-late'].firstOpenMs.max} | ${results.scenarios['B-code-late'].firstOpenMs.mad} | ${results.scenarios['B-code-late'].firstOpenMs.spreadPct}% |

## Method and limitations

- Every sample is a real process launch of the production build; no mocked timings.
- The warm-up sample per condition is discarded, so first-run disk-cache effects are not
  part of the recorded numbers.
- "Cold" means an empty isolated profile (database + Chromium cache), NOT a cold OS file
  cache; the machine's page cache is warm for every sample. Treat these as relative
  numbers for comparing builds on this machine, not as absolute first-ever-launch times.
- Samples are sequential, not interleaved, so a background task during one condition would
  bias that condition; the spread column makes such noise visible rather than hiding it.
- \`console\`/trace capture is off during measurement.
- Failed samples: ${failedSamples.length === 0 ? 'none' : failedSamples.map((failure) => `${failure.phase}#${failure.index} (${failure.error})`).join('; ')}.
`

await mkdir(outDir, { recursive: true })
const jsonPath = join(outDir, `baseline-${today}-${LABEL}.json`)
const mdPath = join(outDir, `baseline-${today}-${LABEL}.md`)
// Never overwrite a previous result. The default label ('first') collided once and
// silently replaced the M22 baseline JSON/MD — the exact evidence this file exists
// to preserve. A new label or an explicit --force is required.
if (!FORCE && (existsSync(jsonPath) || existsSync(mdPath))) {
  console.error(`Refusing to overwrite ${jsonPath}
Use a different SXCLAW_PERF_LABEL or pass --force.`)
  process.exit(2)
}
await writeFile(jsonPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8')
await writeFile(mdPath, markdown, 'utf8')
console.log('')
console.log(markdown)
console.log(`Wrote ${jsonPath}`)
console.log(`Wrote ${mdPath}`)
