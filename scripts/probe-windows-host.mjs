/**
 * Live Windows host probe — READ-ONLY ops only.
 *
 * Verifies the PowerShellDesktopHost against the real machine for the first
 * time. This script injects NO input and moves nothing: it captures, enumerates
 * windows, lists processes, asks for the focused element, and checks the
 * workstation lock state. Anything that would drive the mouse or keyboard is
 * deliberately out of scope here.
 *
 * Run: node scripts/probe-windows-host.mjs
 */
import { createHash } from 'node:crypto'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url, { interopDefault: true })
const { PowerShellDesktopHost } = await jiti.import('../packages/computer-use/src/windows-host.ts')

const host = new PowerShellDesktopHost()
const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
}

try {
  // 1. Startup + screenshot through .NET.
  const started = Date.now()
  const frame = await host.capturePrimary()
  record(
    'capturePrimary',
    frame.png.length > 0 && frame.width > 0 && frame.height > 0,
    `${frame.width}x${frame.height} scale=${frame.scaleFactor} bytes=${frame.png.length} in ${Date.now() - started}ms ` +
    `sha256=${createHash('sha256').update(frame.png).digest('hex').slice(0, 16)}`
  )

  // 2. PNG magic bytes — a real PNG, not an empty buffer.
  const magic = frame.png.subarray(0, 8).toString('hex')
  record('capturePrimary returns a real PNG', magic === '89504e470d0a1a0a', `magic=${magic}`)

  // 3. Window enumeration through UIA/user32.
  const windows = await host.listWindows()
  const visible = windows.filter((w) => w.visible)
  record('listWindows', windows.length > 0, `${windows.length} windows (${visible.length} visible)`)
  for (const w of visible.slice(0, 8)) {
    console.log(`        - ${w.exe || '(no exe)'} [${w.tier}] ${w.title.slice(0, 60)}`)
  }

  // 4. Process list.
  const processes = await host.listProcesses()
  record('listProcesses', processes.length > 0, `${processes.length} processes`)

  // 5. The security-relevant one: focused element.
  const focused = await host.focusedElement()
  record(
    'focusedElement',
    true, // null is a legitimate answer; the point is that it runs
    focused === null
      ? 'returned null (no focused element reported)'
      : `role="${focused.role}" name="${focused.name.slice(0, 40)}" isPassword=${focused.isPassword} valueRedacted=${focused.value === ''}`
  )

  // 6. Workstation lock state.
  const locked = await host.isWorkstationLocked()
  record('isWorkstationLocked', typeof locked === 'boolean', `locked=${locked}`)

  // 7. UI tree text dump.
  const text = await host.readText()
  record('readText', typeof text === 'string', `${text.length} chars: ${text.slice(0, 120).replace(/\s+/g, ' ')}`)

  // 8. Element query — the UIA tree is the thing coordinates must not be used for.
  //    Two queries: "File" may legitimately match nothing in the foreground app,
  //    so a hit on a name readText() just proved exists separates "no match" from
  //    "matching is broken".
  const elements = await host.findElements('File')
  record('findElements("File")', true, `${elements.length} matches`)
  const known = await host.findElements('Start')
  const withRects = known.filter((e) => e.rect.width > 0 && e.rect.height > 0 && !e.offscreen)
  record(
    'findElements("Start") returns laid-out elements',
    known.length > 0 && withRects.length > 0,
    `${known.length} matches, ${withRects.length} measurable non-offscreen` +
      (withRects[0] ? ` e.g. role="${withRects[0].role}" rect=${withRects[0].rect.width}x${withRects[0].rect.height}` : '')
  )

  // 9. Clipboard read (no write).
  const clip = await host.clipboardRead()
  record('clipboardRead', typeof clip === 'string', `${clip.length} chars (contents not printed)`)
} catch (error) {
  record('host threw', false, error instanceof Error ? error.message : String(error))
} finally {
  await host.dispose()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} read-only ops OK`)
if (failed.length > 0) {
  console.log(`FAILED: ${failed.map((r) => r.name).join(', ')}`)
  process.exitCode = 1
}
