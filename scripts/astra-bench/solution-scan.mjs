// Measure the production worker including imports, parsing and a structured clone.
import { Worker } from 'node:worker_threads'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'

const root = mkdtempSync(join(tmpdir(), 'Astra solution '))
const mode = process.argv.includes('--tasks') ? 'tasks' : 'full'
const count = process.argv.includes('--large') ? 40 : 1
const file = resolve(process.argv.slice(2).find(x=>!x.startsWith('--')) ?? 'out/main/solution-worker.js')
try {
  const projects = Array.from({length:102}, (_, i) => {
    const name = 'Library' + i
    mkdirSync(join(root, name))
    for(let j=0;j<count;j++) writeFileSync(join(root, name, 'Model'+j+'.cs'), 'public class Model' + i + '_'+j+' {}')
    writeFileSync(join(root, name, name + '.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>')
    return '<Project Path="' + name + '/' + name + '.csproj"/>'
  })
  writeFileSync(join(root, 'Suite.slnx'), '<Solution>' + projects.join('') + '</Solution>')
  const samples = []
  for (let round = 0; round < 7; round++) {
    const tfm = round % 2 ? 'net8.0' : 'net10.0'
    writeFileSync(join(root, 'Library0/Library0.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>' + tfm + '</TargetFramework></PropertyGroup></Project>')
    const start = performance.now()
    const worker = new Worker(file, {workerData:{root,manifests:['Suite.slnx'],mode}})
    const result = await new Promise((resolve, reject) => {
      worker.once('message', resolve)
      worker.once('error', reject)
      worker.once('exit', () => reject(Error('No solution report')))
    })
    samples.push(Math.round(performance.now() - start))
    assert.equal(result[0].projects.length, 102)
    assert.ok(result[0].projects.every(row=>row.sourceFiles.length===(mode==='tasks'?0:count)))
    assert.deepEqual(result[0].projects.find(row => row.path === 'Library0/Library0.csproj').frameworks, [tfm])
    await worker.terminate()
  }
  console.log(JSON.stringify({mode,sourceCount:102*count,samples,medianMs:[...samples].sort((a,b) => a-b)[3]}))
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
