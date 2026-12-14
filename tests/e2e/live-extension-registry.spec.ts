import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, makeFixtureRepo, openFolder } from './harness'

test('live Open VSX marketplace shows documentation and downloads a checksum-reviewed theme', async ({}, info) => {
  test.skip(process.env.SXCLAW_LIVE_EXTENSION_REGISTRY !== '1', 'Explicit live Open VSX qualification requires SXCLAW_LIVE_EXTENSION_REGISTRY=1.')
  test.setTimeout(240_000)
  const workspace = await makeFixtureRepo()
  const running = await launchApp()
  const {page} = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page,workspace)
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    await page.getByRole('button',{name:'Extensions Marketplace',exact:true}).click()
    const market = page.locator('.code-marketplace')
    await market.locator('.code-market-search input').fill('dracula')
    await market.locator('.code-market-search input').press('Enter')
    await market.locator('.code-market-row').filter({hasText:'dracula-theme.theme-dracula'}).click({timeout:30000})
    const detail=market.locator('.code-market-detail')
    await expect(detail.locator('.code-market-markdown')).toContainText('Dracula',{timeout:30000})
    await detail.getByRole('button',{name:'Review install',exact:true}).click()
    const review=market.locator('.code-market-review')
    await expect(review).toBeVisible({timeout:90000})
    await expect(review).toContainText('SHA-256 provided by the registry')
    const reviewText=await review.innerText()
    await review.getByRole('button',{name:'Confirm install',exact:true}).click()
    await expect(market.getByText(/Installed dracula-theme\.theme-dracula@/)).toBeVisible({timeout:40000})
    await page.screenshot({path:info.outputPath('live-registry-install.png')})
    const python=await page.evaluate(() => window.desktopApi.extensions.catalogDetail({namespace:'ms-python',name:'python',version:null}))
    expect(python.ok).toBe(true)
    if (!python.ok) throw new Error(python.error.message)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    const runtimeReview=await page.evaluate(version => window.desktopApi.extensions.reviewRegistryInstall({namespace:'ms-python',name:'python',version}),python.data.version)
    if (!runtimeReview.ok) throw new Error(runtimeReview.error.message)
    expect(runtimeReview.data.tier).toBe('runtime')
    const installed = await page.evaluate(token => window.desktopApi.extensions.installReviewed({token}),runtimeReview.data.token)
    expect(installed.ok && 'runtimeInstalled' in installed.data).toBe(true)
    expect(await page.evaluate(() => window.desktopApi.extensions.tool({action:'list'}).then(rows => rows.some(row => row.id === 'ms-python.python')))).toBe(true)
    await info.attach('live-registry',{body:JSON.stringify({reviewText,python:runtimeReview},null,2),contentType:'application/json'})
  } finally {await closeApp(running)}
})

test('packaged marketplace browses the full platform index past 10,000 and returns to ranked search',async({},info)=>{
  test.skip(process.env.SXCLAW_LIVE_EXTENSION_REGISTRY!=='1','Explicit network test')
  test.setTimeout(180000)
  const workspace=await makeFixtureRepo()
  const running=await launchApp()
  const {page}=running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,workspace)
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    await page.getByRole('button',{name:'Extensions Marketplace',exact:true}).click()
    const market=page.locator('.code-marketplace')
    const sort=market.locator('.code-market-sort button').first()
    const results=market.locator('.code-market-row')
    for(const [value,label] of [['native','Native packages for this PC'],['universal','Universal packages'],['downloads','Popular']] as const){
      await sort.click()
      await page.locator('[role=option][data-value="'+value+'"]').click()
      if(value!=='downloads')await expect(sort).toContainText(label)
      await expect(results.first()).toBeVisible({timeout:25000})
      await expect(market.getByRole('alert')).toHaveCount(0)
      await market.locator('.code-market-load-more').click()
      await expect(market.locator('.code-market-load-more')).toBeEnabled({timeout:25000})
      await page.screenshot({path:info.outputPath(value+'.png')})
    }
    const deep=await page.evaluate(()=>window.desktopApi.extensions.search({
      query:'',offset:12000,limit:24,sortBy:'universal',category:null
    }))
    if(!deep.ok)throw Error(deep.error.message)
    expect(deep.data.results).toHaveLength(24)
    expect(deep.data.offset).toBe(12000)
    expect(deep.data.total).toBeGreaterThan(12024)
    await info.attach('registry-page',{body:JSON.stringify(deep.data),contentType:'application/json'})
  }finally{await closeApp(running)}
})

test('future API shows a prior version for manual review and never auto-installs', async ({}, info) => {
  test.skip(process.env.SXCLAW_QA_VERSION_HINT !== '1', 'Explicit Windows host 1.143 registry qualification')
  test.setTimeout(210000)
  const workspace = await makeFixtureRepo()
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    await page.getByRole('button', { name:'Extensions Marketplace', exact:true }).click()
    const market = page.locator('.code-marketplace')
    const search = market.locator('.code-market-search input')
    await search.fill('vscode-mq')
    await search.press('Enter')
    await market.locator('.code-market-row').filter({hasText:'harehare.vscode-mq'}).click({timeout:30000})
    const detail = market.locator('.code-market-detail')
    const versions = detail.locator('.code-market-buy label button').first()
    const choose = async (version: string) => {
      await versions.click({timeout:30000})
      await page.locator('[role=option][data-value="'+version+'"]').click()
      await expect(versions).toContainText(version, {timeout:30000})
    }
    await choose('0.11.1')
    const review = detail.getByRole('button', {name:'Review install', exact:true})
    await review.click()
    await expect(detail.getByRole('alert')).toContainText('review 0.10.0', {timeout:60000})
    await page.screenshot({ path:info.outputPath('version-hint.png') })
    await choose('0.10.0')
    await expect(detail.getByRole('alert')).toHaveCount(0)
    await review.click()
    await expect(market.locator('.code-runtime-check')).toContainText('Version matches', {timeout:60000})
    await expect(market.locator('.code-market-review')).toContainText('SHA-256 provided by the registry')
    await page.screenshot({ path:info.outputPath('manual-review.png') })
    expect(await page.evaluate(() => window.desktopApi.extensions.tool({action:'list'}).then(rows =>
      rows.some(row => row.id === 'harehare.vscode-mq')))).toBe(false)
  } finally { await closeApp(running) }
})
