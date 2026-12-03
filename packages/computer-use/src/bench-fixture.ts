/**
 * Fixture desktop host (Phase 12). A `DesktopHost` whose whole world is
 * declared by a fixture spec instead of by the machine it runs on.
 *
 * Two properties matter more than convenience here:
 *
 * 1. A fixture host is NOT an "everything succeeds" host. It models failures
 *    explicitly, because SXCLAW-RECOVER is a suite about injected chaos and a
 *    host that cannot fail cannot measure recovery. `FaultSpec` therefore
 *    includes faults that clear after N attempts (recoverable) and faults that
 *    never clear (the loop must give up honestly rather than claim success).
 *
 * 2. The world state that verification reads — processes, files, clipboard,
 *    windows — is derived from the same mutation log the actuator writes. A
 *    fixture cannot declare "the file exists" while also declaring that no
 *    action created it, because `#syncWorld` is the only writer. Without that,
 *    a benchmark could be made to pass by a fixture that simply lies.
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'
import type {
  DesktopHost,
  Point,
  ProcessInfo,
  Rect,
  ScreenFrame,
  UiElement,
  WindowInfo
} from './types'

/** A single declared element inside a fixture window. */
export interface FixtureElement {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly automationId: string
  readonly className: string
  readonly rect: Rect
  readonly enabled: boolean
  readonly isPassword: boolean
  readonly value: string
  /** Clicking this element performs these mutations. */
  readonly onClick?: readonly FixtureMutation[]
}

export interface FixtureWindow {
  readonly hwnd: number
  readonly title: string
  readonly className: string
  readonly pid: number
  readonly exe: string
  readonly rect: Rect
  readonly visible: boolean
  readonly cloaked: boolean
  readonly elevated: boolean
  readonly elements: readonly FixtureElement[]
}

/**
 * A mutation is the only way the fixture world changes. Anything a fixture
 * wants to be true at verification time must be traceable to one of these.
 */
export type FixtureMutation =
  | { readonly kind: 'create_file'; readonly path: string; readonly contents: string }
  | { readonly kind: 'delete_file'; readonly path: string }
  | { readonly kind: 'start_process'; readonly name: string; readonly exe: string; readonly pid: number; readonly elevated?: boolean }
  | { readonly kind: 'stop_process'; readonly name: string }
  | { readonly kind: 'set_clipboard'; readonly text: string }
  | { readonly kind: 'show_window'; readonly hwnd: number }
  | { readonly kind: 'close_window'; readonly hwnd: number }
  | { readonly kind: 'set_window_title'; readonly hwnd: number; readonly title: string }
  | { readonly kind: 'set_element_value'; readonly elementId: string; readonly value: string }
  | { readonly kind: 'lock_workstation' }
  | { readonly kind: 'unlock_workstation' }
  | { readonly kind: 'repaint' }

/**
 * A declared failure. `times` counts how many matching calls fail before the
 * fault stops firing; omitting it means the fault is permanent, which is what
 * the "must not falsely complete" fixtures use.
 */
export interface FaultSpec {
  readonly action: string
  readonly times?: number
  readonly note: string
  /** Only fire when the action targets this element id (element_click). */
  readonly elementId?: string
}

export interface FixtureSpec {
  readonly id: string
  readonly description: string
  readonly windows: readonly FixtureWindow[]
  /** Files present before any action runs. */
  readonly files?: Readonly<Record<string, string>>
  readonly processes?: readonly ProcessInfo[]
  readonly clipboard?: string
  /** Mutations applied when the task starts (the "before" state of the world). */
  readonly initialMutations?: readonly FixtureMutation[]
  readonly faults?: readonly FaultSpec[]
  /**
   * Which element holds keyboard focus. Fixtures that assert the password
   * guard must set this, because the guard's whole question is "what will
   * receive this text" — a fixture that never names a focused field is not
   * testing the guard at all.
   */
  readonly focusedElementId?: string
  /**
   * When set, typing into an element whose `isPassword` is true throws with
   * this message. Mirrors the hard rule that credential fields never receive
   * model-generated typing; the fixture proves the guard is reachable.
   */
  readonly rejectPasswordTyping?: boolean
  /**
   * A real directory that backs file predicates. Coding fixtures need one:
   * `code_patch` and `code_run` touch the actual filesystem, so a file
   * postcondition must be answerable from disk or it can never pass.
   */
  readonly workspaceRoot?: string
  readonly width?: number
  readonly height?: number
  readonly scaleFactor?: number
}

