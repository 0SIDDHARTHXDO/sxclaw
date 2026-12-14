import {describe,it,expect} from 'vitest'
import {allocationReport} from './AllocationView'

const parse=(blocks:unknown,limited:unknown=false)=>allocationReport(JSON.stringify({name:'Test',at:100,limited,blocks}))
describe('Native allocation reports',()=>{
  it('separates retained and released blocks with a fixed snapshot clock',()=>{
    const data=parse([[12,10,-1],[42,12,92],[0,55,55]],true)!
    expect(data).toMatchObject({limited:true,count:1,retained:12,total:54})
    expect(data.rows.map(r=>r.age)).toEqual([90,80,0])
  })
  it('rejects invalid timelines, sizes, flags, malformed or oversized input',()=>{
    for(const bad of [[0,0,101],[0,101,-1],[1,10,9],[-1,0,-1],[1.1,0,3],['1',0,-1],[1],null]){
      expect(parse([bad])).toBeNull()
    }
    expect(parse([[Number.MAX_SAFE_INTEGER,0,-1],[1,2,3]])).toBeNull()
    expect(parse([],0)).toBeNull()
    expect(parse(Array(30001).fill([0,0,0]))).toBeNull()
    expect(allocationReport('{')).toBeNull()
  })
})
