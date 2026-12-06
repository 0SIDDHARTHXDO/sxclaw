import { expect, test } from 'playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, enterApp, enterCode, openFolder, closeApp } from './harness'

test('inspect a binary, highlight a manifest, and build an imported desktop project', async () => {
  test.setTimeout(120000)
  const folder = await mkdtemp(join(tmpdir(), 'sxclaw-desktop-tools-'))
  await writeFile(join(folder, 'app.manifest'), '<assembly><identity name="Workspace"/></assembly>')
  await writeFile(join(folder, 'dependency.dll'), Buffer.alloc(3 * 1024 * 1024))
  await writeFile(join(folder, 'Program.cs'), 'class Program { static void Main(){ System.Console.WriteLine("workspace-ok"); } }')
  await writeFile(join(folder, 'Demo.csproj'), '<Project ToolsVersion="Current" xmlns="http://schemas.microsoft.com/developer/msbuild/2003"><PropertyGroup><OutputType>Exe</OutputType><AssemblyName>Demo</AssemblyName><TargetFrameworkVersion>v4.8</TargetFrameworkVersion><OutputPath>bin\\Debug</OutputPath></PropertyGroup><ItemGroup><Compile Include="Program.cs"/></ItemGroup><Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets"/></Project>')
  const app = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:folder}})
  try {
    const {page} = app
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page,folder)
    await page.locator('.code-tree').getByText('app.manifest',{exact:true}).click()
    await expect(page.locator('.code-file-lang')).toHaveText('xml')
    await page.locator('.code-tree').getByText('dependency.dll',{exact:true}).click()
    await expect(page.getByRole('region',{name:'File preview'})).toContainText('3,145,728')
    await expect(page.locator('.sx-file-inspection pre')).toContainText('000000f0')
    await page.locator('.code-tree').getByText('Program.cs',{exact:true}).click()
    await expect(page.locator('.code-file-lang')).toHaveText('csharp')
    const prepared = await page.evaluate(async workspacePath => {
      const setup = window.desktopApi.projectSetup
      const plan = await setup.plan({ workspacePath })
      if (!plan.ok) return plan.error.message
      const pack = plan.data.entries.find(entry => entry.tool === 'netfx48')
      if (!pack) return ''
      const approval = await setup.approve({ planId: plan.data.id, approved: true, entryIds: [pack.id],
        acceptedLicenseIds: pack.licenses.filter(l => l.requiresAcceptance).map(l => l.id) })
      if (!approval.ok) return approval.error.message
      for (;;) {
        const state = await setup.status({ planId: plan.data.id })
        if (!state.ok) return state.error.message
        if (state.data.state === 'completed') return ''
        if (state.data.state !== 'running') return JSON.stringify(state.data.entries)
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    },folder)
    expect(prepared).toBe('')
    const id = await page.evaluate(async () => {
      const detected = await window.desktopApi.codetasks.detect()
      if (!detected.ok) throw new Error(detected.error.message)
      const task = detected.data.tasks.find(t => t.id.startsWith('msbuild:') && t.id.endsWith(':Debug'))
      if (!task) throw new Error('MSBuild task missing')
      const run = await window.desktopApi.codetasks.run({taskId:task.id})
      if (!run.ok) throw new Error(run.error.message)
      return run.data.id
    })
    await expect.poll(() => page.evaluate(async id => {
      const s=await window.desktopApi.codetasks.getState()
      return s.ok && s.data.runs.find(r => r.id === id)?.state
    },id),{timeout:45000}).toBe('passed')
    await page.getByRole('button', { name: 'Run project', exact: true }).click()
    await expect(page.locator('.code-tasks-output')).toContainText('workspace-ok', { timeout: 45000 })
    expect(execFileSync(join(folder,'bin/Debug/Demo.exe'),{encoding:'utf8'}).trim()).toBe('workspace-ok')
  } finally { await closeApp(app); await rm(folder,{recursive:true,force:true,maxRetries:5,retryDelay:200}) }
})
