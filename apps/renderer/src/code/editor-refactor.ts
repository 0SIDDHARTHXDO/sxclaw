import type { editor } from 'monaco-editor'
import RefactorWorker from './ts-refactor.worker?worker'
import type { Transform, RefactorInput, refactor } from './ts-refactor'

export function registerRefactors(ed: editor.IStandaloneCodeEditor, active: () => string | null, notify: (error: string|null) => void, shortcut: number) {
  const actions: [Transform,string][] = [
    ['function','Extract function'], ['constant','Extract constant'],
    ['sort','Sort imports'], ['imports','Organize imports and remove unused']
  ]
  let cancel = (): void => {}
  const items = actions.map(([action, label], index) => ed.addAction({
    id: 'sxclaw.refactor.' + action, label,
    precondition: '(editorLangId == typescript || editorLangId == javascript) && !editorReadonly',
    contextMenuGroupId: 'modification', contextMenuOrder: index + 2,
    ...(action === 'imports' ? {keybindings:[shortcut]} : {}),
    run: () => {
      cancel()
      const model = ed.getModel()
      const path = active()
      const selection = ed.getSelection()
      if (!model || !path || !selection) return
      const version = model.getVersionId()
      const isCurrent = () => !model.isDisposed() && ed.getModel() === model && active() === path
      const options = model.getOptions()
      const request: RefactorInput = { action, path, source:model.getValue(),
        start:model.getOffsetAt(selection.getStartPosition()), end:model.getOffsetAt(selection.getEndPosition()),
        tabSize:options.tabSize, spaces:options.insertSpaces }
      const worker = new RefactorWorker()
      const timer = setTimeout(() => { close(); if (isCurrent()) notify('Refactor timed out. Try a smaller file.') },15000)
      const close = () => { clearTimeout(timer); worker.terminate() }
      cancel = close
      worker.onerror = () => { close(); if (isCurrent()) notify('The TypeScript refactoring service could not start.') }
      worker.onmessage = ({data}:MessageEvent<{edits?:ReturnType<typeof refactor>;error?:string}>) => {
        close()
        if (!isCurrent()) return
        if (model.getVersionId() !== version) return notify('The editor changed. Select the code and try again.')
        if (!data.edits?.length) return notify(data.error ?? 'Imports are already organized.')
        const edits = data.edits.map(({span,newText}) => {
          const a = model.getPositionAt(span.start)
          const b = model.getPositionAt(span.start + span.length)
          return { range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},text:newText }
        })
        ed.pushUndoStop()
        const ok = ed.executeEdits('sxclaw.refactor',edits)
        ed.pushUndoStop()
        notify(ok ? null : 'This buffer could not be edited.')
        ed.focus()
      }
      worker.postMessage(request)
    }
  }))
  return {dispose() { cancel(); for (const action of items) action.dispose() }}
}
