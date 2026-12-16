import { androidLaunchInputSchema } from '@openassist/shared-contracts'
import { test, expect } from 'vitest'
import { AndroidDeviceService } from './android-device'
const pkg='dev.calc'
const runner='instrumentation:dev.calc.test/androidx.test.runner.AndroidJUnitRunner (target=dev.calc)'
const ok='INSTRUMENTATION_RESULT: stream=\r\nOK (12 tests)\r\n\r\nINSTRUMENTATION_CODE: -1\r\n'
const current=async()=>{}
const allow=async()=>true
function fixture(result=ok, listing=runner, replacement=listing) {
  const calls:string[]=[]
  let listed=false
  const service=new AndroidDeviceService({adbPath:'adb',run:async (_,args)=>{
    const command=args.join(' ')
    calls.push(command)
    let stdout=result
    if (args[0]==='devices') stdout='List of devices attached\nphone1\tdevice\n'
    else if (args.includes('instrumentation')) {stdout=listed ? replacement : listing; listed=true}
    return {exitCode:0,stdout,stderr:''}
  }})
  return {calls,service,run: (approval=allow,testClass?:string)=>service.checkApp('phone1',pkg,'instrumentation',current,approval,testClass)}
}
test('selects the approved runner and rechecks the device before executing',async()=>{
  const f=fixture()
  expect(await f.run()).toContain('OK (12 tests)')
  expect(f.calls.at(-1)).toBe('-s phone1 shell am instrument -w -r dev.calc.test/androidx.test.runner.AndroidJUnitRunner')
  expect(f.calls.filter(c=>c.includes('list instrumentation'))).toHaveLength(2)
})
test('requests one qualified class only after approval and labels the result', async()=>{
  const f=fixture()
  const focus='dev.calc.test.UnitTest'
  expect(await f.run(allow,focus)).toContain('Test class: '+focus)
  expect(f.calls.at(-1)).toBe('-s phone1 shell am instrument -w -r -e class '+focus+' dev.calc.test/androidx.test.runner.AndroidJUnitRunner')
  const denied=fixture()
  expect(await denied.run(async()=>false,focus)).toContain('cancelled')
  expect(denied.calls).toHaveLength(1)
})
test('rejects invalid class names before invoking ADB or requesting approval', async()=>{
  const valid={serial:'phone1',packageName:pkg,activity:null,diagnostic:'instrumentation',testClass:'dev.calc.Test'}
  expect(androidLaunchInputSchema.safeParse(valid).success).toBe(true)
  expect(androidLaunchInputSchema.safeParse({...valid,diagnostic:'performance'}).success).toBe(false)
  for(const testClass of ['', 'Test', 'a..b','a.b\ny','a.b\n','a.b$Test','a.b;id','a.b -e size small','a.'+'b'.repeat(254)]){
    expect(androidLaunchInputSchema.safeParse({...valid,testClass}).success).toBe(false)
    const f=fixture()
    await expect(f.run(allow,testClass)).rejects.toThrow('qualified')
    expect(f.calls).toHaveLength(0)
  }
})
test('does not start cancelled, ambiguous or mismatched runners',async()=>{
  const f=fixture()
  expect(await f.run(async()=>false)).toContain('cancelled')
  expect(f.calls).toHaveLength(1)
  for(const line of [runner+'\n'+runner,runner.replace('target=dev.calc','target=dev.pay'),runner.replace('test/','test2/'),runner.replace('Runner','Runner;sh')]) {
    await expect(fixture(ok,line).run()).rejects.toThrow('matching androidTest')
  }
  await expect(fixture(ok,runner,runner.replace('AndroidJUnitRunner','Other')).run()).rejects.toThrow('changed')
})
test('treats incomplete, empty or failed ADB reports as failures even on zero exit',async()=>{
  for(const text of ['','FAILURES!!!\n'+ok,ok.replace('12','0'),ok.replace('-1','0'),ok.slice(0,-10),'INSTRUMENTATION_STATUS_CODE: -2\n'+ok]) {
    await expect(fixture(text).run()).rejects.toThrow('failed')
  }
})
test('reports measured frame percentiles from a single process with rendered frames', async () => {
  const frames = '** Graphics info for pid 123 [dev.calc] **\nTotal frames rendered: 7\n50th percentile: 8ms\n95th percentile: 16ms\n** Graphics info for pid 456 [dev.calc:service] **\nTotal frames rendered: 2\n99th percentile: 50ms'
  const run = (output: string) => fixture(output).service.checkApp('phone1', pkg, 'performance', current, allow)
  const summary = await run(frames)
  expect(summary).toContain('p50 8 ms  /  p95 16 ms')
  expect(summary).not.toContain('p99')
  expect(await run(frames.replace('rendered: 7', 'rendered: 0'))).not.toContain('Frame time')
})
test('reports process memory and frame data without fabricating missing statistics',async()=>{
  const f=fixture('TOTAL PSS: 12288\nTotal frames rendered: 9\nJanky frames: 1 (11%)')
  const summary=await f.service.checkApp('phone1',pkg,'performance',current,allow)
  expect(summary).toContain('12.0 MiB  /  RSS unavailable')
  expect(summary).toContain('9 rendered  /  1 janky')
  expect(f.calls).toEqual(['-s phone1 shell dumpsys meminfo dev.calc','-s phone1 shell dumpsys gfxinfo dev.calc'])
  await expect(fixture('').service.checkApp('phone1',pkg,'performance',current,allow)).rejects.toThrow('Launch')
})
test('rejects malformed identity and stops after a change of workspace',async()=>{
  const f=fixture()
  await expect(f.service.checkApp('phone1','bad;pkg','performance',current,allow)).rejects.toThrow()
  let calls=0
  await expect(f.service.checkApp('phone1',pkg,'performance',async()=>{if (++calls===2) throw Error('changed')},allow)).rejects.toThrow('changed')
  expect(f.calls).toHaveLength(1)
})

