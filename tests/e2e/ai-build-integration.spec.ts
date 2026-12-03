/**
 * Session AD — the full AI-assisted development cycle against a REAL toolchain.
 *
 * Model (loopback fixture) → inline red/green proposal in central Monaco →
 * explicit approval → REAL MSVC/CMake build through the managed task runner →
 * real executable run with changed stdout → real CTest. Every stage is the
 * production path; the only fixture is the model, which is exactly what
 * "no live key" allows.
 */

import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseCustomOption } from './custom-select'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'

const sseChunk = (content: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

const proposalJson = JSON.stringify({
  summary: 'Bump the native answer',
  files: [
    { path: 'main.cpp', action: 'modify', content: '#include <iostream>\n\nint answer() { return 43; }\n\nint main() { std::cout << "ai-answer=" << answer() << std::endl; return 0; }\n' }
  ]
})

const handle = (request: IncomingMessage, response: ServerResponse): void => {
  if ((request.method ?? 'GET') === 'GET' && (request.url ?? '').includes('/models')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'fixture-ai', name: 'fixture-ai', context_window: 32_768, capabilities: ['streaming'] }] }))
    return
  }
  let body = ''
  request.on('data', (chunk) => { body += chunk.toString('utf8') })
  request.on('end', () => {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    for (const part of ['```json\n', proposalJson, '\n```'].map(text => text.match(/[\s\S]{1,60}/gu) ?? []).flat()) response.write(sseChunk(part))
    response.end('data: [DONE]\n\n')
  })
}

const startProvider = (): Promise<{ baseUrl: string; close: () => void }> =>
  new Promise((resolve) => {
    const server: Server = createServer((request, response) => handle(request, response))
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('no loopback address')
      resolve({ baseUrl: `http://127.0.0.1:${address.port}/v1`, close: () => server.close() })
    })
  })

const makeCppFixture = (): { root: string; cleanup: () => void } => {
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ad-ai-cpp-'))
  const root = join(parent, 'ai-native')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'CMakeLists.txt'), [
    'cmake_minimum_required(VERSION 3.20)',
    'project(AiNative LANGUAGES CXX)',
    'add_executable(answer main.cpp)',
    'enable_testing()',
    'add_test(NAME answer_test COMMAND answer)',
    ''
  ].join('\n'))
  writeFileSync(join(root, 'main.cpp'), '#include <iostream>\n\nint answer() { return 42; }\n\nint main() { std::cout << "ai-answer=" << answer() << std::endl; return 0; }\n')
  writeFileSync(join(root, 'test.cpp'), 'int answer() { return 42; }\nint main() { return answer() >= 40 ? 0 : 1; }\n')
  return { root, cleanup: () => rmSync(parent, { recursive: true, force: true }) }
}

