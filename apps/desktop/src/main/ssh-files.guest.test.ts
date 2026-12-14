import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {expect,it} from 'vitest'
import {remoteFilesInputSchema,remoteFilesResultSchema} from '@openassist/shared-contracts'
import {remoteProgram} from './ssh-files'

// Optional disposable Linux guest. Only the explicit QA image may receive this fixture.
it.runIf(process.env.SXCLAW_LINUX_GUEST==='SXCLAWlab14')('round trips a POSIX workspace and rejects collisions and stale edits',()=>{
  const adb=process.env.SXCLAW_QA_ADB!
  const args=['-s','emulator-5582']
  const opts={windowsHide:true,encoding:'utf8',timeout:15000} as const
  expect(execFileSync(adb,[...args,'emu','avd','name'],opts).split(/\r|\n/u)[0]).toBe('SXCLAWlab14')
  const python='cd /data/local/tmp/q14 && HOME=$PWD/home PYTHONHOME=$PWD/python ./lib/ld-musl-x86_64.so.1 --library-path $PWD/python/lib ./python/bin/python3.12 -I -'
  const run=(input:string)=>execFileSync(adb,[...args,'shell',python],{...opts,input})
  const sessionId=randomUUID()
  const call=(path:string[],req:object={})=>remoteFilesResultSchema.parse(JSON.parse(run(remoteProgram(remoteFilesInputSchema.parse({sessionId,path,...req})))))
  expect(call([sessionId],{create:'folder'}).kind).toBe('folder')
  const path=[sessionId,'hello.py']
  const empty=call(path,{create:'file'})
  if(empty.kind!=='file')throw Error('Remote create failed: '+JSON.stringify(empty))
  expect(empty.uri).toBe('file:///data/local/tmp/q14/home/'+sessionId+'/hello.py')
  expect(call(path,{create:'file'}).kind).toBe('error')
  const save={sha:empty.sha,text:'print("✓", 17+25)\n'}
  expect(call(path,{save})).toMatchObject({kind:'file',text:save.text})
  expect(call(path,{save})).toMatchObject({kind:'error',message:expect.stringContaining('changed')})
  expect(call(path)).toMatchObject({text:save.text})
  const inGuest=remoteProgram({sessionId,path:['home',...path]},true)
  expect(JSON.parse(run(inGuest))).toMatchObject({kind:'file',text:save.text,uri:empty.uri})
  const execute="import os,runpy\nos.chdir(os.path.expanduser('~/"+sessionId+"'))\nos.symlink('hello.py','alias')\nrunpy.run_path('hello.py')\n"
  expect(run(execute).trim()).toBe('✓ 42')
  expect(call([sessionId,'alias']).kind).toBe('error')
  expect(call([sessionId],{search:'17+25'})).toMatchObject({kind:'matches',partial:false,
    hits:[{path:['hello.py'],line:1,column:12}]})
  expect(call([sessionId],{search:'not present'})).toMatchObject({kind:'matches',hits:[]})
  expect(call([sessionId])).toEqual({kind:'folder',entries:[{name:'hello.py',folder:false}]})
},60000)