// Explicitly opt in to disposable emulators only. Check the actual AVD
// before running the approved sample test APK. Never pick the first device.
const qaEmulators = new Map([
  ['emulator-5592','QA155'], ['emulator-5584','AstraWarehouse'], ['emulator-5586','AstraCompact']
])
const serial = process.env.SXCLAW_QA_ANDROID_SERIAL ?? ''
const enabled = Boolean(process.env.SXCLAW_QA_ANDROID_ADB && qaEmulators.has(serial))

test.runIf(enabled)(
  'runs one test class on the selected QA emulator without whole-APK discovery', async()=>{
    const {createAndroidToolRunner}=await import('./android-process')
    const run=createAndroidToolRunner(()=>undefined)
    const adbPath=process.env.SXCLAW_QA_ANDROID_ADB!
    const identity=await run(adbPath,['-s',serial,'emu','avd','name'],10000)
    expect(identity.stdout.trim().split(/\s+/)[0]).toBe(qaEmulators.get(serial))
    const service=new AndroidDeviceService({adbPath,run})
    const target='com.sxclaw.sample'
    const focus=target+'.test.SampleTest'
    const summary=await service.checkApp(serial,target,'instrumentation',current,
      async component=>component===target+'.test/android.test.InstrumentationTestRunner',focus)
    expect(summary).toContain('OK (2 tests)')
    expect(summary).toContain('Test class: '+focus)
    const method=focus+'#testIdentity'
    const single=await service.checkApp(serial,target,'instrumentation',current,
      async component=>component===target+'.test/android.test.InstrumentationTestRunner',method)
    expect(single).toMatch(/OK \(1 tests?\)/)
    expect(single).toContain(method)
  },220_000)

// Opt-in only. The developer supplies a dedicated emulator with an already
// installed QA sample and its two tests. Never select a connected phone.
test.runIf(enabled)(
  'installed sample exposes real frame and memory data and passes instrumentation', async () => {
    const {createAndroidToolRunner}=await import('./android-process')
    const run=createAndroidToolRunner(()=>undefined)
    const adbPath=process.env.SXCLAW_QA_ANDROID_ADB!
    const identity=await run(adbPath,['-s',serial,'emu','avd','name'],10000)
    expect(identity.stdout.trim().split(/\s+/)[0]).toBe(qaEmulators.get(serial))
    const device=new AndroidDeviceService({adbPath,run})
    const target='com.sxclaw.sample'
    await device.requireOnline(serial,24)
    await device.launch(serial,target,'.MainActivity')
    let snapshot=''
    await expect.poll(async()=>{
      snapshot=await device.checkApp(serial,target,'performance',current,allow)
      return snapshot
    }, {timeout:90_000,interval:2000}).toMatch(/[1-9]\d* rendered/)
    console.log(snapshot)
    expect(snapshot).toMatch(/PSS [0-9.]+ MiB/)
    const summary=await device.checkApp(serial,target,'instrumentation',current,
      async component=>component===target+'.test/android.test.InstrumentationTestRunner')
    console.log(summary)
    expect(summary).toContain('OK (2 tests)')
  },250_000)

