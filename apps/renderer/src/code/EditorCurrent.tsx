import type * as Monaco from 'monaco-editor'
import './editor-current.css'

/** A short burst follows edits in the focused pane. No React updates per keystroke. */
export function bindEditorCurrent(editor: Monaco.editor.IStandaloneCodeEditor, host: HTMLElement) {
  const surface = host.parentElement
  if (!surface) return
  const wake = surface.querySelector<HTMLElement>('.sx-caret-wake')
  let pulse: Animation | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    clearTimeout(timer)
    pulse?.cancel()
    delete surface.dataset.editing
  }
  const ribbon = surface.querySelector<HTMLElement>('.sx-editor-current')
  let lastPulse = -Infinity
  let phase = 0
  const change = editor.onDidChangeModelContent(event => {
    if (event.isFlush || !editor.hasTextFocus() || document.hidden || document.documentElement.dataset.motion === 'reduced') return
    const now = performance.now()
    if (ribbon) {
      const edit = event.changes[0]
      if (edit) {
        phase = (phase + 1 + edit.text.length) % 1024
        ribbon.style.setProperty('--sx-wave-origin', (8 + 84 * ((edit.range.startColumn + phase) % 61) / 60) + '%')
        // Every edit redirects the wave. Limit only expensive layout and animation work.
        if (now - lastPulse >= 90) {
          const angle = phase * 2.399963
          ribbon.style.setProperty('--sx-wave-width', (16 + 10 * Math.sin(angle)) + '%')
          ribbon.style.setProperty('--sx-wave-speed', (1.7 + 0.7 * Math.cos(angle)) + 's')
          // One compositor animation per pane. Fast typing redirects the existing wake.
          const caret = editor.getScrolledVisiblePosition({ lineNumber: edit.range.startLineNumber, column: edit.range.startColumn })
          if (wake && caret && document.documentElement.dataset.motion === 'full') {
            const x = host.offsetLeft + caret.left
            const y = host.offsetTop + caret.top + caret.height
            const distance = 14 + (phase % 20)
            pulse?.cancel()
            pulse = wake.animate([
              { opacity: 0.72, transform: `translate(${x}px,${y}px) scaleX(.18)` },
              { opacity: 0.48, offset: .32, transform: `translate(${x - distance / 2}px,${y + 2}px) scaleX(.85)` },
              { opacity: 0, transform: `translate(${x - distance}px,${y + 3}px) scaleX(1.2)` }
            ], { duration: 420, easing: 'cubic-bezier(.18,.72,.32,1)' })
          }
          lastPulse = now
        }
      }
    }
    surface.dataset.editing = 'true'
    clearTimeout(timer)
    timer = setTimeout(settle, 1050)
  })
  const blur = editor.onDidBlurEditorText(settle)
  const model = editor.onDidChangeModel(settle)
  document.addEventListener('visibilitychange', settle)
  editor.onDidDispose(() => {
    settle()
    document.removeEventListener('visibilitychange', settle)
    change.dispose()
    blur.dispose()
    model.dispose()
  })
}

/** Two repeating wave profiles can translate seamlessly without touching editor geometry. */
export function EditorCurrent() {
  return <><span className="sx-caret-wake" aria-hidden="true" /><div className="sx-editor-current" aria-hidden="true">
    <svg className="sx-current-wave" viewBox="0 0 480 12" preserveAspectRatio="none">
      <path d="M0 6 Q30 0 60 6 T120 6 T180 6 T240 6 T300 6 T360 6 T420 6 T480 6" />
    </svg>
    <svg className="sx-current-reflection" viewBox="0 0 480 12" preserveAspectRatio="none">
      <path d="M0 8 C38 8 50 2 80 4 S120 10 160 7 S207 8 240 8 C278 8 290 2 320 4 S360 10 400 7 S447 8 480 8" />
    </svg>
  </div></>
}
