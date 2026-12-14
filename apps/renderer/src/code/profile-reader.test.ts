import { expect, it } from 'vitest'
import { readProfiles } from './profile-reader'
const root = {shared:{frames:[{name:'Main'},{name:'Compute'}]}}
const parse = (extra:object)=> readProfiles(JSON.stringify({...root,profiles:[{unit:'milliseconds',startValue:0,endValue:8,...extra}]}))[0]!.rows
it('attributes recursion once per method and retains self time',()=>{
  const events=[[0,0],[1,1],[2,1],[4,1],[6,1],[8,0]].map(([at,frame],i)=>({at,frame,type:i<3?'O':'C'}))
  expect(parse({type:'evented',events})).toEqual([{name:'Main',total:8,self:3},{name:'Compute',total:5,self:5}])
  expect(parse({type:'sampled',samples:[[0],[0,1,1]],weights:[3,5]})).toEqual([{name:'Main',total:8,self:3},{name:'Compute',total:5,self:5}])
})
it('rejects unknown frames, negative weights and mismatched calls',()=>{
  expect(()=>parse({type:'sampled',samples:[[5]],weights:[1]})).toThrow()
  expect(()=>parse({type:'sampled',samples:[[1]],weights:[-1]})).toThrow()
  expect(()=>parse({type:'evented',events:[{type:'O',at:1,frame:0},{type:'C',at:3,frame:1}]})).toThrow()
})

it('keeps individual recursive edges in both stack formats and conserves duration',()=>{
  const events=[[0,0],[1,1],[2,1],[4,1],[6,1],[8,0]].map(([at,frame],i)=>({at,frame,type:i<3?'O':'C'}))
  const input=JSON.stringify({...root,profiles:[
    {type:'evented',startValue:0,endValue:8,events},
    {type:'sampled',startValue:0,endValue:8,samples:[[0],[0,1],[0,1,1]],weights:[3,3,2]}
  ]})
  for(const index of [0,1]){
    const profiles=readProfiles(input,index)
    expect(profiles[1-index]!.roots.size).toBe(0)
    const main=profiles[index]!.roots.get(0)!
    expect(main.total).toBe(8)
    expect(main.self).toBe(3)
    const child=main.children.get(1)!
    expect(child.total).toBe(5)
    expect(child.self).toBe(3)
    expect(child.children.get(1)!.self).toBe(2)
  }
})
it('joins thread comparisons by frame identity even with duplicate labels and reversed sample order',()=>{
  const input=JSON.stringify({shared:{frames:[{name:'Run'},{name:'Run'}]},
    profiles:[[0,1],[1,0]].map(ids=>({type:'sampled',samples:ids.map(i=>[i]),weights:[1,2],startValue:0,endValue:3}))})
  const profiles=readProfiles(input)
  expect(profiles.map(p=>p.ids)).toEqual([[0,1],[1,0]])
})
