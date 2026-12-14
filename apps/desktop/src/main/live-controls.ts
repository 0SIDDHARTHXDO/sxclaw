import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {prepareCapture} from './control-capture'
import {windowsTaskJobPath} from './windows-task-job'

export interface LiveControl {
  id:string
  close:()=>void
  request:(line?:string)=>Promise<string>
}
export async function startControl(input:{
  task:string;type:string;cwd:string;env:Record<string,string>;dotnet:string|null;dll:string;owned:()=>boolean
}):Promise<LiveControl>{
  const job=windowsTaskJobPath()
  if(!job || process.platform!=='win32')throw Error('Live control rendering requires Windows.')
  const host=await prepareCapture(input.task.startsWith('dotnet:designer:WinForms:'))
  if(!input.owned()){await host.cleanup();throw Error('Workspace or trust changed.')}
  const dll=input.dll
  const id=randomUUID()
  const runtime=input.dotnet===null?[]:[input.dotnet,'exec',
    '--runtimeconfig',dll.replace(/\.dll$/iu,'.runtimeconfig.json'),'--depsfile',dll.replace(/\.dll$/iu,'.deps.json'),
  ]
  const proc=spawn(job,['--stdio-argv',...runtime,host.path,dll,input.task,input.type],{cwd:input.cwd,env:input.env,windowsHide:true,stdio:'pipe'})
  let pending:{resolve:(data:string)=>void;reject:(e:Error)=>void}|undefined
  let buffer='',last=Date.now(),ended=false,reason='Live control stopped. Reopen the preview.'
  const close=()=>{
    if(ended)return
    ended=true
    clearInterval(timer)
    pending?.reject(new Error(reason))
    pending=undefined
    proc.stdin.end()
    if(proc.exitCode===null)proc.kill()
  }
  const timer=setInterval(()=>{
    if(!input.owned()|| Date.now()-last>(pending?45000:300000)){
      reason='Preview timed out or the workspace changed. Start a new preview.'
      close()
    }
  },500)
  timer.unref()
  proc.on('error',close)
  proc.stdin.on('error',close)
  proc.once('close',()=>{close();void host.cleanup()})
  proc.stderr.resume()
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data',(data:string)=>{
    buffer+=data
    if(buffer.length>2200000){reason='Control preview exceeded its size limit.';close();return}
    for(;;){
      const end=buffer.indexOf('\n')
      if(end<0)return
      const line=buffer.slice(0,end).trimEnd()
      buffer=buffer.slice(end+1)
      if(!pending || !/^(?:SXVIEW|SXERROR)\|/u.test(line))continue
      if(!input.owned()){close();return}
      const done=pending
      pending=undefined
      last=Date.now()
      if(line.startsWith('SXERROR|'))done.reject(Error(Buffer.from(line.slice(8,4096),'base64').toString('utf8')))
      else done.resolve(id+'|'+line.slice(7))
    }
  })
  return {id,close,request:line=>new Promise((resolve,reject)=>{
    if(ended || !input.owned())return reject(Error(reason))
    if(pending)return reject(Error('Wait for the previous edit.'))
    pending={resolve,reject}
    last=Date.now()
    if(line)proc.stdin.write(line+'\n')
  })}
}
