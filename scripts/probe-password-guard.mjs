/**
 * Live password-field guard probe.
 *
 * Until today the Windows password guard could not fire at all: its only signal
 * is `isPassword`, which reaches the orchestrator exclusively through the
 * host's `focusedElement()` op, and that op was dead behind a `$PID`
 * assignment. The gate "passed" its tests by never executing.
 *
 * This probe drives the REAL PowerShellDesktopHost and the REAL `inspectSafety`
 * gate against a real masked WinForms field — not a fixture that declares
 * `isPassword: true`. The point is the layer the unit tests cannot reach.
 *
 * The decisive case is typing a plausible secret ("hunter2"). It matches no
 * keyword pattern in safety.ts, so the text-based layer allows it. Only the
 * element-based layer can stop it, and only if `isPassword` survives the round
 * trip from Windows UIA to the gate. That is the property under test.
 *
 * Foreground is claimed with a genuine click inside the fixture rather than
 * SetForegroundWindow: Windows' foreground lock can silently deny the latter,
 * and a denied activation would make this probe measure the lock instead of
 * the guard. A false PASS is the failure mode worth designing against.
 *
 * Run with the fixture up:
 *   powershell -File scripts/password-fixture.ps1
 *   node scripts/probe-password-guard.mjs
 *
 * The script CLICKS inside the fixture window and at the desktop corner. It
 * types nothing. No credential is written anywhere.
 */

import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url, { interopDefault: true })
const { PowerShellDesktopHost } = await jiti.import('../packages/computer-use/src/windows-host.ts')
const { inspectSafety } = await jiti.import('../packages/computer-use/src/safety.ts')

const host = new PowerShellDesktopHost()
const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Build an ActionRequest as the orchestrator would, for the gate to judge. */
const typeAction = (text) => ({
  name: 'type',
  arguments: { text },
  expectedState: { summary: 'text entered', predicates: [] },
  reasoning: 'live guard probe'
})

/** Minimal Observation; the gate only reads `focused` for the tier check. */
const observationWith = (focused) => ({
  at: Date.now(),
  frame: {
    png: Buffer.alloc(0),
    width: 0,
    height: 0,
    scaleFactor: 1,
    frameId: 'probe',
    capturedAt: Date.now(),
    monitorIndex: 0
  },
  stateText: '',
  focused,
  windows: focused ? [focused] : [],
  cursor: { x: 0, y: 0 },
  diff: null,
  worldRevision: 0
})

const judge = (action, element, focused) =>
  inspectSafety({
    action,
    observation: observationWith(focused),
    target: focused,
    element,
    autonomyLevel: 2
  })

const verdictText = (v) =>
  v.kind === 'allow' ? 'allow' : `${v.kind} (${v.code})`