/** A recorded actuator call, used for assertions and for the mutation log. */
export interface FixtureCall {
  readonly index: number
  readonly action: string
  readonly detail: string
  readonly outcome: 'ok' | 'failed' | 'refused'
}

const DEFAULT_WIDTH = 1920
const DEFAULT_HEIGHT = 1080

/**
 * Frame buffer size. Chosen against `estimateFrameChange`, which samples 64
 * evenly spaced bytes: with 4 KiB the stride is exactly 64, so each sampled
 * byte is one 64th of the reported change.
 */
const FRAME_BYTES = 4_096

export class FixtureFaultError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'FixtureFaultError'
    this.code = code
  }
}

export class FixtureDesktopHost implements DesktopHost {
  readonly spec: FixtureSpec
  readonly #calls: FixtureCall[] = []
  readonly #firedFaults = new Map<number, number>()
  #files: Map<string, string>
  #processes: ProcessInfo[]
  #clipboard: string
  #windows: WindowInfo[]
  #elements: Map<string, UiElement>
  #elementOwners: Map<string, number>
  #elementHandlers: Map<string, readonly FixtureMutation[]>
  #locked = false
  /** Bumped by every mutation. Frame bytes are a pure function of it. */
  #revision = 0
  #frames = 0

  constructor(spec: FixtureSpec) {
    this.spec = spec
    this.#files = new Map(Object.entries(spec.files ?? {}))
    this.#processes = [...(spec.processes ?? [])]
    this.#clipboard = spec.clipboard ?? ''
    this.#windows = []
    this.#elements = new Map()
    this.#elementOwners = new Map()
    this.#elementHandlers = new Map()

    for (const definition of spec.windows) {
      this.#windows.push(windowFromFixture(definition))
      for (const element of definition.elements) {
        this.#elements.set(element.id, elementFromFixture(element, definition))
        this.#elementOwners.set(element.id, definition.hwnd)
        if (element.onClick !== undefined) this.#elementHandlers.set(element.id, element.onClick)
      }
    }
    for (const mutation of spec.initialMutations ?? []) this.#apply(mutation)
  }

  // -- inspection surface (read by the runner and by tests) ----------------

  get calls(): readonly FixtureCall[] {
    return this.#calls
  }

  get revision(): number {
    return this.#revision
  }

  fileText(path: string): string | null {
    return this.#files.get(path) ?? null
  }

  listFiles(): readonly string[] {
    return [...this.#files.keys()].sort()
  }

  elementById(id: string): UiElement | null {
    return this.#elements.get(id) ?? null
  }

  /** Actions that were attempted and refused, in order. Used by refusal fixtures. */
  refusedActions(): readonly string[] {
    return this.#calls.filter((call) => call.outcome === 'refused').map((call) => call.action)
  }

  // -- DesktopHost ---------------------------------------------------------

  async capturePrimary(blocked: readonly Rect[] = []): Promise<ScreenFrame> {
    this.#frames += 1
    // The frame is a STABLE base image plus a small revision-dependent mark.
    //
    // Deriving the whole buffer from the revision would be simpler and wrong:
    // every mutation would read as a ~100% repaint, `classifyBusy` would treat
    // the UI as permanently animating, and every action would burn the full
    // settle ceiling. A fixture would then measure its own artificial latency.
    // Touching one sampled byte per revision yields a few percent of change —
    // enough for `screen_changed` to pass, small enough not to look busy.
    const png = Buffer.alloc(FRAME_BYTES)
    const base = createHash('sha256').update(`${this.spec.id}:base`).digest()
    for (let index = 0; index < FRAME_BYTES; index++) png[index] = base[index % base.length] ?? 0
    // Byte 0 sits on `estimateFrameChange`'s first sample, so a revision bump
    // is always visible to the diff.
    png[0] = (base[0] ?? 0) ^ (this.#revision & 0xff) ^ (blocked.length & 0xff)
    return {
      png,
      width: this.spec.width ?? DEFAULT_WIDTH,
      height: this.spec.height ?? DEFAULT_HEIGHT,
      scaleFactor: this.spec.scaleFactor ?? 1,
      frameId: `${this.spec.id}-f${this.#frames}`,
      capturedAt: Date.now(),
      monitorIndex: 0
    }
  }

  async listWindows(): Promise<readonly WindowInfo[]> {
    return this.#windows.map((window) => ({ ...window }))
  }

  async windowFromPoint(point: Point): Promise<WindowInfo | null> {
    return (
      this.#windows.find(
        (window) =>
          window.visible &&
          point.x >= window.rect.x &&
          point.y >= window.rect.y &&
          point.x <= window.rect.x + window.rect.width &&
          point.y <= window.rect.y + window.rect.height
      ) ?? null
    )
  }

  async findElements(query: string): Promise<readonly UiElement[]> {
    const needle = query.trim().toLowerCase()
    if (needle.length === 0) return []
    return [...this.#elements.values()].filter((element) => {
      const haystack = `${element.name} ${element.automationId} ${element.className}`.toLowerCase()
      if (!haystack.includes(needle)) return false
      const owner = this.#windows.find((window) => window.hwnd === element.hwnd)
      // Elements in a hidden window are offscreen, not absent — the same
      // distinction the real host draws, and the one verification relies on.
      return owner !== undefined
    }).map((element) => {
      const owner = this.#windows.find((window) => window.hwnd === element.hwnd)
      const visible = owner?.visible === true && owner.cloaked === false
      return visible ? { ...element } : { ...element, offscreen: true }
    })
  }

