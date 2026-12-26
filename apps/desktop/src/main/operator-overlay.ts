import { OperatorPaletteCycle } from './operator-palette'
import { head, perimeterHtml, perimeterScript } from './operator-perimeter'
import type { DesktopAssistant } from '@openassist/shared-contracts'
import { BrowserWindow, screen } from 'electron'

const labels: Record<string, string> = {
  list_windows: 'Finding open windows',
  focus_window: 'Switching windows',
  open_application: 'Opening app',
  youtube_search: 'Searching YouTube',
  read_text: 'Reading the screen',
  screenshot: 'Inspecting the screen',
  find_element: 'Finding a control',
  element_click: 'Selecting a control',
  key: 'Using keyboard',
  type: 'Typing',
  move: 'Moving pointer',
  drag: 'Dragging',
  left_click: 'Clicking',
  right_click: 'Right-clicking',
  middle_click: 'Middle-clicking',
  fill_field: 'Checking form field',
  browser_page: 'Scrolling page',
  scroll: 'Scrolling',
  wait: 'Waiting for changes',
  web_search: 'Searching the web',
  research_capture: 'Collecting a source',
  research_review: 'Reviewing sources',
  task_complete: 'Checking the result',
  task_failed: 'Task interrupted',
  need_user: 'Waiting for you',
  project_run: 'Running project',
  workspace_survey: 'Checking project files',
  goal_results: 'Reviewing earlier results',
  compare_exports: 'Comparing exports',
  calculate: 'Checking calculations',
  desktop_diagnostics: 'Running diagnostics',
  workspace_batch: 'Processing files',
  research_find: 'Finding sources',
  team_work: 'Running subtasks'
}

export function activityLabel(state: string, action: string | null): string {
  const states: Record<string, string> = {
    idle: 'Ready for your next task',
    consent: 'Review task permissions',
    paused: 'Paused',
    awaiting_user: 'Waiting for you',
    completed: 'Complete',
    failed: 'Stopped',
    recovering: 'Rechecking controls',
    aborted: 'Stopped',
    planning: 'Planning'
  }
  if (Object.hasOwn(states, state)) return states[state]!
  if (!action) return 'Starting'
  if (Object.hasOwn(labels, action)) return labels[action]!
  return (action.charAt(0).toUpperCase() + action.slice(1).replaceAll('_', ' ')).slice(0, 70)
}

export const statusHtml =
  head +
  `
main{margin:5px;padding:5px 10px;background:linear-gradient(115deg,color-mix(in srgb,var(--cursor-accent) 14%,#302b2c),#1b1b1e 75%);border:1px solid color-mix(in srgb,var(--cursor-accent) 35%,transparent);border-radius:11px;box-shadow:0 3px 5px #0006,inset 0 1px 0 #ffffff06}
header{display:flex;align-items:center;gap:8px;height:22px}
footer{display:flex;gap:12px;align-items:center;color:color-mix(in srgb,var(--cursor-accent) 38%,#faf9ff);font-size:12px;line-height:18px;margin:3px 0 0}
footer span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
kbd{font:inherit;color:#eeeaf6;white-space:nowrap}
svg{flex:none}#action{flex:auto;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#goals:empty{display:none}#goals{color:color-mix(in srgb,var(--cursor-accent) 45%,#faf9ff);border-left:1px solid #ffffff22;padding-left:10px;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:12px}
i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--cursor-accent);animation:pulse 1.8s ease-in-out infinite}
[data-state="idle"] i{background:var(--cursor-accent);animation:none}
[data-state="paused"] i,[data-state="awaiting_user"] i,[data-state="consent"] i{background:var(--cursor-paused);animation:none}
@keyframes pulse{50%{box-shadow:0 0 0 4px var(--cursor-soft)}}
</style><body><main role="status"><header>
<svg viewBox="0 0 64 64" width="22" height="22" aria-label="SXCLAW">
<path fill="#F4F1EA" d="M48 14H27c-4 0-6 1-9 5l-5 7c-2 3-1 6 3 7l18 5-4 5H14l-6 8h23c4 0 6-1 9-5l6-8c2-3 1-6-3-7l-18-5 4-5h14z"/>
<path fill="var(--cursor-accent)" d="m48 23 9-8-8 18-5-5z"/></svg>
<i></i><span id="action">Starting</span><span id="goals"></span></header><footer><span id="crew">Operator ready</span><kbd>F4 to stop</kbd></footer></main></body></html>`

