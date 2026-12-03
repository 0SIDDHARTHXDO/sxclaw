/** Shared deterministic capture for Session Q's additional professional views. */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication } from 'playwright'

export const captureRoot = join(process.cwd(), 'docs', 'visual-baseline', 'session-q', 'current')

export interface CaptureMeta {
  readonly view: string
  readonly theme: 'dark' | 'light'
  readonly fixture: string
  readonly expected: readonly string[]
}

export const captureView = async (
  app: ElectronApplication,
  page: { locator: (selector: string) => { first: () => { count: () => Promise<number>; click: () => Promise<void> } }; mouse: { move: (x: number, y: number) => Promise<void> }; evaluate: (fn: () => void) => Promise<unknown>; waitForTimeout: (ms: number) => Promise<void> },
  name: string,
  meta: CaptureMeta,
  windowIndex = 0,
  beforeCapture?: () => Promise<void>
): Promise<string> => {
  mkdirSync(captureRoot, { recursive: true })
  // Additional Q views share the same deterministic outer window size as the
  // established baseline (1440×812 content capture is 1424×773). A remembered
  // or transient window size must not make the baseline unstable.
  await app.evaluate(({ BrowserWindow }, index) => {
    const window = BrowserWindow.getAllWindows()[index]
    if (window?.isMaximized() === true) window.unmaximize()
    window?.setBounds({ x: 40, y: 40, width: 1440, height: 812 })
    window?.show()
    window?.focus()
    window?.moveTop()
  }, windowIndex)
  await page.waitForTimeout(500)
  // Real product feedback is time-sensitive; a baseline captures the settled
  // workbench, not a transient toast.
  for (let index = 0; index < 10; index += 1) {
    const dismiss = page.locator('.code-notif-dismiss').first()
    if (await dismiss.count() === 0) break
    await dismiss.click().catch(() => undefined)
  }
  await stabilize(page)
  await beforeCapture?.()
  const base64 = await app.evaluate(async ({ BrowserWindow }, index) => {
    const window = BrowserWindow.getAllWindows()[index]
    if (window === undefined) return ''
    const image = await window.webContents.capturePage()
    return image.toPNG().toString('base64')
  }, windowIndex)
  if (base64.length < 1_000) throw new Error(`capture failed: ${name}`)
  const buffer = Buffer.from(base64, 'base64')
  const path = join(captureRoot, name)
  writeFileSync(path, buffer)
  const record = {
    ...meta,
    file: name,
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex')
  }
  writeFileSync(join(captureRoot, `${name.replace(/\.png$/u, '')}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  return path
}

/** Park transient hover/focus before a deterministic capture. */
export const stabilize = async (page: { mouse: { move: (x: number, y: number) => Promise<void> }; evaluate: (fn: () => void) => Promise<unknown> }): Promise<void> => {
  await page.mouse.move(1, 1)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
}
