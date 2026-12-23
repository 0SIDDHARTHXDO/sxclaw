import { NativeSelect } from '../primitives/Select'
import { useEffect, useMemo, useState } from 'react'
import type { editor } from 'monaco-editor'
import { readProfiles, type CallNode } from './profile-reader'

const percent = (value:number, total:number) => total>0 ? 100*value/total : 0
const label = (value:number) => value.toLocaleString(undefined,{maximumFractionDigits:3})

function CallTree({roots,duration,unit}:{roots:Map<number,CallNode>;duration:number;unit:string}) {
  const [path,focus] = useState<CallNode[]>([])
  const current=path.at(-1)
  const total=current?.total ?? duration
  const ordered=(nodes:Map<number,CallNode>)=>Array.from(nodes.values()).sort((a,b)=>b.total-a.total)
  const rows=ordered(current?.children ?? roots)
  const levels:React.JSX.Element[][]=[]
  let budget=900
  function draw(nodes:CallNode[],start:number,depth:number,trail:CallNode[]){
    if(depth>=12 || total<=0 || budget<=0)return
    let offset=start
    for(const node of nodes) {
      const width=percent(node.total,total)
      if(width<0.25 || budget--<=0) break
      const next=[...trail,node]
      const title=node.name+' · '+label(node.total)+' '+unit+' · '+percent(node.total,total).toFixed(1)+'%'
      const level=levels[depth] ??= []
      level.push(<button type="button" key={level.length} title={title} aria-label={title}
        style={{left:offset+'%',width:width+'%',backgroundColor:'hsl('+(194+(node.frame*19)%78)+' 36% 38%)'}}
        onClick={()=>focus(next)}>{node.name}</button>)
      if(node.children.size)draw(ordered(node.children),offset,depth+1,next)
      offset+=width
    }
  }
  draw(rows,0,0,path)
  return <>
    <nav aria-label="Call path"><button type="button" onClick={()=>focus([])}>All calls</button>
      {path.length>1 && <button type="button" onClick={()=>focus(path.slice(0,-1))}>Up one level</button>}
      {current && <strong>{current.name}</strong>}</nav>
    <p>{label(total)} {unit} inclusive · {label(current?.self ?? 0)} self · {rows.length} direct calls by method</p>
    <div className="sx-profile-flame" aria-label="Flame graph">
      {levels.map((level,i)=><div key={i}>{level}</div>)}
    </div>
    <p>Width shows total time or weight. Select a block to zoom. Narrow calls are listed below.</p>
    <table><thead><tr><th>Direct call</th><th>Self</th><th>Total</th><th>Share</th></tr></thead>
      <tbody>{rows.slice(0,250).map(row=><tr key={row.frame}><td>
        <button type="button" onClick={()=>focus([...path,row])}>{row.name}</button>
      </td><td>{label(row.self)}</td><td>{label(row.total)}</td><td>{percent(row.total,total).toFixed(1)}%</td></tr>)}</tbody>
    </table>
    {rows.length>250 && <p>Showing the 250 heaviest direct calls.</p>}
  </>
}

export function ProfileView({ model }:{model:editor.ITextModel}):React.JSX.Element {
  const [version,refresh] = useState(model.getVersionId())
  const [index,select] = useState(0)
  const [sort,order] = useState<'self'|'total'>('self')
  const [filter,search] = useState('')
  const [tree,showTree] = useState(false)
  const [baseline,compare] = useState(-1)
  useEffect(()=>{
    const listener=model.onDidChangeContent(()=>{refresh(model.getVersionId());select(0);compare(-1)})
    return ()=>listener.dispose()
  },[model])
  const result=useMemo(()=>{
    try { return readProfiles(model.getValue(),tree?index:-1) }
    catch (e) { return e instanceof Error && e.message.includes('call paths') ? e.message : 'Cannot read this trace. Open a complete Speedscope file under 16 MB.' }
  },[model,version,index,tree])
  if(typeof result==='string')return <p role="alert">{result} {tree && <button onClick={()=>showTree(false)}>Methods</button>}</p>
  const thread=result[index] ?? result[0]!
  const other=result[baseline]
  const rows = new Map(thread.rows.map((row,i)=>[thread.ids[i]!,{...row,base:0}]))
  if(other) other.rows.forEach((row,i)=>{
    const id=other.ids[i]!
    const entry=rows.get(id) ?? {name:row.name,self:0,total:0,base:0}
    entry.base=row[sort]
    rows.set(id,entry)
  })
  const delta=(row:{self:number;total:number;base:number})=>percent(row[sort],thread.duration)-percent(row.base,other?.duration ?? 0)
  const visible=Array.from(rows.values()).filter(row=>row.name.toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a,b)=>other ? Math.abs(delta(b))-Math.abs(delta(a)) : b[sort]-a[sort])
  return <section className="sx-thread-profile" aria-label="Thread samples">
    <header><strong>Thread profile</strong>
      <NativeSelect aria-label="Thread" value={index} onChange={e=>{select(Number(e.target.value));compare(-1)}}>
        {result.map((p,i)=><option key={i} value={i}>{p.name}</option>)}
      </NativeSelect>
      <button type="button" aria-pressed={!tree} onClick={()=>showTree(false)}>Methods</button>
      <button type="button" aria-pressed={tree} onClick={()=>showTree(true)}>Call tree</button>
    </header>
    {tree ? <CallTree key={version+'-'+index} roots={thread.roots} duration={thread.duration} unit={thread.unit}/> : <>
      <nav>
        <input type="search" aria-label="Find method" placeholder="Filter methods" value={filter} onChange={e=>search(e.target.value)} />
        {result.length>1 && <NativeSelect value={baseline} aria-label="Compare with thread" onChange={e=>compare(Number(e.target.value))}>
          <option value={-1}>Compare with…</option>
          {result.map((p,i)=>i!==index && p.unit===thread.unit && p.duration>0 && <option key={i} value={i}>{p.name}</option>)}
        </NativeSelect>}
      </nav>
      <p>{label(thread.duration)} {thread.unit} · {visible.length} methods · {other?'Largest changes in '+sort+' share, in percentage points.':'Self excludes calls to other methods.'}</p>
      <table><thead><tr><th>Method</th>{(['self','total'] as const).map(key=>
        <th key={key} aria-sort={!other&&sort===key?'descending':'none'}><button onClick={()=>order(key)}>{key==='self'?'Self':'Total'}{sort===key?' ↓':''}</button></th>)}
        {other && <th>Δ pp</th>}</tr></thead>
        <tbody>{visible.slice(0,250).map((row,i)=><tr key={i}><td>{row.name}</td>
          {(['self','total'] as const).map(metric=><td key={metric} style={{backgroundImage:'linear-gradient(to right, rgba(87,172,183,.2) '+Math.min(100,percent(row[metric],thread.duration))+'%, transparent 0)'}}>
              {label(row[metric])}
          </td>)}
          {other && <td>{delta(row)>0?'+':''}{delta(row).toFixed(2)}</td>}
        </tr>)}</tbody>
      </table>
      {visible.length>250 && <p>Showing the top 250. Filter by method to narrow results.</p>}
    </>}
  </section>
}
