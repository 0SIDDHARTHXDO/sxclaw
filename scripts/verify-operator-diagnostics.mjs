// Query fixed Windows projections. Log only names of checks, never device information.
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp,rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

assert.equal(process.platform,'win32')
const root = await mkdtemp(join(tmpdir(),'sxclaw-qa-probes-'))
try {
  const outfile = join(root,'diagnostics.cjs')
  await build({stdin:{resolveDir:process.cwd(),contents:
    "export * from './packages/computer-use/src/desktop-diagnostics';export {defaultExecVector} from './packages/computer-use/src/adapters-real'"},
    platform:'node',bundle:true,outfile})
  const {desktopDiagnostics,compareDiagnostics,defaultExecVector}=createRequire(import.meta.url)(outfile)
  for(const topic of ['resources','power','storage','display','network','drivers','services','crashes','unresponsive']){
    const probe=()=>desktopDiagnostics(topic,defaultExecVector,AbortSignal.timeout(20000))
    const baseline=await probe()
    const check=compareDiagnostics(await probe(),baseline)
    if(topic==='resources') assert.match(check,/Free memory change in bytes: -?\d+/)
    else {
      const result=JSON.parse(check)
      assert.equal(result.current.topic,topic)
      assert.equal(result.current.count,result.current.rows.length)
      assert(Array.isArray(result.newOrChanged) && Array.isArray(result.goneOrChanged))
    }
    console.log('PASS',topic)
  }
} finally {await rm(root,{recursive:true,force:true})}
