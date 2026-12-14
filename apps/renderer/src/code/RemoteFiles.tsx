import { useCodeStore } from './code-store'
import { workspaceFamily } from './WorkspaceTools'
import { RemoteEditor } from './RemoteEditor'
import { useRef, useState } from 'react'
import { FileText, Folder, ArrowUp, Search, RefreshCw, Server, X } from 'lucide-react'
import type { RemoteFilesResult } from '@openassist/shared-contracts'

type Listing = Extract<RemoteFilesResult, {kind:'folder'}>
type OpenFile = Extract<RemoteFilesResult, {kind:'file'}>
type Matches = Extract<RemoteFilesResult,{kind:'matches'}>
type Location = {line:number;column:number}
type Tab = {key:string; path:string[]; file:OpenFile; draft:string; jump?:Location | undefined}
const dirty = (tab:Tab)=>tab.draft!==tab.file.text
export function RemoteFiles({sessionId,target,kind='ssh'}:{sessionId:string;target:string;kind?:'ssh'|'wsl'|'docker'|'podman'}) {
  const label=kind.toUpperCase()
  const container=kind==='docker'||kind==='podman'
  const canHost = useCodeStore(s => workspaceFamily(s.profile?.primaryKind) === 'general')
  const modal = useRef<HTMLDialogElement>(null)
  const [opened,setOpened] = useState(false)
  const [folder,setFolder] = useState<Listing>()
  const [path,setPath] = useState<string[]>([])
  const [tabs,setTabs] = useState<Tab[]>([])
  const [selected,select] = useState('')
  const active = tabs.find(t=>t.key===selected)
  const [query,setQuery] = useState('')
  const [matches,setMatches] = useState<Matches>()
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')
  const [creating,setCreating]=useState<'file'|'folder'>()
  const [newName,setNewName]=useState('')
  const [filter,setFilter] = useState('')
  const lock = useRef(false)
  const changed = active && dirty(active)
  const drafts = tabs.filter(dirty).length
  function activate(tab:Tab,jump?:Location) {
    setError(''); setNotice(''); select(tab.key)
    if(jump)setTabs(all=>all.map(t=>t===tab?{...t,jump}:t))
  }
  function close(tab:Tab) {
    if(dirty(tab) && !window.confirm('Discard edits to '+tab.key+'?')) return
    const remaining=tabs.filter(t=>t!==tab)
    setTabs(remaining)
    if(active===tab)select(remaining.at(-1)?.key??'')
    setNotice('');setError('')
  }
  async function request(next:string[],options:{save?:Tab;create?:'file'|'folder';jump?:Location;search?:string;refresh?:boolean}={}) {
    if(lock.current)return
    const {save,create,jump,search,refresh}=options
    const key=next.join('/')
    const existing=tabs.find(t=>t.key===key)
    if(existing && !save && !create && !search && !refresh) return activate(existing,jump)
    if(create==='file' && tabs.length>=12)return setError('Close a tab before creating another file.')
    lock.current=true
    setBusy(true); setNotice(''); setError('')
    try {
      const text=save?.file.text.includes('\r\n') ? save.draft.replace(/\r?\n/gu,'\r\n') : save?.draft
      const result = await window.desktopApi.codeterm.remoteFiles({sessionId,path:next,create,search,
        ...(save && text!==undefined ? {save:{text,sha:save.file.sha}}:{})})
      if(result.kind==='error') return setError(result.message)
      if(result.kind==='matches') return setMatches(result)
      setCreating(undefined); setNewName('')
      if(result.kind==='folder') {
        if(refresh) {
          const kept=tabs.filter(t=>dirty(t)||t.path.slice(0,-1).join('/')!==key)
          setTabs(kept)
          if(!kept.some(t=>t.key===selected))select('')
        }
        setPath(next); setFolder(result); setFilter('');setMatches(undefined);setQuery('')
      }else if(save){
        setTabs(all=>all.map(t=>t.key===key?{...t,file:result,draft:t.draft===save.draft?result.text:t.draft}:t))
        setNotice('Saved on '+target)
      }else{
        if(tabs.length>=12)return setError('Close a tab before opening another file.')
        setTabs(all=>[...all,{key,path:next,file:result,draft:result.text,jump}])
        select(key)
        if(create==='file'){
          const updated=await window.desktopApi.codeterm.remoteFiles({sessionId,path})
          if(updated.kind==='folder')setFolder(updated)
          setFilter(''); setMatches(undefined)
        }
      }
    } catch {setError('Cannot open this path. Check the remote session and the 512 KiB file limit.')}
    finally {lock.current=false; setBusy(false)}
  }
  async function openWorkspace(installVsix=false){
    if(lock.current||drafts||!path.length)return
    lock.current=true
    setBusy(true);setError('');setNotice(installVsix?'Preparing extension and remote workspace…':'Starting remote workspace…')
    try{
      if(await window.desktopApi.codeterm.remoteWorkspace({sessionId,path,installVsix})){
        setTabs([]);select('');setFolder(undefined);setMatches(undefined)
        modal.current?.close()
      }
      setNotice('')
    }catch(error){
      setNotice('')
      setError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u,'') : 'Remote workspace startup failed.')
    }finally{lock.current=false;setBusy(false)}
  }
  const saveFile=()=>{if(active && changed) void request(active.path,{save:active})}
  return <>
    <button type="button" className="code-text-button" onClick={()=>{
      modal.current?.showModal()
      setOpened(true)
      if(!folder && !busy) void request([])
    }}><Server size={14}/>Remote files{drafts?' •':''}</button>
    <dialog onClose={()=>setOpened(false)} className="sx-ssh-files" ref={modal} aria-label={label+' files'}>
      <header><Server size={16}/><strong>{target}</strong><span>{container?'Workspace / ':'~/'}{path.join('/')}</span>
        <button type="button" aria-label="Close remote files" onClick={()=>modal.current?.close()}><X size={16}/></button>
      </header>
      <section>
        <aside>
          <div>
            <button disabled={busy || !path.length} aria-label="Parent folder" onClick={()=>void request(path.slice(0,-1))}><ArrowUp size={16}/></button>
            <input placeholder="Filter files" aria-label="Filter files" value={filter} onChange={e=>setFilter(e.target.value)}/>
            <button disabled={busy} aria-label="Refresh remote folder" onClick={()=>void request(path,{refresh:true})}><RefreshCw size={15}/></button>
          </div>
          {canHost && folder && !creating && <button type="button" className="sx-ssh-host" disabled={busy||!!drafts||!path.length}
            title={drafts?'Save remote drafts first':path.length?'Run the extension host and debugger on this server':'Open a project subfolder first'}
            onClick={()=>void openWorkspace()}><Server size={15}/>Extensions &amp; debug</button>}
          {canHost && folder && !creating && path.length>0 && <button type="button" disabled={busy||!!drafts}
            title={drafts?'Save remote drafts first':'Choose a local VSIX and review before sending to this remote server'}
            onClick={()=>void openWorkspace(true)}>Install VSIX on server…</button>}
          {folder && !creating && <div className="sx-ssh-add">
            <button type="button" disabled={busy} onClick={()=>setCreating('file')}>New file</button>
            <button type="button" disabled={busy} onClick={()=>setCreating('folder')}>New folder</button>
          </div>}
          {creating && <form className="sx-ssh-add" onSubmit={e=>{
            e.preventDefault()
            if(newName)void request([...path,newName],{create:creating})
          }}>
            <input autoFocus required maxLength={255} aria-label="New name" placeholder={'Name for '+creating}
              disabled={busy} value={newName} onChange={e=>setNewName(e.target.value)}/>
            <div>
              <button type="submit" disabled={busy || !newName || /[\\/]/u.test(newName) || /^\.{1,2}$/u.test(newName)}>Create</button>
              <button type="button" disabled={busy} onClick={()=>{setNewName('');setCreating(undefined)}}>Cancel</button>
            </div>
          </form>}
          <form className="sx-ssh-search" onSubmit={e=>{e.preventDefault();if(query.trim()) void request(path,{search:query})}}>
            <input aria-label="Search folder text" maxLength={128} placeholder="Search folder text" value={query}
              disabled={busy} onChange={e=>{setQuery(e.target.value);setMatches(undefined)}}/>
            <button aria-label="Search saved files" disabled={busy||!folder||!query.trim()}><Search size={14}/></button>
          </form>
          {matches ? <>
            <div><span>{matches.hits.length} matching lines{matches.partial?' · Partial':''}</span>
              <button onClick={()=>setMatches(undefined)} aria-label="Back to files"><X size={14}/></button></div>
            {matches.hits.map(hit=><button key={hit.path.join('/')+':'+hit.line} className="sx-ssh-hit" disabled={busy}
              onClick={()=>void request([...path,...hit.path],{jump:{line:hit.line,column:hit.column}})}>
              <strong>{hit.path.join('/')} · {hit.line}</strong><span>{hit.preview}</span>
            </button>)}
            <p>Saved UTF-8 files only. Case-sensitive. Hidden files and build folders are excluded.</p>
          </> : folder?.entries.filter(row=>row.name.toLowerCase().includes(filter.toLowerCase())).map(row=>
            <button key={row.name} title={row.name} disabled={busy} aria-current={selected===[...path,row.name].join('/')} onClick={()=>void request([...path,row.name])}>
              {row.folder?<Folder size={15}/>:<FileText size={15}/>}{row.name}
            </button>)}
        </aside>
        <div className="sx-ssh-workspace">
          {tabs.length>0 && <nav aria-label="Open remote documents">{tabs.map(tab=>
            <div key={tab.key} data-selected={tab===active}>
              <button title={tab.key} aria-label={'Switch to '+tab.key} aria-pressed={active===tab} disabled={busy} onClick={()=>activate(tab)}>
                {tab.path.at(-1)}{dirty(tab)?' •':''}</button>
              <button disabled={busy} aria-label={'Close '+tab.key} onClick={()=>close(tab)}><X size={13}/></button>
            </div>)}</nav>}
          {tabs.map(tab=><div className="sx-ssh-sheet" hidden={active!==tab} key={tab.key}>
            <RemoteEditor transport={label} name={tab.path.at(-1)!} draft={tab.draft} sessionId={sessionId} path={tab.path.slice(0,-1)}
              opened={opened && active===tab} revision={tab.file.sha} jump={tab.jump}
              onOpen={item=>void request(item.path,{jump:item})}
              busy={busy||active!==tab} onEdit={draft=>setTabs(all=>all.map(t=>t.key===tab.key?{...t,draft}:t))} onSave={saveFile}/>
          </div>)}
          {!active && <article><h3>{label} workspace</h3><p>Open a file or search this folder. Build and run from the {label} terminal.</p>
            {canHost && <p>To run extensions and debug on the server, open a project folder and select Extensions &amp; debug. Install codium-server or openvscode-server on the remote host first.</p>}
            {canHost && <p>If the workspace opens in Restricted Mode, choose Review folder trust or Manage. Enable extensions only for projects you trust.</p>}
            <p>Requires a key-authenticated Linux host with Python 3. Save changes before ending the session.</p></article>}
        </div>
      </section>
      <footer>
        <span role="status" data-error={!!error}>{busy?(notice||'Connecting…'):error || notice || (drafts?drafts+' unsaved · '+(active?.key??''):active?.key??'UTF-8 · 512 KiB limit')}</span>
        <button type="button" disabled={!changed||busy} onClick={saveFile}>Save to server</button>
      </footer>
    </dialog>
  </>
}
