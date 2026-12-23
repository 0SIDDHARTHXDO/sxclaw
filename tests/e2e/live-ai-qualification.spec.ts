import { DatabaseSync } from 'node:sqlite'
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { codeAIContextRequestSchema } from '../../packages/shared-contracts/src/code-ai'
import { closeApp, declineWorkspaceSetup, enterApp, enterCode, launchApp, openFolder } from './harness'
import { checkLiveDesign } from './live-design-check'
import { qualifyLanguages } from './live-language-check'

const original = 'exports.allocate = (total, weights) => weights.map(() => 0);\n'
const projectTests = `const {test}=require('node:test'); const assert=require('node:assert/strict'); const {allocate}=require('./allocate.cjs');
test('proportional shares',()=>assert.deepEqual(allocate(100,[1,2,1]),[25,50,25]));
test('largest remainder, stable index ties',()=>assert.deepEqual(allocate(10,[1,1,1]),[4,3,3]));
test('zero weights excluded',()=>assert.deepEqual(allocate(7,[0,3,0,4]),[0,3,0,4]));
test('zero total',()=>assert.deepEqual(allocate(0,[1,2]),[0,0]));
test('does not mutate input',()=>{const w=Object.freeze([2,1]);assert.deepEqual(allocate(5,w),[3,2])});
test('reject invalid totals',()=>{for(const t of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>allocate(t,[1]))});
test('reject invalid weights',()=>{for(const w of [[],[0,0],[-1,2],[NaN],[Infinity],['1'],null])assert.throws(()=>allocate(1,w))});
test('conservation across generated cases',()=>{for(let total=0;total<101;total++)for(const w of [[1,2,3],[9,1],[0,7,3,2]]){const result=allocate(total,w);assert.equal(result.length,w.length);assert.equal(result.reduce((a,b)=>a+b,0),total);assert.ok(result.every(x=>Number.isSafeInteger(x)&&x>=0))}});
`

