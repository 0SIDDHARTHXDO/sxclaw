import { it, expect } from 'vitest'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { verifiedWrite } from './verified-write'

it('checks staged bytes, retains the old output, and rejects stale or denied approvals',async()=>{
  const root = await mkdtemp(join(tmpdir(),'operator-write-'))
  const file = join(root,'work.xlsx')
  const signal = new AbortController().signal
  const config = {signal,workspaceRoot:root,isPaused:()=>false}
  const bytes = Buffer.from('new')
  try {
    await verifiedWrite(config,file,Buffer.from('original'))
    await expect(verifiedWrite(config,file,bytes)).rejects.toThrow(/cancelled/)
    expect(await readFile(file,'utf8')).toBe('original')
    await expect(verifiedWrite({...config,askUser:async()=>{
      await writeFile(file,'concurrent change')
      return 'continue'
    }},file,bytes)).rejects.toThrow(/changed/)
    expect(await readFile(file,'utf8')).toBe('concurrent change')
    let checks = 0
    await expect(verifiedWrite({...config,isPaused:()=>++checks === 3,askUser:async()=>'continue'},file,bytes)).rejects.toThrow(/Paused/)
    expect(await readFile(file,'utf8')).toBe('concurrent change')
    expect(await readdir(root)).toEqual(['work.xlsx'])
    const note = await verifiedWrite({...config,askUser:async()=>'continue'},file,bytes)
    expect(await readFile(note.split('at ')[1]!,'utf8')).toBe('concurrent change')
    expect(await readFile(file,'utf8')).toBe('new')
    await expect(verifiedWrite(config,join(root,'..','outside'),bytes)).rejects.toThrow(/workspace/)
  } finally {await rm(root,{recursive:true,force:true})}
})
