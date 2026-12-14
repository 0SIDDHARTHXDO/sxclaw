import { it, expect } from 'vitest'
import { zipSync } from 'fflate'
import { mkdtemp, rm, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { apkContents } from './apk-contents'

it('counts multidex, resources and native APK entries without extracting them', async () => {
  const folder = await mkdtemp(join(tmpdir(),'apk-size-'))
  try {
    const path = join(folder,'sample.apk')
    const zip = zipSync({'classes.dex':new Uint8Array(100), 'classes2.dex':new Uint8Array(500),
      'res/icon.png':new Uint8Array(20), 'lib/x86/a.so':new Uint8Array(400)}, { level:0 })
    await writeFile(path,zip)
    const file = await open(path,'r')
    try {
      const report = await apkContents(file,zip.length)
      expect(report?.count).toBe(4)
      expect(report?.sections[0]).toEqual({name:'DEX code',bytes:600})
      expect(report?.largest[0]?.name).toBe('classes2.dex')
      expect(await apkContents(file,zip.length-1)).toBeUndefined()
    } finally { await file.close() }
  } finally { await rm(folder,{recursive:true,force:true}) }
})
