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
const original = Array.from({ length: 200 }, (_, n) => 'export const value' + n + ' = ' + n + ';').join('\n') + '\n'

async function sample(page: Page, editor: Locator, file: string) {
  await editor.locator('.view-line').first().click()
  await page.keyboard.press('Control+End')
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
    if (i > 0) samples.push(Math.round(performance.now() - start))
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
  test.setTimeout(360000)
  const results = []
  for (const product of ['VS Code', 'SXCLAW', 'SXCLAW', 'VS Code']) {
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
      results.push({ product, samples })
    } finally { await rm(root, {recursive:true, force:true, maxRetries:5}) }
  }
  const evidence = JSON.stringify(results, null, 2)
  await info.attach('edit-and-save-ms', { body: evidence, contentType: 'application/json' })
  console.log('Edit and save results', JSON.stringify(results))
})

test('builds the same 16-library C# application in SXCLAW and Visual Studio', async ({}, info) => {
  test.skip(!process.env.SXCLAW_COMPARE_DEVENV, 'Requires Visual Studio Community and the .NET 10 SDK.')
  test.setTimeout(420_000)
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
    for (const product of ['VisualStudio', 'SXCLAW']) {
      const folder = join(root, product)
      await cp(seed, folder, { recursive: true })
      if (product === 'VisualStudio') {
        execFileSync(sdk, ['restore','Suite.slnx'], { cwd: folder, timeout: 90_000 })
        execFileSync(process.env.SXCLAW_COMPARE_DEVENV!, ['Suite.slnx','/Build','Debug','/Out','build.txt'], { cwd: folder, timeout: 180_000 })
        await info.attach('Visual Studio build output', { path: join(folder, 'build.txt') })
      } else {
        const instance = await launchApp({ env: {OPENASSIST_E2E_WORKSPACE:folder} })
        try {
          const { page } = instance
          await enterApp(page)
          await enterCode(page)
          await openFolder(page, folder)
          const trust = page.locator('.trust-bar-state')
          if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
          await expect(trust).toHaveAttribute('data-trust', 'trusted')
          for (const kind of ['restore','build']) {
            const id = await page.evaluate(async kind => {
              const api = window.desktopApi.codetasks
              const catalog = await api.detect()
              if (!catalog.ok) throw Error(catalog.error.message)
              const candidates = catalog.data.tasks.filter(task => task.id.startsWith('dotnet:' + kind))
              const selected = candidates.find(task => task.cwd?.toLowerCase().endsWith('console')) ?? candidates.find(task => task.id === 'dotnet:' + kind)
              if (!selected) throw Error('Missing application task. Detected ' + candidates.map(task => task.id).join(', '))
              const result = await api.run({taskId:selected.id,allowNetwork:true})
              if (!result.ok) throw Error(result.error.message)
              return result.data.id
            }, kind)
            await expect.poll(() => page.evaluate(async id => {
              const state = await window.desktopApi.codetasks.getState()
              if (!state.ok) throw Error(state.error.message)
              const row = state.data.runs.find(run => run.id === id)
              if (row?.state === 'failed') throw Error(JSON.stringify(row).slice(-2500))
              return row?.state
            }, id), {timeout:150_000}).toBe('passed')
          }
        } finally { await closeApp(instance) }
      }
      const dll = join(folder,'Console/bin/Debug/net10.0/App.dll')
      expect(execFileSync(sdk,[dll],{cwd:folder,encoding:'utf8',timeout:10_000}).trim()).toBe('32640')
    }
  } finally {
    await rm(root, {recursive:true,force:true,maxRetries:15,retryDelay:200})
  }
})
