import {execFileSync,spawn} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {expect,it} from 'vitest'
import {remoteWorkspaceInputSchema} from '@openassist/shared-contracts'
import {readSshVsix,remoteLauncher,startCommand} from './ssh-workbench'

it('accepts a named project, rejects home and unsafe paths or executable overrides',()=>{
  const sessionId=randomUUID()
  const valid={sessionId,path:['client work','apps']}
  expect(remoteWorkspaceInputSchema.safeParse(valid).success).toBe(true)
  for(const path of [[],['..'],['sub/path'],['x\\y'],['.'],['a\nb']])
    expect(remoteWorkspaceInputSchema.safeParse({sessionId,path}).success).toBe(false)
  expect(remoteWorkspaceInputSchema.safeParse({...valid,command:'server'}).success).toBe(false)
})

it('rejects renderer-supplied package paths and pins the bytes reviewed locally',async()=>{
  const request={sessionId:randomUUID(),path:['project'],installVsix:true}
  expect(remoteWorkspaceInputSchema.safeParse(request).success).toBe(true)
  expect(remoteWorkspaceInputSchema.safeParse({...request,file:'file.vsix'}).success).toBe(false)
  const dir=await mkdtemp(join(tmpdir(),'sx-review-'))
  try {
    const file=join(dir,'choice.vsix')
    await writeFile(file,'bad package')
    await expect(readSshVsix(file)).rejects.toThrow('archive')
    const sample=Buffer.from('504b030401ff80','hex')
    await writeFile(file,sample)
    const approved=await readSshVsix(file)
    await writeFile(file,'updated')
    expect(approved.bytes).toEqual(sample)
    expect(approved.sha256).toBe(createHash('sha256').update(sample).digest('hex'))
  } finally { await rm(dir,{recursive:true,force:true}) }
})

// The guest verifies the actual Python bootstrap and service lifetime. The
// separate Electron lab runs the actual workbench and JavaScript debugger.
it.runIf(process.env.SXCLAW_LINUX_GUEST==='SXCLAWlab14')('starts and stops the launcher on Linux, including directories with spaces',async()=>{
  const adb=process.env.SXCLAW_QA_ADB!
  const device=['-s','emulator-5582']
  const opts={windowsHide:true,timeout:20000,encoding:'utf8'} as const
  expect(execFileSync(adb,[...device,'emu','avd','name'],opts).split(/\r|\n/u)[0]?.trim()).toBe('SXCLAWlab14')
  const id=randomUUID()
  const base='/data/local/tmp/q14'
  const python='cd '+base+' && export HOME=$PWD/home/'+id+' PYTHONHOME=$PWD/python TMPDIR=$PWD && ./lib/ld-musl-x86_64.so.1 --library-path $PWD/python/lib ./python/bin/python3.12 -I -u '
  const setup=String.raw`
import os,pathlib
home=pathlib.Path.home()
(home/'space here').mkdir(parents=True)
(home/'fake').symlink_to(home/'space here')
script=home/'codium-server'
script.write_text("""#!/system/bin/sh
if test "$3" = "--install-extension"; then
  test -s "$4" || exit 3
  echo "$4" > "$HOME/received"
  exit 0
fi
test "$1" = "--host" && test "$2" = "127.0.0.1" && test "$5" = "--connection-token-file" && test -s "$6" || exit 2
echo "$6" > "$HOME/tokenpath"
if test -f "$HOME/received"; then
  echo "Extension host agent listening on 127.0.0.1:$4"
else
  echo "Extension host agent listening on $4"
fi
exec /system/bin/sleep 20
""")
script.chmod(0o700)
`
  execFileSync(adb,[...device,'shell',python+'-'],{...opts,input:setup})
  const program=Buffer.from(remoteLauncher).toString('base64')+'\n'
  async function run(folder:string,available:boolean,upload?:'valid'|'damaged') {
    const bytes=Buffer.from('504b030401ff80','hex')
    const archive=upload?{size:bytes.length,sha256:upload==='valid'?createHash('sha256').update(bytes).digest('hex'):'0'.repeat(64)}:undefined
    const command=python.replace(' && ./lib',available?' && export PATH=$HOME && ./lib':' && export PATH=/system/bin && ./lib')+startCommand.slice('python3 -I -u '.length)
    const child=spawn(adb,[...device,'shell',command],{windowsHide:true,timeout:12000})
    const done=once(child,'close')
    let result=''
    child.stdout.on('data',data=>{
      result+=String(data)
      if(result.includes('\n') && result.trim()==='UPLOAD') {
        child.stdin.write(bytes)
        result=''
      } else if(result.includes('\n')&&!child.stdin.writableEnded)child.stdin.end('stop\n')
    })
    child.stdin.on('error',()=>{})
    child.stdin.write(program+JSON.stringify({path:[folder],token:randomBytes(32).toString('hex'),port:34411,archive})+'\n')
    await done
    return result.trim()
  }
  expect(await run('fake',true)).toBe('INVALID')
  expect(await run('space here',false)).toBe('MISSING')
  expect(await run('space here',true,'damaged')).toBe('MISMATCH')
  expect(await run('space here',true)).toBe('READY "'+base+'/home/'+id+'/space here"')
  expect(await run('space here',true,'valid')).toBe('READY "'+base+'/home/'+id+'/space here"')
  execFileSync(adb,[...device,'shell',python+'-'],{...opts,input:"import pathlib,shutil\np=pathlib.Path.home()\nassert not pathlib.Path((p/'received').read_text().strip()).exists()\nassert not pathlib.Path((p/'tokenpath').read_text().strip()).exists()\nassert p.name=='"+id+"'\nshutil.rmtree(p)"})
},60000)
