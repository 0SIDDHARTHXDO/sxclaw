import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, type Page, type Locator } from 'playwright'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

// Measures the same user-visible operation after the active editor is ready.
// Use isolated profiles and identical input. Include neither onboarding nor app startup.
const lineCount = process.env.ASTRA_LARGE_EDITOR === '1' ? 12_000 : 200
const original = Array.from({ length: lineCount }, (_, n) => 'export const value' + n + ' = ' + n + ';').join('\n') + '\n'

async function sample(page: Page, editor: Locator, file: string) {
  const first = editor.locator('.view-line').first()
  await expect(first).toContainText('value0')
  // Require differentiated render tokens rather than accepting plain text.
  await expect.poll(() => first.evaluate(line => new Set(Array.from(
    line.querySelectorAll('span'), span => getComputedStyle(span).color
  )).size), {timeout:15000}).toBeGreaterThan(1)
  await first.click()
  await page.keyboard.press('Control+End')
  await expect(editor.locator('.view-lines')).toContainText('value' + (lineCount - 1))
  let expected = original
  const samples: number[] = []
  for (let i = 0; i < 9; i++) {
    const addition = 'x' + i
    expected += addition
    const start = performance.now()
    await page.keyboard.insertText(addition)
    await page.keyboard.press('Control+s')
    const deadline = start + 10000
    let saved = false
    while (performance.now() < deadline) {
      if ((await readFile(file, 'utf8')).replace(/\r\n/g, '\n') === expected) { saved = true; break }
      await delay(5)
    }
    expect(saved, 'saved file must contain the exact expected edit').toBe(true)
    samples.push(Math.round(performance.now() - start))
  }
  return samples
}

async function official(folder: string, profile: string, file: string) {
  await mkdir(join(profile, 'User'), { recursive: true })
  await writeFile(join(profile, 'User', 'settings.json'), JSON.stringify({
    'workbench.startupEditor': 'none', 'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
    'extensions.autoUpdate': false, 'files.insertFinalNewline': false
  }))
  const proc = spawn(process.env.SXCLAW_COMPARE_VSCODE!, [
    '--new-window', '--user-data-dir=' + profile, '--extensions-dir=' + join(profile,'extensions'),
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--skip-welcome', folder, file
  ], { windowsHide: true, stdio: 'ignore' })
  try {
    let port = ''
    await expect.poll(async () => {
      port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0]!
      return port
    }, { timeout: 45000 }).toMatch(/^\d+$/)
    const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
    try {
      const context = browser.contexts()[0]!
      let page: Page | undefined
      await expect.poll(() => {
        page = context.pages().find(tab => tab.url().includes('workbench'))
        return Boolean(page)
      }, { timeout: 30000 }).toBe(true)
      const workbench = page!
      // Approve only the synthetic project created for this test.
      const trust = workbench.getByRole('button', { name: /Yes, I trust the authors/i })
      await workbench.addLocatorHandler(trust, () => trust.click())
      const editor = workbench.locator('.editor-instance .monaco-editor').first()
      await expect(editor.locator('.view-lines')).toContainText('value0', { timeout: 45000 })
      return await sample(workbench, editor, file)
    } finally { await browser.close() }
  } finally {
    if (proc.exitCode === null && proc.pid) {
      const cleanup = spawn('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      await new Promise(resolve => cleanup.once('close', resolve))
    }
  }
}

test('compares verified editor saves on identical TypeScript projects', async ({}, info) => {
  test.skip(!process.env.SXCLAW_COMPARE_VSCODE, 'Supply the official Windows VS Code executable for comparison.')
  test.setTimeout(600000)
  const results = []
  const order = Array.from({length: 5}, (_, i) => i % 2 ? ['SXCLAW', 'VS Code'] : ['VS Code', 'SXCLAW'])
  for (const product of order.flat()) {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-editor-comparison-'))
    try {
      const folder = join(root, 'project')
      await mkdir(folder)
      const file = join(folder, 'main.ts')
      await writeFile(file, original)
      await writeFile(join(folder, 'package.json'), '{"name":"comparison","private":true}')
      let samples: number[]
      if (product === 'VS Code') samples = await official(folder, join(root, 'profile'), file)
      else {
        const app = await launchApp()
        try {
          await enterApp(app.page)
          await enterCode(app.page)
          await openFolder(app.page, folder)
          const trust = app.page.locator('.trust-bar-state')
          if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
          await expect(trust).toHaveAttribute('data-trust', 'trusted')
          const close = app.page.locator('.trustflow-dialog').getByRole('button', {name: 'Close', exact:true})
          await app.page.addLocatorHandler(close, () => close.click())
          await app.page.locator('.code-tree').getByText('main.ts', {exact:true}).click()
          const editor = app.page.locator('.code-monaco-host .monaco-editor').first()
          await expect(editor.locator('.view-lines')).toContainText('value0')
          samples = await sample(app.page, editor, file)
        } finally { await closeApp(app) }
      }
      results.push({ product, lineCount, samples })
      console.log('Verified save round', JSON.stringify(results[results.length-1]))
    } finally { await rm(root, {recursive:true, force:true, maxRetries:5}) }
  }
  const evidence = JSON.stringify(results, null, 2)
  await info.attach('edit-and-save-ms', { body: evidence, contentType: 'application/json' })
  console.log('Edit and save results', JSON.stringify(results))
})

