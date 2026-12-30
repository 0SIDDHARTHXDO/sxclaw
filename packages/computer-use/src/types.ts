export type AppTier = 'full' | 'click' | 'read' | 'blocked'

export type EvidenceTier = 'A' | 'B' | 'C' | 'D'

export type AutonomyLevel = 0 | 1 | 2 | 3

export type RecoveryStep =
  | 'R0'
  | 'R1'
  | 'R2'
  | 'R3'
  | 'R4'
  | 'R5'
  | 'R6'
  | 'R7'
  | 'R8'
  | 'R9'
  | 'R10'

export type OrchestratorState =
  | 'idle'
  | 'consent'
  | 'planning'
  | 'acting'
  | 'observing'
  | 'verifying'
  | 'recovering'
  | 'awaiting_user'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'aborted'

export interface Point {
  readonly x: number
  readonly y: number
}

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface ScreenFrame {
  readonly png: Buffer
  readonly width: number
  readonly height: number
  readonly scaleFactor: number
  readonly frameId: string
  readonly capturedAt: number
  readonly foregroundVisible?: boolean
  readonly monitorIndex: number
  /** OS coordinates of this capture. A display left of the primary can start below zero. */
  readonly physicalBounds?: Rect
  readonly displayId?: number
}

export interface CoordinateFrame {
  readonly frameId: string
  readonly screenshotWidth: number
  readonly screenshotHeight: number
  readonly physicalWidth: number
  readonly physicalHeight: number
  readonly origin?: Point
  readonly scaleFactor: number
}

export interface WindowInfo {
  readonly hwnd: number
  readonly captureRect?: Rect
  readonly occludedBy?: readonly Rect[]
  readonly title: string
  readonly className: string
  readonly pid: number
  readonly exe: string
  readonly rect: Rect
  readonly visible: boolean
  readonly cloaked: boolean
  readonly elevated: boolean
  readonly tier: AppTier
}

export interface ProcessInfo {
  readonly pid: number
  readonly name: string
  readonly exe: string
  readonly elevated: boolean
}

export interface UiElement {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly automationId: string
  readonly className: string
  readonly hwnd: number
  readonly pid: number
  readonly exe: string
  readonly rect: Rect
  readonly enabled: boolean
  readonly offscreen: boolean
  readonly isPassword: boolean
  readonly value: string
}

export interface PixelDiff {
  readonly changedPercent: number
  readonly dirtyRect: Rect | null
  readonly note: string
}

export interface StatePredicate {
  readonly kind:
    | 'window_title'
    | 'window_exists'
    | 'process_running'
    | 'file_exists'
    | 'file_contains'
    | 'element_exists'
    | 'element_enabled'
    | 'focus_is'
    | 'clipboard_contains'
    | 'http_ok'
    | 'screen_changed'
    | 'no_uac'
    | 'custom'
  readonly target?: string
  readonly value?: string
  readonly minChangePercent?: number
}

export interface ExpectedState {
  readonly summary: string
  readonly predicates: readonly StatePredicate[]
  readonly settleMs?: number
}

export interface Observation {
  readonly at: number
  readonly frame: ScreenFrame
  readonly stateText: string
  readonly focused: WindowInfo | null
  readonly windows: readonly WindowInfo[]
  readonly cursor: Point
  readonly diff: PixelDiff | null
  readonly worldRevision: number
}

export interface ActionRequest {
  readonly name: string
  readonly arguments: Record<string, unknown>
  readonly expectedState: ExpectedState
  readonly reasoning: string
}

export interface ExportReceipt {
  readonly summary: string
  readonly counts: Readonly<Record<'original' | 'revised' | 'added' | 'removed' | 'changed' |
    'unchanged' | 'changedFields' | 'reviewRows', number>>
}

export interface ActionResult {
  readonly batchReceipt?: import('./batch-intent').BatchReceipt
  readonly exportReceipt?: ExportReceipt
  readonly ok: boolean
  readonly name: string
  readonly note: string
  readonly error?: string
  readonly frontmostApp: string | null
  readonly usedAccessibility: boolean
  readonly usedCoordinates: boolean
  readonly observation: Observation
  readonly evidenceTier: EvidenceTier | null
  readonly evidence: string | null
}

