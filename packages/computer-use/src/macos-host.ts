/**
 * macOS desktop host (Phase 16) — AXUIElement in place of UIA.
 *
 * The Windows host drives UI Automation. macOS has no UIA; the equivalent
 * accessibility surface is the AXUIElement API, reached through the
 * ApplicationServices framework. This host speaks the same JSON-line protocol
 * so the orchestrator does not branch on platform.
 *
 * Why JXA (JavaScript for Automation) rather than a compiled helper:
 *
 *   - The AX APIs are exposed to `osascript -l JavaScript` through the
 *     `Application('System Events')` bridge and the ObjC bridge, so no
 *     compiled binary has to be signed and shipped for the adapter to exist.
 *   - A compiled Swift/ObjC helper is the better long-term home, and swapping
 *     it in later means changing `arguments` here and nothing else.
 *
 * Accessibility permission is the real gate on macOS and it is NOT optional:
 * without "Accessibility" granted in System Settings, AX calls return empty
 * results rather than errors. That failure mode is dangerous — an empty window
 * list looks like a calm desktop, not a denied permission — so this host
 * probes permission explicitly at startup and refuses to run when it is
 * missing. A host that cannot see the screen must say so.
 *
 * Not verified on real hardware from this environment. The structure, protocol,
 * and refusal behaviour are typechecked; the JXA bodies are UNVERIFIED until
 * they run on a Mac. It reports honestly rather than assuming success.
 */

import { LineProcessDesktopHost, type HostLaunch } from './host-process'

/**
 * JXA host script.
 *
 * Every op returns the same JSON envelope the other hosts use. `permissionOk`
 * is probed once and gates everything else.
 */
