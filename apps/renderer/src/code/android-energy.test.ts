import { expect,it } from 'vitest'
import { batteryDelta } from './android-energy'
const base = {
  serial:'emulator-5584',packageName:'com.example.app',pid:21,capturedAt:175000,
  cpu:null,pss:null,rss:null,javaHeap:null,nativeHeap:null,graphics:null,frames:null,janky:null,p95:null,
  battery:{uid:10150,epoch:100,dischargeMs:5000,usedMah:0.001,level:95,plugged:false,cpuMs:90,foregroundMs:100}
}
it('isolates differences by package, user, device and charge cycle',()=>{
  const current = {...base,capturedAt:185000,battery:{...base.battery,dischargeMs:11000,usedMah:0.004}}
  expect(batteryDelta(current,base)).toEqual({mah:0.003,ms:6000})
  for(const change of [{uid:11150},{epoch:101},{usedMah:0},{usedMah:null},{dischargeMs:4999}])
    expect(batteryDelta({...current,battery:{...current.battery,...change}},base)).toBeNull()
  for(const change of [{serial:'new'},{packageName:'other'},{capturedAt:100}])
    expect(batteryDelta({...current,...change},base)).toBeNull()
})
