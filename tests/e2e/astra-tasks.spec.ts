import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

async function official(folder: string, root: string) {
  const profile = join(root, 'profile')
  const report = join(root, 'report.json')
  await mkdir(join(profile, 'User'), { recursive: true })
  await writeFile(join(profile, 'User/settings.json'), JSON.stringify({
    'workbench.startupEditor': 'none', 'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
    'npm.autoDetect': 'on', 'npm.packageManager': 'npm', 'npm.scriptRunner': 'npm',
    'terminal.integrated.defaultProfile.windows': 'Command Prompt'
  }))
  const env: NodeJS.ProcessEnv = {
    ...process.env, ASTRA_TASKS: '1', ASTRA_MEASURE_ROOT: folder, ASTRA_MEASURE_JSON: report
  }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(process.env.ASTRA_CODE_PATH!, [
    '--new-window', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
    '--user-data-dir=' + profile, '--extensions-dir=' + join(root, 'extensions'),
    '--extensionDevelopmentPath=' + resolve('scripts/astra-bench/vscode'), folder
  ], { env, windowsHide: true, stdio: 'ignore' })
  try {
    for (let i = 0; i < 800; i++) {
      const result = await readFile(report, 'utf8').then(JSON.parse).catch(() => null)
      if (result?.error) throw Error(result.error)
      if (result?.timings) return result.timings as Record<string, number>
      if (child.exitCode !== null) break
      await sleep(200)
    }
    throw Error('VS Code did not report a completed pipeline')
  } finally {
    for (let i = 0; i < 100 && child.exitCode === null; i++) await sleep(100)
    if (child.exitCode === null) child.kill()
  }
}

async function sxclaw(folder: string, repair: boolean) {
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, folder)
    const trust = page.locator('.trust-bar-state')
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    return await page.evaluate(async ({repair, repeat}) => {
      const api = window.desktopApi.codetasks
      const start = performance.now()
      const result = await api.detect()
      const timings: Record<string, number> = { discover: Math.round(performance.now() - start) }
      if (!result.ok) throw Error(result.error.message)
      const steps = repair ? ['broken', 'repair', 'build'] : ['test', 'build', 'audit']
      const sequence = repeat ? [...steps, ...(repair ? ['reset'] : []), ...steps] : steps
      for (const [index, name] of sequence.entries()) {
        const taskId = 'npm:' + name
        if (!result.data.tasks.some(t => t.id === taskId)) throw Error('Missing ' + taskId)
        const started = performance.now()
        let timer = 0
        let unsubscribe = () => {}
        const finished = new Promise<string>((done, reject) => {
          unsubscribe = api.onEvent(event => {
            if (event.type !== 'run' || event.run.taskId !== taskId) return
            if (event.run.state === 'running' || event.run.state === 'queued') return
            const expected = name === 'broken'
              ? event.run.state === 'failed' && event.run.exitCode === 1
              : event.run.state === 'passed' && event.run.exitCode === 0
            if (expected) done(event.run.id)
            else reject(Error(name + ' ended with ' + event.run.state + ' and exit ' + event.run.exitCode))
          })
          timer = window.setTimeout(() => reject(Error('Timeout in ' + name)), 45000)
        })
        try {
          const run = await api.run({ taskId })
          if (!run.ok) throw Error(run.error.message)
          if (await finished !== run.data.id) throw Error('Unexpected task completion')
          if (name !== 'reset') timings[index < steps.length ? name : 'warm_' + name] = Math.round(performance.now() - started)
        } finally {
          window.clearTimeout(timer)
          unsubscribe()
        }
      }
      return timings
    }, { repair, repeat: process.env.ASTRA_REPEAT === '1' })
  } finally {
    await closeApp(running)
  }
}