export interface VerificationResult {
  readonly passed: boolean
  readonly tier: EvidenceTier | null
  readonly notes: readonly string[]
  readonly failedPredicates: readonly string[]
}

export interface RecoveryDecision {
  readonly step: RecoveryStep
  readonly strategy: string
  readonly question: string | null
  readonly abort: boolean
}

export interface DesktopHost {
  capturePrimary(blocked?: readonly Rect[], foreground?: WindowInfo): Promise<ScreenFrame>
  listWindows(): Promise<readonly WindowInfo[]>
  /** Fresh foreground identity for validation. No enumeration or capture metadata. */
  foregroundWindow?(): Promise<WindowInfo | null>
  windowFromPoint(point: Point): Promise<WindowInfo | null>
  findElements(query: string, expectedHwnd?: number): Promise<readonly UiElement[]>
  /** Discovery only. Never include field contents or handles that could perform an action. */
  inspectControls?(query: string, expectedHwnd: number): Promise<readonly { name: string; role: string; enabled: boolean }[]>
  fillField?(elementId: string, text: string, expectedHwnd: number): Promise<boolean>
  invokeElement(elementId: string): Promise<{ ok: boolean; note: string }>
  focusWindow(titleSubstring: string, expected?: Pick<WindowInfo, 'hwnd' | 'pid'>): Promise<{ ok: boolean; note: string }>
  openApplication(nameOrPath: string): Promise<{ ok: boolean; note: string }>
  listProcesses(): Promise<readonly ProcessInfo[]>
  move(point: Point, expectedHwnd?: number): Promise<void>
  leftClick(point: Point, double?: boolean, expectedHwnd?: number): Promise<void>
  rightClick(point: Point, expectedHwnd?: number): Promise<void>
  middleClick(point: Point, expectedHwnd?: number): Promise<void>
  drag(from: Point, to: Point, durationMs: number, expected?: { from: WindowInfo; to: WindowInfo }): Promise<void>
  scroll(point: Point, amount: number, expectedHwnd?: number): Promise<void>
  typeText(text: string, expectedHwnd?: number): Promise<void>
  key(combo: string, expectedHwnd?: number): Promise<void>
  releaseHeld(): Promise<void>
  clipboardRead(): Promise<string>
  clipboardWrite(text: string): Promise<void>
  fileExists(path: string): Promise<boolean>
  readFileHead(path: string, maxBytes: number): Promise<string>
  readText(region?: Rect, expectedHwnd?: number): Promise<string>
  /**
   * The UI element that currently owns keyboard focus, when the platform can
   * report it. Optional because not every host can: a host without it simply
   * cannot supply the password-field signal, and the safety gate must know
   * that rather than assume the field is safe.
   */
  focusedElement?(): Promise<UiElement | null>
  isWorkstationLocked(): Promise<boolean>
  emergencyStop(): Promise<void>
  /**
   * Release the host's resources, terminating any child process it owns.
   *
   * Optional because the fixture host is entirely in-process and has nothing to
   * release; the platform hosts implement it so a session end does not leave a
   * PowerShell, osascript, or python3 process running behind it.
   */
  dispose?(): Promise<void>
}

export interface ComputerUsePorts {
  readonly host: DesktopHost
  readonly now?: () => number
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly askUser?: (question: string, signal: AbortSignal) => Promise<string | null>
  readonly recordFrame?: (sessionId: string, step: number, frame: ScreenFrame) => Promise<void>
  readonly httpGet?: (url: string, signal: AbortSignal) => Promise<{ status: number; body: string }>
}

export const LOOP_CAPS = Object.freeze({
  maxSteps: 40,
  maxDurationMs: 10 * 60 * 1_000,
  maxIdenticalActions: 2,
  noProgressSteps: 5,
  maxRecoveryPerStep: 10,
  maxImagesInContext: 3,
  typeTextLimit: 5_000,
  settleDefaultMs: 350,
  settleClickMs: 1_200,
  settlePollMs: 120,
  settleMaxMs: 3_000,
  emergencyStopBudgetMs: 50
})
