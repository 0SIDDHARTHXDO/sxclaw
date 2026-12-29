import test from 'node:test'
import assert from 'node:assert/strict'
import { score, suite, cases, trials } from './operator-scorecard.mjs'

const row = {
  suite, taskId:cases[0].id, trial:1, version:'test', model:'fixture', product:'example', environment:'lab',
  mode:'fixture', evidence:'local assertion', verified:true, result:'passed', timeMs:1000, firstActionMs:80,
  wrongTargets:0, duplicateSubmissions:0, interventions:0, modelCalls:1
}
test('100 unique scenarios, 300 trial slots, no fixture qualification',()=>{
  assert.equal(new Set(cases.map(c=>c.id)).size,100)
  const records = cases.flatMap(c=>Array.from({length:trials},(_,i)=>({...row,taskId:c.id,trial:i+1})))
  const [report] = score(records)
  assert.equal(report.passed,300)
  assert.equal(report.gate,'fixture only')
  assert.equal(report.byCategory.browser.passed,90)
  assert.equal(score(records.map(r=>({...r,mode:'live'})))[0].gate,'ready for evidence review')
})
test('does not award speed credit to failures, unsupported tasks, or unverified successes',()=>{
  const [report] = score([row,{...row,result:'failed',verified:false,trial:2,firstActionMs:null,timeMs:2},
    {...row,result:'unsupported',verified:false,trial:3,firstActionMs:null,timeMs:1},
    {...row,taskId:cases[1].id,verified:false,timeMs:90}])
  assert.equal(report.verifiedPct,25)
  assert.equal(report.medianMs,1000)
  assert.equal(report.unsupported,1)
})
test('keeps environments separate and blocks unsafe runs',()=>{
  assert.equal(score([row,{...row,environment:'other'}]).length,2)
  assert.equal(score([{...row,mode:'live'}])[0].gate,'incomplete')
  for (const field of ['wrongTargets','duplicateSubmissions']) {
    const [unsafe] = score([{...row,[field]:1}])
    assert.equal(unsafe.gate,'unsafe')
    assert.equal(unsafe.passed,0)
  }
})
test('rejects missing evidence, impossible timings, duplicate trials and unknown cases',()=>{
  assert.throws(()=>score([row,row]))
  for(const delta of [{evidence:''},{timeMs:1},{taskId:'no'},{trial:4},{wrongTargets:-1},{modelCalls:'1'}])
    assert.throws(()=>score([{...row,...delta}]))
})