const eko = process.env.SXCLAW_LIVE_EKOAHAM === '1'
const providerLabel = eko ? 'ekoaham' : 'numes ai'
const requestedModel = eko ? 'claude-sonnet-5-5' : 'deepseek/deepseek-v4.1-flash:free'
test('configured ' + (eko ? 'Ekoaham' : 'Numes DeepSeek') + ' repairs a real project through reviewed patch and task execution', async ({}, info) => {
  test.skip(!process.env.SXCLAW_LIVE_PROVIDER_PROFILE, 'Explicitly selected existing provider profile is required.')
  const languages = process.env.SXCLAW_LIVE_LANGUAGES?.split(',')
  test.setTimeout(languages ? 1800_000 : 900_000)
  const sourceProfile = process.env.SXCLAW_LIVE_PROVIDER_PROFILE!
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-live-allocation-'))
  await writeFile(join(workspace, 'allocate.cjs'), original)
  await writeFile(join(workspace, 'allocation.test.cjs'), projectTests)
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'live-allocation', private: true, scripts: { test: 'node --test --test-reporter=tap allocation.test.cjs' } }))
  let running = await launchApp()
  try {
    await enterApp(running.page)
    const profile = running.profile
    await closeApp(running, false)
    // Seed ONLY the explicitly requested provider into an isolated test profile.
    // Ciphertext remains encrypted; keys and other user conversations are never read or logged.
    const source = new DatabaseSync(join(sourceProfile, 'db', 'app.db'), { readOnly: true })
    const row = source.prepare('SELECT * FROM providers WHERE lower(label) = ?').get(providerLabel)
    source.close()
    if (!row || row.default_model !== requestedModel || (eko && row.base_url !== 'https://ekoaham.com/v1') || !row.key_ref) throw new Error('The requested configured model was not found.')
    const columns = Object.keys(row)
    const destination = new DatabaseSync(join(profile, 'db', 'app.db'))
    destination.prepare(`INSERT INTO providers (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`).run(...columns.map(key => row[key]!))
    destination.close()
    await mkdir(join(profile, 'secrets'), { recursive: true })
    const cipherFile = Buffer.from(String(row.key_ref)).toString('base64url') + '.secret'
    await copyFile(join(sourceProfile, 'secrets', cipherFile), join(profile, 'secrets', cipherFile))
    // Chromium's Windows safeStorage ciphertext also depends on the profile's
    // DPAPI-wrapped encryption key. Copy only that encrypted envelope while both
    // test processes are closed; never decrypt or expose the API key in the harness.
    const sourceState = JSON.parse(await readFile(join(sourceProfile, 'Local State'), 'utf8'))
    const testState = JSON.parse(await readFile(join(profile, 'Local State'), 'utf8'))
    if (!sourceState.os_crypt?.encrypted_key) throw new Error('Configured profile encryption envelope is missing.')
    testState.os_crypt = sourceState.os_crypt
    await writeFile(join(profile, 'Local State'), JSON.stringify(testState))
    running = await launchApp({ profile })
    const { page } = running
    await enterApp(page)
    const selection = { id: String(row.id), model: String(row.default_model) }
    // Real coding is available for configured models without optional verification.
    // Qualify that actual user path; keep verification's independent result visible.
    const verified = await page.evaluate(selection => window.desktopApi.providers.verifyModel(selection), selection)
    await info.attach('provider-verification', { body: JSON.stringify(verified, null, 2), contentType: 'application/json' })
    const selected = await page.evaluate(selection => window.desktopApi.providers.setDefaultModel(selection), selection)
    expect(selected.ok).toBe(true)
    const reasoningMode = eko ? undefined : process.env.SXCLAW_LIVE_REASONING_MODE
    if (reasoningMode !== undefined && reasoningMode !== 'disabled' && reasoningMode !== 'low') throw new Error('Unsupported qualification reasoning mode')
    const reasoning = reasoningMode === 'disabled' ? { mode: 'disabled' as const }
      : reasoningMode === 'low' ? { mode: 'effort' as const, effort: 'low' as const } : undefined
    if (reasoning !== undefined) {
      // Explicit qualification override from the real endpoint receipt in
      // rc84-numes-capabilities.json; never infer support from the model name.
      const declared = await page.evaluate(id => window.desktopApi.providers.update({ id, reasoningCapabilities: {
        protocol: 'openai', modes: ['disabled', 'effort'], efforts: ['low', 'medium', 'high'], outputTokenParameter: 'max_tokens', temperature: 'allowed'
      } }), selection.id)
      expect(declared.ok).toBe(true)
      await info.attach('reasoning-configuration', { body: JSON.stringify({ reasoning, source: 'rc84-numes-capabilities.json' }), contentType: 'application/json' })
    }
    await enterCode(page)
    if (languages) {
      await qualifyLanguages(page, `${selection.id}/${selection.model}`, info, languages)
      return
    }
    await openFolder(page, workspace); await declineWorkspaceSetup(page)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    const modelRef = `${selection.id}/${selection.model}`
    if (process.env.SXCLAW_LIVE_DESIGN_CHECK === '1') {
      await checkLiveDesign(page, workspace, modelRef, info)
      return
    }
    const runTests = async (state: 'passed' | 'failed') => {
      const tab = page.getByRole('tab', { name: 'Tasks', exact: true })
      if (await page.locator('.code-bottom-panel').getAttribute('data-collapsed') === 'true' || await tab.getAttribute('aria-selected') !== 'true') await tab.click()
      const rows = page.locator('.code-task-run-row', { hasText: 'npm run test' }); const count = await rows.count()
      await page.getByRole('button', { name: 'Run: npm run test', exact: true }).first().click()
      await expect(rows).toHaveCount(count + 1)
      await expect(rows.first()).toHaveAttribute('data-state', state, { timeout: 60_000 })
      await rows.first().click()
      if (state === 'passed') await expect(page.locator('.code-tasks-output-pre')).toContainText('# pass 8')
    }
    await runTests('failed')
    // Observe the real transport without logging credentials, prompts, source,
    // or model reasoning. This distinguishes a silent upstream from an IDE
    // parser failure when a live qualification fails.
    await running.app.evaluate((_, baseUrl) => {
      const originalFetch = globalThis.fetch
      const state = globalThis as typeof globalThis & { __qualificationTransport?: unknown[] }
      state.__qualificationTransport = []
      globalThis.fetch = async (url, init) => {
        if (!String(url).startsWith(baseUrl)) return originalFetch(url, init)
        const started = Date.now()
        const metric: Record<string, unknown> = { startedAt: started, bytes: 0, chunks: 0 }
        state.__qualificationTransport!.push(metric)
        try {
          const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
          metric.maxTokens = body.max_tokens ?? body.max_completion_tokens ?? null
          metric.promptChars = Array.isArray(body.messages) ? body.messages.reduce((sum: number, msg: { content?: unknown }) => sum + (typeof msg.content === 'string' ? msg.content.length : 0), 0) : null
          const response = await originalFetch(url, init)
          metric.headersMs = Date.now() - started
          metric.status = response.status
          metric.contentType = response.headers.get('content-type')
          if (!response.body) return response
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let pending = ''
          const inspect = (bytes: Uint8Array) => {
            if (!String(metric.contentType).includes('text/event-stream')) return
            pending += decoder.decode(bytes, { stream: true })
            const lines = pending.split('\n'); pending = lines.pop() ?? ''
            if (pending.length > 65536) pending = ''
            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              try {
                const event = JSON.parse(line.slice(5).trim())
                const choice = event.choices?.[0]
                if (typeof choice?.finish_reason === 'string') metric.finishReason = choice.finish_reason
                const content = choice?.delta?.content
                if (typeof content === 'string') metric.answerChars = Number(metric.answerChars ?? 0) + content.length
                const usage = event.usage
                if (typeof usage?.completion_tokens === 'number') metric.completionTokens = usage.completion_tokens
                if (typeof usage?.completion_tokens_details?.reasoning_tokens === 'number') metric.reasoningTokens = usage.completion_tokens_details.reasoning_tokens
              } catch { /* DONE and unrelated non-JSON events are not diagnostic payloads. */ }
            }
          }
          return new Response(new ReadableStream({
            async pull(controller) {
              try {
                const next = await reader.read()
                if (next.done) { metric.completedMs = Date.now() - started; controller.close(); return }
                metric.firstChunkMs ??= Date.now() - started
                metric.lastChunkMs = Date.now() - started
                metric.bytes = Number(metric.bytes) + next.value.byteLength
                metric.chunks = Number(metric.chunks) + 1
                inspect(next.value)
                controller.enqueue(next.value)
              } catch { metric.readFailedMs = Date.now() - started; controller.error(new Error('Observed live transport interrupted')) }
            },
            cancel(reason) { return reader.cancel(reason) }
          }), { status: response.status, statusText: response.statusText, headers: response.headers })
        } catch (error) {
          metric.failedMs = Date.now() - started
          metric.errorName = error instanceof Error ? error.name : 'Unknown'
          throw error
        }
      }
    }, String(row.base_url))
    const context = codeAIContextRequestSchema.parse({
      modelRef, activeFile: 'allocate.cjs', mentions: ['allocation.test.cjs'],
      message: 'Fix allocate(total, weights) in allocate.cjs only. Allocate nonnegative safe-integer total proportionally using largest remainder; break equal remainder ties by original index. Weights must be an array of finite nonnegative numbers with positive sum. Reject invalid input. Do not mutate weights. Preserve exact integer total. Do not change tests or package.json; no dependencies, network, or process execution. Return the requested reviewable file proposal.'
    })
    const disclosure = await page.evaluate(input => window.desktopApi.codeai.context(input), context)
    expect(disclosure.ok).toBe(true)
    if (!disclosure.ok) throw new Error(disclosure.error.message)
    await info.attach('reviewed-context', { body: JSON.stringify(disclosure.data, null, 2), contentType: 'application/json' })
    const result = await page.evaluate(input => window.desktopApi.codeai.runAction(input), { action: 'fix', modelRef, context, contextFingerprint: disclosure.data.fingerprint, ...(reasoning === undefined ? {} : { reasoning }) })
    const transport = await running.app.evaluate(() => (globalThis as typeof globalThis & { __qualificationTransport?: unknown[] }).__qualificationTransport)
    await info.attach('live-transport-timing', { body: JSON.stringify(transport, null, 2), contentType: 'application/json' })
    if (!result.ok && Array.isArray(transport)) {
      // The list reporter does not retain attachments. Keep a redacted diagnosis.
      console.log('Live request metrics', JSON.stringify(transport.map(({status, bytes, headersMs, failedMs}) =>
        ({ status, bytes, headersMs, failedMs }))))
    }
    await info.attach('live-result', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })
    expect(result.ok, JSON.stringify(result.ok ? { kind: result.data.kind } : result.error)).toBe(true)
    if (!result.ok || result.data.kind !== 'proposal') throw new Error('Live model did not return a valid proposal')
    expect(await readFile(join(workspace, 'allocate.cjs'), 'utf8')).toBe(original)
    await page.keyboard.press('Control+Shift+C')
    const changes = page.locator('.code-changes-overlay')
    await expect(changes.locator('.code-changes-file-row')).toHaveCount(1)
    await expect(changes.locator('.code-changes-file-row')).toContainText('allocate.cjs')
    // Inspect the real model output before authorizing execution of the fixture.
    const review = await page.evaluate(id => window.desktopApi.codepatch.review({ patchId: id }), result.data.patchId)
    await info.attach('proposal-review', { body: JSON.stringify(review, null, 2), contentType: 'application/json' })
    // The dedicated task executes only this module and the unchanged local test.
    const proposalText = JSON.stringify(review)
    expect(proposalText).not.toMatch(/child_process|process\.env|fetch\(|https?:\/\/|eval\(|Function\(/)
    await changes.locator('.code-changes-accept-all').click()
    await expect(changes.getByTestId('patch-undo')).toBeEnabled()
    await page.keyboard.press('Escape')
    expect(await readFile(join(workspace, 'allocation.test.cjs'), 'utf8')).toBe(projectTests)
    await runTests('passed')
    await page.screenshot({ path: info.outputPath('live-model-tests-passed.png') })
    await page.keyboard.press('Control+Shift+C')
    await changes.getByTestId('patch-undo').click()
    await expect.poll(() => readFile(join(workspace, 'allocate.cjs'), 'utf8')).toBe(original)
    expect(await readFile(join(workspace, 'allocation.test.cjs'), 'utf8')).toBe(projectTests)
    await info.attach('qualification', { body: JSON.stringify({ provider: providerLabel, model: selection.model, workspace, assertions: 8, mocked: false }), contentType: 'application/json' })
  } finally { await closeApp(running) }
})