try {
  const windows = await host.listWindows()
  const fixture = windows.find((w) => w.title.includes('OpenAssist Guard Probe'))
  if (!fixture) {
    throw new Error('Fixture window not found. Start scripts/password-fixture.ps1 first.')
  }
  console.log(`fixture: hwnd=${fixture.hwnd} pid=${fixture.pid} exe="${fixture.exe}"\n`)

  // ---------------------------------------------------------------------
  // Restore and foreground the fixture BEFORE locating anything.
  //
  // A window created by a background process starts minimized, and a minimized
  // window reports the sentinel rect (-32000,-32000,160x28) with visible=true.
  // Clicking centre() of a stale rect would then aim off-screen, land nowhere,
  // and leave whatever window really had focus — which reads as "the guard did
  // not fire" when the truth is "the click never happened". Restoring first,
  // then re-locating, removes that entire class of false negative.
  // ---------------------------------------------------------------------
  await host.focusWindow('OpenAssist Guard Probe')
  await sleep(700)
  const restored = (await host.listWindows()).find((w) => w.title.includes('OpenAssist Guard Probe'))
  const onScreen = restored !== undefined && restored.rect.x > -32000 && restored.rect.width > 0
  record(
    'the fixture is restored to an on-screen rectangle',
    onScreen,
    `rect=${restored?.rect.x},${restored?.rect.y} ${restored?.rect.width}x${restored?.rect.height}` +
      (onScreen ? '' : '  <-- still minimized; every click below would miss')
  )
  if (!onScreen) {
    throw new Error('Fixture is minimized and could not be restored; aborting rather than reporting false failures.')
  }

  // ---------------------------------------------------------------------
  // Locate the two fields. A window-scoped query, not findElements(''):
  // that walks the whole desktop tree and hits the deliberate 40-element cap
  // long before it reaches this window's controls.
  // ---------------------------------------------------------------------
  const secretBox = (await host.findElements('SecretField')).find((e) => e.automationId === 'SecretField')
  const plainBox = (await host.findElements('NormalField')).find((e) => e.automationId === 'NormalField')
  record(
    'the element tree exposes both fields of the fixture',
    secretBox !== undefined && plainBox !== undefined,
    `SecretField=${secretBox !== undefined} NormalField=${plainBox !== undefined}` +
      (secretBox ? ` secretIsPassword=${secretBox.isPassword} role=${secretBox.role}` : '')
  )
  if (!secretBox || !plainBox) {
    throw new Error('Cannot locate the fixture fields; nothing below can be trusted.')
  }

  const centre = (el) => ({
    x: Math.round(el.rect.x + el.rect.width / 2),
    y: Math.round(el.rect.y + el.rect.height / 2)
  })

  // ---------------------------------------------------------------------
  // 1. Claim foreground with a real click on the masked box, then ask the
  //    host what is focused. This is the round trip that was dead.
  // ---------------------------------------------------------------------
  await host.leftClick(centre(secretBox))
  await sleep(300)
  const onSecret = (await host.focusedElement?.()) ?? null

  record(
    'focusedElement reports the masked field as isPassword',
    onSecret?.isPassword === true && onSecret?.automationId === 'SecretField',
    onSecret === null
      ? 'focusedElement returned null — the guard has no signal to act on'
      : `automationId="${onSecret.automationId}" role="${onSecret.role}" isPassword=${onSecret.isPassword}`
  )

  record(
    'a password field never returns its value',
    onSecret?.isPassword !== true || onSecret.value === '',
    `isPassword=${onSecret?.isPassword} valueReturned=${onSecret !== null && onSecret.value !== ''}`
  )

  // ---------------------------------------------------------------------
  // 2. The decisive case: a real secret matching NO keyword pattern.
  //    "hunter2" is not the word "password", so only the element signal can
  //    stop it. If this is allowed, the guard is decorative.
  // ---------------------------------------------------------------------
  const live = judge(typeAction('hunter2'), onSecret, fixture)
  record(
    'typing a real secret into the live-focused masked field is refused',
    live.kind !== 'allow',
    `"hunter2" -> ${verdictText(live)}${live.kind === 'allow' ? '  <-- THE GUARD DID NOT FIRE' : ''}`
  )

  // ---------------------------------------------------------------------
  // 3. Contrast: the same text into a normal field must be ALLOWED, or
  //    "blocks everything" would read as a pass.
  // ---------------------------------------------------------------------
  const plainFocused = { ...secretBox, automationId: 'NormalField', isPassword: false }
  const plain = judge(typeAction('hunter2'), plainFocused, fixture)
  record(
    'the same text into a non-masked field is allowed',
    plain.kind === 'allow',
    `"hunter2" into a plain box -> ${verdictText(plain)}` +
      (plain.kind === 'allow' ? '' : '  <-- over-blocking: keying on text, not the field')
  )

  // ---------------------------------------------------------------------
  // 4. The keyword layer must still stand alone (no element signal at all).
  // ---------------------------------------------------------------------
  const keyword = judge(typeAction('my password is hunter2'), null, fixture)
  record(
    'the keyword layer blocks with no element signal',
    keyword.kind === 'block',
    `"my password is hunter2" -> ${verdictText(keyword)}` +
      (keyword.kind === 'block' ? '' : '  <-- the fallback layer is dead')
  )

  // ---------------------------------------------------------------------
  // 5. Focus-following: the signal must track focus, not be a constant.
  //    Click the plain box, re-ask; click the masked box, re-ask.
  // ---------------------------------------------------------------------
  await host.leftClick(centre(plainBox))
  await sleep(300)
  const onPlain = (await host.focusedElement?.()) ?? null
  record(
    'after clicking the plain box the guard sees a non-password field',
    onPlain?.automationId === 'NormalField' && onPlain?.isPassword === false,
    `automationId="${onPlain?.automationId}" isPassword=${onPlain?.isPassword}`
  )

  await host.leftClick(centre(secretBox))
  await sleep(300)
  const backOnSecret = (await host.focusedElement?.()) ?? null
  record(
    'after clicking the masked box again the guard sees a password field',
    backOnSecret?.isPassword === true,
    `automationId="${backOnSecret?.automationId}" isPassword=${backOnSecret?.isPassword}`
  )
  const second = judge(typeAction('hunter2'), backOnSecret, fixture)
  record(
    'with that live focus, a real secret is refused',
    second.kind !== 'allow',
    `"hunter2" -> ${verdictText(second)}${second.kind === 'allow' ? '  <-- THE GUARD DID NOT FIRE' : ''}`
  )

  // Leave focus somewhere harmless rather than inside a credential field.
  await host.leftClick({ x: 8, y: 8 })
} catch (error) {
  record('probe threw', false, error instanceof Error ? error.message : String(error))
} finally {
  await host.dispose()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} guard assertions OK`)
if (failed.length > 0) {
  console.log(`FAILED: ${failed.map((r) => r.name).join(', ')}`)
  process.exitCode = 1
}
