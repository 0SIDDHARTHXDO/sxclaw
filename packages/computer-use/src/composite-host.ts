import type { DesktopHost, Point, ProcessInfo, Rect, ScreenFrame, UiElement, WindowInfo } from './types'

/** Lets the Electron capture path replace GDI while UIA/input stay on the Windows host. */
export class CompositeDesktopHost implements DesktopHost {
  readonly #inner: DesktopHost
  readonly #capture: (blocked?: readonly Rect[], foreground?: WindowInfo) => Promise<ScreenFrame>

  readonly fillField?: NonNullable<DesktopHost['fillField']>
  readonly inspectControls?: NonNullable<DesktopHost['inspectControls']>
  readonly foregroundWindow?: NonNullable<DesktopHost['foregroundWindow']>

  constructor(inner: DesktopHost, capture: (blocked?: readonly Rect[], foreground?: WindowInfo) => Promise<ScreenFrame>) {
    this.#inner = inner
    if (inner.foregroundWindow) this.foregroundWindow = inner.foregroundWindow.bind(inner)
    if (inner.inspectControls) this.inspectControls = inner.inspectControls.bind(inner)
    if (inner.fillField) this.fillField = inner.fillField.bind(inner)
    this.#capture = capture
  }

  capturePrimary(blocked?: readonly Rect[], foreground?: WindowInfo): Promise<ScreenFrame> {
    return this.#capture(blocked ?? [], foreground)
  }

  listWindows(): Promise<readonly WindowInfo[]> {
    return this.#inner.listWindows()
  }

  windowFromPoint(point: Point): Promise<WindowInfo | null> {
    return this.#inner.windowFromPoint(point)
  }

  findElements(query: string, expectedHwnd?: number): Promise<readonly UiElement[]> {
    return this.#inner.findElements(query, expectedHwnd)
  }

  invokeElement(elementId: string): Promise<{ ok: boolean; note: string }> {
    return this.#inner.invokeElement(elementId)
  }

  focusWindow(titleSubstring: string, expected?: Pick<WindowInfo, 'hwnd' | 'pid'>): Promise<{ ok: boolean; note: string }> {
    return this.#inner.focusWindow(titleSubstring, expected)
  }

  openApplication(nameOrPath: string): Promise<{ ok: boolean; note: string }> {
    return this.#inner.openApplication(nameOrPath)
  }

  listProcesses(): Promise<readonly ProcessInfo[]> {
    return this.#inner.listProcesses()
  }

  move(point: Point, expectedHwnd?: number): Promise<void> {
    return this.#inner.move(point, expectedHwnd)
  }

  leftClick(point: Point, double?: boolean, expectedHwnd?: number): Promise<void> {
    return this.#inner.leftClick(point, double, expectedHwnd)
  }

  rightClick(point: Point, expectedHwnd?: number): Promise<void> {
    return this.#inner.rightClick(point, expectedHwnd)
  }

  middleClick(point: Point, expectedHwnd?: number): Promise<void> {
    return this.#inner.middleClick(point, expectedHwnd)
  }

  drag(from: Point, to: Point, durationMs: number, expected?: { from: WindowInfo; to: WindowInfo }): Promise<void> {
    return this.#inner.drag(from, to, durationMs, expected)
  }

  scroll(point: Point, amount: number, expectedHwnd?: number): Promise<void> {
    return this.#inner.scroll(point, amount, expectedHwnd)
  }

  typeText(text: string, expectedHwnd?: number): Promise<void> {
    return this.#inner.typeText(text, expectedHwnd)
  }

  key(combo: string, expectedHwnd?: number): Promise<void> {
    return this.#inner.key(combo, expectedHwnd)
  }

  releaseHeld(): Promise<void> {
    return this.#inner.releaseHeld()
  }

  clipboardRead(): Promise<string> {
    return this.#inner.clipboardRead()
  }

  clipboardWrite(text: string): Promise<void> {
    return this.#inner.clipboardWrite(text)
  }

  fileExists(path: string): Promise<boolean> {
    return this.#inner.fileExists(path)
  }

  readFileHead(path: string, maxBytes: number): Promise<string> {
    return this.#inner.readFileHead(path, maxBytes)
  }

  readText(region?: Rect, expectedHwnd?: number): Promise<string> {
    return this.#inner.readText(region, expectedHwnd)
  }

  async focusedElement(): Promise<UiElement | null> {
    // Capture is the delegated concern; focus inspection is not. Forwarding
    // (rather than returning null) keeps the password-field signal intact.
    return this.#inner.focusedElement === undefined ? null : this.#inner.focusedElement()
  }

  isWorkstationLocked(): Promise<boolean> {
    return this.#inner.isWorkstationLocked()
  }

  emergencyStop(): Promise<void> {
    return this.#inner.emergencyStop()
  }
}
