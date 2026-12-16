// Exercise the built worker on fresh copies of two production packages.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import assert from 'node:assert/strict'

const sha = source => createHash('sha256').update(source).digest('hex')
const temp = resolve('.local')
await mkdir(temp, {recursive:true})
const suite = await mkdtemp(join(temp, 'refactor-acceptance-'))
const run = (file, args) => execFileSync(process.execPath, [resolve(file), ...args], {stdio:'inherit', timeout:120_000})
function analyze(root, input) {
  return new Promise((resolveResult, reject) => {
    const task = new Worker(resolve('out/main/refactor-worker.js'), {workerData:{root,input}})
    const timer = setTimeout(() => { reject(new Error('Worker timed out')); void task.terminate() },60_000)
    task.once('message', result => result.ok ? resolveResult(result.changes) : reject(new Error(result.error)))
    task.once('error',reject)
    task.once('exit', () => { clearTimeout(timer); reject(new Error('No result')) })
  })
}
async function exercise(name, file, selection, target, extractions) {
  const root = join(suite, name)
  await cp(resolve('packages', name, 'src'), join(root,'src'), {recursive:true})
  await writeFile(join(root,'tsconfig.json'), JSON.stringify({
    extends: '../../../tsconfig.base.json',
    compilerOptions: {types:['node'], module:'ESNext', noEmit:true}, include:['src/**/*.ts']
  }))
  const filePath = join(root, file)
  const clean = await readFile(filePath, 'utf8')
  // Damage a real relative import in the disposable copy and demand an
  // exact byte-for-byte recovery, including quotes and CRLF.
  const broken = clean.replace("from './", "from './obsolete/")
  assert.notEqual(broken, clean)
  await writeFile(filePath, broken)
  const repairs = await analyze(root, {action:'fixImports', path:file, value:'', start:0, end:0, baseHash:sha(broken)})
  assert.equal(repairs.length, 1)
  assert.equal(repairs[0].path, file)
  assert.equal(repairs[0].next, clean)
  await writeFile(filePath, repairs[0].next)
  for (const [action, expression, value] of extractions) {
    const text = await readFile(filePath, 'utf8')
    const start = text.indexOf(expression)
    assert(start >= 0)
    const edits = await analyze(root, {action, path:file, value, start, end:start + expression.length, baseHash:sha(text)})
    assert.equal(edits.length, 1)
    assert.equal(edits[0].path, file)
    assert(edits[0].next.includes((action === 'extractConstant' ? 'const ' : 'function ') + value))
    await writeFile(filePath, edits[0].next)
  }
  console.log(name, 'repaired the broken import, extracted', extractions.map(item => item[2]))
  const source = await readFile(filePath,'utf8')
  const selected = source.match(selection)?.[0]
  assert(selected)
  const start = source.indexOf(selected)
  const input = {path:file, action:'move', start, end:start + selected.length, baseHash:sha(source), value:target}
  const changes = await analyze(root, input)
  console.log(name, (await readdir(join(root,'src'), {recursive:true})).filter(path=>path.endsWith('.ts')).length,
    'TypeScript files. Changed', changes.map(c=>c.path))
  assert(changes.some(c=>c.path===target && c.created))
  assert(changes.length>=3)
  for (const change of changes) {
    const path=resolve(root,change.path)
    assert(path.startsWith(root + (process.platform === 'win32' ? '\\' : '/')))
    if (!change.created) assert.equal(sha(await readFile(path)),change.baseHash)
    await writeFile(path,change.next,{flag:change.created?'wx':'w'})
  }
  run('node_modules/typescript/bin/tsc',['--noEmit','-p',join(root,'tsconfig.json')])
  run('node_modules/vitest/vitest.mjs',['run','--root',root,'--maxWorkers=2'])
}
try {
  await exercise('computer-use','src/coordinates.ts',/export function assertFrameMatch[^]*?\r?\n}/,'src/frame-check.ts',[
    ['extractFunction','frame.physicalWidth / Math.max(1, frame.screenshotWidth)','horizontalScale'],
    ['extractConstant','Math.max(0, frame.physicalHeight - 1)','bottomEdge']
  ])
  await exercise('shared-contracts','src/agent-profile.ts',/export const agentProfileSchema[^\r\n]+/,'src/profile-key.ts',[
    ['extractConstant','200_000','referenceLimit']
  ])
} finally {
  await rm(suite,{recursive:true,force:true})
}