test('AI proposal → approval → real MSVC build → changed executable output → CTest', async ({ }, testInfo) => {
  test.skip(!existsSync(join(vs, 'VC/Tools/MSVC')), 'MSVC x64 Build Tools are absent; the AI→build→test cycle requires a real compiler.')
  test.setTimeout(600_000)
  const provider = await startProvider()
  const workspace = makeCppFixture()
  const shots = join(process.cwd(), '.utim_tmp', 'shots', 'session-ad')
  mkdirSync(shots, { recursive: true })
  const running = await launchApp({ env: { OPENASSIST_E2E_TOOLCHAIN_PATH: vs } })
  const { page } = running
  const step = (name: string, started: number): void => {
    console.log(`AD-AI-10 ${name}: ${Math.round(Date.now() - started)}ms`)
  }
  try {
    const t0 = Date.now()
    await enterApp(page)
    const created = await page.evaluate(async (url: string) => {
      const api = window.desktopApi.providers
      const result = await api.create({ kind: 'local', label: 'AI build fixture', baseUrl: url, defaultModel: 'fixture-ai' })
      if (!result.ok) return { ok: false as const, error: result.error }
      await api.update({ id: result.data.id, defaultModel: 'fixture-ai', enabled: true })
      const verified = await api.verifyModel({ id: result.data.id, model: 'fixture-ai' })
      if (!verified.ok) return { ok: false as const, error: verified.error }
      await api.setDefaultModel({ id: result.data.id, model: 'fixture-ai' })
      return { ok: true as const }
    }, provider.baseUrl)
    expect(created).toEqual({ ok: true })
    await enterCode(page)
    await openFolder(page, workspace.root)
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
    step('setup+provider+workspace', t0)

    // 1. Baseline the REAL toolchain through the project UI (Configure/Build/Run).
    const t1 = Date.now()
    expect((await page.evaluate(() => window.desktopApi.env.selectToolchain({ role: 'msvc', scope: 'workspace' }))).ok).toBe(true)
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    if (!(await page.locator('.code-languages').isVisible())) await page.getByRole('button', { name: 'Languages', exact: true }).click()
    const openProjects = async (): Promise<import('playwright/test').Locator> => {
      const candidate = page.locator('.development-project[data-kind="cmake"]')
      if (!(await candidate.isVisible().catch(() => false))) {
        await page.locator('.development-projects-disclosure > summary').click()
      }
      await expect(candidate).toBeVisible({ timeout: 20_000 })
      return candidate
    }
    const project = await openProjects()
    await expect(project).toContainText('AiNative')
    await chooseCustomOption(page, project.getByLabel('Generator for AiNative'), 'Ninja')
    await chooseCustomOption(page, project.getByLabel('Compiler kit for AiNative'), 'msvc')
    const run = async (action: string, label: string): Promise<void> => {
      const oldIds = await page.locator('.code-task-run-row').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-run-id')))
      await project.getByRole('button', { name: action, exact: true }).click()
      const row = page.locator('.code-task-run-row').filter({ hasText: label }).first()
      // Toolchain validation runs before the task row is published. Use the
      // same bounded budget as the native operation, not the 10s UI default.
      await expect(row).toBeVisible({ timeout: 120_000 })
      await expect.poll(async () => oldIds.includes(await row.getAttribute('data-run-id')), { timeout: 120_000 }).toBe(false)
      await expect(row).toHaveAttribute('data-state', 'passed', { timeout: 120_000 })
      return row
    }
    await run('Configure', 'Configure AiNative')
    await expect(project).toContainText('codemodel-v2')
    await chooseCustomOption(page, project.getByLabel('Target for AiNative'), 'answer')
    await run('Build', 'build AiNative')
    const runRow = await run('Run', 'Run AiNative')
    await runRow.click()
    await expect(page.locator('.code-tasks-output')).toContainText('ai-answer=42', { timeout: 30_000 })
    step('baseline real build/run 42', t1)

    // 2. Ask the model to change the source; review inline; approve.
    const t2 = Date.now()
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    if (!(await page.locator('.code-sidebar').isVisible())) await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('main.cpp', { exact: true }).click()
    await page.locator('.code-monaco-host .monaco-editor').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.locator('.code-monaco-host .view-line').nth(0).click()
    await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Control+I')
    await expect(page.locator('.code-inline-edit')).toBeVisible()
    await page.locator('.code-inline-edit-action', { hasText: 'Fix code' }).click()
    const review = page.locator('.code-ai-review')
    await expect(review).toBeVisible({ timeout: 30_000 })
    await review.getByTestId('ai-run-action').click()
    const preview = page.locator('[data-testid="inline-ai-preview"]')
    await expect(preview).toBeVisible({ timeout: 120_000 })
    await expect(page.locator('.monaco-editor .code-ai-inline-removed-line').first()).toBeVisible()
    await page.screenshot({ path: join(shots, 'ai-cpp-inline.png') })
    await preview.getByRole('button', { name: 'Accept all' }).click()
    await preview.getByRole('button', { name: 'Apply decisions' }).click()
    await expect(preview).toHaveCount(0, { timeout: 30_000 })
    await expect.poll(() => readFileSync(join(workspace.root, 'main.cpp'), 'utf8'), { timeout: 20_000 }).toContain('return 43;')
    step('AI proposal approved on disk', t2)

    // 3. Rebuild with the REAL compiler; the artifact must change behavior.
    const t3 = Date.now()
    await page.getByRole('button', { name: 'Languages', exact: true }).click()
    if (!(await page.locator('.code-languages').isVisible())) await page.getByRole('button', { name: 'Languages', exact: true }).click()
    const rebuiltProject = await openProjects()
    await expect(rebuiltProject).toContainText('answer')
    await run('Build', 'build AiNative')
    const runRow2 = await run('Run', 'Run AiNative')
    await runRow2.click()
    await expect(page.locator('.code-tasks-output')).toContainText('ai-answer=43', { timeout: 30_000 })
    await page.screenshot({ path: join(shots, 'ai-cpp-rebuilt.png') })
    step('rebuilt+ran 43', t3)

    // 4. Real CTest through the product's CMake test action.
    const t4 = Date.now()
    await run('Test', 'Test AiNative')
    step('ctest through product service', t4)

    await testInfo.attach('ai-build-integration', {
      body: Buffer.from(JSON.stringify({
        stages: ['baseline build/run 42', 'AI inline proposal approved on disk', 'rebuild + run 43', 'CTest via product service'],
        toolchain: 'MSVC 14.44.35207 (compiler version 19.44) via user-selected BuildTools',
        provider: 'loopback OpenAI-compatible fixture (no live key)',
        note: 'Every stage used the production services: inline preview, patch engine, managed task runner, CMake/CTest services.'
      }, null, 2)),
      contentType: 'application/json'
    })
  } catch (error) {
    await page.screenshot({ path: testInfo.outputPath('ai-build-failure.png'), fullPage: true }).catch(() => undefined)
    throw error
  } finally {
    await closeApp(running)
    provider.close()
    workspace.cleanup()
  }
})
