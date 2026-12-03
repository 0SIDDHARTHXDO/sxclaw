import type * as Monaco from 'monaco-editor'
import './editor-current.css'

/** A short burst follows edits in the focused pane. No React updates per keystroke. */
export function bindEditorCurrent(editor: Monaco.editor.IStandaloneCodeEditor, host: HTMLElement) {
  const surface = host.parentElement
  if (!surface) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    clearTimeout(timer)
    delete surface.dataset.editing
  }
  const change = editor.onDidChangeModelContent(event => {
    if (event.isFlush || !editor.hasTextFocus() || document.hidden || document.documentElement.dataset.motion === 'reduced') return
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
  return <div className="sx-editor-current" aria-hidden="true">
    <svg className="sx-current-wave" viewBox="0 0 480 12" preserveAspectRatio="none">
      <path d="M0 6 Q30 0 60 6 T120 6 T180 6 T240 6 T300 6 T360 6 T420 6 T480 6" />
    </svg>
    <svg className="sx-current-reflection" viewBox="0 0 480 12" preserveAspectRatio="none">
      <path d="M0 8 C38 8 50 2 80 4 S120 10 160 7 S207 8 240 8 C278 8 290 2 320 4 S360 10 400 7 S447 8 480 8" />
    </svg>
  </div>
}