export const pointerHtml =
  head +
  `
svg{position:absolute;inset:0;filter:drop-shadow(0 1px 1px color-mix(in srgb,var(--cursor-dark) 78%,transparent)) drop-shadow(0 3px 4px color-mix(in srgb,var(--cursor-dark) 40%,transparent))}
i{position:absolute;left:8px;top:8px;width:28px;height:28px;box-sizing:border-box;border-radius:50%;border:1.5px solid var(--cursor-border);box-shadow:0 0 0 1px #fff9;background:var(--cursor-soft);opacity:0}
i.hit{animation:tap .44s cubic-bezier(.22,.72,.28,1) both}
@keyframes tap{from{transform:scale(.4);opacity:1}to{transform:scale(1.44);opacity:0}}
@media(prefers-reduced-motion:reduce){i.hit{animation:none;opacity:.8}}
</style><body><i></i><svg width="72" height="76" viewBox="0 0 72 76">
<defs><linearGradient id="cursor" x2=".55" y2="1"><stop class="cursor-start" offset="0"/><stop class="cursor-middle" offset=".52"/><stop class="cursor-end" offset="1"/></linearGradient></defs>
<style>.cursor-start{stop-color:var(--cursor-start)}.cursor-middle{stop-color:var(--cursor-middle)}.cursor-end{stop-color:var(--cursor-end)}.cursor-shell{fill:url(#cursor);stroke:#fff;stroke-width:1.5;stroke-linejoin:round;stroke-linecap:round}</style>
<path class="cursor-shell" d="M22 22 Q22.85 21.4 24.1 22.25 L53.7 41.1 C55.7 42.4 55.1 44.95 52.8 44.85 L35.4 44.1 Q34.7 44.05 34.35 44.8 L26.8 60.05 C26.05 61.55 24.3 61.2 24.15 59.35 L21.55 24.15 Q21.35 22.6 22 22Z"/></svg></body></html>`

export const guideHtml = head + `
main{position:absolute;inset:6px;border-radius:50%;background:var(--cursor-soft);border:1.5px solid var(--cursor-border);box-shadow:0 0 0 1px #fffc}
main:after{content:"";position:absolute;inset:30%;background:var(--cursor-accent);border-radius:50%;box-shadow:0 0 0 1px white}
@media(prefers-reduced-motion:no-preference){main{animation:signal 1.3s ease-in-out infinite alternate}}
@keyframes signal{to{box-shadow:0 0 0 3px var(--cursor-soft),0 0 6px var(--cursor-accent)}}
</style><body><main></main></body></html>`
function surface(width: number, height: number, html: string): BrowserWindow {
  const w = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    transparent: true,
    skipTaskbar: true,
    resizable: false,
    focusable: false,
    fullscreenable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  w.setIgnoreMouseEvents(true)
  w.setAlwaysOnTop(true, 'screen-saver')
  // Protect overlays that have content. A full-screen protected window can
  // black out the entire desktop for capture on older Windows versions.
  if (html !== perimeterHtml) w.setContentProtection(true)
  void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {})
  return w
}

export class OperatorOverlay {
  #edge?: BrowserWindow
  #outline = ''
  #display: Electron.Rectangle | undefined
  #tone: 'active' | 'paused' | 'off' = 'off'
  #pulse = true
  #palette: OperatorPaletteCycle['upcoming']
  #marker?: BrowserWindow
  #clearMarker?: ReturnType<typeof setTimeout>
  readonly #bar = surface(326, 66, statusHtml)
  readonly #pointer = surface(72, 76, pointerHtml)
  #travel: ReturnType<typeof setInterval> | undefined
  #hide?: ReturnType<typeof setTimeout>
  #last = ''
  #loaded = false
  #latest = ''

