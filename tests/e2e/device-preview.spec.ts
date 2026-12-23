import { pickDropdown } from './custom-select'
import { expect, test, type Locator } from 'playwright/test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile } from 'node:fs/promises'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

// Existing explicitly selected fixture/AVD. No fake ADB, image or emulator state.
test('real Android device preview captures, refreshes, pauses, rotates and clears on stop', async ({}, info) => {
  const workspace = process.env.SXCLAW_REAL_FLUTTER_PROJECT
  const avd = process.env.SXCLAW_REAL_AVD
  test.skip(!workspace || !avd, 'Requires an explicit disposable Android/Flutter workspace and existing test AVD.')
  test.setTimeout(900_000)
  const sdk = process.env.SXCLAW_REAL_ANDROID_SDK
  const running = await launchApp({ env: {
    OPENASSIST_E2E_WORKSPACE: workspace!,
    ...(sdk ? { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk } : {}),
    ...(process.env.SXCLAW_REAL_AVD_HOME ? { ANDROID_AVD_HOME: process.env.SXCLAW_REAL_AVD_HOME } : {})
  } })
  const { page } = running
  let deviceSerial: string | undefined
  try {
    await enterApp(page)
    await page.evaluate(async () => { await window.desktopApi.workspace.choose() })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await enterCode(page); await openFolder(page, workspace!)
    if (!await page.locator('.code-android').isVisible()) {
      await page.getByRole('button', { name: 'Android', exact: true }).click()
    }
    const row = page.locator('.code-android-avd', { hasText: avd! })
    await expect(row).toBeVisible({ timeout: 120_000 })
    await row.getByRole('button', { name: 'Start', exact: true }).click()
    const bootDeadline = Date.now() + 420_000
    while (true) {
      const state = await row.locator('.code-android-device-state').textContent()
      const failure = page.locator('.code-android .code-tree-error')
      if (await failure.isVisible()) {
        const status = await page.evaluate(() => window.desktopApi.codeandroid.virtualStatus())
        if (status.ok) await info.attach('emulator-host', { body: JSON.stringify(status.data.host), contentType: 'application/json' })
        throw new Error((await failure.textContent())??"Emulator failed")
      }
      if (state === 'failed' || state === 'crashed') throw new Error(`Emulator ${state}: ${await row.textContent()}`)
      if (state === 'running') break
      if (Date.now() >= bootDeadline) throw new Error(`Emulator did not boot: ${await row.textContent()}`)
      await page.waitForTimeout(500)
    }
    const device = page.locator('.code-android-device', { hasText: `AVD ${avd}` })
    await expect(device).toBeVisible({ timeout: 60_000 }); await device.click()
    const serial = await page.evaluate(async name => {
      const result = await window.desktopApi.codeandroid.virtualStatus()
      if (!result.ok) throw new Error(result.error.message)
      return result.data.emulators.find(value => value.avd === name)?.serial
    }, avd!)
    expect(serial).toBeTruthy()
    deviceSerial = serial
    const flutter = page.getByRole('region', { name: 'Flutter', exact: true })
    await flutter.getByRole('button', { name: 'Check Flutter', exact: true }).click()
    await expect(flutter.getByRole('button', { name: 'Flutter project', exact: true })).toHaveAttribute('data-value', '.', { timeout: 90_000 })
    // A fresh SDK may prepare the Flutter tool before enumerating devices.
    // Status runs the version and device probes sequentially, each with a 60 s budget.
    const flutterDevice = flutter.locator('.code-android-device', { hasText: serial! })
    try {
      await expect(flutterDevice).toBeVisible({ timeout: 125_000 })
    } catch (error) {
      await info.attach('flutter-discovery', { body: await flutter.innerText(), contentType: 'text/plain' })
      throw error
    }
    await flutterDevice.click()
    await expect(flutter.getByRole('button', { name: 'Flutter run', exact: true })).toBeEnabled()
    await flutter.getByRole('button', { name: 'Flutter run', exact: true }).click()
    const runDeadline = Date.now() + 240_000
    while (true) {
      const notes = await flutter.locator('.code-android-note').allTextContents()
      const failure = notes.find(value => value.startsWith('failed'))
      if (failure) throw new Error(failure)
      if (notes.includes('started')) break
      if (Date.now() >= runDeadline) throw new Error(`Flutter did not start: ${notes.join('\n')}`)
      await page.waitForTimeout(500)
    }
    // A started Flutter daemon does not prove the app is visible: an emulator
    // system ANR can cover it. Observe the real focused Android window first.
    await expect.poll(async () => {
      const result = await promisify(execFile)('adb', ['-s', serial!, 'shell', 'dumpsys', 'window'], { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
      return result.stdout.split(/\r?\n/).find(line => line.includes('mCurrentFocus=')) ?? ''
    }, { timeout: 60_000 }).toContain('com.example.sxclaw_flutter_probe')
    // Exercise the real Flutter daemon protocol through the visible controls.
    // A running app alone does not qualify these development actions.
    await flutter.getByRole('button', { name: 'Hot reload', exact: true }).click()
    await expect(flutter.locator('.code-android-diagnostic').filter({ hasText: 'hot reload complete' })).toBeVisible({ timeout: 120_000 })
    await flutter.getByRole('button', { name: 'Hot restart', exact: true }).click()
    await expect(flutter.locator('.code-android-diagnostic').filter({ hasText: 'hot restart complete' })).toBeVisible({ timeout: 120_000 })
    await expect.poll(async () => {
      const result = await promisify(execFile)('adb', ['-s', serial!, 'shell', 'dumpsys', 'window'], { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
      return result.stdout.split(/\r?\n/).find(line => line.includes('mCurrentFocus=')) ?? ''
    }, { timeout: 60_000 }).toContain('com.example.sxclaw_flutter_probe')
    // The AVD shortcut must reveal the shared preview in Devices, not a hidden
    // image beneath host provisioning controls.
    await row.getByRole('button', { name: 'Screenshot', exact: true }).click()
    const preview = page.getByRole('region', { name: 'Device preview', exact: true })
    const image = preview.locator('img')
    await expect(image).toBeVisible({ timeout: 60_000 })
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true)
    await verifyRotations(preview)
    await preview.getByRole('button', { name: 'Auto-refresh', exact: true }).click()
    await expect(preview.getByRole('button', { name: 'Pause preview', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const first = await preview.locator('time').textContent()
    await expect.poll(() => preview.locator('time').textContent(), { timeout: 60_000 }).not.toBe(first)
    await preview.getByRole('button', { name: 'Pause preview', exact: true }).click()
    await expect(preview.getByRole('button', { name: 'Auto-refresh', exact: true })).toHaveAttribute('aria-pressed', 'false')
    // Let any in-flight capture settle, then verify Pause actually stops frames.
    await page.waitForTimeout(2_000)
    const paused = await preview.locator('time').textContent()
    await page.waitForTimeout(2_000)
    await expect(preview.locator('time')).toHaveText(paused!)
    await page.screenshot({ path: info.outputPath('real-device-preview.png') })
    await preview.screenshot({ path: info.outputPath('device-preview-panel.png') })
    const source = await image.getAttribute('src')
    expect(source).toMatch(/^data:image\/png;base64,/)
    await writeFile(info.outputPath('device-frame.png'), Buffer.from(source!.split(',')[1]!, 'base64'))
    await flutter.getByRole('button', { name: 'Stop Flutter', exact: true }).click()
    await expect.poll(async () => {
      try {
        const result = await promisify(execFile)('adb', ['-s', serial!, 'shell', 'pidof', 'com.example.sxclaw_flutter_probe'], { timeout: 15_000, windowsHide: true })
        return result.stdout.trim()
      } catch (error) {
        if ((error as { code?: number }).code === 1) return ''
        throw error
      }
    }, { timeout: 30_000 }).toBe('')
    await row.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(row.locator('.code-android-device-state')).toHaveText('stopped', { timeout: 90_000 })
    await expect(image).toHaveCount(0, { timeout: 30_000 })
    await expect(preview.getByRole('button', { name: 'Auto-refresh', exact: true })).toBeDisabled()
  } catch (error) {
    // Preserve guest evidence BEFORE the owned emulator is shut down. A failed
    // foreground assertion must remain failed, even when diagnostic collection fails.
    if (deviceSerial !== undefined) {
      const serial = deviceSerial
      await Promise.all([
        ['last-anr.txt', ['shell', 'dumpsys', 'activity', 'lastanr']],
        ['guest-events.txt', ['logcat', '-b', 'events', '-d', '-t', '3000']],
        ['guest-window.txt', ['shell', 'dumpsys', 'window']]
      ].map(async ([name, args]) => {
        try {
          const result = await promisify(execFile)('adb', ['-s', serial, ...(args as string[])], {
            timeout: 10_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024
          })
          await writeFile(info.outputPath(name as string), result.stdout)
        } catch { /* Diagnostic failure must not replace the original test failure. */ }
      }))
    }
    throw error
  } finally { await closeApp(running) }
})

async function verifyRotations(preview: Locator): Promise<void> {
  const screen = preview.locator('.code-device-preview-screen')
  const rotate = preview.getByRole('button', { name: 'Rotate preview', exact: true })
  for (const degrees of [0, 90, 180, 270]) {
    await expect(screen).toHaveAttribute('data-rotation', String(degrees))
    await expect.poll(() => screen.evaluate(host => {
      const image = host.querySelector('img')!
      if (!image.complete || !image.naturalWidth) return Infinity
      const bounds = image.getBoundingClientRect()
      const box = host.getBoundingClientRect()
      return Math.max(
        Math.abs(bounds.width - host.clientWidth),
        Math.abs(bounds.height - host.clientHeight),
        Math.abs(bounds.x + bounds.width / 2 - box.x - box.width / 2),
        Math.abs(bounds.y + bounds.height / 2 - box.y - box.height / 2)
      )
    })).toBeLessThan(2)
    await rotate.click()
  }
  await expect(screen).toHaveAttribute('data-rotation', '0')
}

test('captures the selected running Android device and fits the frame at every rotation', async ({}, info) => {
  const workspace = process.env.SXCLAW_QA_KOTLIN_PROJECT
  const serial = process.env.SXCLAW_QA_ANDROID_SERIAL
  const sdk = process.env.SXCLAW_REAL_ANDROID_SDK
  test.skip(!workspace || !sdk || serial !== 'emulator-5592', 'Requires the dedicated running QA emulator and Kotlin sample.')
  test.setTimeout(180_000)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace!, ANDROID_HOME: sdk!, ANDROID_SDK_ROOT: sdk! } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await enterCode(page)
    await openFolder(page, workspace!)
    if (!await page.locator('.code-android').isVisible()) {
      await page.getByRole('button', { name: 'Android', exact: true }).click()
    }
    await page.getByRole('button', { name: 'List devices', exact: true }).click()
    const device = page.locator('.code-android-device').filter({ hasText: serial! }).first()
    await device.click()
    const testClass = page.getByRole('textbox', {name:'Test class (optional)',exact:true})
    await expect(testClass).toBeEnabled()
    await testClass.fill('bad class')
    await expect(testClass).toHaveAttribute('aria-invalid','true')
    await expect(page.getByRole('button',{name:'Run test class…'})).toBeDisabled()
    await testClass.fill('com.sxclaw.sample.test.SampleTest')
    await expect(testClass).toHaveAttribute('aria-invalid','false')
    await expect(page.getByRole('button',{name:'Run test class…'})).toBeVisible()
    await testClass.fill('')
    await expect(page.getByRole('button',{name:'Test on device…'})).toBeVisible()
    const preview = page.getByRole('region', { name: 'Device preview', exact: true })
    await preview.getByRole('button', { name: 'Screenshot', exact: true }).click()
    await expect(preview.locator('img')).toBeVisible({ timeout: 60_000 })
    await verifyRotations(preview)
    await preview.screenshot({ path: info.outputPath('running-device-preview.png') })
    if (process.env.SXCLAW_QA_SECOND_SERIAL) {
      const second = process.env.SXCLAW_QA_SECOND_SERIAL
      const selector = page.getByLabel('Compare with another device', { exact: true })
      await pickDropdown(selector, second)
      const other = page.getByRole('region', { name: 'Compare with another device' })
      await other.getByRole('button', { name: 'Screenshot', exact: true }).click()
      await expect(other.locator('img')).toBeVisible({ timeout: 60_000 })
      await expect(other.locator('footer')).toContainText(second)
      await expect(preview.locator('footer')).toContainText(serial!)
      const width = (container: Locator) => container.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)
      await expect.poll(() => width(other)).toBe(540)
      expect(await width(preview)).toBe(720)
      await other.getByRole('button', { name: 'Rotate preview', exact: true }).click()
      await expect(other.locator('.code-device-preview-screen')).toHaveAttribute('data-rotation', '90')
      await expect(preview.locator('.code-device-preview-screen')).toHaveAttribute('data-rotation', '0')
      await other.screenshot({ path: info.outputPath('second-device.png') })
      await pickDropdown(selector, '')
      await expect(other).toHaveCount(0)
    }
    await preview.getByRole('button', { name: 'Auto-refresh', exact: true }).click()
    const time = preview.locator('time')
    const captured = await time.innerText()
    await expect.poll(() => time.innerText(), { timeout: 30_000 }).not.toBe(captured)
    await preview.getByRole('button', { name: 'Pause preview', exact: true }).click()
    await expect(preview.getByRole('button', { name: 'Auto-refresh', exact: true })).toHaveAttribute('aria-pressed', 'false')
  } catch (error) {
    await info.attach('device-controls', { body: await page.locator('body').ariaSnapshot(), contentType: 'text/plain' })
    throw error
  } finally { await closeApp(running) }
})

test('render a real XML activity and interact with a Kotlin Preview on a test emulator', async ({},info) => {
  test.setTimeout(210000)
  const workspace=process.env.SXCLAW_QA_LIVE_PROJECT
  const sdk=process.env.SXCLAW_REAL_ANDROID_SDK
  const serial=process.env.SXCLAW_QA_LIVE_SERIAL
  test.skip(!workspace || !sdk || serial!=='emulator-5576','Requires the isolated OrderCounter debug app on the test AVD')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace!, ANDROID_HOME: sdk!, ANDROID_SDK_ROOT: sdk! } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await enterCode(page)
    await openFolder(page, workspace!)
    if (!await page.locator('.code-android').isVisible()) {
      await page.getByRole('button', { name: 'Android', exact: true }).click()
    }
    await page.getByRole('button', { name: 'List devices', exact: true }).click()
    const device = page.locator('.code-android-device').filter({ hasText: serial! }).first()
    await device.click()
    const preview = page.getByRole('region', { name: 'Device preview', exact: true })
    const controls = preview.locator('.sx-emulator-controls')
    await controls.locator('summary').click()
    await controls.getByLabel('Debug application ID').fill('com.sxclaw.sample')
    const image = preview.locator('img')
    await controls.getByText('Launch installed app').click()
    await expect(controls.getByRole('status')).toContainText('Tap or drag',{timeout:40000})
    await image.screenshot({path:info.outputPath('xml.png')})
    const ui = async () => (await promisify(execFile)('adb',['-s',serial!,'exec-out','uiautomator','dump','/dev/tty'],{windowsHide:true,timeout:20000})).stdout
    await expect.poll(ui,{timeout:30000}).toContain('com.sxclaw.sample:id/hello')
    await controls.getByLabel('Compose function').fill('com.sxclaw.sample.OrderKt.OrderCounter')
    // Optional transition on a disposable QA emulator from an XML-only build
    // to the same package rebuilt with the debug ui-tooling dependency.
    const replacement=process.env.SXCLAW_QA_REINSTALL_APK
    if (replacement && serial?.startsWith('emulator-')) {
      await controls.getByText('Run Compose preview').click()
      await expect(controls.getByRole('status')).toContainText('no Compose PreviewActivity',{timeout:40000})
      await expect(image).toHaveAttribute('data-input','false')
      const install=await promisify(execFile)('adb',['-s',serial,'install','-r',replacement],{windowsHide:true,timeout:60000})
      expect(install.stdout).toContain('Success')
    }
    await controls.getByText('Run Compose preview').click()
    await expect(controls.getByRole('status')).toContainText('Tap or drag',{timeout:40000})
    await expect.poll(ui,{timeout:30000}).toContain('Orders 0')
    const pair=preview.locator('.sx-frame-compare')
    await pair.locator('summary').click()
    await pair.getByRole('button',{name:'Pin baseline'}).click()
    await image.click()
    await expect(controls.getByRole('status')).toContainText('Tap or drag',{timeout:40000})
    await expect.poll(ui,{timeout:30000}).toContain('Orders 1')
    await pair.getByRole('button',{name:'Compare current frame'}).click()
    await expect(pair.getByRole('status')).toHaveText(/^[1-9][0-9,]* changed pixels/u)
    await pair.screenshot({path:info.outputPath('screen-change.png')})
    await pair.locator('summary').click()
    await expect(pair.locator('canvas')).toHaveCount(0)
    await preview.screenshot({path:info.outputPath('compose-tap.png')})
    // Relaunch inside the same task without dismissing or resetting the previous activity.
    await controls.getByText('Launch installed app').click()
    await expect(controls.getByRole('status')).toContainText('Tap or drag',{timeout:40000})
    await expect.poll(ui,{timeout:30000}).toContain('com.sxclaw.sample:id/hello')
    await controls.getByText('Stop interaction').click()
    await expect(image).toHaveAttribute('data-input','false')
  } finally { await closeApp(running) }
})

test('opens the built-in Android phone and controls its real screen', async ({}, info) => {
  const workspace = process.env.SXCLAW_PHONE_PROJECT
  if (process.env.SXCLAW_QA_INVOICE === '1') {
    const apk = process.env.SXCLAW_PHONE_APK
    if (!apk) throw Error('Select the invoice test APK before starting the emulator.')
    const { createHash } = await import('node:crypto')
    const { readFile } = await import('node:fs/promises')
    expect(createHash('sha256').update(await readFile(apk)).digest('hex')).toBe(process.env.SXCLAW_QA_INVOICE_SHA256)
    const result = await promisify(execFile)('aapt2', ['dump', 'badging', apk], { windowsHide: true, timeout: 30000 })
    expect(result.stdout).toMatch(/^package: name='com\.sxclaw\.qa\.invoice'/m)
  }
  const avd = process.env.SXCLAW_PHONE_AVD
  test.skip(!workspace || !avd, 'Requires an explicit disposable Android/Flutter workspace and existing test AVD.')
  test.setTimeout(900_000)
  const sdk = process.env.SXCLAW_REAL_ANDROID_SDK
  const running = await launchApp({ env: {
    OPENASSIST_E2E_WORKSPACE: workspace!,
    ...(sdk ? { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk } : {}),
    ...(process.env.SXCLAW_REAL_AVD_HOME ? { ANDROID_AVD_HOME: process.env.SXCLAW_REAL_AVD_HOME } : {})
  } })
  const { page } = running
  let deviceSerial: string | undefined
  try {
    await enterApp(page)
    await page.evaluate(async () => { await window.desktopApi.workspace.choose() })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await enterCode(page); await openFolder(page, workspace!)
    const compiledLayout = process.env.SXCLAW_COMPILED_LAYOUT
    const invoice = process.env.SXCLAW_QA_JNI === '1'
    const checkLayout = process.env.SXCLAW_NATIVE_RENDER === '1'
    if (checkLayout) {
      if (!await page.locator('.code-tree').isVisible()) await page.getByRole('button',{name:'Explorer',exact:true}).click()
      await expect(page.locator('.code-tree')).toBeVisible()
      for (const name of ['res','layout',invoice ? 'invoice.xml' : compiledLayout ? 'orders.xml' : 'sample.xml']) await page.locator('.code-tree').getByText(name,{exact:true}).click()
      await page.getByRole('button',{name:'Layout',exact:true}).click()
    }
    if (!await page.locator('.code-android').isVisible()) {
      await page.getByRole('button', { name: 'Android', exact: true }).click()
    }
    const row = page.locator('.code-android-avd', { hasText: avd! })
    await expect(row).toBeVisible({ timeout: 120_000 })
    await row.getByRole('button', { name: 'Open in IDE', exact: true }).click()
    const bootDeadline = Date.now() + 420_000
    while (true) {
      const state = await row.locator('.code-android-device-state').textContent()
      const failure = page.locator('.code-android .code-tree-error')
      if (await failure.isVisible()) {
        const status = await page.evaluate(() => window.desktopApi.codeandroid.virtualStatus())
        if (status.ok) await info.attach('emulator-host', { body: JSON.stringify(status.data.host), contentType: 'application/json' })
        throw new Error((await failure.textContent())??"Emulator failed")
      }
      if (state === 'failed' || state === 'crashed') throw new Error(`Emulator ${state}: ${await row.textContent()}`)
      if (state === 'running') break
      if (Date.now() >= bootDeadline) throw new Error(`Emulator did not boot: ${await row.textContent()}`)
      await page.waitForTimeout(500)
    }
    const device = page.locator('.code-android-device', { hasText: `AVD ${avd}` })
    await expect(device).toBeVisible({ timeout: 60_000 }); await device.click()
    const serial = await page.evaluate(async name => {
      const result = await window.desktopApi.codeandroid.virtualStatus()
      if (!result.ok) throw new Error(result.error.message)
      return result.data.emulators.find(value => value.avd === name)?.serial
    }, avd!)
    expect(serial).toBeTruthy()
    deviceSerial = serial
    const preview=page.locator('.code-device-preview[data-phone="embedded"]')
    const controls=preview.getByRole('region',{name:'Built-in Android phone'})
    await expect(controls).toBeVisible({timeout:30000})
    const image=preview.locator('img')
    if (checkLayout) {
      const layout = page.getByRole('region',{name:'Android layout editor'})
      const render = layout.getByRole('button',{name:'Render on emulator'})
      await running.app.evaluate(({dialog})=>{
        dialog.showMessageBox=async(...args)=>({response:args.some(arg=>'title' in arg && arg.title==='Android layout')?1:0,checkboxChecked:false})
      })
      if (compiledLayout) {
        await running.app.evaluate(({dialog},file)=>{
          dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})
        },compiledLayout)
        await pickDropdown(layout.getByLabel('Layout source'), process.env.SXCLAW_LAYOUT_BUFFER==='1'?'overlay':'compiled')
        if (invoice) await layout.getByRole('checkbox',{name:'Native libraries'}).check()
        await layout.getByLabel('Project theme').fill('Sales')
        if (process.env.SXCLAW_LAYOUT_BUFFER==='1') {
          await layout.getByLabel('Android background',{exact:true}).fill('#283752')
          await layout.getByLabel('Apply background',{exact:true}).click()
          await expect(layout.getByLabel('Android background',{exact:true})).toHaveValue('#283752')
        }
      }
      await render.click()
      await expect(layout.getByRole('button',{name:'Rendering…'})).toHaveCount(0,{timeout:120000})
      const message = await layout.getByRole('alert').allTextContents()
      if (message.length) throw new Error(message.join(' '))
      await expect(layout.getByRole('status')).toContainText(avd!)
      if (compiledLayout) await expect(layout.getByRole('status')).toContainText('Debug APK')
      const shot = layout.getByRole('img')
      await expect.poll(()=>shot.evaluate(node=>(node as HTMLImageElement).naturalHeight)).toBeGreaterThan(300)
      if (invoice) {
        // Only InvoiceView paints this band, after its native dependency returns 42.
        const painted = await shot.evaluate(node => {
          const img = node as HTMLImageElement
          const canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth
          canvas.height = img.naturalHeight
          const context = canvas.getContext('2d')!
          context.drawImage(img,0,0)
          const pixels = context.getImageData(0,0,canvas.width,canvas.height).data
          let count = 0
          for (let i=0; i<pixels.length; i+=4) {
            if (pixels[i]===34 && pixels[i+1]===97 && pixels[i+2]===75) count++
          }
          return count
        })
        expect(painted).toBeGreaterThan(500)
      }
      if(compiledLayout && process.env.SXCLAW_LAYOUT_BUFFER==='1'){
        const rgba=await shot.evaluate(node=>{
          const img=node as HTMLImageElement
          const canvas=document.createElement('canvas')
          canvas.width=1; canvas.height=1
          const ctx=canvas.getContext('2d')!
          ctx.drawImage(img,Math.floor(img.naturalWidth/2),Math.floor(img.naturalHeight/2),1,1,0,0,1,1)
          return Array.from(ctx.getImageData(0,0,1,1).data)
        })
        expect(rgba).toEqual([40,55,82,255])
      }
      await pickDropdown(layout.getByLabel('Preview zoom'), '100')
      await expect.poll(()=>shot.evaluate(node=>node.clientHeight)).toBeGreaterThan(300)
      await pickDropdown(layout.getByLabel('Preview zoom'), 'fit')
      await layout.screenshot({path:info.outputPath('layout.png')})
      await layout.getByRole('button',{name:'Back to design'}).click()
      await expect(render).toBeEnabled()
    }
    if (process.env.SXCLAW_ONLY_LAYOUT === '1' && checkLayout) return
    await page.bringToFront()
    await controls.getByLabel('Android Home').click()
    try {
      await expect(image).toHaveAttribute('data-input','true',{timeout:40000})
    } catch (error) {
      const state = await page.evaluate(() => document.visibilityState)
      const status = await controls.getByRole('status').first().innerText({timeout:2500}).catch(()=>'No phone status')
      throw new Error('Android Home did not present a frame ('+state+'): '+status,{cause:error})
    }
    await controls.getByLabel('Expand phone').click()
    await expect(preview).toHaveAttribute('data-expanded','true')
    await preview.screenshot({path:info.outputPath('expanded.png')})
    await expect(image).toBeInViewport({ ratio: 0.97 })
    await image.click()
    await expect(controls.getByRole('status')).toContainText('Tap or swipe',{timeout:30000})
    await controls.getByLabel('Android Back').click()
    await expect(controls.getByRole('status')).toContainText('Tap or swipe',{timeout:30000})
    await controls.getByText('Play Store').click()
    if(process.env.SXCLAW_PHONE_PLAY==='1'){
      await expect(controls.getByRole('status')).toContainText('Tap or swipe',{timeout:90000})
      await expect.poll(async()=> (await promisify(execFile)('adb',['-s',serial!,'shell','dumpsys','window','displays'],{windowsHide:true})).stdout.includes('com.android.vending'),{timeout:30000}).toBe(true)
    }else{
      await expect(controls.getByRole('status')).toContainText('no Play Store',{timeout:30000})
    }
    await controls.getByLabel('Android Home').click()
    await expect(image).toHaveAttribute('data-input','true',{timeout:30000})
    const apk=process.env.SXCLAW_PHONE_APK
    if(apk && (avd==='SXCLAWQAPlay13' || avd==='SXCLAWlab14')){
      const probe = process.env.SXCLAW_QA_INVOICE === '1'
      const appId = probe ? 'com.sxclaw.qa.invoice' : 'com.sxclaw.sample'
      if (probe) {
        const {createHash}=await import('node:crypto')
        const {readFile}=await import('node:fs/promises')
        expect(createHash('sha256').update(await readFile(apk)).digest('hex')).toBe(process.env.SXCLAW_QA_INVOICE_SHA256)
      }
      await running.app.evaluate(({dialog},file)=>{
        dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})
        dialog.showMessageBox=async(...args)=>({response:args.some(arg=>'title' in arg && arg.title==='Install Android application')?1:0,checkboxChecked:false})
      },apk)
      // pm path exits nonzero on a clean phone. A successful empty package
      // listing is the expected prerequisite for the disposable invoice APK.
      const packages=await promisify(execFile)('adb',['-s',serial!,'shell','pm','list','packages','-u',appId],{windowsHide:true,timeout:30000})
      const existing=packages.stdout.trim().split(/\s+/).includes('package:'+appId)
      if(probe)expect(existing).toBe(false)
      if(!existing){
        await controls.getByText('Install APK').click()
        await expect(controls.getByRole('status')).toContainText('Installed.',{timeout:160000})
      }
      const archive=process.env.SXCLAW_PHONE_ARCHIVE
      if(archive) await running.app.evaluate(({dialog},path)=>{
        dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})
      },archive)
      await controls.getByText('Install APK').click()
      await expect(controls.getByRole('status')).toContainText('already installed',{timeout:60000})
      const list=await promisify(execFile)('adb',['-s',serial!,'shell','pm','path',appId],{windowsHide:true})
      expect(list.stdout).toContain('base.apk')
      await preview.getByText('Interactive preview',{exact:true}).click()
      await preview.getByLabel('Debug application ID').fill(appId)
      await preview.getByText('Launch installed app',{exact:true}).click()
      await expect.poll(async()=> (await promisify(execFile)('adb',['-s',serial!,'shell','dumpsys','window','displays'],{windowsHide:true})).stdout.split('\n').some(line=>line.includes('mCurrentFocus=') && line.includes(appId+'/')),{timeout:45000}).toBe(true)
      await expect(preview.locator('.sx-emulator-controls [role=status]')).toContainText('Tap or drag',{timeout:50000})
      await expect(image).toHaveAttribute('data-input','true',{timeout:30000})
      if(probe){
        const result=await promisify(execFile)('adb',['-s',serial!,'shell','run-as',appId,'cat','files/verified.txt'],{windowsHide:true})
        expect(result.stdout.trim()).toBe('42 x86_64')
        await info.attach('invoice-subtotal',{body:result.stdout.trim(),contentType:'text/plain'})
      }
      await preview.screenshot({path:info.outputPath('sample.png')})
      await preview.getByText('Interactive preview',{exact:true}).click()
      await expect(controls.getByLabel('Android Home')).toBeEnabled()
      if(probe){
        const result=await promisify(execFile)('adb',['-s',serial!,'uninstall',appId],{windowsHide:true})
        expect(result.stdout).toContain('Success')
      }
    }
    await preview.screenshot({path:info.outputPath('phone.png')})
    await controls.getByLabel('Android Home').click()
    await expect(image).toHaveAttribute('data-input','true',{timeout:30000})
    await controls.getByLabel('Collapse phone').click()
    await controls.getByText('Disable touch').click()
    await expect(image).toHaveAttribute('data-input','false')
    await row.getByRole('button',{name:'Stop',exact:true}).click()
    await expect(preview).toHaveCount(0,{timeout:60000})
  } finally {
    if(deviceSerial) await page.evaluate(avd=>window.desktopApi.codeandroid.stopEmulator({avd}),avd!).catch(()=>undefined)
    await closeApp(running)
  }
})

