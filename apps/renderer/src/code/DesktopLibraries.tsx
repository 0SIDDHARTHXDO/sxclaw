import { NativeSelect } from '../primitives/Select'
import {useEffect,useRef,useState} from 'react'
import {Search,Package,ArrowUpRight,X} from 'lucide-react'
import type {CodeTask} from '@openassist/shared-contracts'

type Request=NonNullable<Window['desktopApi']['codetasks']['desktopLibraries']>
type Result=Awaited<ReturnType<Request>>

export function DesktopLibraries({review,disabled}:{review:(t:CodeTask)=>void;disabled:boolean}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [query,change]=useState('')
  const [page,toPage]=useState(0)
  const [data,results]=useState<Result>({})
  const [busy,waiting]=useState(false)
  const [project,select]=useState('')
  const [message,report]=useState('')
  const [inventory,setInventory]=useState<Result['installed']>()
  const [vs,mode]=useState(false)
  const serial=useRef(0)
  useEffect(()=>()=>{serial.current++},[])
  const api=window.desktopApi.codetasks.desktopLibraries
  if(!api)return null
  async function run(input:Parameters<Request>[0]){
    const generation=++serial.current
    waiting(true)
    report('')
    try{
      const result=await api!(input)
      if(generation!==serial.current)return
      if(result.error)throw Error(result.error)
      if(input.action==='inventory'){
        results({})
        toPage(0)
        setInventory(result.installed)
      }else if(input.action==='gallery'){
        results(result)
        toPage(input.page)
        setInventory(undefined)
        if(!result.extensions?.length)report('No matching Visual Studio extensions. Try another search or open Marketplace.')
        dialog.current?.querySelector('section')?.scrollTo(0,0)
      }else if(input.action==='search'){
        results(result)
        toPage(input.page)
        select(result.projects?.includes(project)?project:result.projects?.[0]??'')
        if(!result.projects?.length)report('Open an SDK-style C# project to add packages.')
        else if(!result.items?.length)report('No stable package found. Try a different name.')
        dialog.current?.querySelector('section')?.scrollTo(0,0)
      }else if(result.taskId){
        const state=await window.desktopApi.codetasks.getState()
        if(generation!==serial.current)return
        const task=state.ok && state.data.tasks.find(t=>t.id===result.taskId)
        if(!task)throw Error('Project changed. Search again.')
        dialog.current?.close()
        review(task)
      }else report(result.message??'')
    }catch(error){
      if(generation===serial.current)report(error instanceof Error?error.message:'Please try again.')
    }finally{if(generation===serial.current)waiting(false)}
  }
  const search=(index:number)=>void run({action:vs?'gallery':'search',query,page:index})
  return <>
    <button className="code-text-button sx-library-open" onClick={()=>dialog.current?.showModal()}><Package size={15}/> Libraries & extensions</button>
    <dialog ref={dialog} className="sx-lib" aria-label="Libraries and extensions" onClose={()=>{serial.current++;waiting(false)}}>
      <header><strong>Libraries &amp; extensions</strong><button aria-label="Close libraries" onClick={()=>dialog.current?.close()}><X size={17}/></button></header>
      <nav>{['NuGet packages','Visual Studio extensions'].map((title,i)=><button key={title} aria-pressed={vs===!!i} disabled={busy}
        onClick={()=>{mode(!!i);report('');results({});setInventory(undefined);toPage(0);change('')}}>{title}</button>)}</nav>
      <form onSubmit={e=>{e.preventDefault();if(!busy&&query.trim().length>=2)search(0)}}>
        <input aria-label="Search catalog" type="search" maxLength={100} disabled={busy} value={query} onChange={e=>{change(e.target.value);results({});report('');toPage(0)}}
          placeholder={vs?'Find a Visual Studio extension':'Find a package on NuGet.org'}/>
        <button type="submit" disabled={busy||query.trim().length<2}><Search size={15}/>Search</button>
      </form>
      {busy&&<p role="status">Working…</p>}
      {message&&<p role="status">{message}</p>}
      {vs?<><section>
        <h3>Visual Studio Marketplace</h3>
        <button disabled={busy} onClick={()=>void run({action:'marketplace',query})}><ArrowUpRight size={15}/> Browse online</button>
        <button disabled={busy} onClick={()=>void run({action:'installVsix'})}>Choose Visual Studio VSIX…</button>
        <button disabled={busy} onClick={()=>void run({action:'inventory'})}>Scan installed extensions</button>
        <button disabled={busy} onClick={()=>void run({action:'openVendorHost'})}><ArrowUpRight size={15}/> Open project in Visual Studio…</button>
        <button disabled={busy} onClick={()=>void run({action:'openVendorForm'})}><ArrowUpRight size={15}/> Open form in Visual Studio designer…</button>
        <p>Choose a C# or Visual Basic project, then the saved form. Visual Studio opens its registered designer in a separate window. For controls inside SXCLAW, use NuGet packages or Form layout → Choose items.</p>
        {data.extensions?.map(item=><article key={item.id}>
          <button aria-label={'View '+item.id} disabled={busy} onClick={()=>void run({action:'listing',id:item.id})}>View listing <ArrowUpRight size={14}/></button>
          <strong>{item.title}</strong> <small>{item.version}{item.trial?' · Trial':''}</small>
          <div>{item.publisher}</div>
          <p>{item.description}</p>
          {item.targets&&<small>Declared VS versions · {item.targets}</small>}
        </article>)}
        {inventory&&<>
          <h3>Local manifests · {inventory.length}</h3>
          <p>Includes built-in components. A manifest does not prove that an extension is enabled.</p>
          {inventory.filter(v=>(v.title+' '+v.publisher+' '+v.id).toLowerCase().includes(query.trim().toLowerCase())).map(v=>
            <article key={v.id+'|'+v.version}><strong>{v.title}</strong> <small>{v.version}</small><div>{v.publisher}</div></article>)}
        </>}
      </section></>:<>
        {!!data.projects?.length&&<label>Target project<NativeSelect aria-label="Target project" disabled={busy} value={project} onChange={e=>select(e.target.value)}>
          {data.projects.map(p=><option key={p}>{p}</option>)}</NativeSelect></label>}
        <section>
          {!data.items&&<p>Search for a control or library. Review the selected stable version and destination before installing.</p>}
          {data.items?.map(item=><article key={item.token}>
            <button disabled={busy||!project||disabled} onClick={()=>void run({action:'review',token:item.token,project})} aria-label={'Review '+item.id}>Review…</button>
            <strong>{item.id}</strong> <small>{item.version}</small>
            <div>{item.authors}</div><p>{item.description}</p>
          </article>)}
        </section>
      </>}
        {(page>0||data.more)&&<footer><button disabled={busy||page===0} onClick={()=>search(page-1)}>Previous</button>Page {page+1}
          <button disabled={busy||!data.more||page>=1000} onClick={()=>search(page+1)}>Next</button></footer>}
    </dialog>
  </>
}
