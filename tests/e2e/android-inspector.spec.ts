import { pickDropdown } from './custom-select'
import { execFileSync } from 'node:child_process'
import { expect, test } from 'playwright/test'
import { cp, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('inspect an installed XML layout, then inspect and operate its Compose preview', async ({}, info) => {
  const serial = process.env.SXCLAW_INSPECT_EMULATOR
  const sdk = process.env.ANDROID_HOME
  test.skip(!serial || !sdk, 'Requires an emulator with the OrderCounter debug build installed')
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(),'SX inspector '))
  await cp('examples/phase3/OrderCounter',root,{recursive:true})
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root,ANDROID_HOME:sdk,ANDROID_SDK_ROOT:sdk}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    const close = page.locator('.trustflow-dialog').getByRole('button', {name:'Close',exact:true})
    await page.addLocatorHandler(close, () => close.click())
    await page.getByRole('button',{name:'Android',exact:true}).click()
    await page.getByRole('button',{name:'List devices',exact:true}).click({timeout:45_000})
    const device = page.locator('.code-android-device').filter({hasText:serial!})
    await device.click({timeout:45_000})
    const preview = page.locator('.code-device-preview').first()
    await preview.locator('.sx-emulator-controls summary').click()
    const comparison = process.env.SXCLAW_COMPARISON_EMULATOR
    if (comparison) await pickDropdown(page.getByLabel('Compare with another device', { exact: true }), comparison)
    const id = preview.getByLabel('Debug application ID')
    await id.fill('com.sxclaw.sample')
    const click = (name: string) => preview.getByRole('button',{name,exact:true}).click({timeout:40_000})
    const inspector = preview.getByRole('dialog',{name:'Layout inspector'})
    const inspect = async () => {
      await click('Inspect layout')
      await expect(inspector).toBeVisible({timeout:35_000})
    }
    await click('Launch installed app')
    const profile = page.getByRole('dialog',{name:'App performance'})
    if (process.env.SXCLAW_BATTERY_QA === '1') {
      const powerLab = process.env.SXCLAW_POWER_LAB === '1'
      if (powerLab) {
        await id.fill('com.sxclaw.qa.powerlab')
        await click('Launch installed app')
        await expect(preview.locator('img[data-input="true"]')).toBeVisible({timeout:30_000})
      }
      const measure = comparison ? 'Compare app performance' : 'Measure app performance'
      await click(measure)
      const panel = profile.getByRole('region',{name:'Battery usage'})
      await expect(panel).toContainText('Simulated device',{timeout:50_000})
      await expect(panel.locator('article').first()).toContainText('On battery')
      await expect(panel.locator('article').first()).toContainText('mAh')
      const counters = () => profile.locator('tbody tr td:first-of-type').allTextContents()
      const idle = await counters()
      await panel.getByRole('button',{name:'Set baseline'}).click()
      await expect(panel).toContainText('Waiting for time on battery')
      await profile.getByRole('button',{name:'Close'}).click()
      if (powerLab) {
        await preview.locator('img[data-input="true"]').click({timeout:30_000})
        // Give Android a discharge interval for this bounded 30-second workload.
        await new Promise(resolve=>setTimeout(resolve,10_000))
      }
      await click(measure)
      await expect(panel.locator('article').first()).toContainText(/mAh over .* on battery/u,{timeout:50_000})
      await panel.screenshot({path:info.outputPath('battery.png')})
      if (powerLab) {
        const trends = profile.getByRole('region',{name:'Performance trends'})
        await expect(trends).toContainText('2 / 24 samples')
        await expect(trends).toContainText('Java heap growth first')
        await trends.screenshot({path:info.outputPath('trends.png')})
        const loaded = await counters()
        console.log('PowerLab idle and loaded',JSON.stringify({idle,loaded}))
        await profile.screenshot({path:info.outputPath('load.png')})
        expect(parseFloat(loaded[1]!)).toBeGreaterThan(parseFloat(idle[1]!)+8)
        expect(parseFloat(loaded[0]!)).toBeGreaterThan(parseFloat(idle[0]!))
        if (!comparison) {
          await profile.getByRole('button',{name:'Record 6 samples'}).click()
          await expect(trends).toContainText('8 / 24 samples',{timeout:95000})
          await trends.screenshot({path:info.outputPath('series.png')})
          await profile.getByRole('button',{name:'Record 6 samples'}).click()
          await profile.getByRole('button',{name:'Stop sampling'}).click()
          await expect(trends).toContainText('9 / 24 samples',{timeout:30000})
          await trends.getByRole('button',{name:'Clear history'}).click()
          await expect(trends).toHaveCount(0)
        }
      }
      await panel.getByRole('button',{name:'Clear baseline'}).click()
      await expect(panel.getByRole('button',{name:'Set baseline'})).toBeVisible()
      await profile.getByRole('button',{name:'Close'}).click()
      if (powerLab) {
        await id.fill('com.sxclaw.sample')
        await click('Launch installed app')
      }
    }
    if (comparison) {
      const tests = preview.locator('.sx-pair-tests')
      await click('Test on both emulators')
      await expect(tests.getByRole('button',{name:'Review and run tests'})).toBeEnabled()
      if (process.env.SXCLAW_QA_ANDROID_PAIR === '1') {
        const adb = join(sdk!, 'platform-tools','adb.exe')
        for (const [device, name] of [['emulator-5584','AstraWarehouse'],['emulator-5586','AstraCompact']] as const) {
          const avd = execFileSync(adb,['-s',device,'emu','avd','name'],{encoding:'utf8',timeout:10_000})
          expect(avd.trim().split(/\s+/u)[0]).toBe(name)
        }
        await running.app.evaluate(({dialog})=>{
          const original=dialog.showMessageBox
          dialog.showMessageBox = (async (...args:unknown[])=>{
            const options = args.at(-1) as {message?:string;detail?:string}
            const exact = ['emulator-5584','emulator-5586'].map(device=>device+' · com.sxclaw.sample.test/android.test.InstrumentationTestRunner').join('\n')
            if (options.message !== 'Run Android tests for com.sxclaw.sample?' ||
              !options.detail?.startsWith(exact+'\n\nAll installed tests\n')) return {response:0,checkboxChecked:false}
            dialog.showMessageBox=original
            return {response:1,checkboxChecked:false}
          }) as typeof original
        })
        await tests.getByRole('button',{name:'Review and run tests'}).click()
        await expect(tests.locator('details summary')).toHaveCount(2,{timeout:100_000})
        await expect(tests.locator('details summary').filter({hasText:'Passed'})).toHaveCount(2)
        for (const details of await tests.locator('details').all()) {
          await expect(details).toContainText('OK (2 tests)')
        }
        await tests.screenshot({path:info.outputPath('pair.png')})
        // Instrumentation closes the target before returning to the launcher.
        for (const device of ['emulator-5584','emulator-5586'])
          execFileSync(adb,['-s',device,'shell','am','start','-W','-n','com.sxclaw.sample/.MainActivity'],{timeout:30_000})
      }
      await tests.getByRole('button',{name:'Close'}).click()
      await click('Compare app performance')
      await expect(profile).toContainText('2 of 2 measured',{timeout:45_000})
      await expect(profile.locator('tbody tr').first()).not.toContainText('—')
      await expect(profile.locator('tbody tr').nth(1)).not.toContainText('—')
      const pairTrends=profile.getByRole('region',{name:'Performance trends'})
      await expect(pairTrends.locator('article')).toHaveCount(2)
      await profile.getByRole('button',{name:'Measure again'}).click()
      await expect(pairTrends.locator('article').filter({hasText:'2 / 24 samples'})).toHaveCount(2,{timeout:45_000})
      await pairTrends.screenshot({path:info.outputPath('paired-trends.png')})
      await profile.screenshot({path:info.outputPath('performance.png')})
      await profile.getByRole('button',{name:'Close'}).click()
    }
    await inspect()
    await inspector.getByRole('searchbox').fill('id/hello')
    await expect(inspector.getByRole('article')).toContainText('com.sxclaw.sample:id/hello')
    await expect(inspector.getByRole('article')).toContainText('android.widget.TextView')
    await inspector.screenshot({path:info.outputPath('xml.png')})
    await click('Exit')
    await preview.getByLabel('Compose function').fill('com.sxclaw.sample.OrderKt.OrderCounter')
    await click('Run Compose preview')
    await inspect()
    await expect(inspector).toContainText('Orders 0')
    const map = inspector.locator('.sx-inspector-map')
    await map.click()
    await expect(inspector.getByRole('article')).toContainText('Orders 0')
    await click('Exit')
    await expect(preview.locator('.code-device-preview-screen img')).toBeVisible()
    const image = preview.locator('img[data-input="true"]')
    await image.click({timeout:40_000})
    await inspect()
    await expect(inspector).toContainText('Orders 1')
    await inspector.getByRole('searchbox').fill('Orders 1')
    await inspector.screenshot({path:info.outputPath('compose.png')})
    await page.keyboard.press('Escape')
    await expect(inspector).toHaveCount(0)
    if (process.env.SXCLAW_INSPECT_DEFECT === '1') {
      await id.fill('org.sxclaw.warehouse.free.east')
      await expect(inspector).toHaveCount(0)
      await click('Launch installed app')
      await inspect()
      await click('Show layout warnings')
      await expect(inspector.getByRole('article')).toContainText('Visible target under 48 dp')
      await expect(inspector.getByRole('article')).toContainText('Check the accessible label')
      await inspector.screenshot({path:info.outputPath('warning.png')})
      await click('Exit')
      if (comparison) {
        await click('Compare app performance')
        await expect(profile).toContainText('1 of 2 measured',{timeout:45_000})
        await expect(profile.getByRole('alert')).toContainText(comparison)
        await expect(profile.locator('tbody tr').nth(1).locator('td').first()).not.toHaveText('—')
        await expect(profile.locator('tbody tr').nth(1).locator('td').last()).toHaveText('—')
        const history=profile.getByRole('region',{name:'Performance trends'})
        await expect(history.locator('article')).toHaveCount(1)
        await expect(history).toContainText('1 / 24 samples')
        await expect(history).toContainText(serial!)
        await profile.screenshot({path:info.outputPath('isolation.png')})
      }
    }
  } catch (error) {
    console.log((await page.locator('.sx-profile-dialog').allTextContents()).join(' ').slice(-500))
    console.log((await page.locator('.sx-emulator-controls').allTextContents()).join(' ').slice(-700))
    console.log((await page.locator('.sx-inspector').allTextContents()).join(' ').slice(-700))
    throw error
  } finally { await closeApp(running) }
})