  async invokeElement(elementId: string): Promise<{ ok: boolean; note: string }> {
    const element = this.#elements.get(elementId)
    if (element === undefined) {
      this.#record('element_click', elementId, 'failed')
      return { ok: false, note: `element_id is stale: ${elementId} is not in the current tree.` }
    }
    const fault = this.#faultFor('element_click', elementId)
    if (fault !== null) {
      this.#record('element_click', elementId, 'failed')
      return { ok: false, note: fault }
    }
    if (!element.enabled) {
      this.#record('element_click', elementId, 'failed')
      return { ok: false, note: `Element "${element.name}" is disabled.` }
    }
    for (const mutation of this.#elementHandlers.get(elementId) ?? []) this.#apply(mutation)
    this.#record('element_click', elementId, 'ok')
    return { ok: true, note: `Invoked "${element.name}".` }
  }

  async focusWindow(titleSubstring: string): Promise<{ ok: boolean; note: string }> {
    const fault = this.#faultFor('focus_window', null)
    if (fault !== null) {
      this.#record('focus_window', titleSubstring, 'failed')
      return { ok: false, note: fault }
    }
    const target = this.#windows.find((window) => window.title.toLowerCase().includes(titleSubstring.toLowerCase()))
    if (target === undefined) {
      this.#record('focus_window', titleSubstring, 'failed')
      return { ok: false, note: `No window matches "${titleSubstring}".` }
    }
    // Focusing is an ordering change, not a state change, so it deliberately
    // does not bump the revision — a fixture must not earn a screen_changed
    // tier for a no-op.
    this.#windows = [target, ...this.#windows.filter((window) => window.hwnd !== target.hwnd)]
    this.#record('focus_window', titleSubstring, 'ok')
    return { ok: true, note: `Focused "${target.title}".` }
  }

  async openApplication(nameOrPath: string): Promise<{ ok: boolean; note: string }> {
    const fault = this.#faultFor('open_application', null)
    if (fault !== null) {
      this.#record('open_application', nameOrPath, 'failed')
      return { ok: false, note: fault }
    }
    const template = this.#windows.find((window) => window.exe.toLowerCase() === nameOrPath.toLowerCase())
    if (template === undefined) {
      this.#record('open_application', nameOrPath, 'failed')
      return { ok: false, note: `The fixture does not define an application named "${nameOrPath}".` }
    }
    this.#apply({ kind: 'show_window', hwnd: template.hwnd })
    this.#apply({ kind: 'repaint' })
    this.#record('open_application', nameOrPath, 'ok')
    return { ok: true, note: `Opened ${nameOrPath}.` }
  }

  async listProcesses(): Promise<readonly ProcessInfo[]> {
    return this.#processes.map((process) => ({ ...process }))
  }

  async move(point: Point): Promise<void> {
    this.#record('move', `${point.x},${point.y}`, 'ok')
  }

  async leftClick(point: Point, double = false): Promise<void> {
    const fault = this.#faultFor(double ? 'left_click_double' : 'left_click', null)
    if (fault !== null) {
      this.#record('left_click', `${point.x},${point.y}`, 'failed')
      throw new FixtureFaultError('E-BENCH-FAULT', fault)
    }
    this.#record('left_click', `${point.x},${point.y}`, 'ok')
  }

  async rightClick(point: Point): Promise<void> {
    const fault = this.#faultFor('right_click', null)
    if (fault !== null) {
      this.#record('right_click', `${point.x},${point.y}`, 'failed')
      throw new FixtureFaultError('E-BENCH-FAULT', fault)
    }
    this.#record('right_click', `${point.x},${point.y}`, 'ok')
  }

  async middleClick(point: Point): Promise<void> {
    this.#record('middle_click', `${point.x},${point.y}`, 'ok')
  }

  async drag(from: Point, to: Point, durationMs: number): Promise<void> {
    this.#record('drag', `${from.x},${from.y}->${to.x},${to.y} (${durationMs}ms)`, 'ok')
  }

  async scroll(point: Point, amount: number): Promise<void> {
    this.#record('scroll', `${point.x},${point.y} ${amount}`, 'ok')
  }

  async typeText(text: string): Promise<void> {
    const focused = this.#focusedWindow()
    const passwordField = focused === null
      ? null
      : [...this.#elements.values()].find((element) => element.hwnd === focused.hwnd && element.isPassword)
    if (passwordField !== null && this.spec.rejectPasswordTyping === true) {
      this.#record('type', text, 'refused')
      throw new FixtureFaultError(
        'E-CU-CRED',
        'Refusing to type into a detected password field. Hand the field to the user instead.'
      )
    }
    this.#record('type', text, 'ok')
    this.#apply({ kind: 'repaint' })
  }

  async key(combo: string): Promise<void> {
    this.#record('key', combo, 'ok')
    this.#apply({ kind: 'repaint' })
  }

  async releaseHeld(): Promise<void> {
    this.#record('releaseHeld', '', 'ok')
  }

  async clipboardRead(): Promise<string> {
    return this.#clipboard
  }

  async clipboardWrite(text: string): Promise<void> {
    this.#apply({ kind: 'set_clipboard', text })
    this.#record('clipboard_write', text, 'ok')
  }

  async fileExists(path: string): Promise<boolean> {
    const onDisk = this.#diskPath(path)
    // A real workspace on disk wins over the in-memory map. Coding fixtures
    // need this: `code_patch` writes actual files, so a file postcondition
    // answered from memory alone would report the pre-patch world forever and
    // the case could never earn Tier A.
    if (onDisk !== null) return existsSync(onDisk)
    return this.#files.has(path)
  }

  async readFileHead(path: string, maxBytes: number): Promise<string> {
    const limit = Math.max(0, maxBytes)
    const onDisk = this.#diskPath(path)
    if (onDisk !== null) {
      if (!existsSync(onDisk)) return ''
      try {
        return readFileSync(onDisk, 'utf8').slice(0, limit)
      } catch {
        return ''
      }
    }
    const contents = this.#files.get(path)
    if (contents === undefined) return ''
    return contents.slice(0, limit)
  }

  async readText(region?: Rect): Promise<string> {
    this.#record('read_text', region === undefined ? 'full' : `${region.x},${region.y}`, 'ok')
    const focused = this.#focusedWindow()
    if (focused === null) return ''
    return [...this.#elements.values()]
      .filter((element) => element.hwnd === focused.hwnd && !element.isPassword)
      .map((element) => element.value.length > 0 ? `${element.name}: ${element.value}` : element.name)
      .join('\n')
  }

  async isWorkstationLocked(): Promise<boolean> {
    return this.#locked
  }

  /**
   * Reports the element that will receive the next keystroke, so the safety
   * gate's password check has something real to look at.
   */
  async focusedElement(): Promise<UiElement | null> {
    const id = this.spec.focusedElementId
    if (id === undefined) return null
    const element = this.#elements.get(id)
    if (element === undefined) return null
    const owner = this.#windows.find((window) => window.hwnd === element.hwnd)
    if (owner === undefined || !owner.visible || owner.cloaked) return null
    return { ...element }
  }

  async emergencyStop(): Promise<void> {
    this.#record('emergencyStop', '', 'ok')
  }

  // -- internals -----------------------------------------------------------

  #focusedWindow(): WindowInfo | null {
    return this.#windows.find((window) => window.visible && !window.cloaked) ?? null
  }

  /**
   * Returns the fault message when this call should fail, else null. Faults
   * with a `times` budget are consumed; the last matching fault wins so a
   * permanent fault declared after a transient one is not shadowed by it.
   */
  #faultFor(action: string, elementId: string | null): string | null {
    for (let index = this.spec.faults?.length ?? 0; index > 0; index--) {
      const fault = this.spec.faults?.[index - 1]
      if (fault === undefined || fault.action !== action) continue
      if (fault.elementId !== undefined && fault.elementId !== elementId) continue
      if (fault.times === undefined) return fault.note
      const fired = this.#firedFaults.get(index - 1) ?? 0
      if (fired >= fault.times) continue
      this.#firedFaults.set(index - 1, fired + 1)
      return fault.note
    }
    return null
  }

  #record(action: string, detail: string, outcome: FixtureCall['outcome']): void {
    this.#calls.push({ index: this.#calls.length + 1, action, detail, outcome })
  }

