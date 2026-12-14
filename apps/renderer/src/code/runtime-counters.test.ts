import {expect,it} from 'vitest'
import {readCounters} from './runtime-counters'
const counter={name:'dotnet.gc.collections',provider:'System.Runtime',timestamp:'2026-12-13T02:00:00Z',value:42,tags:'gen0'}
it('keeps GC generations separate and orders samples by time',()=>{
  const rows=readCounters(JSON.stringify({Events:[counter,{...counter,tags:'gen1'},{...counter,timestamp:'2026-12-13T01:59:58Z',value:80}]}))
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatchObject({low:42,high:80,tags:'gen0'})
  expect(rows[0]!.points.map(s=>s.value)).toEqual([80,42])
  expect(rows[1]!.points).toHaveLength(1)
})
it('declines malformed or empty files',()=>{
  for(const Events of [[],[{...counter,timestamp:'unknown'}],[{...counter,value:'1'}],[{...counter,tags:[]}]]){
    expect(()=>readCounters(JSON.stringify({Events}))).toThrow()
  }
})
