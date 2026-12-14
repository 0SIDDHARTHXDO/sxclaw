import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect, it} from 'vitest'
import {packageSource} from './android-layout-package'

// The test invokes the same Java packager as the emulator. Its zip fixtures
// never run on the device. Only the separate NDK invoice test loads code.
it.runIf(process.env.SXCLAW_INVOICE_APK && process.env.JAVA_HOME)(
  'filters JNI by ABI and refuses damaged or mismatched libraries before installation', () => {
    const cwd=mkdtempSync(join(tmpdir(),'sx-layout-abi-'))
    const jdk=join(process.env.JAVA_HOME!,'bin')
    const apk=process.env.SXCLAW_INVOICE_APK!
    const opts={cwd,windowsHide:true,timeout:20000,encoding:'utf8'} as const
    try {
      writeFileSync(join(cwd,'LayoutPackage.java'),packageSource)
      execFileSync(join(jdk,'javac'),['LayoutPackage.java'],opts)
      const pack=(project:string,abi:string)=>spawnSync(join(jdk,'java'),[
        '-cp',cwd,'LayoutPackage',apk,project,'preview.apk',abi
      ],opts)
      const entries=()=>execFileSync(join(jdk,'jar'),['tf','preview.apk'],opts).split(/\r?\n/u).filter(s=>s.startsWith('lib/'))
      expect(pack(apk,'-').status).toBe(0)
      expect(entries()).toEqual([])
      expect(pack(apk,'riscv64').stderr).toContain('ABI mismatch')
      // AndroidX supplies other ABIs. Never mix in project .so files from x86_64.
      expect(pack(apk,'arm64-v8a').status).toBe(0)
      expect(entries()).toContain('lib/arm64-v8a/libandroidx.graphics.path.so')
      expect(entries().every(name=>name.startsWith('lib/arm64-v8a/'))).toBe(true)
      expect(pack(apk,'x86_64,x86').status).toBe(0)
      expect(entries()).toEqual(expect.arrayContaining(['lib/x86_64/libprice.so','lib/x86_64/libinvoice.so']))
      expect(entries().every(name=>name.startsWith('lib/x86_64/'))).toBe(true)
      mkdirSync(join(cwd,'lib','x86_64'),{recursive:true})
      writeFileSync(join(cwd,'lib','x86_64','libbroken.so'),'wrong header')
      writeFileSync(join(cwd,'resources.arsc'),'placeholder')
      execFileSync(join(jdk,'jar'),['cf','broken.apk','lib','resources.arsc'],opts)
      expect(pack('broken.apk','x86_64').stderr).toContain('Invalid ELF')
    } finally {
      rmSync(cwd,{recursive:true,force:true})
    }
  },90000)
