import { expect, it } from 'vitest'
import { androidProfileDataSchema, androidProfileInputSchema } from '@openassist/shared-contracts'
import { parseBattery, sampleAndroidProcess } from './android-profile'

const sample = {serial:'emulator-5584',packageName:'demo.app'}
function run(second='142',top='142 0.0 demo.app\n142 2.1 demo.app', memoryPid='142', debug=true) {
  let count = 0
  return sampleAndroidProcess(sample,async args=>{
    if (args[1]==='package') return 'Package [demo.app] flags=[ '+(debug?'DEBUGGABLE':'')+' ]'
    if (args[0]==='pidof') return count++ ? second : '142'
    if (args[1]==='meminfo') return '** MEMINFO in pid '+memoryPid+' [demo.app] **\nJava Heap: 245 800\nNative Heap: 99\nGraphics: 0\nTOTAL PSS: 20000 TOTAL RSS: 40000'
    if (args[1]==='gfxinfo') return '** Graphics info for pid 300 [demo.app:extra] **\nTotal frames rendered: 9\n** Graphics info for pid 142 [demo.app] **\nTotal frames rendered: 3\nJanky frames: 1 (33%)\n50th percentile: 8ms\r\n95th percentile: 12ms\r\n99th percentile: 23.5ms\r\nNumber Missed Vsync: 2\r\nNumber Slow UI thread: 1'
    if (args[0]==='top') return top
    if (['battery','batterystats','list'].includes(args[1] ?? '')) return ''
    throw Error('Unexpected command')
  })
}
it('isolates process-specific metrics and uses the second CPU sample',async()=>{
  const result=await run()
  expect(androidProfileDataSchema.parse(result)).toMatchObject({...sample,pid:142, cpu:2.1, pss:20000,rss:40000,
    javaHeap:245,nativeHeap:99,graphics:0,frames:3,janky:1,p50:8,p95:12,p99:23.5,missedVsync:2,slowUi:1,slowDraw:null})
})
it('refuses a changed PID, wrong package output, and release apps',async()=>{
  await expect(run('211')).rejects.toThrow('changed')
  await expect(run('142','', '65')).rejects.toThrow('changed')
  await expect(run('142','', '142',false)).rejects.toThrow('debug')
  await expect(run('')).rejects.toThrow('Start')
})
it('keeps unavailable CPU distinct from zero and validates device serials and packages',async()=>{
  expect((await run('142','142 0.0 demo.app')).cpu).toBeNull()
  expect((await run('142','142 1.0 demo.app\n142 0.0 demo.app')).cpu).toBe(0)
  expect(androidProfileInputSchema.safeParse({...sample,serial:'phone1'}).success).toBe(true)
  expect(androidProfileInputSchema.safeParse({...sample,serial:'--help'}).success).toBe(false)
  expect(androidProfileInputSchema.safeParse({...sample,packageName:'bad;id'}).success).toBe(false)
})

const state = '  AC powered: false\n  USB powered: false\n  Wireless powered: false\n  present: true\n  level: 7\n  scale: 10'
const apps = 'package:demo.app.test uid:10151\npackage:demo.app uid:10150\n'
const data = [
  '9,0,i,uid,10150,demo.app','9,0,i,uid,10151,demo.app.test',
  '9,0,l,bt,0,75251,75251,75251,75251,1797431002695,0,0,10,3000000,3000000,0',
  '9,10151,l,pwi,uid,0.9,0,0,0','9,0,l,pwi,scrn,0.1,0,0,0',
  '9,10150,l,pwi,uid,0.000124,0,0,0','9,10150,l,fg,72505,1','9,10150,l,cpu,925,370,0',''
].join('\n')
it('isolates current-user battery data by exact package and UID',()=>{
  expect(parseBattery('demo.app',state,apps,data)).toEqual({
    level:70,plugged:false,uid:10150,epoch:1797431002695,dischargeMs:75251,
    usedMah:0.000124,foregroundMs:72505,cpuMs:1295
  })
  expect(parseBattery('demo.app',state.replace('USB powered: false','USB powered: true'),apps,
    data.replace('0.000124','0'))).toMatchObject({usedMah:0,plugged:true})
})
it('keeps device level but refuses truncated, ambiguous or unavailable attributions',()=>{
  for(const invalid of [data.trim(),data+'9,0,i,uid,10150,other.app\n',data+data,
    data.replace('0.000124','-7'),data.replace('0.000124','NaN'),'',data.replaceAll('9,','10,')])
    expect(parseBattery('demo.app',state,apps,invalid)).toMatchObject({level:70,usedMah:null})
  expect(parseBattery('demo.app',state,apps.replace('uid:10150','uid:110150'),data).usedMah).toBeNull()
  expect(parseBattery('demo.app','',apps,data)).toMatchObject({plugged:null,level:null,usedMah:null})
})

it('reads Windows line endings without dropping UID data',()=>{
  const windows = (s:string) => s.replace(/\n/g,'\r\n')
  expect(parseBattery('demo.app',windows(state),windows(apps),windows(data))).toEqual(parseBattery('demo.app',state,apps,data))
})
