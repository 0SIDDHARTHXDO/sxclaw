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

const head = `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><style>
*{box-sizing:border-box}body{margin:0;background:transparent;overflow:hidden;color:#faf9ff;font:500 13px/1.4 "Segoe UI",system-ui,sans-serif}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`

export const statusHtml =
  head +
  `
main{margin:5px;padding:5px 10px;background:linear-gradient(115deg,#2b2931,#1b1b1e 75%);border:1px solid #c8b7ea50;border-radius:11px;box-shadow:0 3px 5px #0006,inset 0 1px 0 #ffffff06}
header{display:flex;align-items:center;gap:8px;height:22px}
footer{display:flex;gap:12px;align-items:center;color:#cbb7fa;font-size:12px;line-height:18px;margin:3px 0 0}
footer span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
kbd{font:inherit;color:#eeeaf6;white-space:nowrap}
svg{flex:none}#action{flex:auto;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#goals:empty{display:none}#goals{color:#d5cff6;border-left:1px solid #ffffff22;padding-left:10px;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:12px}
i{flex:none;width:6px;height:6px;border-radius:50%;background:#87dfbe;animation:pulse 1.8s ease-in-out infinite}
[data-state="idle"] i{background:#c0a5ff;animation:none}
[data-state="paused"] i,[data-state="awaiting_user"] i,[data-state="consent"] i{background:#f4c283;animation:none}
@keyframes pulse{50%{box-shadow:0 0 0 4px #87dfbe20}}
</style><body><main role="status"><header>
<svg viewBox="0 0 64 64" width="22" height="22" aria-label="SXCLAW">
<path fill="#F4F1EA" d="M48 14H27c-4 0-6 1-9 5l-5 7c-2 3-1 6 3 7l18 5-4 5H14l-6 8h23c4 0 6-1 9-5l6-8c2-3 1-6-3-7l-18-5 4-5h14z"/>
<path fill="#B4A0E5" d="m48 23 9-8-8 18-5-5z"/></svg>
<i></i><span id="action">Starting</span><span id="goals"></span></header><footer><span id="crew">Operator ready</span><kbd>F4 to stop</kbd></footer></main></body></html>`

export const pointerHtml =
  head +
  `
svg{position:absolute;inset:0;filter:drop-shadow(0 1px 3px #21004899)}
.flame{transform-origin:33px 35px;animation:flare .52s ease-in-out infinite alternate}
.core{animation-duration:.32s;animation-direction:alternate-reverse}
i{position:absolute;left:8px;top:8px;width:28px;height:28px;border-radius:50%;border:2px solid #dbc7ff;background:#bba5ff24;opacity:0}
i.hit{animation:tap .55s ease-out both}
@keyframes flare{to{transform:scale(.94,1.1) rotate(-7deg)}}
@keyframes tap{from{transform:scale(.4);opacity:1}to{transform:scale(1.4);opacity:0}}
@media(prefers-reduced-motion:reduce){i.hit{opacity:.8}}
</style><body><i></i><svg width="72" height="76" viewBox="0 0 72 76">
<defs><linearGradient id="plume" x2=".75" y2="1"><stop stop-color="#f1e0ff"/><stop offset=".35" stop-color="#c081ff"/><stop offset=".75" stop-color="#7421ef"/><stop offset="1" stop-color="#230452"/></linearGradient></defs>
<path class="flame" fill="url(#plume)" d="M28 32Q47 31 47 17C54 25 46 33 55 38L58 30C66 43 54 51 60 62Q42 58 38 47L36 55Z"/>
<path class="flame core" fill="#160928" d="M33 32Q47 42 50 32Q49 46 56 56Q39 50 33 32"/>
<path fill="#160f22" stroke="#f2eaff" stroke-width="1.8" stroke-linejoin="round" d="M22 22L47 36L36 38L31 49Z"/>
<path fill="#be94ff" d="M25 26L33 38L31 43Z"/></svg></body></html>`

const guideHtml = head + `
main{position:absolute;inset:6px;border-radius:50%;background:#201731;border:1px solid #e3d2ff;box-shadow:0 0 5px #b08cff}
main:after{content:"";position:absolute;inset:4px;background:#e6d9ff;clip-path:polygon(50% 0,65% 35%,100% 50%,65% 65%,50% 100%,35% 65%,0 50%,35% 35%)}
@media(prefers-reduced-motion:no-preference){main{animation:signal 1s ease-in-out infinite alternate}}
@keyframes signal{to{box-shadow:0 0 0 3px #bf9afa66,0 0 6px #b08cff}}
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
  w.setContentProtection(true)
  void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {})
  return w
}

export class OperatorOverlay {
  #marker?: BrowserWindow
  #clearMarker?: ReturnType<typeof setTimeout>
  readonly #bar = surface(326, 66, statusHtml)
  readonly #pointer = surface(72, 76, pointerHtml)
  #hide?: ReturnType<typeof setTimeout>
  #last = ''
  #loaded = false
  #latest = ''

  constructor() {
    const { workArea } = screen.getPrimaryDisplay()
    this.#bar.setPosition(Math.round(workArea.x + (workArea.width - 326) / 2), workArea.y + 9)
    this.#bar.webContents.once('did-finish-load', () => {
      if (this.#bar.isDestroyed()) return
      this.#loaded = true
      this.#paint()
      this.#bar.showInactive()
    })
  }

  update(
    state: string,
    action: string | null,
    assistants?: DesktopAssistant[],
    goal?: { completed: number; total: number },
    live?: { tasks: number; shortcut: string | null }
  ): void {
    if (this.#bar.isDestroyed()) return
    if (state !== 'running') {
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
    const marker = this.#marker ??= surface(size, size, guideHtml)
    marker.setBounds({x, y, width:size, height:size})
    marker.showInactive()
    clearTimeout(this.#clearMarker)
    this.#clearMarker = setTimeout(() => { if (!marker.isDestroyed()) marker.hide() }, 1800)
  }

  point(point: { x: number; y: number }, action: string): void {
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
    clearTimeout(this.#clearMarker)
    if (this.#marker && !this.#marker.isDestroyed()) this.#marker.destroy()
    clearTimeout(this.#hide)
    for (const w of [this.#bar, this.#pointer]) if (!w.isDestroyed()) w.destroy()
  }
}
