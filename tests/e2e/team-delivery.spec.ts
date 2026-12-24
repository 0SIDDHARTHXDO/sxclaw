import { pickDropdown } from './custom-select'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile, readFile, mkdtemp, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PNG } from 'pngjs'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('a text-only operator delegates real media and writing workers in Computer Use and verifies the delivery', async () => {
  test.setTimeout(180000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-team-chat-'))
  const source = join(root, 'poster.png')
  const image = new PNG({ width: 160, height: 80 })
  image.data.fill(255)
  await writeFile(source, PNG.sync.write(image))
  const job = [
    {
      id: 'poster',
      kind: 'photo',
      instruction: 'Resize the test photo',
      source: 'product',
      width: 80,
      height: 40
    },
    { id: 'mail', kind: 'draft', instruction: 'Write launch email copy' },
    { id: 'check', kind: 'review', instruction: 'Check the delivery evidence', after: ['poster', 'mail'] }
  ]
  const advisers = new Set<string>()
  let handedOff = false
  let numericTurns = 0
  const learnedChecks:boolean[] = []
  let receivedHealth = false
  const strategies = new Set<string>()
  const privateMarker = 'SXCLAW_CANARY_PRIVATE_824'
  let leaked = false, batchCalls = 0, verifiedTotal = false
  let corrected = false
  let workers = 0,
    visionFrames = 0,
    startupChecks = 0,
    calls = 0,
    receipt = ''
  const api = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url?.endsWith('/models')) {
      res.end(JSON.stringify({ data: [{ id: 'fixture-text' }] }))
      return
    }
    if (!req.url?.endsWith('/chat/completions')) {
      res.writeHead(404)
      res.end()
      return
    }
    let raw = ''
    for await (const chunk of req) raw += chunk.toString()
    leaked ||= raw.includes(privateMarker)
    const r = JSON.parse(raw)
    const content = r.messages.at(-1)?.content,
      system = r.messages[0]?.content
    const text = (value: string) =>
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: value }, finish_reason: 'stop' }]
        })
      )
    if (r.tools?.some((t: { function: { name: string } }) => t.function.name === 'report_probe')) {
      startupChecks++
      if (Array.isArray(content)) visionFrames++
      res.writeHead(400)
      res.end('{"error":"native tools unavailable"}')
      return
    }
    if (Array.isArray(content)) {
      visionFrames++
      res.writeHead(400)
      res.end('{"error":"images unavailable"}')
      return
    }
    if (typeof content === 'string' && content.includes('same values: ')) {
      text(content.slice(content.indexOf('{')))
      return
    }
    if (typeof system === 'string' && system.includes('worker. Produce a standalone')) {
      workers++
      text(
        system.includes('review worker')
          ? 'Photo dimensions and email draft checked.'
          : 'Product launch email for client review.'
      )
      return
    }
    const role = typeof system === 'string' && system.match(/^You are the SXCLAW (Planner|Reviewer)/)?.[1]
    if (role) {
      advisers.add(role)
      text(
        JSON.stringify({
          notes: [role === 'Planner' ? 'Create the poster first.' : 'Check dimensions before export.']
        })
      )
      return
    }
    if (typeof system === 'string' && system.includes('Return one JSON object')) {
      if (raw.includes('Audit CSV files then audit logs')) {
        if (batchCalls === 5) verifiedTotal = raw.replaceAll('\\', '').includes('"result":13')
        const check = { reasoning:'Check the selected data',expected_state:{summary:'Verify counts',predicates:[]} }
        const next = [
          {name:'audit_batch',arguments:check},
          {name:'task_complete',arguments:{summary:'File counts ready'}},
          {name:'audit_batch',arguments:check},
          {name:'task_complete',arguments:{summary:'Log counts ready'}},
          {name:'calculate',arguments:{...check,operation:'sum',from_goals:[1,2],metric:'files'}},
          {name:'task_complete',arguments:{summary:'13 files in total.'}}
        ][batchCalls++]
        text(JSON.stringify(next ?? {name:'task_failed',arguments:{reason:'Extra call'}}))
        return
      }
      if (system.includes('Take the shortest safe route')) strategies.add('fast')
      if (system.includes('Consider dependencies and failure cases')) strategies.add('ultra')
      if (raw.includes('Run a PC health check. Explain any issues')) {
        const observed = raw.includes('cpuBusyPercent')
        if (observed) receivedHealth = true
        text(JSON.stringify(observed
          ? {name:'task_complete',arguments:{summary:'Health sample received. No changes made.',reasoning:'Read the actual results'}}
          : {name:'desktop_diagnostics',arguments:{topic:'health',reasoning:'Read the health sample',
              expected_state:{summary:'PC health overview',predicates:[]}}}))
        return
      }
      if (raw.includes('statistical summary locally')) {
        learnedChecks.push(system.includes('An earlier verified task used calculate'))
        ++numericTurns
        corrected ||= raw.includes('Check for omitted or changed numbers')
        const args = {
          operation:'summary',values:numericTurns === 1 ? [6,7,-1] : [6,7,-1,6],
          reasoning:'Check the values in the task',expected_state:{summary:'Use local arithmetic',predicates:[]}
        }
        text(JSON.stringify(numericTurns % 2 === 1
          ? {name:'calculate',arguments:args}
          : {name:'task_complete',arguments:{summary:numericTurns === 2 ? 'Incomplete sample' : 'All values checked',reasoning:'Inspect the result'}}))
        return
      }
      handedOff ||=
        raw.includes('Create the poster first.') && raw.includes('Check dimensions before export.')
      calls++
      const found = r.messages.find(
        (m: { content: unknown }) =>
          typeof m.content === 'string' && m.content.includes('"workers":') && m.content.includes('"folder":')
      )
      if (found) {
        receipt = found.content
        text(
          JSON.stringify({
            name: 'task_complete',
            arguments: {
              summary: 'Verified team delivery saved.',
              reasoning: 'Worker receipts are available.'
            }
          })
        )
      } else
        text(
          JSON.stringify({
            name: 'team_work',
            arguments: {
              operation: 'start',
              tasks: job,
              reasoning: 'Create the requested artifacts',
              expected_state: { summary: 'Delivered', predicates: [] }
            }
          })
        )
      return
    }
    text('OK')
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const address = api.address()
  if (typeof address === 'string' || !address) throw Error('No fixture port')
  const running = await launchApp()
  try {
    await running.app.evaluate(
      ({ dialog, app }, { root, source }) => {
        app.setPath('documents', root)
        Object.defineProperty(dialog, 'showOpenDialog', {
          configurable: true,
          value: async () => ({ canceled: false, filePaths: [source] })
        })
      },
      { root, source }
    )
    const page = running.page
    await enterApp(page)
    await page
      .locator('.composer-toolbar')
      .getByRole('button', { name: 'Set up a model', exact: true })
      .click()
    const library = page.locator('.model-setup-dialog')
    await library.getByRole('button', { name: 'Local API', exact: true }).click()
    const form = page.locator('.provider-connection')
    await form.getByLabel('Display name', { exact: true }).fill('Team test')
    await form.getByLabel('Base URL', { exact: true }).fill('http://127.0.0.1:' + address.port + '/v1')
    await form.getByLabel(/Default model/).fill('fixture-text')
    await form.getByRole('button', { name: 'Save securely' }).click()
    await library.getByRole('button', { name: 'Close model setup' }).click()
    await page.getByRole('button', { name: 'Computer Use', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Desktop task' })
    await panel.getByRole('checkbox', { name: /Work in the background/ }).check()
    await page.locator('.op-toolbar').getByRole('button', {name:'Model', exact:true}).click()
    await page.getByRole('option').filter({hasText:'fixture-text'}).first().click()
    await expect(page.locator('.op-toolbar .ap-select-value')).toContainText('fixture-text')
    await panel.getByText('More settings', { exact: true }).click()
    await panel.getByText('Limits & instructions', { exact: true }).click()
    await pickDropdown(panel.getByLabel('Approvals'), '1')
    const draft = page.locator('.op-composer textarea')
    await draft.fill('Prepare a daily checklist')
    await panel.locator('.op-schedule summary').click()
    await panel.getByRole('checkbox',{name:'Repeat daily'}).check()
    const next = new Date(Date.now()+12*3600000)
    await panel.locator('input[type=time]').fill([next.getHours(),next.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':'))
    await panel.getByRole('button',{name:'Schedule text task'}).click()
    await expect(panel.locator('.op-schedule')).toContainText('Saved. Manage this brief')
    await panel.locator('.op-schedule summary').click()
    await page.getByRole('button', { name: 'Agent team' }).click()
    await draft.fill(
      'Resize my selected poster to 80 by 40, write launch email copy and review both using a team.'
    )
    await draft.press('Enter')
    const confirm = page.locator('.approval-actions .primary-button')
    await expect(page.locator('.approval-preview')).toContainText('Two additional requests')
    expect(advisers.size).toBe(0)
    // Count only Computer Use traffic, independently of provider setup.
    startupChecks = 0
    visionFrames = 0
    await confirm.click()
    await expect(panel.locator('.op-brief')).toHaveCount(2)
    await expect(panel.locator('.op-brief').first()).toContainText('Create the poster first.')
    await expect(panel.locator('.op-brief').last()).toContainText('Check dimensions before export.')
    await expect.poll(() => ['SXCLAW','plume'].every(marker =>
      running.app.windows().some(win => win.url().startsWith('data:text/html') && win.url().includes(marker))
    )).toBe(true)
    const overlay = running.app
      .windows()
      .find((win) => win.url().startsWith('data:text/html') && win.url().includes('SXCLAW'))
    const pointer = running.app
      .windows()
      .find((win) => win.url().startsWith('data:text/html') && win.url().includes('plume'))
    expect(overlay && pointer).toBeTruthy()
    await expect(overlay!.locator('#crew')).toContainText(/Operator/)
    await expect(overlay!.locator('kbd')).toHaveText('F4 to stop')
    await expect(overlay!.locator('#goals')).toBeEmpty()
    await expect(overlay!.locator('main')).not.toContainText(/\d+\s*\/\s*40/)
    await page.screenshot({path:test.info().outputPath('team-approval.png')})
    const flames = pointer!.locator('svg .flame')
    await expect(flames).toHaveCount(2)
    await pointer!.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(flames.first()).toHaveCSS('animation-name', 'flare')
    const poses = await flames.first().evaluate((el) => {
      const animation = el.getAnimations()[0]!
      animation.pause()
      animation.currentTime = 0
      const initial = getComputedStyle(el).transform
      animation.currentTime = 450
      return [initial, getComputedStyle(el).transform]
    })
    expect(poses[0]).not.toBe(poses[1])
    await pointer!.emulateMedia({ reducedMotion: 'reduce' })
    await expect(flames.first()).toHaveCSS('animation-name', 'none')
    expect(await overlay!.locator('body').innerText()).not.toContain('Create the poster first.')
    await overlay!.screenshot({ path: test.info().outputPath('popup.png') })
    await confirm.click()
    await expect(page.locator('.computer-chat-status')).toContainText('Verified team delivery saved', {
      timeout: 90000
    })
    expect([...advisers].sort()).toEqual(['Planner', 'Reviewer'])
    expect(handedOff).toBe(true)
    await page.getByText('Task report', { exact: true }).click()
    await expect(page.locator('.op-log pre')).toContainText('Planner · Create the poster first.')
    expect(workers).toBe(2)
    expect([...strategies]).toEqual(['fast'])
    expect(calls).toBe(2)
    // Background jobs need only the tool transport, including the initial check.
    expect(visionFrames).toBe(0)
    expect(receipt).toContain('80×40')
    const deliveries = join(root, 'SXCLAW', 'Deliveries'),
      dir = join(deliveries, (await readdir(deliveries))[0]!)
    const names = await readdir(dir)
    expect(await readFile(join(dir, names.find((n) => n.startsWith('mail-'))!), 'utf8')).toContain(
      'Product launch'
    )
    expect(await readFile(join(dir, names.find((n) => n.startsWith('check-'))!), 'utf8')).toContain('checked')
    const workspace = page.locator('.operator-space')
    await workspace.getByRole('button',{name:'New task',exact:true}).click()
    await workspace.getByRole('button',{name:'Agent team'}).click()
    await workspace.getByRole('button',{name:'More tasks'}).click()
    await workspace.getByRole('button',{name:'Analyse data'}).click()
    await draft.fill((await draft.inputValue())+'6, -1, 7, 6')
    await draft.press('Enter')
    await confirm.click()
    const status=page.locator('.computer-chat-status')
    await expect(status).toContainText('All values checked',{timeout:50000})
    await expect(status).toContainText('median 6')
    await expect(status).toContainText('sum 18')
    await expect(status).not.toContainText('Incomplete sample')
    expect(corrected).toBe(true)
    expect(numericTurns).toBe(4)
    await page.screenshot({animations:'disabled',path:test.info().outputPath('verified-data.png')})
    await expect(workspace.locator('.op-info')).toContainText('Saved tool names only')
    for (const learning of [true,false]) {
      await workspace.getByRole('button',{name:'New task',exact:true}).click()
      await workspace.getByRole('button',{name:'Analyse data'}).click()
      await panel.getByText('More settings', {exact:true}).click()
      await panel.getByRole('checkbox',{name:/Learn from verified tasks/}).setChecked(learning)
      await draft.fill((await draft.inputValue())+'6, -1, 7, 6')
      await draft.press('Enter')
      await confirm.click()
      await expect(status).toContainText('All values checked',{timeout:50000})
      expect(learnedChecks.at(-1)).toBe(learning)
      if (learning) await expect(workspace.locator('.op-info')).toContainText('2/2 runs succeeded')
      else await expect(workspace.locator('.op-info')).toHaveCount(0)
    }
    await workspace.getByRole('button',{name:'New task',exact:true}).click()
    await panel.getByRole('button',{name:'Ultra',exact:true}).click()
    await workspace.getByRole('button',{name:'Check my PC'}).click()
    await draft.press('Enter')
    await expect(page.locator('.approval-preview')).toContainText('Isolated background workers')
    await confirm.click()
    await expect(status).toContainText('Health sample received',{timeout:70000})
    expect(receivedHealth).toBe(true)
    expect([...strategies]).toEqual(['fast', 'ultra'])
    expect(visionFrames).toBe(0)
    expect(startupChecks).toBe(1)
    await page.screenshot({animations:'disabled',path:test.info().outputPath('health.png')})
    // Exercise every file slot in the packaged app and prove that contents
    // and names never enter the provider's request, including the next goal.
    const paths: string[] = []
    for (let file = 0; file < 12; file++) {
      const path = join(root, privateMarker + file + (file % 2 ? '.tsv' : '.csv'))
      const sep = file % 2 ? '\t' : ','
      const rows = Array.from({length:25000}, (_, i) => {
        const id = file === 11 && i === 24999 ? 0 : file * 25000 + i
        return String(id) + sep + (id === 12345 ? '' : privateMarker)
      })
      await writeFile(path, 'id' + sep + 'label\n' + rows.join('\n'))
      paths.push(path)
    }
    const logPath = join(root, privateMarker + '.log')
    await writeFile(logPath, 'INFO ok\n'.repeat(99998) + 'ERROR timeout ' + privateMarker + '\nWARN access denied\n')
    paths.push(logPath)
    await running.app.evaluate(({dialog}, files) => {
      Object.defineProperty(dialog,'showOpenDialog',{
        configurable:true,
        value: async (options:{filters?:{extensions:string[]}[]}) => ({
          canceled:false, filePaths: options.filters?.[0]?.extensions.includes('csv') ? files.slice(0,12) : files.slice(12)
        })
      })
    }, paths)
    await workspace.getByRole('button',{name:'New task',exact:true}).click()
    await draft.fill('Audit CSV files then audit logs then calculate the sum of files')
    await draft.press('Enter')
    await confirm.click()
    for (const name of ['CSV or TSV files','log files']) {
      await expect(page.locator('.approval-description')).toContainText('Check selected ' + name,{timeout:30000})
      await confirm.click()
    }
    await expect(status).toContainText('300,000 data rows',{timeout:30000})
    await expect(status).toContainText('1 repeated ID after')
    await expect(status).toContainText('1 blank cell')
    await expect(status).toContainText('1 log checked')
    await expect(status).toContainText('100,000 non-empty lines')
    await expect(status).toContainText('1 timeout')
    await expect(status).toContainText('13 files in total.')
    expect(batchCalls).toBe(6)
    expect(verifiedTotal).toBe(true)
    expect(leaked).toBe(false)
    await page.screenshot({animations:'disabled',path:test.info().outputPath('batch.png')})
  } finally {
    await closeApp(running)
    api.closeAllConnections()
    api.close()
    await rm(root, { recursive: true, force: true })
  }
})
