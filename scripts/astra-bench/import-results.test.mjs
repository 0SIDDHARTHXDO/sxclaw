import assert from 'node:assert/strict'
import test from 'node:test'
import { checkRuns, gradeImports } from './import-results.mjs'

function sample(runId, missed = false) {
  const items = Array.from({length:200}, (_,i)=>({target:'src/'+i+'.ts'}))
  const editorRows = items.map(({target},index)=>({index,targets:[target],ms:index+1}))
  const engineRows = structuredClone(editorRows)
  if (missed) engineRows[1].targets.push('extra.ts')
  return {
    items, engineRows, editorRows, runId, queries:items.length, sha256:'1'.repeat(64),
    workerSha256:'2'.repeat(64), editor:'example', apiVersion:'1',
    sxclaw:gradeImports(items,engineRows), other:gradeImports(items,editorRows)
  }
}

test('recalculates accuracy and keeps ambiguous definitions visible', () => {
  const first = sample('a')
  assert.equal(checkRuns([first,sample('b')]).allImportsResolved,true)
  assert.equal(first.other.p95Ms,190)
  const second = sample('b',true)
  assert.equal(checkRuns([first,second]).allImportsResolved,false)
  assert.deepEqual(second.sxclaw.missed,[1])
  second.sxclaw = first.sxclaw
  assert.throws(()=>checkRuns([first,second]), /score mismatch/)
})

test('rejects inconsistent repeats, query orders and incomplete timing', () => {
  const first = sample('a'), second = sample('b')
  assert.throws(()=>checkRuns([first,first]),/repeated run ID/)
  assert.throws(()=>checkRuns([first,{...second,workerSha256:'3'.repeat(64)}]),/Different worker/)
  assert.throws(()=>checkRuns([first,{...second,apiVersion:'2'}]),/needs a repeat/)
  assert.throws(()=>checkRuns([first,{...second,editorRows:[...second.editorRows].reverse()}]),/order mismatch/)
  second.engineRows[0].ms = null
  assert.throws(()=>checkRuns([first,second]),/Invalid latency/)
  second.engineRows[0] = second.engineRows[1]
  assert.throws(()=>checkRuns([first,second]),/Repeated query/)
})
