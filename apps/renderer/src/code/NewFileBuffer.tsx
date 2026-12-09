import { useEffect, useRef } from 'react'
import type { editor } from 'monaco-editor'
import type { MonacoApi } from './monaco-setup'

export function NewFileBuffer({ api, path, content, streaming }: { api: MonacoApi | null; path: string; content: string; streaming: boolean }): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<editor.IStandaloneCodeEditor | null>(null)
  useEffect(() => {
    if (!api || !host.current) return
    const model = api.monaco.editor.createModel('', api.languageForPath(path))
    const view = api.monaco.editor.create(host.current, { model, automaticLayout: true, readOnly: true, minimap: { enabled: false }, scrollBeyondLastLine: false })
    instance.current = view
    return () => { instance.current = null; view.dispose(); model.dispose() }
  }, [api, path])
  useEffect(() => {
    const view = instance.current
    const model = view?.getModel()
    if (!api || !view || !model) return
    const length = model.getValueLength()
    if (length <= content.length && content.startsWith(model.getValue())) {
      const end = model.getPositionAt(length)
      model.applyEdits([{ range: api.monaco.Range.fromPositions(end,end), text: content.slice(length) }])
    } else model.setValue(content)
    const lines = model.getLineCount()
    const marks = view.createDecorationsCollection([{range:new api.monaco.Range(1,1,lines,1),options:{isWholeLine:true,className:'sx-new-line'}}])
    if (streaming) view.revealLineInCenterIfOutsideViewport(lines)
    return () => marks.clear()
  }, [api,path,content,streaming])
  return api
    ? <div className="sx-new-buffer" ref={host} data-streaming={streaming} />
    : <pre className="sx-new-buffer" data-streaming={streaming}>{content}</pre>
}
