// Usage: node scripts/astra-bench/report.mjs [directory containing the two sets of JSON files and edits.log]
import assert from 'node:assert/strict'
import {readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const base = process.argv[2] || '.local/astra-phase1'
const read = async file => (await readFile(join(base,file),'utf8')).replace(/^\uFEFF/, '')
const products = ['SXCLAW','VS Code']
const data = {}
const lines = [
  'Astra Phase 1 — local measurements',
  'Milliseconds. Median [minimum, maximum]. Lower is faster.',
  'Operation | SXCLAW | VS Code'
]
function summary(values) {
  assert.ok(values.length >= 5 && values.every(v => Number.isFinite(v) && v >= 0))
  const sorted = [...values].sort((a,b)=>a-b)
  const median = (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)])/2
  return median.toFixed(1) + ' [' + sorted[0] + ', ' + sorted.at(-1) + ']'
}
for (const product of products) {
  const prefix = product === 'SXCLAW' ? 'sx-' : 'code-'
  const docs = await Promise.all(Array.from({length:5},async (_,i)=>JSON.parse(await read(prefix+(i+1)+'.json'))))
  for (const doc of docs) {
    assert.deepEqual(doc.rows.map(r=>r.mode), ['cold','warm'])
    for (const row of doc.rows) {
      for (const [k,v] of Object.entries({definition:true,local:true,diagnostic:true,completion:true,
        files:320,refs:643,refFiles:322,renamedFiles:322,edits:643})) assert.equal(row[k],v,product+' '+k)
    }
  }
  data[product] = docs
}
for (const [i,pass] of ['First','Repeat'].entries()) {
  for (const key of ['definitionMs','localMs','referencesMs','completionMs','renameMs','filesMs']) {
    lines.push([pass + ' ' + key,...products.map(p=>summary(data[p].map(d=>d.rows[i][key])))].join(' | '))
  }
}
const saves = JSON.parse((await read('edits.log')).match(/Edit and save results (\[.+\])/u)?.[1] ?? 'null')
assert.equal(saves?.length,10)
for (const record of saves) {
  assert.equal(record.lineCount,12000)
  assert.equal(record.samples.length,9)
}
for (const pass of ['First','Repeat']) {
  lines.push([pass+' edit to disk',...products.map(p=>summary(saves.filter(s=>s.product===p)
    .flatMap(s=>pass==='First'?s.samples.slice(0,1):s.samples.slice(1))))].join(' | '))
}
lines.push('First and repeat are requests in the same session. These are not OS cold boot measurements.',
  'SXCLAW rename includes path validation, hashing, coverage checks and preview. VS Code returns a WorkspaceEdit.',
  'Editor results include input, save and exact file readback. There are five first saves and 40 repeat saves per product.')
await writeFile(join(base,'measurements.txt'),lines.join('\n')+'\n')
await writeFile(join(base,'measurements.json'),JSON.stringify({data,saves},null,2)+'\n')
console.log(lines.join('\n'))
