// Run from the repo root. Fresh directories prevent mixing two candidates.
// node scripts/astra-bench/phase3.mjs <evidence-folder> [rounds]
import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const rounds = Number(process.argv[3] || 3)
if (!process.argv[2] || !Number.isInteger(rounds) || rounds < 1 || rounds > 10)
  throw Error('Use a new evidence directory and 1–10 rounds')
const dir = resolve(process.argv[2])
const code = resolve(process.env.ASTRA_CODE_PATH || '.local/astra-phase1/vscode/Code.exe')
const sx = process.env.SXCLAW_PACKAGED_EXECUTABLE
if (!sx) throw Error('Set SXCLAW_PACKAGED_EXECUTABLE to a finished Windows build')
await Promise.all([code,sx,'.local/qa-lsp-phase1/node_modules/typescript/package.json'].map(file=>access(file)))
const retry = process.argv[4] === '--retry'
if (!retry) await mkdir(dir)
const previous = retry ? JSON.parse(await readFile(join(dir,'runs.json'),'utf8')) : null
if (previous && previous.rounds !== rounds) throw Error('Use the original sample size')
const env = { ...process.env, CI:'1', ASTRA_CODE_PATH: code, ASTRA_MEASUREMENTS:dir,
  SXCLAW_PACKAGED_LAUNCH_RECEIPTS: join(dir,'launch.jsonl'), SXCLAW_QA_SLOW_HOST: '1' }
for (const key of Object.keys(env)) if (key.startsWith('ASTRA_') && !['ASTRA_CODE_PATH','ASTRA_MEASUREMENTS'].includes(key)) delete env[key]
const runs = previous?.runs || []
const evidence = retry ? join(dir,'retry-'+Date.now()) : dir
if (retry) {
  await mkdir(evidence)
  await writeFile(join(evidence,'initial.json'),JSON.stringify(previous,null,2))
  env.SXCLAW_PACKAGED_LAUNCH_RECEIPTS = join(evidence,'launch.jsonl')
}
let expectedLaunches = 0
async function measure(name, args, extra = {}) {
  const before = runs.findIndex(run=>run.name===name)
  if (before !== -1) {
    if (runs[before].exit === 0) return
    await rename(join(dir,name+'.log'),join(evidence,name+'.log'))
    runs.splice(before,1)
  }
  if (name !== 'language-code') expectedLaunches += rounds
  console.log('Starting',name,new Date().toISOString())
  const fd = openSync(join(dir,name+'.log'),'wx')
  const start = Date.now()
  try {
    const exit = await new Promise((done,fail) => {
      const p = spawn(process.execPath, args, { env:{...env,...extra}, windowsHide:true, stdio:['ignore',fd,fd] })
      p.once('error',fail)
      p.once('close',done)
    })
    runs.push({ name, exit, elapsedMs:Date.now()-start })
    if (exit !== 0) process.exitCode = 1
    console.log(name,exit)
    await writeFile(join(dir,'runs.json'),JSON.stringify({ rounds, runs },null,2))
  } finally { closeSync(fd) }
}
const spec = (name,test,extra) => measure(name, [
  'node_modules/playwright/cli.js','test','-c','scripts/astra-bench/bench.config.ts',
  test+'.spec.ts','--output='+join(evidence,name+'-artifacts')
],extra)
await spec('debug','astra-debug-pair',{ ASTRA_DEBUG_ROUNDS:String(rounds) })
await spec('language-sx','astra-pair',{ ASTRA_PAIRS:String(rounds) })
await measure('language-code',['scripts/astra-bench/project.mjs',String(rounds)])
for (const repair of [false,true]) await spec(repair?'repair':'pipeline','astra-tasks',{
  ASTRA_TASK_ROUNDS:String(rounds),ASTRA_REPEAT:'1',ASTRA_REPAIR:repair?'1':'0'
})
const receipts = expectedLaunches ? (await readFile(env.SXCLAW_PACKAGED_LAUNCH_RECEIPTS,'utf8')).trim().split(/\r?\n/).map(line=>JSON.parse(line)) : []
if (receipts.length !== expectedLaunches || receipts.some(row=>!row.packaged || resolve(row.executable).toLowerCase()!==resolve(sx).toLowerCase()))
  throw Error('Unexpected launch receipts. Inspect runs.json before interpreting results.')