  constructor(private readonly colors = new OperatorPaletteCycle()) {
    this.#palette = colors.upcoming
    const { workArea } = screen.getPrimaryDisplay()
    this.#bar.setPosition(Math.round(workArea.x + (workArea.width - 326) / 2), workArea.y + 9)
    this.#pointer.webContents.once('did-finish-load', () => this.#paintPalette(this.#pointer))
    this.#bar.webContents.once('did-finish-load', () => {
      if (this.#bar.isDestroyed()) return
      this.#loaded = true
      this.#paintPalette(this.#bar)
      this.#paint()
      this.#bar.showInactive()
    })
  }

  update(
    state: string,
    action: string | null,
    assistants?: DesktopAssistant[],
    goal?: { completed: number; total: number },
    live?: { tasks: number; shortcut: string | null },
    desktop = false,
    pulse = true
  ): void {
    if (this.#bar.isDestroyed()) return
    this.#pulse = pulse
    const wasActive = this.#tone !== 'off'
    this.#tone = !desktop ? 'off' : ['running','recovering','planning'].includes(state) ? 'active'
      : ['paused','awaiting_user'].includes(state) ? 'paused' : 'off'
    if (this.#tone !== 'off' && !wasActive) {
      const next = this.colors.take()
      if (next !== this.#palette) {
        this.#palette = next
        for (const surface of [this.#bar, this.#pointer, this.#edge, this.#marker]) this.#paintPalette(surface)
      }
    }
    this.#paintOutline()
    if (state !== 'running' && !(state === 'planning' && desktop)) {
      this.endTravel()
      clearTimeout(this.#hide)
      clearTimeout(this.#clearMarker)
      this.#pointer.hide()
      this.#marker?.hide()
    }
    // Public handoffs only. Keep user text and model output off the desktop overlay.
    const planner = assistants?.find((agent) => agent.role === 'Planner')
    const reviewer = assistants?.find((agent) => agent.role === 'Reviewer')
    let crew = 'SXCLAW Operator'
    if (planner && reviewer) {
      if (planner.status === 'working' || reviewer.status === 'working') {
        crew = [planner, reviewer]
          .map(
            (agent) =>
              agent.role + (agent.status === 'working' ? ' …' : agent.status === 'ready' ? ' ✓' : ' skipped')
          )
          .join('   ·   ')
      } else {
        const ready = [planner, reviewer].filter((agent) => agent.status === 'ready')
        crew = ready.length ? ready.map((agent) => agent.role).join(' + ') + ' → Operator' : 'Operator · solo'
      }
    }
    if (action === 'team_work') crew = 'Operator → Workers'
    const waiting = state === 'idle' || state === 'consent'
    if (live && (waiting || state === 'paused' || state === 'awaiting_user')) {
      crew = live.shortcut ? live.shortcut + ' to return' : 'Return to SXCLAW'
    }
    const checkpoints = goal && goal.total > 1 ? goal.completed + ' of ' + goal.total + ' verified'
      : live ? waiting ? 'Live' : 'Task ' + live.tasks : ''
    this.#latest = JSON.stringify([state, activityLabel(state, action), checkpoints, crew])
    this.#paint()
  }

  // Only the border is empty. The status, pointer and other windows must
  // keep their normal occlusion and privacy protections.
  perimeterHandle(): number | undefined {
    if (!this.#edge || this.#edge.isDestroyed() || process.platform !== 'win32') return
    return this.#edge.getNativeWindowHandle().readUInt32LE()
  }

  followDisplay(physical: Electron.Rectangle | undefined): void {
    this.#display = physical ? screen.getDisplayNearestPoint(screen.screenToDipPoint({
      x: Math.round(physical.x + physical.width / 2),
      y: Math.round(physical.y + physical.height / 2)
    })).bounds : undefined
    this.#paintOutline()
  }

  #paintOutline(): void {
    if (this.#tone === 'off') {
      if (this.#edge && !this.#edge.isDestroyed()) this.#edge.hide()
      this.#outline = ''
      this.#display = undefined
      return
    }
    const { x, y, width, height } = this.#display ?? screen.getPrimaryDisplay().bounds
    const key = [this.#tone, this.#pulse, x, y, width, height].join('/')
    if (this.#outline === key) return
    this.#outline = key
    if (!this.#edge || this.#edge.isDestroyed()) {
      this.#edge = surface(width, height, perimeterHtml)
      this.#edge.webContents.once('did-finish-load', () => this.#paintPalette(this.#edge))
    }
    const edge = this.#edge
    edge.setBounds({ x, y, width, height })
    const paint = () => {
      if (edge.isDestroyed() || key !== this.#outline || this.#tone === 'off') return
      void edge.webContents.executeJavaScript(
        perimeterScript + ";document.body.classList.toggle('pulse'," + String(this.#pulse) +
          ");document.body.classList.toggle('paused'," + String(this.#tone === 'paused') + ")"
      ).catch(() => {})
      edge.showInactive()
    }
    if (edge.webContents.isLoading()) edge.webContents.once('did-finish-load', paint)
    else paint()
  }

  #paint(): void {
    if (!this.#loaded || !this.#latest || this.#bar.isDestroyed()) return
    const data = this.#latest
    if (this.#last === data) return
    this.#last = data
    void this.#bar.webContents
      .executeJavaScript(
        `(() => {
      const [state, action, goals, crew] = ${data}
      document.body.dataset.state = state
      document.getElementById('action').textContent = action
      document.getElementById('goals').textContent = goals
      document.getElementById('crew').textContent = crew
    })()`
      )
      .catch(() => {})
  }

  #paintPalette(window: BrowserWindow | undefined): void {
    if (!window || window.isDestroyed()) return
    const script = 'document.body.dataset.palette = ' + JSON.stringify(this.#palette)
    void window.webContents.executeJavaScript(script).catch(() => {})
  }

  guide(bounds: { x:number; y:number; width:number; height:number }, _action: string): void {
    if (this.#bar.isDestroyed() || !Object.values(bounds).every(Number.isFinite) ||
        bounds.width <= 0 || bounds.height <= 0) return
    const start = screen.screenToDipPoint({x:Math.floor(bounds.x),y:Math.floor(bounds.y)})
    const end = screen.screenToDipPoint({x:Math.ceil(bounds.x+bounds.width),y:Math.ceil(bounds.y+bounds.height)})
    const width = end.x - start.x, height = end.y - start.y
    if (width <= 0 || height <= 0 || width > 2400 || height > 1400) return
    // Even a transparent protected window can mask the pixels beneath its
    // whole bounding box. Keep the cue off the control and its 16px tiles.
    const size = 32
    const center = {x: Math.round((start.x + end.x) / 2), y: Math.round((start.y + end.y) / 2)}
    const display = screen.getDisplayNearestPoint(center)
    const gap = Math.ceil(24 / display.scaleFactor)
    const area = display.bounds
    const x = Math.max(area.x, Math.min(center.x - size/2, area.x + area.width - size))
    const above = start.y - gap - size
    const y = above >= area.y ? above : end.y + gap
    if (y + size > area.y + area.height) return
    if (!this.#marker || this.#marker.isDestroyed()) {
      this.#marker = surface(size, size, guideHtml)
      this.#marker.webContents.once('did-finish-load', () => this.#paintPalette(this.#marker))
    }
    const marker = this.#marker
    marker.setBounds({x, y, width:size, height:size})
    marker.showInactive()
    clearTimeout(this.#clearMarker)
    this.#clearMarker = setTimeout(() => { if (!marker.isDestroyed()) marker.hide() }, 1800)
  }

  // Follow only during a reviewed input. Electron reports the live position in
  // DIP, whereas the host reports the final click in physical screen pixels.
  beginTravel(): void {
    this.endTravel()
    const pointer = this.#pointer
    if (pointer.isDestroyed() || pointer.webContents.isLoading()) return
    clearTimeout(this.#hide)
    const follow = () => {
      const { x, y } = screen.getCursorScreenPoint()
      pointer.setPosition(x - 22, y - 22)
    }
    follow()
    pointer.showInactive()
    void pointer.webContents.executeJavaScript("document.querySelector('i').className = ''").catch(() => {})
    this.#travel = setInterval(follow, 16)
    this.#hide = setTimeout(() => this.endTravel(), 3000)
  }

  endTravel(): void {
    if (!this.#travel) return
    clearInterval(this.#travel)
    this.#travel = undefined
    clearTimeout(this.#hide)
    if (!this.#pointer.isDestroyed()) this.#pointer.hide()
  }

  point(point: { x: number; y: number }, action: string): void {
    this.endTravel()
    if (this.#pointer.isDestroyed() || this.#pointer.webContents.isLoading()) return
    const { x, y } = screen.screenToDipPoint(point)
    this.#pointer.setPosition(Math.round(x) - 22, Math.round(y) - 22)
    this.#pointer.showInactive()
    void this.#pointer.webContents
      .executeJavaScript(
        `(() => {
      const ring = document.querySelector('i')
      ring.className = ''
      void ring.offsetWidth
      ring.className = '${action.includes('click') ? 'hit' : ''}'
    })()`
      )
      .catch(() => {})
    clearTimeout(this.#hide)
    this.#hide = setTimeout(() => {
      if (!this.#pointer.isDestroyed()) this.#pointer.hide()
    }, 1150)
  }

  close(): void {
    this.endTravel()
    if (this.#edge && !this.#edge.isDestroyed()) this.#edge.destroy()
    clearTimeout(this.#clearMarker)
    if (this.#marker && !this.#marker.isDestroyed()) this.#marker.destroy()
    clearTimeout(this.#hide)
    for (const w of [this.#bar, this.#pointer]) if (!w.isDestroyed()) w.destroy()
  }
}
