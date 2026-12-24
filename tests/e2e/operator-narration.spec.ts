import { execFileSync } from 'node:child_process'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('local voice: Chromium can enumerate offline Windows voices', async () => {
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    const voices = await page.evaluate(async () => {
      const synth = window.speechSynthesis
      if (!synth) return []
      if (!synth.getVoices().length)
        await new Promise<void>((resolve) => {
          synth.addEventListener('voiceschanged', () => resolve(), { once: true })
          setTimeout(resolve, 3500)
        })
      return synth
        .getVoices()
        .filter((v) => v.localService)
        .map((v) => [v.name, v.lang])
    })
    test.skip(voices.length === 0, 'Install a local speech voice for this test')
    expect(voices.length).toBeGreaterThan(0)
  } finally {
    await closeApp(running)
  }
})

test('standby keeps its overlay and approvals separate for two Windows jobs, then releases F4', async () => {
  test.setTimeout(150000)
  const running = await launchApp()
  try {
    const { page, app } = running
    await enterApp(page)
    const rail = page.locator('.rail-items button')
    await rail.nth(1).click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const task = page.getByLabel('Computer task', { exact: true })
    await page.evaluate(()=>{
      const cues:string[]=[]
      Object.assign(window,{cues})
      Object.defineProperty(window.speechSynthesis,'speak',{value:(utterance:SpeechSynthesisUtterance)=>{
        cues.push(utterance.text)
        setTimeout(()=>utterance.dispatchEvent(new Event('end')),40)
      }})
    })
    const spoken=()=>page.evaluate(()=>(window as unknown as {cues:string[]}).cues)
    await task.fill('1. Inspect the project files\n2. Compare the build reports\n3. Write a local summary')
    await page.getByText('Review 3 ordered steps').click()
    const plan = page.getByRole('list', { name: 'Task plan' })
    await expect(plan.getByRole('listitem')).toHaveCount(3)
    await expect(plan).toContainText('Compare the build reports')
    await page.screenshot({ path: test.info().outputPath('task-plan.png') })
    await task.fill('')
    await expect(plan).toHaveCount(0)
    await button('Spoken updates').click()
    await expect(button('Preview voice')).toBeEnabled()
    await button('Done').click()
    await button('More tasks').click()
    await button('Check my PC').click()
    const request = await task.inputValue()
    await button('Multiple tasks').click()
    await expect(page.locator('.op-standby')).toContainText('Live session is ready')
    await expect.poll(spoken).toContain('Ready for your next task.')
    const armed = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('F4'))
    expect(await armed()).toBe(true)
    await expect
      .poll(
        () =>
          app.evaluate(
            ({ BrowserWindow }) =>
              BrowserWindow.getAllWindows().filter((win) => win.isVisible() && win.isAlwaysOnTop()).length
          ),
        { timeout: 15000 }
      )
      .toBeGreaterThan(0)
    await task.fill('Check again later')
    await button('Add to queue').click()
    await expect(page.locator('.op-queue')).toContainText('Check again later')
    await task.fill(request)
    await page.screenshot({ path: test.info().outputPath('standby.png') })
    for (const n of [1, 2]) {
      await button('Review task').click()
      await expect(page.locator('.approval-preview')).toContainText('No model or screen access')
      await expect.poll(async()=>(await spoken()).filter(text=>text==='Please review this task.')).toHaveLength(n)
      await page.locator('.approval-actions .primary-button').click()
      await expect(page.locator('.op-standby')).toContainText(n + ' started · ' + n + ' completed', {
        timeout: 55000
      })
      await expect(page.locator('.computer-chat-status')).toContainText('No settings were changed')
      await expect(page.locator('.op-receipts')).toContainText('Session history · ' + n)
      await expect.poll(async()=>(await spoken()).filter(text=>text.startsWith('Task complete.') && text.endsWith('Ready for your next task.'))).toHaveLength(n)
      expect((await spoken()).join(' ')).not.toContain(request)
      if (n === 1) await expect(task).toHaveValue('Check again later')
      await task.fill(request)
    }
    await page.screenshot({ path: test.info().outputPath('two-tasks.png'), fullPage: true })
    await button('Review task').click()
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await expect(page.locator('.op-standby')).toContainText('2 started')
    await button('End session').click()
    await expect(button('One task')).toHaveAttribute('aria-pressed', 'true')
    expect(await armed()).toBe(false)
    await button('Multiple tasks').click()
    await expect(page.locator('.op-standby')).toContainText('0 started')
    await rail.first().click()
    await expect(rail.nth(1)).toHaveAttribute('data-running', 'true')
    expect(await armed()).toBe(true)
    await rail.nth(1).click()
    await expect(button('Multiple tasks')).toHaveAttribute('aria-pressed', 'true')
    await button('One task').click()
    await expect.poll(armed).toBe(false)
    await expect(button('One task')).toHaveAttribute('aria-pressed', 'true')
    await button('Multiple tasks').click()
    await expect(page.locator('.op-standby')).toBeVisible()
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'))
    await expect(button('One task')).toHaveAttribute('aria-pressed', 'true')
    expect(await armed()).toBe(false)
  } finally {
    await closeApp(running)
  }
})