test('selects one Android test method and rejects broad or malformed selectors',async()=>{
  const target='dev.calc.UnitTest#testCheckout'
  const f=fixture(ok.replace('12 tests','1 test'))
  expect(await f.run(allow,target)).toContain(target)
  expect(f.calls.at(-1)).toContain('-e class '+target+' ')
  await expect(fixture().run(allow,target)).rejects.toThrow('multiple tests')
  for(const bad of ['dev.Case#','dev.Case#one#two','dev.Case#test;bad','dev.Case#test two','dev.Case#x\n','dev.Case#-all']){
    const invalid=fixture()
    await expect(invalid.run(allow,bad)).rejects.toThrow('qualified')
    expect(invalid.calls).toEqual([])
  }
})

const pair = {serial:'emulator-5584',comparison:'emulator-5586',packageName:'com.sxclaw.sample'}
const pairRunner = 'com.sxclaw.sample.test/android.test.InstrumentationTestRunner'
test.runIf(process.env.SXCLAW_QA_ANDROID_PAIR === '1' && !!process.env.SXCLAW_QA_ANDROID_ADB)(
  'runs an approved test pair on the two dedicated Astra emulators',async()=>{
    const {createAndroidToolRunner}=await import('./android-process')
    const run=createAndroidToolRunner(()=>undefined)
    const adbPath=process.env.SXCLAW_QA_ANDROID_ADB!
    for(const device of [pair.serial,pair.comparison]) {
      const identity=await run(adbPath,['-s',device,'emu','avd','name'],10000)
      expect(identity.stdout.trim().split(/\s+/)[0]).toBe(qaEmulators.get(device))
    }
    const service=new AndroidDeviceService({adbPath,run})
    const reports=await service.testPair(pair,()=>{},async targets=>targets.length===2 &&
      targets.every(target=>target.runner===pairRunner))
    console.log(reports)
    expect(reports.map(r=>r.serial)).toEqual([pair.serial,pair.comparison])
    for (const report of reports) {
      expect(report.passed,report.output).toBe(true)
      expect(report.output).toContain('OK (2 tests)')
    }
  },240_000)

test('paired runner declines before execution, refuses duplicates and isolates an unavailable device',async()=>{
  const calls:string[]=[]
  const service=new AndroidDeviceService({adbPath:'adb',run:async(_,args)=>{
    const command=args.join(' ')
    calls.push(command)
    const stdout=args[0]==='devices' ? 'List of devices attached\nemulator-5584 device\nemulator-5586 offline\n'
      : args.includes('getprop')?'1'
      : args.includes('dumpsys')?'Package [com.sxclaw.sample] flags=[ DEBUGGABLE ]'
      : args.includes('instrumentation')?'instrumentation:com.sxclaw.sample.test/androidx.test.Runner (target=com.sxclaw.sample)'
      : 'OK (2 tests)\nINSTRUMENTATION_CODE: -1'
    return {exitCode:0,stdout,stderr:''}
  }})
  await expect(service.testPair({...pair,comparison:pair.serial},()=>{},async()=>true)).rejects.toThrow('different')
  await expect(service.testPair(pair,()=>{},async()=>false)).rejects.toThrow('cancelled')
  expect(calls.filter(c=>c.includes('am instrument'))).toHaveLength(0)
  const reports=await service.testPair(pair,()=>{},async targets=>targets.length===1 && targets[0]?.serial===pair.serial)
  expect(reports.map(r=>r.passed)).toEqual([true,false])
  expect(calls.filter(c=>c.includes('am instrument'))).toHaveLength(1)
  expect(reports[1]?.output).toContain('offline')
})