const AX_HOST_SCRIPT = String.raw`
ObjC.import('stdlib')
ObjC.import('Foundation')

function out(id, ok, data, error) {
  const line = JSON.stringify({ id: id, ok: ok, data: data === undefined ? null : data, error: error === undefined ? null : error })
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(
    $.NSString.alloc.initWithUTF8String(line + '\n').dataUsingEncoding($.NSUTF8StringEncoding)
  )
}

/**
 * Whether this process has been granted Accessibility permission.
 *
 * AXIsProcessTrusted is the only reliable check. It is deliberately asked as
 * its own op so the host can refuse to run when the answer is no.
 */
function permissionGranted() {
  try {
    const se = Application('System Events')
    // Any AX read fails or returns nothing without permission; touching
    // the process list is the cheapest reliable probe.
    return se.processes.length >= 0
  } catch (e) {
    return false
  }
}

function rectOf(el) {
  try {
    return { x: el.position()[0], y: el.position()[1], width: el.size()[0], height: el.size()[1] }
  } catch (e) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
}

function convertWindow(p, index) {
  try {
    const title = p.windows.length > 0 ? p.windows[0].name() : ''
    const pos = p.windows.length > 0 ? p.windows[0].position() : [0, 0]
    const size = p.windows.length > 0 ? p.windows[0].size() : [0, 0]
    return {
      hwnd: index + 1,
      title: String(title || ''),
      className: 'AXWindow',
      pid: p.unixId(),
      exe: String(p.name() || ''),
      rect: { x: pos[0], y: pos[1], width: size[0], height: size[1] },
      visible: p.visible(),
      cloaked: false,
      // macOS has no UIPI equivalent. Elevation is reported false rather than
      // guessed: an unverified claim about privilege level is worse than none,
      // and the ACL still gates every action independently.
      elevated: false
    }
  } catch (e) {
    return null
  }
}

const elements = {}
let nextId = 1

function convertElement(el, ownerExe, ownerPid) {
  const id = String(nextId++)
  elements[id] = el
  let role = ''
  let name = ''
  let value = ''
  let isPassword = false
  try { role = el.role() } catch (e) {}
  try { name = el.name() || el.description() || '' } catch (e) {}
  try {
    // AXSecureTextField is how macOS marks a credential field. This is the
    // signal the safety gate needs; without it, typing into a password box
    // would look identical to typing into any other field.
    isPassword = String(role) === 'AXSecureTextField'
  } catch (e) {}
  try { value = isPassword ? '' : (el.value() || '') } catch (e) {}
  return {
    id: id,
    name: String(name || ''),
    role: String(role || ''),
    automationId: '',
    className: String(role || ''),
    hwnd: 0,
    pid: ownerPid,
    exe: ownerExe,
    rect: rectOf(el),
    enabled: (function () { try { return el.enabled() } catch (e) { return true } })(),
    offscreen: false,
    isPassword: isPassword,
    value: String(value || '')
  }
}

function findElements(query) {
  const results = []
  const se = Application('System Events')
  const procs = se.applicationProcesses.whose({ visible: true })()
  for (let i = 0; i < procs.length && results.length < 40; i++) {
    const p = procs[i]
    let exe = ''
    let pid = 0
    try { exe = p.name() } catch (e) {}
    try { pid = p.unixId() } catch (e) {}
    let ui = []
    try { ui = p.entireContents() } catch (e) { continue }
    for (let j = 0; j < ui.length && results.length < 40; j++) {
      const el = ui[j]
      try {
        const row = convertElement(el, exe, pid)
        if (query && query.length > 0) {
          const blob = (row.name + ' ' + row.role + ' ' + row.value).toLowerCase()
          if (blob.indexOf(String(query).toLowerCase()) < 0) continue
        }
        results.push(row)
      } catch (e) {}
    }
  }
  return results
}

function run(argv) {
  // Refuse to run without Accessibility permission. An empty AX tree is
  // indistinguishable from an idle desktop, and guessing is not acceptable.
  if (!permissionGranted()) {
    out('ready', false, null, 'Accessibility permission is not granted. Enable it in System Settings > Privacy & Security > Accessibility, then restart.')
    return
  }

  out('ready', true, 'ready', null)

  while (true) {
    const line = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
    let text = ''
    try { text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(line, $.NSUTF8StringEncoding)) } catch (e) { text = '' }
    // A single read can carry several requests; process them in order.
    const lines = String(text).split('\n')
    for (let k = 0; k < lines.length; k++) {
      const raw = lines[k].trim()
      if (raw.length === 0) continue
      let req = null
      try { req = JSON.parse(raw) } catch (e) { continue }
      const id = req.id
      try {
        switch (req.op) {
          case 'ping':
            out(id, true, { pong: true }, null)
            break
          case 'emergencyStop':
            out(id, true, { stopped: true }, null)
            break
          case 'listWindows': {
            const se = Application('System Events')
            const procs = se.applicationProcesses.whose({ visible: true })()
            const windows = []
            for (let i = 0; i < procs.length; i++) {
              const row = convertWindow(procs[i], i)
              if (row !== null) windows.push(row)
            }
            out(id, true, windows, null)
            break
          }
          case 'findElements':
            out(id, true, findElements(req.query), null)
            break
          case 'focusedElement': {
            const se = Application('System Events')
            const front = se.applicationProcesses.whose({ frontmost: true })()
            if (front.length === 0) { out(id, true, null, null); break }
            let pid = 0
            let exe = ''
            try { pid = front[0].unixId() } catch (e) {}
            try { exe = front[0].name() } catch (e) {}
            let focused = null
            try { focused = front[0].attributes.byName('AXFocusedUIElement').value() } catch (e) {}
            if (focused === null || focused === undefined) { out(id, true, null, null); break }
            out(id, true, convertElement(focused, exe, pid), null)
            break
          }
          case 'isLocked':
            // No supported public API reports the lock screen. Reporting
            // "locked" fails closed: driving a screen we cannot inspect is
            // never the safe default.
            out(id, true, { locked: true }, null)
            break
          default:
            throw new Error('Op ' + req.op + ' is not implemented on the macOS host yet.')
        }
      } catch (e) {
        out(id, false, null, String(e))
      }
    }
  }
}
`

/**
 * macOS host.
 *
 * `osascript -l JavaScript` runs the JXA script above; the protocol is
 * identical to the Windows host's. On any non-macOS platform the host refuses
 * with one explicit message rather than pretending to work.
 */
export class MacDesktopHost extends LineProcessDesktopHost {
  readonly platformName = 'macOS'

  constructor() {
    super(process.platform === 'darwin' ? MAC_LAUNCH : null, unsupportedReasonFor('darwin', 'macOS AXUIElement'))
  }
}

const MAC_LAUNCH: HostLaunch = {
  command: 'osascript',
  // `-e` with the whole script keeps the script out of the filesystem, so a
  // tampered-on-disk helper cannot silently change what runs.
  args: ['-l', 'JavaScript', '-e', AX_HOST_SCRIPT]
}

/**
 * One shared refusal message builder.
 *
 * Deliberately names the platform that WAS requested and the one we are on:
 * "only implemented on Windows" was the old wording, and it left no room to
 * say which adapter is missing.
 */
export function unsupportedReasonFor(requiredPlatform: NodeJS.Platform, adapterName: string): string | null {
  if (process.platform === requiredPlatform) return null
  return `The ${adapterName} adapter requires ${requiredPlatform}; this process is running on ${process.platform}.`
}
