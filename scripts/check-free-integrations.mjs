/** Smoke test for the built Electron app. Uses only a disposable offline profile. */
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { _electron as electron } from 'playwright'

const root = resolve(import.meta.dirname, '..')
const workspace = await mkdtemp(join(tmpdir(), 'sx-int-work-'))
const profile = await mkdtemp(join(tmpdir(), 'sx-int-profile-'))
await writeFile(join(workspace, 'README.md'), 'SXCLAW integration smoke test')
await writeFile(
  join(workspace, 'server.cjs'),
  [
    "require('node:readline').createInterface({input:process.stdin}).on('line',line=>{",
    ' const {id,method,params}=JSON.parse(line);if(id===undefined)return',
    " const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'Local',version:'1'}}:",
    " method==='tools/list'?{tools:[{name:'check_status',annotations:{readOnlyHint:true},inputSchema:{type:'object'}}]}:",
    " method==='tools/call'?{content:[{type:'text',text:'Local MCP responsive'}]}:{}",
    " console.log(JSON.stringify({jsonrpc:'2.0',id,result}))",
    '})'
  ].join('\n')
)
const app = await electron.launch({
  executablePath: join(
    root,
    'node_modules',
    'electron',
    'dist',
    process.platform === 'win32' ? 'electron.exe' : 'electron'
  ),
  args: ['--user-data-dir=' + profile, root],
  env: { ...process.env, OPENASSIST_E2E: '1', OPENASSIST_E2E_WORKSPACE: workspace },
  timeout: 60000
})
let page
try {
  page = await app.firstWindow({ timeout: 30000 })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => console.error(e.message.slice(0, 300)))
  const offline = page.getByRole('button', { name: /continue offline/i })
  await offline.or(page.locator('.app-shell')).first().waitFor({ timeout: 30000 })
  if (await offline.isVisible()) await offline.click()
  await page.locator('.app-shell').waitFor({ timeout: 30000 })
  const opened = await page.evaluate(() => window.desktopApi.workspace.choose())
  assert.equal(opened.ok, true)
  assert.equal(opened.data.workspace.path, workspace)
  assert.equal(
    (await page.evaluate(() => window.desktopApi.workspace.trustSet({ trust: 'trusted' }))).ok,
    true
  )
  const button = (name) => page.getByRole('button', { name, exact: true })
  const rail = name => page.locator('.icon-rail').getByRole('button',{name, exact:true})
  await rail('Computer Use').click()
  assert.equal(await page.locator('.sx-int-entry:visible').count(),0)
  await rail('Computer').click()
  await page.getByText('Skills', { exact: true }).first().click()
  assert.equal(await page.locator('.sx-int-entry:visible').count(),0)
  await rail('Chat').click()
  const manage=page.locator('.chat-header').getByRole('button',{name:'MCP & plugins'})
  await manage.waitFor()
  if (process.argv[2]) await page.locator('.chat-header').screenshot({ path:process.argv[2]+'.header.png' })
  await manage.click()
  await button('Add starter').click()
  await page.getByRole('checkbox', { name: 'read_readme', checked: false }).click()
  await page.getByRole('checkbox', { name: 'read_readme', checked: true }).waitFor()
  await button('Ping').click()
  await page.getByText('Server responded.').waitFor()
  await button('Try tool').click()
  // Replace only the test app's native confirmation UI and check the exact request.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async (_win, opts) => ({
      response: opts.message === 'Allow docs / read_readme?' ? 1 : 0,
      checkboxChecked: false
    })
  })
  await button('Review request').click()
  await page.locator('.sx-int pre').filter({ hasText: 'SXCLAW integration smoke test' }).waitFor()
  if (process.argv[2]) await page.locator('.sx-int').screenshot({ path: process.argv[2] })
  await button('Activity').click()
  await page.getByText('Completed', { exact: true }).first().waitFor()
  await button('Servers').click()
  await button('Disable').click()
  await button('Enable').waitFor()
  await app.evaluate(
    ({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
      dialog.showMessageBox = async (_win, opts) => ({
        response: opts.message === 'Import Project review?' ? 1 : 0,
        checkboxChecked: false
      })
    },
    join(root, 'examples', 'sxclaw-review')
  )
  await button('Plugins').click()
  await button('Import folder').click()
  await button('/review:release').waitFor()
  await button('Enable').click()
  await page.getByRole('checkbox', { name: 'regressions', checked: true }).click()
  await page.getByRole('checkbox', { name: 'regressions', checked: false }).waitFor()
  await button('Close integrations').click()
  await page.locator('.sx-int-entry').click()
  await button('Plugins').click()
  await page.getByRole('checkbox', { name: 'regressions', checked: false }).waitFor()
  await page.getByText('Before you share a build', { exact: true }).waitFor()
  await button('Disable').click()
  await button('Enable').waitFor()
  await button('Servers').click()
  await app.evaluate(({ dialog }, exe) => {
    dialog.showMessageBox = async (_win, opts) => ({
      response:
        ['Connect Local?', 'Allow local / check_status?'].includes(opts.message) &&
        opts.detail.includes(JSON.stringify(exe))
          ? 1
          : 0,
      checkboxChecked: false
    })
  }, process.execPath)
  await button('Custom server').click()
  await page.getByLabel('Server ID', { exact: true }).fill('local')
  await page.getByLabel('Display name', { exact: true }).fill('Local')
  await page.getByLabel('Absolute executable path').fill(process.execPath)
  await page.getByLabel('Arguments · one per line').fill('server.cjs')
  await button('Save server').click()
  await button('Connect').click()
  await page.getByRole('checkbox', { name: 'check_status', checked: false }).click()
  await page.getByRole('checkbox', { name: 'check_status', checked: true }).waitFor()
  await button('Try tool').click()
  await button('Review request').click()
  await page.locator('.sx-int pre').filter({ hasText: 'Local MCP responsive' }).waitFor()
  await button('Disconnect').click()
  await button('Connect').waitFor()
  await button('Close integrations').click()
  console.log(
    'PASS • isolated Chat header → Docs → consent → README → Activity → disable → plugin import → settings → disable → stdio server → tool → disconnect'
  )
} catch (e) {
  if (page)
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-850)
    )
  throw e
} finally {
  await app.close()
  for (const folder of [workspace, profile])
    await rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 })
}
