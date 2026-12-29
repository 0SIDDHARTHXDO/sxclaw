import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { compare } from './superiority-gate.mjs'

function fixture(run, losses = 12) {
  const rows = ['ID,Task SHA256,Run ID,SXCLAW,Cursor,SXCLAW ms,Cursor ms,SXCLAW build,Cursor build,SXCLAW tests,Cursor tests,SXCLAW recovery,Cursor recovery']
  for (let i=0; i<200; i++) {
    const hash=createHash('sha256').update(String(i)).digest('hex')
    rows.push([i,hash,run,1,Number(i>=losses),90,100,1,1,1,1,1,1].join(','))
  }
  return rows.join('\n')
}

test('a missing comparison metric stays unmeasured', () => {
  const result=compare('ID,SXCLAW,Cursor,SXCLAW ms,Cursor ms\nA,Pass,Fail,,52\nB,Pass,Pass,13,18')
  assert.equal(result.p95Ms.sxclaw,null)
  for (const name of ['p95Latency','buildPassRate','testPassRate','recoveryPassRate']) {
    assert.equal(result.conditions[name],false)
  }
  assert.equal(result.superior,false)
})

test('the archive format requires every example and the holdout to pass', () => {
  const result=compare('Task,Visible count,SXCLAW visible passed,SXCLAW hidden passed,Cursor visible passed,Cursor hidden passed\n01,2,2,0,2,1\n02,2,1,1,2,1')
  assert.deepEqual(result.scores,{sxclaw:0,cursor:2})
})

test('invalid ledgers cannot become evidence', () => {
  assert.throws(()=>compare('ID,SXCLAW,Cursor\n01,1,0\n01,1,1'),/repeated/)
  assert.throws(()=>compare('ID,Cursor,Cursor\n01,1,0'),/duplicate/)
  assert.throws(()=>compare('ID,SXCLAW,Cursor\n01,1'),/Inconsistent/)
  assert.equal(compare('ID,SXCLAW,Cursor\n01,1,?').conditions.completeResults,false)
})

test('requires repeated, matched results with a clear paired advantage', () => {
  assert.equal(compare(fixture('one')).superior,false)
  assert.equal(compare(fixture('one'),fixture('one')).superior,false)
  assert.equal(compare(fixture('one'),fixture('two').replace(/[a-f0-9]{64}/,'0'.repeat(64))).superior,false)
  assert.equal(compare(fixture('one'),fixture('two',0)).superior,false)
  assert.equal(compare(fixture('one'),fixture('two',1)).superior,false)
  assert.equal(compare(fixture('one'),fixture('two').replaceAll(',90,100,',',110,100,')).superior,false)
  assert.equal(compare(fixture('one'),fixture('two')).superior,true)
})

test('renaming one task 200 times cannot satisfy independent coverage', () => {
  const cloned = run => fixture(run).replaceAll(/[a-f0-9]{64}/g,'a'.repeat(64))
  const result = compare(cloned('first'),cloned('second'))
  assert.equal(result.sameTasks,false)
  assert.equal(result.superior,false)
})