// Simulate a missing local dependency with a copied app. Both task runners
// must fail for the right reason, resolve offline, and build the same ledger.
async function prepareRepair(folder: string) {
  const manifest = join(folder, 'package.json')
  const pkg = JSON.parse(await readFile(manifest, 'utf8'))
  pkg.dependencies = { 'ledger-core': 'file:vendor' }
  pkg.scripts.broken = pkg.scripts.build
  // npm 11 forwards a user-level allow-scripts setting into npm run as a
  // CLI override. A nested project install rejects that override. Read the
  // policy from .npmrc normally and keep lifecycle scripts disabled.
  pkg.scripts.repair = 'node repair.mjs'
  await writeFile(join(folder, 'repair.mjs'), [
    "import { execFileSync } from 'node:child_process'",
    "const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'npm_config_allow_scripts'))",
    "execFileSync(process.execPath, [process.env.npm_execpath,'install','--offline','--ignore-scripts','--no-audit','--no-fund'], {env,stdio:'inherit'})"
  ].join('\n'))
  if (process.env.ASTRA_REPEAT === '1') {
    pkg.scripts.reset = 'node reset.mjs'
    await writeFile(join(folder, 'reset.mjs'), [
      "import { rename } from 'node:fs/promises'",
      "await rename('node_modules', 'first-install')",
      "await rename('missing.txt', 'first-missing.txt')",
      "await rename('summary.json', 'first-summary.json')"
    ].join('\n'))
  }
  await writeFile(manifest, JSON.stringify(pkg))
  const vendor = join(folder, 'vendor')
  await mkdir(vendor)
  await writeFile(join(vendor, 'package.json'), JSON.stringify({ name: 'ledger-core', version: '1.0.0', main: 'ledger.mjs' }))
  await cp(join(folder, 'ledger.mjs'), join(vendor, 'ledger.mjs'))
  const entry = join(folder, 'build.mjs')
  const code = await readFile(entry, 'utf8')
  const load = [
    "const { Ledger } = await import('ledger-core').catch(async error => {",
    "  if (error.code === 'ERR_MODULE_NOT_FOUND' && error.message.includes('ledger-core'))",
    "    await writeFile('missing.txt', error.code)",
    "  throw error",
    "})"
  ].join('\n')
  await writeFile(entry, code.replace("import { Ledger } from './ledger.mjs'", load))
}

const repair = process.env.ASTRA_REPAIR === '1'
test(repair ? 'recover a missing package in both task runners' : 'run the Warehouse Audit pipeline through both task APIs', async () => {
  test.skip(!process.env.ASTRA_CODE_PATH, 'Requires an isolated VS Code benchmark executable')
  test.setTimeout(900_000)
  const results = []
  const rounds = Number(process.env.ASTRA_TASK_ROUNDS || 5)
  expect(Number.isInteger(rounds) && rounds > 0 && rounds <= 10).toBe(true)
  for (let round = 1; round <= rounds; round++) {
    const order = ['SXCLAW', 'VS Code']
    if (round % 2 === 0) order.reverse()
    for (const product of order) {
      const root = await mkdtemp(join(tmpdir(), 'astra-tasks-'))
      const folder = join(root, 'warehouse')
      try {
        await mkdir(folder)
        for (const name of ['package.json', 'build.mjs', 'ledger.mjs', 'ledger.test.mjs', 'audit.py']) {
          await cp(join('examples/warehouse-audit', name), join(folder, name))
        }
        if (repair) await prepareRepair(folder)
        const timings = product === 'SXCLAW' ? await sxclaw(folder, repair) : await official(folder, root)
        if (repair) expect(await readFile(join(folder, 'missing.txt'), 'utf8')).toBe('ERR_MODULE_NOT_FOUND')
        const summary = JSON.parse(await readFile(join(folder, 'summary.json'), 'utf8'))
        expect(summary).toMatchObject({ inputRows: 131072, events: 98304, units: 654208 })
        expect(summary.sites).toHaveLength(256)
        if (repair && process.env.ASTRA_REPEAT === '1') {
          expect(await readFile(join(folder, 'first-missing.txt'), 'utf8')).toBe('ERR_MODULE_NOT_FOUND')
          expect(JSON.parse(await readFile(join(folder, 'first-summary.json'), 'utf8'))).toEqual(summary)
        }
        const sum = (warm:boolean) => Object.entries(timings).reduce((acc,[key,value]) =>
          acc + (key !== 'discover' && key.startsWith('warm_') === warm ? value : 0), 0)
        const row = { round, product, ...timings, total: sum(false) + timings.discover,
          ...(process.env.ASTRA_REPEAT === '1' ? { steps: sum(false), warm_steps: sum(true) } : {}) }
        console.log(JSON.stringify(row))
        results.push(row)
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      }
    }
  }
  const destination = resolve(process.env.ASTRA_MEASUREMENTS || '.local/astra-phase1')
  await mkdir(destination, { recursive: true })
  await writeFile(join(destination, (repair ? 'repair-' : 'pipeline-') + rounds + '.json'), JSON.stringify(results, null, 2) + '\n')
})
