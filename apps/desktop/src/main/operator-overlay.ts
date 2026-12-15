import { BrowserWindow, screen } from 'electron'

const labels: Record<string, string> = {
  list_windows: 'Finding open windows', focus_window: 'Switching windows',
  open_application: 'Opening app', youtube_search: 'Searching YouTube',
  read_text: 'Reading the screen', screenshot: 'Inspecting the screen',
  find_element: 'Finding a control', element_click: 'Selecting a control',
  key: 'Using keyboard', type: 'Typing', move: 'Moving pointer', drag: 'Dragging',
  left_click: 'Clicking', right_click: 'Right-clicking', middle_click: 'Middle-clicking',
  fill_field: 'Checking form field', browser_page: 'Scrolling page', scroll: 'Scrolling', wait: 'Waiting for changes', web_search: 'Searching the web',
  research_capture: 'Collecting a source', research_review: 'Reviewing sources',
  task_complete: 'Checking the result', task_failed: 'Task interrupted',
  need_user: 'Waiting for you', project_run: 'Running project', team_work: 'Running subtasks'
}

export function activityLabel(state: string, action: string | null): string {
  const states: Record<string, string> = {
    paused: 'Paused', awaiting_user: 'Waiting for you', completed: 'Complete', failed: 'Stopped',
    recovering: 'Rechecking controls', aborted: 'Stopped', planning: 'Planning'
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

export const statusHtml = head + `
main{margin:5px;display:flex;align-items:center;gap:10px;height:44px;padding:0 12px 0 8px;background:linear-gradient(#29282f,#1d1c21);border:1px solid #ffffff30;border-radius:14px;box-shadow:0 3px 5px #0004}
svg{flex:none}#action{flex:auto;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#step{color:#d5cff6;border-left:1px solid #ffffff22;padding-left:10px;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:12px}
i{flex:none;width:6px;height:6px;border-radius:50%;background:#87dfbe;animation:pulse 1.8s ease-in-out infinite}
[data-state="paused"] i,[data-state="awaiting_user"] i{background:#f4c283;animation:none}
@keyframes pulse{50%{box-shadow:0 0 0 4px #87dfbe20}}
</style><body><main role="status">
<svg viewBox="0 0 64 64" width="26" height="26" aria-label="SXCLAW">
<path fill="#F4F1EA" d="M48 14H27c-4 0-6 1-9 5l-5 7c-2 3-1 6 3 7l18 5-4 5H14l-6 8h23c4 0 6-1 9-5l6-8c2-3 1-6-3-7l-18-5 4-5h14z"/>
<path fill="#B4A0E5" d="m48 23 9-8-8 18-5-5z"/></svg>
<i></i><span id="action">Starting</span><span id="step"></span></main></body></html>`

export const pointerHtml = head + `
svg{position:absolute;left:20px;top:20px;filter:drop-shadow(1px 2px 2px #0008)}
i{position:absolute;left:6px;top:6px;width:32px;height:32px;border-radius:50%;border:2px solid #bba5ff;background:#bba5ff24;opacity:.5}
i.hit{animation:tap .55s ease-out both}
@keyframes tap{from{transform:scale(.4);opacity:1}to{transform:scale(1.35);opacity:0}}
</style><body><i></i><svg width="24" height="28" viewBox="0 0 24 28"><path d="M2 2L22 15L13 16L8 25Z" fill="#9572ed" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg></body></html>`

function surface(width: number, height: number, html: string): BrowserWindow {
  const w = new BrowserWindow({
    width, height, show: false, frame: false, transparent: true, skipTaskbar: true,
    resizable: false, focusable: false, fullscreenable: false, hasShadow: false,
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
  readonly #bar = surface(318, 56, statusHtml)
  readonly #pointer = surface(54, 54, pointerHtml)
  #hide?: ReturnType<typeof setTimeout>
  #last = ''

  constructor() {
    const { workArea } = screen.getPrimaryDisplay()
    this.#bar.setPosition(Math.round(workArea.x + (workArea.width - 318) / 2), workArea.y + 9)
    this.#bar.webContents.once('did-finish-load', () => {
      if (!this.#bar.isDestroyed()) this.#bar.showInactive()
    })
  }

  update(state: string, action: string | null, step: number, limit: number): void {
    if (this.#bar.isDestroyed()) return
    if (state !== 'running') this.#pointer.hide()
    const data = JSON.stringify([state, activityLabel(state, action), step + ' / ' + limit])
    if (this.#last === data) return
    this.#last = data
    void this.#bar.webContents.executeJavaScript(`(() => {
      const [state, action, step] = ${data}
      document.body.dataset.state = state
      document.getElementById('action').textContent = action
      document.getElementById('step').textContent = step
    })()`).catch(() => {})
  }

  point(point: {x:number; y:number}, action: string): void {
    if (this.#pointer.isDestroyed() || this.#pointer.webContents.isLoading()) return
    const { x, y } = screen.screenToDipPoint(point)
    this.#pointer.setPosition(Math.round(x) - 22, Math.round(y) - 22)
    this.#pointer.showInactive()
    void this.#pointer.webContents.executeJavaScript(`(() => {
      const ring = document.querySelector('i')
      ring.className = ''
      void ring.offsetWidth
      ring.className = '${action.includes('click') ? 'hit' : ''}'
    })()`).catch(() => {})
    clearTimeout(this.#hide)
    this.#hide = setTimeout(() => { if (!this.#pointer.isDestroyed()) this.#pointer.hide() }, 850)
  }

  close(): void {
    clearTimeout(this.#hide)
    for (const w of [this.#bar, this.#pointer]) if (!w.isDestroyed()) w.destroy()
  }
}
