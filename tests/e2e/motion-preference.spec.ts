import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('saved full motion overrides OS reduction, advances real streaming graphics, and reduced motion stops them', async ({}, info) => {
  test.setTimeout(240_000)
  const server = createServer((request, response) => {
    if (request.url?.includes('/models')) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ data: [{ id: 'motion-fixture' }] })); return
    }
    let body = ''
    request.on('data', chunk => { body += chunk })
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      const input = JSON.parse(body || '{}') as { messages?: { content?: unknown }[] }
      const isMotionRun = input.messages?.some(message => typeof message.content === 'string' && message.content.includes('Keep streaming while I verify motion.'))
      if (!isMotionRun) {
        response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
        return
      }
      let count = 0
      const timer = setInterval(() => {
        if (response.destroyed || count++ > 600) { clearInterval(timer); response.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); return }
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Working on the requested sample. ' } }] })}\n\n`)
      }, 200)
      response.on('close', () => clearInterval(timer))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  let running = await launchApp()
  try {
    let page = running.page
    await enterApp(page)
    const model = await page.evaluate(async baseUrl => {
      const result = await window.desktopApi.providers.create({ kind: 'local', label: 'Motion qualification', baseUrl, defaultModel: 'motion-fixture' })
      if (!result.ok) throw new Error(result.error.message)
      const selection = { id: result.data.id, model: 'motion-fixture' }
      const verified = await window.desktopApi.providers.verifyModel(selection)
      if (!verified.ok) throw new Error(verified.error.message)
      await window.desktopApi.providers.setDefaultModel(selection)
      return selection
    }, `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`)
    expect(model.model).toBe('motion-fixture')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload({waitUntil:'domcontentloaded'})
    const splash = page.locator('.launch-mark')
    await expect(splash).toBeVisible()
    await expect(splash).toHaveCSS('animation-name','sx-launch-pulse')
    await expect(page.locator('.launch-spinner')).toHaveCSS('animation-name','sx-loader-turn')
    expect((await splash.boundingBox())!.width).toBeGreaterThan(105)
    expect(await splash.evaluate(element => {
      const mark = element.getBoundingClientRect()
      return Math.abs(mark.x + mark.width / 2 - innerWidth / 2) < 2 &&
        Math.abs(mark.y + mark.height / 2 - innerHeight / 2) < 60
    })).toBe(true)
    await page.screenshot({path:info.outputPath('startup.png')})
    await enterApp(page)
    const mark = page.locator('.welcome-brand img')
    await expect(mark).toBeVisible()
    expect(await mark.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(page.locator('.composer-model')).toContainText('motion-fixture')
    const tools = await page.locator('.composer-input-tools').boundingBox()
    const send = await page.locator('.composer-toolbar .send-button').boundingBox()
    const options = await page.locator('.composer-preferences').boundingBox()
    expect(tools && send && options && tools.x < send.x && Math.abs(tools.y - send.y) < 10 && options.y >= send.y + send.height).toBe(true)
    await page.locator('.welcome-brand').evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
    const details = page.locator('.right-panel')
    const wasOpen = (await details.getAttribute('data-collapsed')) === 'false'
    if (wasOpen) await details.locator('.panel-toggle').click()
    await expect(details).toHaveAttribute('data-collapsed', 'true')
    await details.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
    await page.screenshot({path:info.outputPath('welcome-composer.png')})
    const themeToggle = page.getByRole('button', { name: 'Toggle theme', exact: true })
    await themeToggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(mark).toBeVisible()
    await expect(page.locator('.composer-model')).toBeInViewport()
    await page.screenshot({ path: info.outputPath('welcome-light.png') })
    await themeToggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    if (wasOpen) await details.locator('.panel-toggle').click()
    await page.keyboard.press('Control+,')
    const field = page.locator('.settings-field').filter({ hasText: /^Motion/ })
    await expect(field).toBeVisible()
    await field.getByRole('button').click()
    await page.getByRole('option', { name: 'Full motion', exact: true }).click()
    await expect.poll(() => page.evaluate(async () => {
      const result = await window.desktopApi.app.getSettings(); return result.ok ? result.data.motionPreference : null
    })).toBe('full')
    // A fresh process must load the saved preference, not merely retain JS state.
    const profile = running.profile
    await closeApp(running, false)
    running = await launchApp({ profile }); page = running.page
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await enterApp(page)
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
    const input = page.locator('.composer textarea')
    await input.fill('Keep streaming while I verify motion.'); await input.press('Enter')
    await expect(page.locator('.message-row[data-role="assistant"]').last()).toContainText('Working', { timeout: 30_000 })
    const sample = async () => page.evaluate(() => document.getAnimations().filter(animation => {
      const effect = animation.effect as KeyframeEffect | null
      const target = effect?.target
      return target instanceof Element && target.getClientRects().length > 0 &&
        effect?.getTiming().iterations === Infinity && animation.playState === 'running'
    }).map(animation => ({ name: (animation as CSSAnimation).animationName, time: Number(animation.currentTime), target: (animation.effect as KeyframeEffect).target?.className?.toString() })))
    await expect.poll(async () => (await sample()).length).toBeGreaterThan(0)
    const before = await sample()
    await expect.poll(async () => (await sample()).some(next => before.some(old => old.name === next.name && old.target === next.target && next.time > old.time + 100))).toBe(true)
    await info.attach('live-motion', { body: JSON.stringify({ before, after: await sample() }, null, 2), contentType: 'application/json' })
    await page.screenshot({ path: info.outputPath('full-motion-stream.png') })
    await page.keyboard.press('Control+,')
    const motion = page.locator('.settings-field').filter({ hasText: /^Motion/ })
    await motion.getByRole('button').click(); await page.getByRole('option', { name: 'Reduced motion', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
    await expect.poll(async () => (await sample()).length).toBe(0)
    await motion.getByRole('button').click(); await page.getByRole('option', { name: 'Full motion', exact: true }).click()
    await expect.poll(async () => (await sample()).length).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
    if (!(await motion.isVisible())) await page.keyboard.press('Control+,')
    await motion.getByRole('button').click()
    await page.getByRole('option', { name: 'Reduced motion', exact: true }).click()
    await expect.poll(() => page.evaluate(async () => {
      const result = await window.desktopApi.app.getSettings()
      return result.ok && result.data.motionPreference
    })).toBe('reduced')
    await page.addInitScript(() => document.addEventListener('animationstart', event => {
      if (event.animationName === 'sx-launch-pulse') document.documentElement.dataset.bootPulse = 'seen'
    }))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await enterApp(page)
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
    expect(await page.locator('html').getAttribute('data-boot-pulse')).toBeNull()
  } finally {
    await closeApp(running)
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
