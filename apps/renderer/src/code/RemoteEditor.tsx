import { useEffect, useRef, useState } from 'react'
import type { editor } from 'monaco-editor'
import { useShellStore } from '../store'
import { connectLanguage } from './remote-language'
import { loadMonaco, type MonacoApi } from './monaco-setup'

interface Props {
  transport:string
  path: string[]
  opened: boolean
  sessionId: string
  jump: {line:number;column:number} | undefined
  onOpen: (item:{path:string[];line:number;column:number})=>void
  revision: string
  name: string
  draft: string
  busy: boolean
  onEdit: (text: string) => void
  onSave: () => void
}

// The caller keys this editor by session and path. Saving updates the SSH
// revision without replacing the Monaco model or clearing the undo stack.
export function RemoteEditor(props: Props) {
  const root = useRef<HTMLDivElement>(null)
  const editorRef = useRef<editor.IStandaloneCodeEditor | undefined>(undefined)
  const current = useRef(props)
  const [fallback, setFallback] = useState(false)
  const instance = useRef<{api:MonacoApi, model:editor.ITextModel} | null>(null)
  const connection = useRef<ReturnType<typeof connectLanguage> | null>(null)
  const [target,setTarget] = useState<{path:string[];line:number;column:number}>()
  const [status,setStatus] = useState('')
  const [active,setActive] = useState(false)
  current.current = props
  function stop() {
    connection.current?.close()
    connection.current = null
    setActive(false)
    setTarget(undefined)
    setStatus('')
  }
  function start() {
    const data = instance.current
    if (!data) return
    setActive(true)
    setStatus('Connecting…')
    connection.current = connectLanguage(data.api,data.model,props.sessionId,[...props.path,props.name],text=>{
      setStatus(text)
      if(!text.startsWith('Connected')) setActive(false)
    },setTarget)
  }
  useEffect(()=>{if(!props.opened) stop()},[props.opened])
  useEffect(()=>{void connection.current?.saved().catch(()=>stop())},[props.revision])

  useEffect(() => {
    let disposed = false
    let release: (() => void) | undefined
    void loadMonaco().then(api => {
      if (disposed || !root.current) return
      const { monaco } = api
      // Opaque URI excludes local file providers and avoids exposing server paths.
      const uri = monaco.Uri.from({scheme:'sxclaw-ssh', path:'/' + crypto.randomUUID()})
      const model = monaco.editor.createModel(current.current.draft, api.languageForPath(current.current.name), uri)
      release = () => model.dispose()
      const view = monaco.editor.create(root.current, {
        model, ariaLabel: current.current.transport+' text editor', automaticLayout: true,
        theme: api.themeForShell(useShellStore.getState().theme),
        readOnly: current.current.busy, minimap: {enabled: false}, fontSize: 14,
        padding: {top: 12}, scrollBeyondLastLine: false, links: false,
        inlineSuggest: {enabled:false}, wordBasedSuggestions: 'currentDocument'
      })
      instance.current = {api,model}
      editorRef.current = view
      const jump = current.current.jump
      if (jump) {
        const point = model.validatePosition({lineNumber:jump.line,column:jump.column})
        view.setPosition(point)
        view.revealPositionInCenter(point)
        view.focus()
      }
      view.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => current.current.onSave())
      const listener = model.onDidChangeContent(() => current.current.onEdit(model.getValue()))
      release = () => {
        listener.dispose()
        view.dispose()
        model.dispose()
        editorRef.current = undefined
      }
    }).catch(() => {
      release?.()
      release = undefined
      if (!disposed) setFallback(true)
    })
    return () => { disposed = true; connection.current?.close(); instance.current=null; release?.() }
  }, [])

  useEffect(() => {
    editorRef.current?.updateOptions({readOnly:props.busy})
  }, [props.busy])

  useEffect(()=>{
    const view=editorRef.current
    if(!view || !props.jump || !props.opened)return
    const position=view.getModel()?.validatePosition({lineNumber:props.jump.line,column:props.jump.column})
    if(position){view.setPosition(position);view.revealPositionInCenter(position);view.focus()}
  },[props.jump,props.opened])

  if (fallback) return <textarea className="sx-remote-fallback" aria-label={props.transport+' text editor'} spellCheck={false}
    readOnly={props.busy} value={props.draft} onChange={e=>props.onEdit(e.target.value)}
    onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();props.onSave()}}}/>
  const supported = /\.(?:tsx?|jsx?|[cm][jt]s|pyi?|c|cpp|cc|cxx|hpp|h|go|rs|html|s?css|less|jsonc?|sh|ya?ml)$/iu.test(props.name)
  return <div className="sx-remote-document">
    {supported && <div className="sx-remote-language">
      <button type="button" disabled={props.busy} onClick={active ? stop : start}>
        {active ? 'Disconnect' : 'Start language tools'}
      </button>
      {active && target && <button type="button" disabled={props.busy} onClick={()=>props.onOpen(target)}>
        Open {target.path.join('/')} · {target.line}
      </button>}
      <span aria-live="polite">{status || 'Runs on this remote host and sends unsaved edits there.'}</span>
    </div>}
    <div className="sx-remote-editor" ref={root} />
  </div>
}
