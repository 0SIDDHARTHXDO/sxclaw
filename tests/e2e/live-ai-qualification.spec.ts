import { DatabaseSync } from 'node:sqlite'
import { copyFile, mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { fairFiles } from '../../apps/desktop/src/main/code-fair-template'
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
const mapOnly = process.env.SXCLAW_LIVE_AGENT_MAP === '1'
const astra = mapOnly && process.env.SXCLAW_LIVE_CUSTOM_ASTRA === '1'
const providerLabel = astra ? 'custom endpoint' : eko ? 'ekoaham' : 'numes ai'
const requestedModel = astra ? 'gpt-6.3-astra' : eko ? 'claude-sonnet-5-5' : 'deepseek/deepseek-v4.1-flash:free'
test(mapOnly ? 'configured ' + requestedModel + ' maps a synthetic project and proposes a fix' : 'configured ' + (eko ? 'Ekoaham' : 'Numes DeepSeek') + ' repairs a real project through reviewed patch and task execution', async ({}, info) => {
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
    const matches = source.prepare('SELECT * FROM providers WHERE lower(label) = ? AND default_model = ? AND enabled = 1').all(providerLabel, requestedModel)
    const row = matches.length === 1 ? matches[0] : undefined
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
    if (!mapOnly) {
      const verified = await page.evaluate(selection => window.desktopApi.providers.verifyModel(selection), selection)
      await info.attach('provider-verification', { body: JSON.stringify(verified, null, 2), contentType: 'application/json' })
    }
    const selected = await page.evaluate(selection => window.desktopApi.providers.setDefaultModel(selection), selection)
    expect(selected.ok).toBe(true)
    const reasoningMode = eko || astra ? undefined : process.env.SXCLAW_LIVE_REASONING_MODE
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
    if (process.env.SXCLAW_LIVE_AGENT_MAP === '1') {
      // Only the generated fixture can be inspected. Never run provider-generated source.
      await writeFile(join(workspace, 'price.ts'), 'export function totalPrice(price: number, count: number) { return price + count }\n')
      await writeFile(join(workspace, 'cart.ts'), 'import {totalPrice} from "./price"\nexport const total = totalPrice(6,7)\n')
      const science = process.env.SXCLAW_LIVE_FAIR === '1'
      const sourceName = science ? 'store.cjs' : 'price.ts'
      if (science) {
        const fair = fairFiles('district-fair')
        for (const file of fair.filter(file=>['store.cjs','schema.sql','server.cjs'].includes(file.path))) {
          await writeFile(join(workspace,file.path), file.content.replace('count.get(id).n < capacity','count.get(id).n <= capacity'))
        }
      }
      const started = Date.now()
      const selectedSource = science || process.env.SXCLAW_LIVE_SELECTED_FILE === '1' ? await readFile(join(workspace,sourceName), 'utf8') : ''
      const receipt = await page.evaluate(async ({ modelRef, reasoning, selectedSource, sourceName, science }) => {
        const agent = window.desktopApi.codeagent
        const allowed = await agent.setPermission({ level: 'propose' })
        if (!allowed.ok) return { outcome: allowed.error.code }
        const measuredAt = performance.now()
        const elapsed = () => Math.round(performance.now() - measuredAt)
        const timings: Record<string, number> = {}
        const result = new Promise<{outcome:string; id?:string; error?:string}>((resolve) => {
          const off = agent.onEvent(event => {
            if (event.type === 'activity' && event.activity.label.startsWith('Project map ·')) timings.mapMs ??= elapsed()
            if (event.type === 'delta') timings.firstTextMs ??= elapsed()
            if (event.type === 'proposal') timings.proposalMs ??= elapsed()
            if (event.type === 'done') {
              timings.doneMs = elapsed()
              if (event.usage?.timing) Object.assign(timings, event.usage.timing)
              if (event.usage?.inputTokens) timings.inputTokens = event.usage.inputTokens
              off()
              resolve({ outcome: event.outcome, id: event.patchIds[0], error: event.errorMessage ?? undefined })
            }
          })
        })
        const turn = await agent.start({ modelRef, sessionId: null, workflow: 'map', profile: 'code',
          context: selectedSource ? [{type:'file', label:sourceName, content:selectedSource}] : [],
          ...(reasoning ? { reasoning } : {}),
          message: science
            ? 'The attached store.cjs is the complete saved file. With one seat, two different schools were both confirmed. Correct only the boundary error in the seat decision. Preserve all comments and whitespace. Use propose_patch once with one REPLACE_FILE for store.cjs. Do not run commands.'
            : selectedSource
            ? 'The attached price.ts is the current complete source. totalPrice(6,7) must return 42 for a cart with six units priced at seven. Fix only the wrong operator. Use propose_patch once with one REPLACE_FILE for price.ts. Do not run commands.'
            : 'Fix totalPrice so the cart computes unit price times count. Use workspace_insights for price.ts, then read_file and propose_patch with exactly one REPLACE_FILE on price.ts. Only replace the plus operator with a multiply operator. Do not run commands. Finish after proposing.' })
        if (!turn.ok) return { outcome: turn.error.code }
        const completed = await result
        const audit = await agent.listAudit({ sessionId: turn.data.sessionId })
        const review = completed.id ? await window.desktopApi.codepatch.review({ patchId: completed.id }) : undefined
        const diff = review?.ok && review.data.files.length === 1 ? review.data.files[0] : undefined
        if (science) {
          const exact = selectedSource.replace('count.get(id).n <= capacity','count.get(id).n < capacity')
          const clean = (s:string) => s.replaceAll('\r\n','\n').trimEnd()
          return {outcome:completed.outcome, timings, example:'fair',
            auditAvailable:audit.ok, mapped:audit.ok && audit.data.events.some(e=>e.type==='map.refresh'),
            reviewStatus:review?.ok ? review.data.issues.map(i=>i.code) : ['missing'],
            reviewMessages:diff?.review?.map(i=>i.severity) ?? [],
            proposed:!!review?.ok && review.data.clean && diff?.path===sourceName && diff.change==='modify'
              && clean(diff.before)===clean(selectedSource) && clean(diff.after)===clean(exact)}
        }
        const expected = 'export function totalPrice(price: number, count: number) { return price * count }'
        const normalize = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*([():,*{};+])\s*/g, '$1').replace(/;}/g, '}').trim()
        return { outcome: completed.outcome, timings, http: completed.error?.match(/\b[45]\d\d\b/)?.[0],
          reviewStatus: !review ? 'missing' : review.ok ? review.data.issues.map(issue => issue.code) : review.error.code,
          fileMatch: diff?.path === 'price.ts', op: diff?.change, size: diff?.after.length,
          hasSource: !!diff && normalize(diff.before) === normalize(expected.replace('*', '+')),
          product: !!diff && /\breturn\s+price\s*\*\s*count\b/.test(diff.after),
          reviewMessages: diff?.review?.map(issue => issue.severity) ?? [],
          readyForReview: completed.outcome === 'completed' && !!diff,
          failure: completed.error?.match(/(?:\b[45]\d\d\b|network|fetch|failed|unknown|provider|configuration|incomplete|stream|credential|unauthori[sz]ed|tool|timeout|could not|invalid|malformed|available|model|error|unsupported|rate limit|aborted|authenticat\w*|rejected|prohibited|forbidden|permission)+/gi)?.join(' '),
          events: audit.ok ? audit.data.events.map(e => e.type) : [],
          auditAvailable: audit.ok, mapped: audit.ok && audit.data.events.some(e => e.type === 'map.refresh'),
          proposed: !!review?.ok && review.data.clean && diff?.path === 'price.ts' && diff.change === 'modify'
            && normalize(diff.before) === normalize(expected.replace('*', '+')) && normalize(diff.after) === normalize(expected) }
      }, { modelRef, reasoning, selectedSource, sourceName, science })
      console.log('Live scoped agent receipt', JSON.stringify({ ...receipt, durationMs: Date.now() - started }))
      expect(receipt).toMatchObject({
        outcome: 'completed', auditAvailable: true, mapped: !selectedSource, proposed: true,
        reviewStatus: [], reviewMessages: []
      })
      if (selectedSource) expect(receipt).toMatchObject({timings:{focused:true, requests:1, mapMs:0}})
      if (science) expect(await readFile(join(workspace,sourceName),'utf8')).toBe(selectedSource)
      else expect(await readFile(join(workspace, 'price.ts'), 'utf8')).toContain('price + count')
      return
    }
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
  } finally {
    await closeApp(running)
    if (process.env.SXCLAW_LIVE_AGENT_MAP === '1') await rm(workspace, { recursive: true, force: true, maxRetries: 4 })
  }
})
