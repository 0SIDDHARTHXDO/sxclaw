import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
test('S-CMAKE: actual Ninja Debug/Release targets, CTest, compiler failure and configuration restart', async () => {
  test.setTimeout(480000)
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'Real installed MSVC required; no install is performed.')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-s-cmake-ui-'))
  await writeFile(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(SNative LANGUAGES CXX)\nadd_executable(answer main.cpp)\nadd_executable(second other.cpp)\nenable_testing()\nadd_test(NAME answer_test COMMAND answer)\n')
  await writeFile(join(root, 'main.cpp'), '#include <iostream>\nint get_answer(int n){int answer=n+2;return answer;}\nint main(){std::cout << "s-native=42" << std::endl;return get_answer(40)==42?0:1;}\n')
  await writeFile(join(root, 'other.cpp'), 'int main(){return 0;}\n')
  const units = Array.from({length: 48}, (_, n) => n)
  await mkdir(join(root, 'geometry'))
  for (const n of units) {
    await writeFile(join(root, 'geometry', 'part' + n + '.cpp'), `int part${n}() { return ${n}; }\n`)
  }
  const sources = units.map(n => 'geometry/part' + n + '.cpp').join(' ')
  await writeFile(join(root, 'CMakeLists.txt'), (await readFile(join(root, 'CMakeLists.txt'), 'utf8')) + `add_library(geometry STATIC ${sources})\ntarget_link_libraries(answer PRIVATE geometry)\n`)
  const main = await readFile(join(root, 'main.cpp'), 'utf8')
  await writeFile(join(root, 'main.cpp'), units.map(n => `int part${n}();`).join('\n') + '\n' +
    main.replace('return get_answer(40)==42', `return (${units.map(n => 'part' + n + '()').join('+')})==1128 && get_answer(40)==42`))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root, OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page, app } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const trust = page.locator('.trust-bar-state'); await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    const project = page.locator('.development-project[data-kind="cmake"]').first()
    await chooseCustomOption(page, project.getByLabel('Generator for SNative'), 'Ninja')
    await chooseCustomOption(page, project.getByLabel('Compiler kit for SNative'), 'msvc')
    const run = async (action: string, label: string, state = 'passed'): Promise<void> => {
      const oldIds = await page.locator('.code-task-run-row').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-run-id')))
      await project.getByRole('button', { name: action, exact: true }).click()
      const row = page.locator('.code-task-run-row').filter({ hasText: label }).first()
      await expect.poll(async () => oldIds.includes(await row.getAttribute('data-run-id', {timeout:120_000})),{timeout:120_000}).toBe(false)
      await expect(row).toHaveAttribute('data-state', state, { timeout: 120000 })
    }
    await run('Configure', 'Configure SNative')
    await expect(project).toContainText('codemodel-v2')
    await expect(project).toContainText('main.cpp')
    await chooseCustomOption(page, project.getByLabel('Target for SNative'), 'answer')
    await run('Build', 'build SNative')
    await page.getByRole('button', {name:'Run project', exact:true}).click()
    await expect(page.locator('.code-task-run-row').filter({hasText:'Run'}).first()).toHaveAttribute('data-state','passed',{timeout:160_000})
    await run('Run', 'Run SNative')
    await page.locator('.code-task-run-row').filter({ hasText: 'Run SNative' }).first().click()
    await expect(page.locator('.code-tasks-output')).toContainText('s-native=42')
    await run('Test', 'Test SNative')
    expect(existsSync(join(root, 'build/sxclaw-ninja-debug/answer.pdb'))).toBe(true)
    expect((await readFile(join(root, 'build/sxclaw-ninja-debug/compile_commands.json'), 'utf8'))).toContain('main.cpp')
    await expect(project.locator('.code-project-readiness')).toContainText('Compilation database: ready', { timeout: 15000 })
    const intelligence = await page.evaluate(() => window.desktopApi.env.cppIntelligence({ project: '', file: 'main.cpp' }))
    expect(intelligence.ok && intelligence.data.databaseStatus).toBe('ready')
    expect(intelligence.ok && intelligence.data.runtimeVerified).toBe(false)
    const nativeReady = await page.evaluate(() => window.desktopApi.env.nativeReadiness({ project: '', target: 'answer' }))
    expect(nativeReady.ok).toBe(true)
    if (nativeReady.ok) {
      expect(nativeReady.data.symbolsMatch).toBe(true)
      expect(nativeReady.data.runtimeVerified).toBe(false)
      if (!nativeReady.data.canLaunch) await expect(project.getByRole('button', { name: 'Build and Debug' })).toBeDisabled()
    }
    await chooseCustomOption(page, project.getByLabel('Build configuration for SNative'), 'Release')
    await run('Configure', 'Configure SNative')
    await run('Build', 'build SNative')
    await run('Run', 'Run SNative')
    expect(existsSync(join(root, 'build/sxclaw-ninja-release/answer.exe'))).toBe(true)
    await page.reload(); await enterApp(page); await enterCode(page)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    if (!await page.locator('.code-languages').isVisible()) await page.getByRole('button', { name: 'Languages', exact: true }).click()
    await page.locator('.development-projects-disclosure > summary').click()
    await expect(project.getByLabel('Generator for SNative')).toHaveAttribute('data-value', 'Ninja')
    await expect(project.getByLabel('Build configuration for SNative')).toHaveAttribute('data-value', 'Release')
    await expect(project.getByLabel('Target for SNative')).toHaveAttribute('data-value', 'answer')
    await expect(project.getByLabel('Compiler kit for SNative')).toHaveAttribute('data-value', 'msvc')
    await project.locator('.code-project-readiness').scrollIntoViewIfNeeded()
    await expect(project.locator('.code-project-readiness')).not.toHaveAttribute('data-level', 'checking')
    await mkdir(join(process.cwd(), 'docs/implementation/session-t-evidence'), { recursive: true })
    const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-t-evidence/cmake-configured.png'), Buffer.from(image, 'base64'))
    await writeFile(join(root, 'main.cpp'), '#error real-s-compiler-error\n')
    await run('Build', 'build SNative', 'failed')
    await page.locator('.code-task-run-row').filter({ hasText: 'build SNative' }).first().click()
    await expect(page.locator('.code-tasks-output')).toContainText('real-s-compiler-error')
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('S-PROJ: solution hierarchy opens real C# source without passive build or restore', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-s-solution-ui-'))
  await mkdir(join(root, 'src/App'), { recursive: true })
  await mkdir(join(root, 'src/Library'), { recursive: true })
  await writeFile(join(root, 'Example.slnx'), '<Solution><Folder Name="/src/"><Project Path="src/App/App.csproj"/><Project Path="src/Library/Library.csproj"/></Folder></Solution>')
  await writeFile(join(root, 'src/App/App.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup><ItemGroup><ProjectReference Include="../Library/Library.csproj"/></ItemGroup><Target Name="Danger" BeforeTargets="Build"><Error Text="must-not-run"/></Target></Project>')
  await writeFile(join(root, 'src/App/Program.cs'), 'class Program { static void Main(){ System.Console.WriteLine("source-only"); } }')
  await writeFile(join(root, 'src/Library/Library.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFrameworks>net8.0;net9.0</TargetFrameworks></PropertyGroup></Project>')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  try {
    await enterApp(running.page); await enterCode(running.page); await openFolder(running.page, root)
    await running.page.locator('.code-project-hierarchy > summary').click()
    const tree = running.page.locator('.code-project-hierarchy')
    await expect(tree).toContainText('Example')
    await expect(tree).toContainText('net8.0')
    await tree.getByRole('button', { name: 'src/App/Program.cs', exact: true }).click()
    await expect(running.page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'src/App/Program.cs')
    await expect(running.page.locator('.code-monaco-host .view-lines')).toContainText('source-only', { timeout: 20000 })
    expect(existsSync(join(root, 'src/App/obj'))).toBe(false)
    const state = await running.page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(state.ok && state.data.runs.length).toBe(0)
    await mkdir(join(process.cwd(), 'docs/implementation/session-t-evidence'), { recursive: true })
    const image = await running.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-t-evidence/solution-explorer.png'), Buffer.from(image, 'base64'))
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})
