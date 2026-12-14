import { describe,expect,it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { remoteFilesInputSchema, remoteFilesResultSchema, type RemoteFilesInput } from '@openassist/shared-contracts'
import { remoteProgram } from './ssh-files'

describe('SSH file protocol',()=>{
  const sessionId=randomUUID()
  it('rejects traversal, malformed hashes and oversized writes before connecting',()=>{
    for(const name of ['..','.','','root/path','bad\\file','bad\nname','\0']){
      expect(remoteFilesInputSchema.safeParse({sessionId,path:[name]}).success).toBe(false)
    }
    for(const save of [{sha:'',text:'ok'},{sha:'0'.repeat(64),text:'x'.repeat(524289)}]){
      expect(remoteFilesInputSchema.safeParse({sessionId,path:['x'],save}).success).toBe(false)
    }
  })
  it('rejects oversized or combined search and write requests',()=>{
    const base={sessionId,path:['project']}
    expect(remoteFilesInputSchema.safeParse({...base,search:'subtotal'}).success).toBe(true)
    for(const search of ['', 'a'.repeat(129),'line\nbreak','nul\0']){
      expect(remoteFilesInputSchema.safeParse({...base,search}).success).toBe(false)
    }
    expect(remoteFilesInputSchema.safeParse({...base,search:'a',create:'file'}).success).toBe(false)
    expect(remoteFilesInputSchema.safeParse({...base,search:'a',save:{sha:'a'.repeat(64),text:''}}).success).toBe(false)
    expect(remoteFilesResultSchema.safeParse({kind:'matches',partial:false,hits:[
      {path:['..','a'],line:1,column:1,preview:'a'}
    ]}).success).toBe(false)
  })
  it('does not interpolate data into Python source',()=>{
    const payload='print("request contents")'
    const source=remoteProgram({sessionId,path:["file's name"],save:{sha:'0'.repeat(64),text:payload}})
    expect(source).not.toContain(payload)
    expect(source).not.toContain("file's name")
  })
  it.runIf(process.platform==='linux')('round trips a real file and refuses stale saves and symbolic links',()=>{
    const root=mkdtempSync(join(tmpdir(),'ssh-ide-'))
    function run(path:string[],save?:RemoteFilesInput['save']){
      const input=remoteProgram({sessionId,path,save})
      const response=execFileSync('python3',['-I','-'],{input,env:{PATH:process.env.PATH,HOME:root},encoding:'utf8'})
      return remoteFilesResultSchema.parse(JSON.parse(response))
    }
    try{
      const file=join(root,'test.py')
      writeFileSync(file,'print(0)')
      symlinkSync(file,join(root,'link'))
      expect(run([])).toEqual({kind:'folder',entries:[{name:'test.py',folder:false}]})
      expect(run(['link']).kind).toBe('error')
      const initial=run(['test.py'])
      if(initial.kind!=='file') throw Error('Cannot open file')
      const update={text:'print("✓")',sha:initial.sha}
      expect(run(['test.py'],update)).toMatchObject({kind:'file',text:update.text})
      expect(run(['test.py'],update).kind).toBe('error')
      expect(readFileSync(file,'utf8')).toBe(update.text)
    }finally{rmSync(root,{recursive:true,force:true})}
  })
})
