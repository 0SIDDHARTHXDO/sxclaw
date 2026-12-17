import {CounterAnalysis} from './PerformanceAnalysis'
import { useEffect,useMemo,useState } from 'react'
import type {editor} from 'monaco-editor'
import {counterSession,type Series} from './runtime-counters'

const format=new Intl.NumberFormat(undefined,{maximumSignificantDigits:7})
function Chart({series}:{series:Series}){
  const {points,low,high}=series
  const start=points[0]!.time
  const elapsed=points.at(-1)!.time-start
  const range=high-low
  const line=points.map(p=>[(p.time-start)*800/(elapsed||1),range?90-(p.value-low)/range*80:50].join(',')).join(' ')
  return <div className="sx-counters-plot">
    <strong>{series.name} {series.tags}</strong>
    <p>{series.provider} · {points.length} samples · {format.format(elapsed/1000)} s · First {format.format(points[0]!.value)} · Change {format.format(points.at(-1)!.value-points[0]!.value)} · Min {format.format(low)} · Peak {format.format(high)} · Last {format.format(points.at(-1)!.value)}</p>
    {points.length>1 ? <svg viewBox="0 0 800 100" preserveAspectRatio="none" role="img" aria-label={'Trend for '+series.name}>
      <polyline fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" points={line}/>
    </svg> : <p>Run a longer workload to capture a trend.</p>}
  </div>
}
export function CounterView({model}:{model:editor.ITextModel}){
  const [version,refresh]=useState(model.getVersionId())
  const [query,filter]=useState('')
  const [selected,select]=useState('')
  useEffect(()=>{
    const listener=model.onDidChangeContent(()=>refresh(model.getVersionId()))
    return ()=>listener.dispose()
  },[model])
  const result=useMemo(()=>{
    try{return counterSession(model.getValue())}catch{return null}
  },[model,version])
  if(!result)return <p role="alert">Open a complete SXCLAW or dotnet-counters recording. Record fewer samples for large files.</p>
  const rows=result.series.filter(row=>(row.provider+' '+row.name+' '+row.tags).toLowerCase().includes(query.toLowerCase().trim()))
  const current=rows.find(row=>row.key===selected)??rows.find(row=>row.name.includes('working_set')||row.name==='Heap live bytes')??rows[0]
  return <section className="sx-thread-profile" aria-label="Runtime counters">
    <header><strong>Runtime counters</strong>
      <input aria-label="Filter counters" placeholder="Memory, CPU, GC…" value={query} onChange={e=>filter(e.target.value)}/>
      <span>{rows.length} series</span>
    </header>
    {result.limited && <p role="status">Capture limit reached. Later samples were omitted.</p>}
    {current?<Chart series={current}/>:<p>No counters match your search.</p>}
    <CounterAnalysis rows={result.series} select={key=>{filter('');select(key)}} />
    <table>
      <thead><tr><th>Counter</th><th>Last</th><th>Peak</th><th>Samples</th></tr></thead>
      <tbody>{rows.slice(0,250).map(row=><tr key={row.key}>
        <td><button type="button" aria-pressed={row===current} onClick={()=>select(row.key)}>{row.name} {row.tags}</button></td>
        <td>{format.format(row.points.at(-1)!.value)}</td><td>{format.format(row.high)}</td><td>{row.points.length}</td>
      </tr>)}</tbody>
    </table>
    {rows.length>250&&<p>Showing 250 series. Filter by name or tag to narrow the list.</p>}
  </section>
}