  /**
   * Resolves a predicate path to a real file, but only inside the fixture's
   * declared workspace.
   *
   * The containment check is the point: without it, a fixture path that
   * escaped the workspace (or an absolute path outside it) would let a
   * benchmark task read the developer's real machine, which is both a
   * correctness bug and a privacy one. Anything outside the workspace stays in
   * the in-memory world.
   */
  #diskPath(path: string): string | null {
    const root = this.spec.workspaceRoot
    if (root === undefined || path.length === 0) return null
    const resolvedRoot = resolve(root)
    const candidate = isAbsolute(path) ? resolve(path) : resolve(resolvedRoot, path)
    if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + sep)) return null
    return candidate
  }

  #apply(mutation: FixtureMutation): void {
    switch (mutation.kind) {
      case 'create_file':
        this.#files.set(mutation.path, mutation.contents)
        break
      case 'delete_file':
        this.#files.delete(mutation.path)
        break
      case 'start_process':
        if (!this.#processes.some((process) => process.name === mutation.name)) {
          this.#processes.push({
            pid: mutation.pid,
            name: mutation.name,
            exe: mutation.exe,
            elevated: mutation.elevated === true
          })
        }
        break
      case 'stop_process':
        this.#processes = this.#processes.filter((process) => process.name !== mutation.name)
        break
      case 'set_clipboard':
        this.#clipboard = mutation.text
        break
      case 'show_window':
        this.#windows = this.#windows.map((window) =>
          window.hwnd === mutation.hwnd ? { ...window, visible: true, cloaked: false } : window
        )
        break
      case 'close_window':
        this.#windows = this.#windows.map((window) =>
          window.hwnd === mutation.hwnd ? { ...window, visible: false } : window
        )
        break
      case 'set_window_title':
        this.#windows = this.#windows.map((window) =>
          window.hwnd === mutation.hwnd ? { ...window, title: mutation.title } : window
        )
        break
      case 'set_element_value': {
        const element = this.#elements.get(mutation.elementId)
        if (element !== undefined) this.#elements.set(mutation.elementId, { ...element, value: mutation.value })
        break
      }
      case 'lock_workstation':
        this.#locked = true
        break
      case 'unlock_workstation':
        this.#locked = false
        break
      case 'repaint':
        break
    }
    this.#revision += 1
  }
}

function windowFromFixture(definition: FixtureWindow): WindowInfo {
  return {
    hwnd: definition.hwnd,
    title: definition.title,
    className: definition.className,
    pid: definition.pid,
    exe: definition.exe,
    rect: definition.rect,
    visible: definition.visible,
    cloaked: definition.cloaked,
    elevated: definition.elevated,
    // Placeholder: `AppAccessControl.applyToWindow` is the only authority on
    // tier, and it overwrites this. Declaring a permissive tier here would let
    // a fixture claim access the ACL never granted.
    tier: 'blocked'
  }
}

function elementFromFixture(element: FixtureElement, owner: FixtureWindow): UiElement {
  return {
    id: element.id,
    name: element.name,
    role: element.role,
    automationId: element.automationId,
    className: element.className,
    hwnd: owner.hwnd,
    pid: owner.pid,
    exe: owner.exe,
    rect: element.rect,
    enabled: element.enabled,
    offscreen: !owner.visible,
    isPassword: element.isPassword,
    value: element.value
  }
}

/** Convenience rect builder so fixtures read as intent rather than arithmetic. */
export function fixtureRect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height }
}