test('Chromium’s fake audio input requests native consent and releases the mic on section switch', async () => {
  const running = await launchApp({ args: ['--use-fake-device-for-media-stream'] })
  try {
    const { page, app } = running
    await enterApp(page)
    const rail = page.locator('.rail-items button')
    await rail.nth(1).click()
    await app.evaluate(({ dialog }) => {
      Object.assign(globalThis, { voiceConsent: 0 })
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as { title?: string; defaultId?: number }
        if (options.title !== 'Microphone access' || options.defaultId !== 0) throw Error('Unexpected dialog')
        ;(globalThis as unknown as { voiceConsent: number }).voiceConsent++
        return { response: 1, checkboxChecked: false }
      }
    })
    await page.evaluate(() => {
      const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (c) => {
        const stream = await get(c)
        Object.assign(window, { fakeTrack: stream.getAudioTracks()[0] })
        return stream
      }
    })
    await page.getByRole('button', { name: 'Voice input' }).click()
    await expect(page.getByLabel('Speech language')).toHaveValue('en-US', { timeout: 10000 })
    await page.getByRole('button', { name: 'Start listening' }).click()
    const state = () =>
      page.evaluate(() => (window as unknown as { fakeTrack?: MediaStreamTrack }).fakeTrack?.readyState)
    await expect.poll(state).toBe('live')
    expect(await app.evaluate(() => (globalThis as unknown as { voiceConsent: number }).voiceConsent)).toBe(1)
    await rail.first().click()
    await expect.poll(state).toBe('ended')
    await expect(page.locator('.chat-pane')).toBeVisible()
  } finally {
    await closeApp(running)
  }
})

test('narration stays muted by default, speaks the selected language and cancels on mute', async () => {
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await page.locator('.rail-items button').nth(1).click()
    await page.evaluate(() => {
      const calls: string[] = []
      Object.assign(window, { testAudio: calls })
      Object.defineProperties(window.speechSynthesis, {
        speak: { value: (u: SpeechSynthesisUtterance) => calls.push(u.text) },
        cancel: { value: () => calls.push('cancel') }
      })
    })
    const read = () => page.evaluate(() => (window as unknown as { testAudio: string[] }).testAudio)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await expect(button('Spoken updates')).toHaveAttribute('aria-pressed', 'false')
    await page.screenshot({ path: test.info().outputPath('voice-workspace.png') })
    await button('Spoken updates').click()
    await button('Hinglish').click()
    await expect(button('Preview voice')).toBeEnabled()
    await page.screenshot({ path: test.info().outputPath('speaker.png') })
    await button('Preview voice').click()
    await expect.poll(read).toEqual([expect.stringContaining('bataunga')])
    await button('English').click()
    await button('Preview voice').click()
    await expect
      .poll(read)
      .toEqual([expect.stringContaining('bataunga'), 'cancel', expect.stringContaining('progress')])
    await button('Spoken updates').click()
    await expect.poll(read).toHaveLength(4)
    await button('Multiple tasks').click()
    await expect(page.locator('.op-standby')).toBeVisible()
    await button('Spoken updates').click()
    await button('Done').click()
    await page.getByLabel('Computer task', { exact: true }).fill('Open Chrome')
    await button('Review task').click()
    await expect(page.locator('.approval-preview')).toContainText('All apps')
    await expect.poll(read).toContainEqual(expect.stringContaining('review this task'))
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await button('End session').click()
  } finally {
    await closeApp(running)
  }
})

