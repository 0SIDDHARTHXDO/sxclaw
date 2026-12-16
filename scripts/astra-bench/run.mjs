// Run from the root of the built checkout with no other benchmark in progress.
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { access, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { finished } from 'node:stream/promises'

const base = resolve('.local/astra-phase1')
const code = resolve(process.env.ASTRA_CODE_PATH || base + '/vscode/Code.exe')
const config = 'scripts/astra-bench/bench.config.ts'
await mkdir(base, {recursive:true})
for (const path of [code,'out/main/index.js','.local/qa-lsp-phase1/node_modules/typescript-language-server/lib/cli.mjs']) {
  await access(path)
}
async function run(label, args, env={}) {
  const log = createWriteStream(resolve(base,label + '.log'))
  const child = spawn(process.execPath,args,{
    env: {...process.env, ...env, ASTRA_CODE_PATH:code, FORCE_COLOR:'0'},
    stdio:['ignore','pipe','pipe'], windowsHide:true
  })
  child.stdout.pipe(log,{end:false})
  child.stderr.pipe(log,{end:false})
  child.stdout.pipe(process.stdout)
  child.stderr.pipe(process.stderr)
  const status = await new Promise((yes,no)=>{
    child.once('error',no)
    child.once('close',yes)
  })
  log.end()
  await finished(log)
  if (status !== 0) throw Error(label + ' failed. See ' + log.path)
}
const test = ['node_modules/playwright/cli.js','test','-c',config]
await run('sx5',[...test,'astra-pair.spec.ts','--output='+base+'/sx5'],{ASTRA_PAIRS:'5'})
await run('official',['scripts/astra-bench/project.mjs','5'])
await run('edits',[...test,'editor-comparison.spec.ts','-g','compares verified editor saves','--output='+base+'/edits'],
  {ASTRA_LARGE_EDITOR:'1',SXCLAW_COMPARE_VSCODE:code})
await run('summary',['scripts/astra-bench/report.mjs'])
