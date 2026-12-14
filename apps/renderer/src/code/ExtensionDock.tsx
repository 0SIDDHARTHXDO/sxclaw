import { useEffect, useRef, useState } from 'react'
import { ChevronDown, LoaderCircle, MessageSquare, PanelsTopLeft, X } from 'lucide-react'
import { create } from 'zustand'
import { useCodeStore } from './code-store'
import { useExtensionsStore } from './extensions-store'
import { focusedEditorPath } from './run-editor-file'
import './extension-dock.css'

type Panel = { pkg: string; id: string; title: string; icon?: string | undefined }
type Session = Panel & { token: string; folder: string; shown: boolean }
const usePanel = create<{ session: Session | null; error: string }> (() => ({session: null, error: ''}))
export function useActivePanel() {
  return usePanel(state => state.session?.shown ? state.session.pkg : null)
}

let switching = false
export async function choosePanel(view?: Panel) {
  const previous = usePanel.getState().session
  if (switching) return
  const folder = useCodeStore.getState().workspace?.path
  if (!folder) return
  if (view) useCodeStore.getState().openAIDock()
  if (view && previous?.folder === folder && previous.pkg === view.pkg && previous.id === view.id) {
    usePanel.setState({session: {...previous, shown: true}})
    return
  }
  switching = true
  try {
    if (previous) await window.desktopApi.extensions.tool({action:'closeDock', dockId:previous.token})
    if (useCodeStore.getState().workspace?.path !== folder) return
    usePanel.setState({session: view ? {...view, token: crypto.randomUUID(), folder, shown:true} : null, error:''})
  } catch (error) {
    usePanel.setState({error: error instanceof Error ? error.message : String(error)})
  } finally { switching = false }
}

export function ExtensionDock() {
  const folder = useCodeStore(s => s.workspace?.path)
  const packages = useExtensionsStore(s => s.runtimePackages)
  const {session, error} = usePanel()
  const options = packages.flatMap(pkg => (pkg.sidebarViews ?? []).map(view => ({...view, pkg:pkg.id, icon:pkg.icon})))
  const panel = session?.folder === folder ? session : null
  const shown = !!panel?.shown
  const [loading, setLoading] = useState(false)
  const launched = useRef('')
  useEffect(() => {
    if (!panel || launched.current === panel.token) return
    const token = panel.token
    launched.current = token
    setLoading(true)
    const state = useCodeStore.getState()
    const path = focusedEditorPath(state)
    void window.desktopApi.extensions.tool({
      action:'invoke', value:panel.pkg, commandId:panel.id+'.focus', dockId:token,
      ...(path && !state.dirty[path] ? {editorFile:path} : {})
    }).catch(reason => {
      if (launched.current === token) {
        const message = String(reason).replace(/^Error: Error invoking remote method '[^']+': (?:Error: )?/, '')
        usePanel.setState({session:null, error:message})
      }
    }).finally(() => { if (launched.current === token) setLoading(false) })
  }, [panel?.token])
  useEffect(() => {
    const ended = (e: Event) => {
      const current = usePanel.getState().session
      if (e instanceof CustomEvent && current?.token === e.detail) usePanel.setState({session:null})
    }
    window.addEventListener('sxclaw:dock-ended', ended)
    return () => {
      window.removeEventListener('sxclaw:dock-ended', ended)
      const current = usePanel.getState().session
      if (current && current.folder === folder) {
        usePanel.setState({session:null, error:''})
        void window.desktopApi.extensions.tool({action:'closeDock',dockId:current.token}).catch(()=>{})
      }
    }
  }, [folder])
  if (!options.length && !panel) return null
  return <>
    <div className="sx-panel-tabs" role="group" aria-label="Workspace panels">
      <button type="button" aria-pressed={!shown} onClick={() => usePanel.setState({
        session:panel ? {...panel,shown:false} : null, error:''
      })}><MessageSquare size={15}/>SXCLAW</button>
      {panel && <button className="sx-panel-current" type="button" aria-pressed={shown} title={panel.title}
        onClick={() => void choosePanel(panel)}>
        {panel.icon && <img alt="" src={panel.icon}/>}<span>{panel.title}</span>
      </button>}
      <label className="sx-panel-picker" title="Choose an installed extension panel">
        {!panel && <><PanelsTopLeft size={15}/>Extensions</>}<ChevronDown size={15}/>
        <select aria-label="Open extension panel" value="" onChange={e => {
          const view = options.find(v => v.pkg + ':' + v.id === e.target.value)
          if (view) void choosePanel(view)
        }}>
          <option disabled value="">Open extension panel</option>
          {options.map(v => <option key={v.pkg + ':' + v.id} value={v.pkg + ':' + v.id}>{v.title}</option>)}
        </select>
      </label>
      {panel && <button type="button" title="Close extension session" aria-label="Close extension session" onClick={()=>void choosePanel()}><X size={15}/></button>}
    </div>
    {error && <div className="sx-panel-error" role="alert">{error}<button type="button" onClick={()=>usePanel.setState({error:''})}>Dismiss</button></div>}
    {panel && <div className="sx-panel-host" data-session={panel.token} hidden={!shown} aria-label={panel.title}>
      {loading && <span role="status"><LoaderCircle size={17}/>Opening {panel.title}…</span>}
    </div>}
  </>
}