test('a simulated microphone reaches Windows dictation, review, continuous capture and End session', async () => {
  test.skip(
    process.platform !== 'win32' || process.env.SXCLAW_MIC_QA !== '1',
    'Windows en-US speech pack required'
  )
  test.setTimeout(80000)
  const pcm = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `
    Add-Type -AssemblyName System.Speech
    $stream=[IO.MemoryStream]::new()
    $voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
    $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
    $voice.SetOutputToAudioStream($stream,$format)
    $voice.Speak('Please open the browser and check the weather today.')
    $voice.Dispose()
    [Console]::Out.WriteLine([Convert]::ToBase64String($stream.ToArray()))
  `
    ],
    { encoding: 'ascii', windowsHide: true, timeout: 15000 }
  ).trim()
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await page.locator('.rail-items button').nth(1).click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Multiple tasks').click()
    await expect(page.locator('.op-standby')).toBeVisible()
    await page.evaluate((input) => {
      const raw = atob(input)
      const data = new Int16Array(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer)
      const tracks: MediaStreamTrack[] = []
      Object.assign(window, { testTracks: tracks })
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const ctx = new AudioContext({ sampleRate: 16000 })
          const fake = ctx.createMediaStreamDestination()
          const source = ctx.createBufferSource()
          source.buffer = ctx.createBuffer(1, data.length, 16000)
          source.buffer.copyToChannel(
            Float32Array.from(data, (v) => v / 32768),
            0
          )
          source.connect(fake)
          tracks.push(...fake.stream.getTracks())
          await ctx.resume()
          source.start(ctx.currentTime + 0.4)
          return fake.stream
        }
      })
    }, pcm)
    const tracks = () =>
      page.evaluate(() =>
        (window as unknown as { testTracks: MediaStreamTrack[] }).testTracks.map((t) => t.readyState)
      )
    await button('Voice input').click()
    await expect(page.getByLabel('Speech language')).toHaveValue('en-US', { timeout: 15000 })
    await page.getByLabel('Keep listening while focused').check()
    await page.screenshot({ path: test.info().outputPath('mic.png') })
    await button('Start listening').click()
    await expect(page.getByLabel('Computer task', { exact: true })).toHaveValue(/weather|browser/i, {
      timeout: 35000
    })
    await expect(page.locator('.approval-preview')).toHaveCount(0)
    await expect.poll(tracks).toEqual(['ended', 'live'])
    await button('End session').click()
    await expect.poll(tracks).toEqual(['ended', 'ended'])
    await expect(page.getByLabel('Computer task', { exact: true })).toHaveValue('')
    await expect(button('Voice input')).toHaveAttribute('aria-pressed', 'false')

    // Feed two controlled confidence scores through the same composer and
    // native task service. Never approve a launch or use the physical mic.
    await running.app.evaluate(({ ipcMain }) => {
      let count = 0
      ipcMain.removeHandler('operator-mic:transcribe')
      ipcMain.handle('operator-mic:transcribe', () => ({
        ok: true, text: 'Open Notepad', confidence: ++count === 1 ? 0.42 : 0.98
      }))
    })
    const direct = page.getByLabel('Send clear commands automatically')
    const draft = page.getByLabel('Computer task', { exact: true })
    await button('Voice input').click()
    await direct.check()
    await button('Start listening').click()
    await expect(draft).toHaveValue('Open Notepad', { timeout: 15000 })
    await expect(page.locator('.approval-preview')).toHaveCount(0)
    await expect(page.locator('.computer-chat-status')).toContainText('review the dictated text')
    await draft.fill('')
    await button('Voice input').click()
    await expect(direct).toBeChecked()
    await button('Start listening').click()
    await expect(page.locator('.approval-preview')).toContainText('Notepad', { timeout: 15000 })
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await expect(draft).toHaveValue('Open Notepad')
  } finally {
    await closeApp(running)
  }
})