const measureWindows = process.env.SXCLAW_WINDOWS_BENCH === '1'
const sampleCount = measureWindows ? Number(process.env.SXCLAW_WINDOWS_ROUNDS ?? 5) : 1
if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > 10) throw Error('Use 1–10 Windows rounds')
const windowsRounds = Array.from({length:sampleCount}, (_, i) => {
  const order = ['VisualStudio', 'SXCLAW']
  return (i % 2 ? order.reverse() : order).map(product => ({product, round:i+1}))
}).flat()
for (const {product, round} of windowsRounds) test('builds the same 16-library C# application in ' + product + ' round ' + round, async ({}, info) => {
  test.skip(!process.env.SXCLAW_COMPARE_DEVENV && (product === 'VisualStudio' || !process.env.SXCLAW_COMPARE_DOTNET), 'Set SXCLAW_COMPARE_DEVENV for both products or SXCLAW_COMPARE_DOTNET for the desktop build.')
  test.setTimeout(measureWindows ? 640_000 : 420_000)
  const { cp } = await import('node:fs/promises')
  const { execFileSync } = await import('node:child_process')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-managed-comparison-'))
  const seed = join(root, 'seed')
  try {
    await mkdir(seed)
    const project = (body: string) => '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup>' + body + '</Project>'
    const refs: string[] = []
    const names: string[] = []
    for (let n = 0; n < 16; n++) {
      const name = 'Lib' + n
      const folder = join(seed, name)
      await mkdir(folder)
      await writeFile(join(folder, name + '.csproj'), project(''))
      for (let i = 0; i < 16; i++) {
        await writeFile(join(folder, 'Part' + i + '.cs'), 'namespace ' + name + '; public class Part' + i + ' { public static int Value => ' + (16*n+i) + '; }')
        names.push(name + '.Part' + i + '.Value')
      }
      refs.push(name)
    }
    await mkdir(join(seed, 'Console'))
    await writeFile(join(seed, 'Console/App.csproj'), project('<PropertyGroup><OutputType>Exe</OutputType></PropertyGroup><ItemGroup>' + refs.map(name => '<ProjectReference Include="../' + name + '/' + name + '.csproj" />').join('') + '</ItemGroup>'))
    await writeFile(join(seed, 'Console/Program.cs'), 'System.Console.WriteLine(' + names.join(' + ') + ');')
    await writeFile(join(seed, 'NuGet.Config'), '<configuration><packageSources><clear/></packageSources></configuration>')
    await writeFile(join(seed, 'Suite.slnx'), '<Solution>' + refs.map(n => '<Project Path="' + n + '/' + n + '.csproj"/>').join('') + '<Project Path="Console/App.csproj"/></Solution>')
    const sdk = process.env.SXCLAW_COMPARE_DOTNET ?? 'dotnet'
    const folder = join(root, product)
    await cp(seed, folder, { recursive: true })
    // Restore identically outside the stopwatch. Relaunch each product
    // for both builds and measure through the receipt before cleanup.
    const dll = join(folder,'Console/bin/Debug/net10.0/App.dll')
    let untouched: number | undefined
    const step = async (incremental: boolean) => {
      if (incremental) {
        const file = join(folder, 'Lib15/Part15.cs')
        const text = await readFile(file, 'utf8')
        expect(text).toContain('=> 255;')
        await writeFile(file, text.replace('=> 255;', '=> 256;'))
      }
      if (!incremental && (measureWindows || product === 'VisualStudio')) {
        execFileSync(sdk, ['restore','Suite.slnx'], { cwd: folder, timeout: 90_000 })
      }
      const started = performance.now()
      let elapsed = 0
      let forcedClose = false
      let phases: { appReadyMs:number; workspaceMs:number; startTaskMs:number; buildMs:number } | undefined
      if (product === 'VisualStudio') {
        // Use the IDE directly so that a console shim cannot leave an orphaned
        // process behind. Measure the build receipt separately from IDE shutdown.
        const executable = process.env.SXCLAW_COMPARE_DEVENV!.replace(/devenv\.com$/iu, 'devenv.exe')
        const log = join(folder, incremental ? 'incremental.txt' : 'build.txt')
        const ide = spawn(executable, ['Suite.slnx','/Build','Debug','/Out',log], {
          cwd: folder, windowsHide: true, stdio: 'ignore'
        })
        let startupError: Error | undefined
        const closed = new Promise<void>(resolve => {
          ide.once('error', error => { startupError = error })
          ide.once('close', () => resolve())
        })
        try {
          const end = Date.now() + 180_000
          let output = ''
          while (Date.now() < end) {
            if (startupError) throw startupError
            output = await readFile(log, 'utf8').catch(() => '')
            if (output.includes('========== Build:') || ide.exitCode !== null) break
            await delay(100)
          }
          elapsed = Math.round(performance.now() - started)
          await info.attach(incremental ? 'Visual Studio incremental output' : 'Visual Studio build output', { body: output, contentType: 'text/plain' })
          const receipt = /Build: (\d+) succeeded, 0 failed, (\d+) up-to-date, 0 skipped/u.exec(output)
          expect(receipt).toBeTruthy()
          expect(Number(receipt![1]) + Number(receipt![2])).toBe(17)
          expect(Number(receipt![1])).toBeGreaterThanOrEqual(incremental ? 1 : 17)
          await Promise.race([closed, delay(15_000)])
          if (ide.exitCode !== null) expect(ide.exitCode).toBe(0)
          else {
            forcedClose = true
            const description = 'Visual Studio remained open 15 seconds after the build receipt. Shutdown unverified.'
            info.annotations.push({type:'warning', description})
            console.warn(description)
          }
        } finally {
          if (ide.pid && ide.exitCode === null && ide.signalCode === null) ide.kill()
          await closed
        }
      } else {
        const instance = await launchApp({ env: {OPENASSIST_E2E_WORKSPACE:folder} })
        try {
          const { page } = instance
          await enterApp(page)
          const appReady = performance.now()
          await enterCode(page)
          await openFolder(page, folder)
          const trust = page.locator('.trust-bar-state')
          if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
          await expect(trust).toHaveAttribute('data-trust', 'trusted')
          const trusted = performance.now()
          for (const kind of measureWindows ? ['build'] : ['restore','build']) {
            const id = await page.evaluate(async kind => {
              const api = window.desktopApi.codetasks
              const catalog = await api.detect()
              if (!catalog.ok) throw Error(catalog.error.message)
              const selected = catalog.data.tasks.find(task => task.id === 'dotnet:' + kind)
              if (!selected) throw Error('Missing solution task ' + kind)
              const result = await api.run({taskId:selected.id,allowNetwork:true})
              if (!result.ok) throw Error(result.error.message)
              return result.data.id
            }, kind)
            const launched = performance.now()
            await expect.poll(() => page.evaluate(async id => {
              const state = await window.desktopApi.codetasks.getState()
              if (!state.ok) throw Error(state.error.message)
              const row = state.data.runs.find(run => run.id === id)
              if (row?.state === 'failed') throw Error(JSON.stringify(row).slice(-2500))
              return row?.state
            }, id), {timeout:150_000, intervals:[100]}).toBe('passed')
            if (measureWindows) {
              phases = {
                appReadyMs: Math.round(appReady - started),
                workspaceMs: Math.round(trusted - appReady),
                startTaskMs: Math.round(launched - trusted),
                buildMs: Math.round(performance.now() - launched)
              }
            }
          }
          elapsed = Math.round(performance.now() - started)
        } finally { await closeApp(instance) }
      }
      const actual = execFileSync(sdk,[dll],{cwd:folder,encoding:'utf8',timeout:10_000}).trim()
      expect(actual).toBe(incremental ? '32641' : '32640')
      if (measureWindows && product === 'SXCLAW') {
        const {stat} = await import('node:fs/promises')
        const built = (await stat(join(folder,'Lib0/bin/Debug/net10.0/Lib0.dll'))).mtimeMs
        if (incremental) expect(built).toBe(untouched)
        else untouched = built
      }
      console.log('Windows build sample', JSON.stringify({product,round,incremental,elapsed,actual,forcedClose,phases}))
    }
    await step(false)
    if (measureWindows) await step(true)
  } finally {
    await rm(root, {recursive:true,force:true,maxRetries:15,retryDelay:200})
  }
})