// Explicitly opt in with a test handset showing the sample app. Keep pixels
// inside the renderer and never attach personal screenshots to the report.
test('physical Android phone is discoverable and returns a valid preview', async () => {
  const serial = process.env.SXCLAW_USB_TEST_SERIAL
  const workspace = process.env.SXCLAW_PHONE_PROJECT
  test.skip(!serial || !workspace, 'Requires a selected, authorized physical test phone.')
  if (!serial || !workspace || !/^[a-zA-Z0-9_.-]{1,64}$/u.test(serial) || serial.startsWith('emulator-')) {
    throw Error('Select a USB test device, not an emulator or network address.')
  }
  const adb = async (...args:string[]) => (await promisify(execFile)('adb', ['-s',serial,...args], {
    windowsHide:true, timeout:10000
  })).stdout.trim()
  expect(await adb('get-state')).toBe('device')
  for (const key of ['ro.kernel.qemu','ro.boot.qemu']) expect(await adb('shell','getprop',key)).not.toBe('1')
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE: workspace}})
  try {
    const page = running.page
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, workspace)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    const available = await page.evaluate(async serial => {
      const list = await window.desktopApi.codeandroid.devices()
      return list.ok && list.data.devices.some(d => d.serial === serial && d.state === 'device')
    },serial)
    expect(available).toBe(true)
    if (!/mCurrentFocus=.*com\.sxclaw\.sample\//u.test(await adb('shell','dumpsys','window','displays'))) {
      throw Error('Bring the SXCLAW sample app to the foreground on the test phone first.')
    }
    const valid = await page.evaluate(async serial => {
      const result = await window.desktopApi.codeandroid.screenshot({serial})
      if (!result.ok) throw Error(result.error.message)
      const image = new Image()
      image.src = 'data:image/png;base64,' + result.data.base64
      await image.decode()
      return image.naturalWidth > 0 && image.naturalHeight > 0
    },serial)
    expect(valid).toBe(true)
  } finally { await closeApp(running) }
})
