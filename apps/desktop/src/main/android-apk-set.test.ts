import {expect,it} from 'vitest'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {zipSync} from 'fflate'
import {withAndroidPackages} from './android-apk-set'

it('streams split sets to private names, checks ownership again and cleans up on failure',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'sx-set-test-'))
  try{
    const archive=join(dir,'split.xapk')
    const bytes=Buffer.alloc(150000,55)
    await writeFile(archive,zipSync({'splits/base.apk':bytes,'splits/en.apk':bytes,'manifest.json':bytes}))
    let count=0
    let file=''
    await expect(withAndroidPackages([archive],()=>{count++},async parts=>{
      expect(parts).toHaveLength(2)
      file=parts[0]!
      expect(await readFile(file)).toEqual(bytes)
      throw Error('Android refused installation')
    })).rejects.toThrow('Android refused')
    expect(existsSync(file)).toBe(false)
    expect(count).toBeGreaterThan(1)
    for(const name of ['../escape.apk','test.obb','standalones/api.apk','toc.pb']){
      await writeFile(archive,zipSync({[name]:bytes}))
      await expect(withAndroidPackages([archive],()=>{},async()=>true)).rejects.toThrow()
    }
  }finally{await rm(dir,{recursive:true,force:true})}
})
