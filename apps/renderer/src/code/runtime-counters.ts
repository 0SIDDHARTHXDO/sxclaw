type Sample = {time:number;value:number}
export type Series = {key:string;name:string;tags:string;provider:string;low:number;high:number;points:Sample[]}
export function readCounters(source:string):Series[]{return counterSession(source).series}
export function counterSession(source:string){
  if(source.length>16_777_216)throw Error('Counter file exceeds 16 MB.')
  const {Events:events,Limited:limited}=JSON.parse(source.replace(/^\uFEFF/u,''))
  if(!Array.isArray(events)||!events.length||events.length>100000)throw Error('Expected a nonempty counter session.')
  const byKey=new Map<string,Series>()
  for(const event of events){
    const {timestamp,name,value,provider,tags='',meterTags='',instrumentTags=''}=event
    if(![timestamp,name,provider,tags,meterTags,instrumentTags].every(s=>typeof s==='string'&&s.length<=1024)
       ||!Number.isFinite(value)||!name)throw Error('Invalid counter.')
    const time=Date.parse(timestamp)
    if(!Number.isFinite(time))throw Error('Invalid counter time.')
    const key=JSON.stringify([provider,name,tags,meterTags,instrumentTags])
    const series=byKey.get(key)??{key,name,provider,tags:[tags,meterTags,instrumentTags].filter(Boolean).join(', '),low:value,high:value,points:[] as Sample[]}
    series.low=Math.min(series.low,value)
    series.high=Math.max(series.high,value)
    series.points.push({time,value})
    byKey.set(key,series)
    if(byKey.size>2048)throw Error('Too many counter series.')
  }
  for(const row of byKey.values())row.points.sort((a,b)=>a.time-b.time)
  return {limited:limited===true,series:[...byKey.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.tags.localeCompare(b.tags))}
}
