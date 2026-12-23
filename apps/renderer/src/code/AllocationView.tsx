import { NativeSelect } from '../primitives/Select'
import {AllocationAnalysis} from './PerformanceAnalysis'
import {useEffect,useMemo,useState} from 'react'
import type {editor} from 'monaco-editor'

const safe=(value:number)=>Number.isSafeInteger(value)&&value>=0
export function allocationReport(source:string){
  if(source.length>2_000_000)return null
  try{
    const {name,at,limited,blocks}=JSON.parse(source)
    if(typeof limited!=='boolean'||typeof name!=='string'||name.length>128||!safe(at)||!Array.isArray(blocks)||blocks.length>30000)return null
    let retained=0,total=0,count=0
    const rows=blocks.map((item:unknown,i:number)=>{
      if(!Array.isArray(item)||item.length!==3)throw Error()
      const [size,start,end]=item as [number,number,number]
      if(!safe(size)||!safe(start)||start>at||(end!==-1&&(!safe(end)||end<start||end>at)))throw Error()
      if(end===-1){retained+=size;count++}
      total+=size
      if(!safe(total))throw Error()
      return {id:i+1,size,start,end,age:(end===-1?at:end)-start}
    })
    return {name,at,count,total,retained,rows,limited:limited===true}
  }catch{return null}
}
const number=(n:number)=>n.toLocaleString()
export function AllocationView({model}:{model:editor.ITextModel}){
  const [source,set]=useState(()=>model.getValue())
  const [filter,choose]=useState('all')
  const [order,sort]=useState<'size'|'age'|'id'>('size')
  const [page,go]=useState(0)
  useEffect(()=>{
    set(model.getValue());go(0)
    const listener=model.onDidChangeContent(()=>{set(model.getValue());go(0)})
    return ()=>listener.dispose()
  },[model])
  const data=useMemo(()=>allocationReport(source),[source])
  const rows=useMemo(()=>data?.rows.filter(r=>filter==='all'||(filter==='live')===(r.end===-1))
    .sort((a,b)=>order==='id'?a.id-b.id:b[order]-a[order])??[],[data,filter,order])
  if(!data)return <p role="alert">Open a valid SXCLAW allocation snapshot.</p>
  return <section className="sx-thread-profile" aria-label="Allocation inspector">
    <header><strong>{data.name}</strong>
      <NativeSelect aria-label="Block status" value={filter} onChange={e=>{choose(e.target.value);go(0)}}>
        <option value="all">All blocks</option><option value="live">Still live</option><option value="free">Released</option>
      </NativeSelect>
      <NativeSelect aria-label="Sort allocations" value={order} onChange={e=>{sort(e.target.value as typeof order);go(0)}}>
        <option value="size">Largest first</option><option value="age">Longest lived</option><option value="id">Creation order</option>
      </NativeSelect>
      <button disabled={!page} onClick={()=>go(page-1)}>Previous</button>
      <span>{page+1} / {Math.max(1,Math.ceil(rows.length/100))}</span>
      <button disabled={(page+1)*100>=rows.length} onClick={()=>go(page+1)}>Next</button>
    </header>
    <p>{number(data.retained)} bytes live in {number(data.count)} blocks · {number(data.total)} bytes allocated · {number(rows.length)} matching blocks</p>
    <AllocationAnalysis rows={data.rows} at={data.at} key={data.name+data.at}/>
    {data.limited&&<p role="alert">Only the first 30,000 allocations were tracked.</p>}
    <table><thead><tr><th>Block</th><th>Bytes</th><th>Allocated (ns)</th><th>Released (ns)</th><th>Lifetime (ns)</th></tr></thead>
      <tbody>{rows.slice(page*100,page*100+100).map(r=><tr key={r.id}><td>#{r.id}</td><td>{number(r.size)}</td><td>{number(r.start)}</td><td>{r.end===-1?'Live':number(r.end)}</td><td>{number(r.age)}</td></tr>)}</tbody>
    </table>
  </section>
}
