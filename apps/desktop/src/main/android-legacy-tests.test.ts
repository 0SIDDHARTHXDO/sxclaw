import {test,expect} from 'vitest'
import {zipSync} from 'fflate'
import {legacyClasses,discoverLegacyTests} from './android-legacy-tests'

function dex(name:string, parent='junit/framework/TestCase'){
  const b=Buffer.alloc(500)
  b.write('dex\n035\0')
  b.writeUInt32LE(b.length,32)
  b.writeUInt32LE(112,36)
  b.writeUInt32LE(0x12345678,40)
  for(const [offset,value] of [[56,2],[60,112],[64,2],[68,120],[96,1],[100,128],
    [112,160],[116,300],[124,1],[132,1],[136,1]] as const)b.writeUInt32LE(value,offset)
  for(const [at,s] of [[160,name],[300,parent]] as const){
    b[at]=s.length+2;b.write('L'+s+';',at+1)
  }
  return b
}
test('collects concrete test classes across multiple dex files in stable order',()=>{
  const apk=zipSync({'classes.dex':dex('app/Zed'),'classes2.dex':dex('app/Alpha','app/Zed')})
  expect(legacyClasses(Buffer.from(apk))).toEqual(['app.Alpha','app.Zed'])
})
test('malformed, duplicate, unresolved and shell-sensitive test names leave selection to the runner',()=>{
  for(const bad of [dex('app/X'),dex('app/X;id'),dex('app/OtherTest','app/Unresolved'),dex('app/Y').subarray(0,90)]){
    expect(legacyClasses(Buffer.from(zipSync({'classes.dex':dex('app/X'),'classes2.dex':bad})))).toEqual([])
  }
})
test('never reads a different package or guesses the contents of a split install',async()=>{
  for(const path of ['/data/app/app.other-a/base.apk','/data/app/dev.calc.test-a/base.apk\npackage:/data/app/dev.calc.test-a/split.apk',
    '/data/app/dev.calc.test-a/base.apk;id','/data/app/dev.calc.test-a/../base.apk']){
    expect(await discoverLegacyTests('missing-adb','phone1','dev.calc','package:'+path)).toEqual([])
  }
})