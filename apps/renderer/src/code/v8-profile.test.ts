import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readProfiles } from './profile-reader'

const node = (id:number, name:string, children:number[] = []) => ({
  id,children,callFrame:{functionName:name,url:'file:///app.js?private=1',scriptId:'1',lineNumber:1,columnNumber:0}
})
const fixture = {nodes:[node(7,'outer',[3]),node(3,'inner',[4]),node(4,'inner')],
  samples:[7,4,4],timeDeltas:[2,4,3],startTime:0,endTime:14}

it('attributes sample intervals, coalesces recursive functions and hides URL query data', () => {
  const trace = readProfiles(JSON.stringify(fixture),0)[0]!
  expect(trace.duration).toBe(12)
  expect(trace.rows).toEqual([{name:'outer · app.js:2',self:4,total:12},{name:'inner · app.js:2',self:8,total:8}])
  expect(trace.roots.get(0)?.children.get(1)?.children.get(1)?.self).toBe(8)
})
it('rejects invalid timing, disconnected cycles, dangling paths and unknown samples', () => {
  for (const changes of [{timeDeltas:[2,4,-3]}, {endTime:7}, {samples:[7,4,999]},
    {nodes:[node(7,'outer'),node(3,'inner',[4]),node(4,'cycle',[3])]},
    {nodes:[node(7,'outer',[4,8]),node(3,'inner'),node(4,'other')]}]) {
    expect(()=>readProfiles(JSON.stringify({...fixture,...changes}))).toThrow()
  }
})
it('reads live Node CPU samples and finds the function doing the work', () => {
  const dir = mkdtempSync(join(tmpdir(),'sxclaw-cpu-'))
  try {
    execFileSync(process.execPath,['--cpu-prof','--cpu-prof-name=run.cpuprofile','-e',
      'function priceOrders(){let n=1; const end=Date.now()+250; while(Date.now()<end) n=Math.sin(n)+1; return n} console.log(priceOrders())'
    ],{cwd:dir,windowsHide:true,timeout:10000})
    const trace = readProfiles(readFileSync(join(dir,'run.cpuprofile'),'utf8'),0)[0]!
    expect(trace.rows.some(row=>row.name.startsWith('priceOrders') && row.self>0)).toBe(true)
    expect(trace.rows.reduce((sum,row)=>sum+row.self,0)).toBeCloseTo(trace.duration)
  } finally { rmSync(dir,{force:true,recursive:true}) }
})
