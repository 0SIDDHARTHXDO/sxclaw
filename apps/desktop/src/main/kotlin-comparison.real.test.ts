import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { CodeFormatService } from './format-service'

// Opt-in only. Format a generated source file, never the user's project or IDE settings.
const bin = process.env.SXCLAW_STUDIO_BIN
const formatter = process.env.SXCLAW_KTFMT
it.runIf(process.platform === 'win32' && bin && formatter)('compares file-to-file formatting with Android Studio',async()=>{
  const root = mkdtempSync(resolve('.local/astra-phase1/kotlin-'))
  const file = join(root, 'Prices.kt')
  const source = 'package qa\nclass Prices{\n'+Array.from({length:120},(_,i)=>
    'fun total'+i+'(n:Int):Int{val gross=n*'+(i+1)+'\nreturn gross+1}').join('\n')+'\n}\n'
  const service = new CodeFormatService({getWorkspaceRoot:()=>root,resolve:()=>formatter!})
  const output: Record<string,number[]> = {sxclaw:[],studio:[]}
  for (let round=0;round<5;round++) {
    for(const product of round%2===0 ? ['sxclaw','studio'] : ['studio','sxclaw']) {
      writeFileSync(file,source)
      for(const repeat of [false,true]) {
        const before = readFileSync(file,'utf8')
        const start = performance.now()
        if (product==='sxclaw') {
          const formatted = await service.format({path:'Prices.kt',content:readFileSync(file,'utf8')})
          if (formatted.changed) writeFileSync(file,formatted.text)
        } else {
          // Fixed command and generated filename. All paths are passed via cwd and env.
          const log = spawnSync('cmd.exe',['/d','/c','call "%SX_STUDIO_FORMAT%" -allowDefaults "%SX_FILE%"'],{
            cwd:root,windowsVerbatimArguments:true,encoding:'utf8',windowsHide:true,timeout:120_000,
            env:{...process.env,SX_FILE:file,SX_STUDIO_FORMAT:join(bin!,'format.bat')}
          })
          if (log.error) throw log.error
          expect(log.status,log.stderr).toBe(0)
          expect(log.stdout).toMatch(/1 file\(s\) scanned/u)
        }
        const text = readFileSync(file,'utf8')
        const ms = Math.round(performance.now()-start)
        expect(text.replace(/\s/gu,'')).toBe(source.replace(/\s/gu,''))
        expect(text).toContain('fun total119(n: Int): Int')
        expect(text===before).toBe(repeat)
        const id = product+(repeat ? 'Repeat':'')
        ;(output[id] ??= []).push(ms)
        writeFileSync(join(root,'results.json'),JSON.stringify(output,null,2))
      }
    }
  }
  console.log(JSON.stringify(output))
},1_200_000)
