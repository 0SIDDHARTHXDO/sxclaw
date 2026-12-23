import { NativeSelect } from '../primitives/Select'
import {LiveControl} from './LiveControl'
import {useEffect,useMemo,useState} from 'react'
import type {editor} from 'monaco-editor'
function decode(value:string){
  return new TextDecoder().decode(Uint8Array.from(atob(value),c=>c.charCodeAt(0)))
}
export function parseControls(source:string){
  if(source.length>2000000)return null
  try{
    const data=JSON.parse(source)
    if(!Array.isArray(data.controls)||!data.controls.length || data.controls.length>32)return null
    const controls=data.controls.map((row:unknown)=>{
      if(!Array.isArray(row)||row.length!==3||!row.every(v=>typeof v==='string'))throw Error()
      const [name,png,error]=row as [string,string,string]
      if(name.length>4096 || error.length>2048)throw Error()
      if(png){
        if(!/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/u.test(png))throw Error()
        const head=atob(png.slice(0,32))
        const bytes=new DataView(Uint8Array.from(head,c=>c.charCodeAt(0)).buffer)
        if(head.slice(12,16)!=='IHDR'||bytes.getUint32(16)>1280 || bytes.getUint32(20)>960)throw Error()
      }
      return {name:decode(name),png,error:decode(error)}
    }) as {name:string;png:string;error:string}[]
    return {controls,partial:data.partial===true,task:typeof data.task==='string'&&/^dotnet:designer:(WinForms|WPF):[0-9a-f]{16}$/u.test(data.task)?data.task:''}
  }catch{return null}
}
export function CompiledControls({model}:{model:editor.ITextModel}){
  const [source,set]=useState(()=>model.getValue())
  const [index,pick]=useState(0)
  const [zoom,scale]=useState(100)
  useEffect(()=>{
    set(model.getValue());pick(0)
    const listener=model.onDidChangeContent(()=>{set(model.getValue());pick(0)})
    return ()=>listener.dispose()
  },[model])
  const session=useMemo(()=>parseControls(source),[source])
  if(!session)return <p role="alert">Open a complete SXCLAW control capture from a trusted desktop project.</p>
  const item=session.controls[index]??session.controls[0]!
  return <section className="sx-thread-profile" aria-label="Compiled controls">
    <header>
      <strong>Compiled preview</strong>
      <NativeSelect aria-label="Control class" value={index} onChange={e=>pick(Number(e.target.value))}>
        {session.controls.map((c,i)=><option key={i} value={i}>{c.name}</option>)}
      </NativeSelect>
      <NativeSelect aria-label="Preview scale" value={zoom} onChange={e=>scale(Number(e.target.value))}>
        {[50,75,100,125,150,200].map(n=><option key={n} value={n}>{n}%</option>)}
      </NativeSelect>
    </header>
    <p>Snapshot of the last compiled controls. Rebuild and run the capture task to refresh.</p>
    {session.partial&&<p role="status">Some types could not be loaded or exceeded the 32-control limit.</p>}
    {session.task&&item.png&&<LiveControl key={session.task+item.name} task={session.task} type={item.name}/>}
    {item.png ? <img alt={item.name} src={'data:image/png;base64,'+item.png} style={{zoom:zoom/100,backgroundColor:'white'}}/>:<p role="status">{item.error}</p>}
  </section>
}
