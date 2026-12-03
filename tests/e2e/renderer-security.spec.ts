import { test, expect } from 'playwright/test'
import { join } from 'node:path'
import { launchApp, closeApp, enterApp } from './harness'

test('AH-SEC-01: unmanaged renderer cannot invoke privileged application IPC', async () => {
  const running = await launchApp()
  try {
    await enterApp(running.page)
    const normal = await running.page.evaluate(() => window.desktopApi.app.getInfo())
    expect(normal.ok).toBe(true)
    const result = await running.app.evaluate(async ({ app, BrowserWindow }, preload) => {
      const probe = new BrowserWindow({
        show: false,
        webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false }
      })
      try {
        await probe.loadURL('data:text/html,<title>AH unauthorized sender fixture</title>')
        return await probe.webContents.executeJavaScript(`window.desktopApi.app.getInfo().then(() => 'accepted', error => String(error))`)
      } finally {
        probe.destroy()
      }
    }, join(await running.app.evaluate(({ app }) => app.getAppPath()), 'out/preload/index.cjs'))
    expect(result).toContain('E-IPC-SENDER')
  } finally {
    await closeApp(running)
  }
})

test('AH-SEC-03: camera and denied microphone requests fail without starting capture', async () => {
  const running = await launchApp({ args: ['--use-fake-device-for-media-stream'] })
  try {
    await enterApp(running.page)
    await running.app.evaluate(({ dialog }) => {
      Object.assign(globalThis, { ahMediaPrompts: 0 })
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as { title?: string; defaultId?: number }
        if (options.title !== 'Microphone access' || options.defaultId !== 0) throw new Error('Unexpected consent dialog')
        ;(globalThis as unknown as { ahMediaPrompts: number }).ahMediaPrompts++
        return { response: 0, checkboxChecked: false }
      }
    })
    const outcomes = await running.page.evaluate(async () => {
      const outcomes: string[] = []
      for (const constraints of [{ video: true }, { audio: true }]) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(constraints)
          stream.getTracks().forEach(track => track.stop())
          outcomes.push('unexpectedly allowed')
        } catch (error) {
          outcomes.push((error as DOMException).name)
        }
      }
      return outcomes
    })
    expect(outcomes).toEqual(['NotAllowedError', 'NotAllowedError'])
    expect(await running.app.evaluate(() => (globalThis as unknown as { ahMediaPrompts: number }).ahMediaPrompts)).toBe(1)
  } finally {
    await closeApp(running)
  }
})

test('AH-SEC-02: untrusted window cannot obtain microphone or camera permission', async () => {
  const running = await launchApp()
  try {
    await enterApp(running.page)
    const states = await running.app.evaluate(async ({ BrowserWindow }) => {
      const probe = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
      try {
        await probe.loadURL('data:text/html,<title>AH media denial fixture</title>')
        return await probe.webContents.executeJavaScript(`Promise.all(['microphone', 'camera'].map(async name => ({ name, state: (await navigator.permissions.query({name})).state })))`)
      } finally {
        probe.destroy()
      }
    })
    for (const state of states) expect(state.state).not.toBe('granted')
  } finally {
    await closeApp(running)
  }
})
