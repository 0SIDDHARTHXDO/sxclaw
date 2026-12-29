import { v8Samples } from './v8-profile'

export interface CallNode {
  frame:number
  name:string
  self:number
  total:number
  children:Map<number,CallNode>
}
type Row = { name:string; self:number; total:number }
const invalid = (): never => { throw new Error('Invalid or unsupported Speedscope data. Open the JSON to inspect the trace.') }
const numberValue = (n:unknown):number => typeof n === 'number' && Number.isFinite(n) ? n : invalid()

/** Attribute intervals to the leaf frame. Count recursive inclusive time once. */
export function readProfiles(source:string, treeIndex = -1) {
  if (source.length > 16_777_216) throw new Error('Trace too large. Record a shorter interval.')
  const decoded = JSON.parse(source.replace(/^\uFEFF/u,''))
  const data = (Array.isArray(decoded?.nodes) ? v8Samples(decoded) : decoded) as {
    shared:{frames:{name:string}[]}
    profiles:{name:string;unit:string;startValue:number;endValue:number;type:string
      events:{type:string;at:number;frame:number}[];samples:number[][];weights:number[]}[]
  }
  const frames = data.shared.frames
  if (!Array.isArray(frames) || !Array.isArray(data.profiles) || !data.profiles.length || data.profiles.length > 2048) invalid()
  let remaining = 600000
  return data.profiles.map((p,index) => {
    const rows = new Map<number,Row>()
    const roots = new Map<number,CallNode>()
    let remainingPaths = 80000
    function path(parent:CallNode|undefined, frame:number) {
      const siblings=parent?.children ?? roots
      let node = siblings.get(frame)
      if (!node) {
        if (--remainingPaths < 0) throw Error('Too many unique call paths. Record a shorter trace.')
        node = {frame,name:row(frame).name,total:0,self:0,children:new Map()}
        siblings.set(frame,node)
      }
      return node
    }
    function row(id:number):Row {
      if (!Number.isSafeInteger(id) || typeof frames[id]?.name !== 'string') return invalid()
      const match = rows.get(id)
      if (match) return match
      const entry = {name:frames[id]!.name,self:0,total:0}
      rows.set(id,entry)
      return entry
    }
    let at = numberValue(p.startValue)
    const end = numberValue(p.endValue)
    if (end < at || !Number.isFinite(end-at)) invalid()
    if (p.type === 'evented') {
      const stack:number[] = []
      const calls:{node:CallNode; entered:number}[] = []
      const active = new Map<number,{depth:number;since:number}>()
      for (const e of p.events) {
        if (--remaining < 0 || numberValue(e.at)<at || e.at>end) invalid()
        if (stack.length) row(stack.at(-1)!).self += e.at-at
        if (calls.length) calls.at(-1)!.node.self += e.at-at
        at=e.at
        const entry = row(e.frame)
        const state = active.get(e.frame)
        if (e.type==='O') {
          if(index===treeIndex) calls.push({node:path(calls.at(-1)?.node,e.frame), entered:at})
          stack.push(e.frame)
          if (state) state.depth++
          else active.set(e.frame,{depth:1,since:at})
        } else if (e.type==='C' && state && stack.pop()===e.frame) {
          const call = calls.pop()
          if(call) call.node.total += at-call.entered
          if (--state.depth===0) { entry.total += at-state.since; active.delete(e.frame) }
        } else invalid()
      }
      if (stack.length) invalid()
    } else if (p.type==='sampled') {
      if (p.samples.length!==p.weights.length) invalid()
      for (const [i,sample] of p.samples.entries()) {
        const weight = numberValue(p.weights[i])
        if (weight < 0 || !Array.isArray(sample) || (remaining -= sample.length+1)<0) invalid()
        for (const id of new Set(sample)) {
          const entry=row(id)
          entry.total = numberValue(entry.total + weight)
        }
        if(index===treeIndex){
          let node:CallNode|undefined
          for(const id of sample) {
            node = path(node,id)
            node.total += weight
          }
          if(node) node.self += weight
        }
        if (sample.length) row(sample.at(-1)!).self += weight
      }
    } else invalid()
    return {name:typeof p.name==='string' ? p.name : 'Thread '+(index+1),
      unit:typeof p.unit==='string' ? p.unit : 'units', duration:end-p.startValue, rows:[...rows.values()], ids:[...rows.keys()], roots}
  })
}
