// Offline, Node 24+. The only solutions executed here come from the local test fixtures.
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { challenges } from '../apps/desktop/src/main/code-agent-challenges.fixture.ts'

const cli = fileURLToPath(new URL('./repair-pack.mjs', import.meta.url))
const batch = fileURLToPath(new URL('./repair-batch.mjs', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'sxclaw-pair-'))
const trial = join(work, 'trial')
const left = join(work, 'left.json')
const right = join(work, 'right.json')
function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true, timeout: 120_000 })
}
function grade(passed) {
  const result = run('grade-reviewed', trial)
  assert.equal(result.status, passed === 50 ? 0 : 1, result.stderr)
  const score = JSON.parse(result.stdout)
  assert.equal(score.passed, passed)
  assert.equal(score.outcomes.length, 50)
  return score
}

try {
  // Splitting a response is parsing only. Refuse executable preambles,
  // missing entries and expression calls without running the submission.
  const file = join(work, 'answers.cjs')
  const target = join(work,'parsed')
  const split = () => spawnSync(process.execPath,[batch,'split',file,target],{encoding:'utf8',windowsHide:true,timeout:10_000})
  const entries = challenges.map(([,solution])=>solution)
  const code = 'module.exports = [\n'+entries.join(',\n')+'\n];'
  for (const invalid of ['throw Error("unexpected");\n'+code, 'module.exports = [x=>x];',
    code.replace(entries[0],'null'), code.replace(entries[0],'makeFunction()')]) {
    writeFileSync(file,invalid)
    const refused=split()
    assert.equal(refused.status,1)
    assert.match(refused.stderr,/Expected one array|Expected 50 functions/)
    assert.equal(existsSync(target),false)
  }
  writeFileSync(file,code)
  const valid=split()
  assert.equal(valid.status,0,valid.stderr)
  assert.equal(JSON.parse(valid.stdout).count,50)
  for (const [i,answer] of entries.entries()) {
    assert.equal(readFileSync(join(target,String(i+1).padStart(2,'0'),'solution.cjs'),'utf8'),'module.exports = '+answer+'\n')
  }
  console.log('PASS: exact split of all 50 functions and rejection of four malformed batches')
  const created = run('create', trial)
  assert.equal(created.status, 0, created.stderr)
  assert.equal(JSON.parse(created.stdout).tasks, 50)
  const starter = grade(0)
  for (const [i, [,solution]] of challenges.entries()) {
    writeFileSync(join(trial, String(i+1).padStart(2,'0'), 'solution.cjs'), 'module.exports = ' + solution + '\n')
  }
  const reference = grade(50)
  // Windows PowerShell redirects to UTF-16LE. The other input uses UTF-8.
  writeFileSync(left, '\uFEFF' + JSON.stringify(starter), 'utf16le')
  writeFileSync(right, JSON.stringify(reference))
  const pair = run('compare', left, right)
  assert.equal(pair.status, 0, pair.stderr)
  const ids = reference.outcomes.map(row => row.id)
  assert.deepEqual(JSON.parse(pair.stdout).matched, {both:[], leftOnly:[], rightOnly:ids, neither:[]})
  const mixed = (pass, result) => ({
    ...starter, passed:1, outcomes: ids.map(id => ({ id, result: id === pass ? 'pass' : result }))
  })
  writeFileSync(left, JSON.stringify(mixed('01', 'fail')))
  writeFileSync(right, JSON.stringify(mixed('02', 'fail')))
  assert.deepEqual(JSON.parse(run('compare', left, right).stdout).matched,
    {both:[], leftOnly:['01'], rightOnly:['02'], neither:ids.slice(2)})
  for (const change of [
    {rubric:'old'}, {version:'old'}, {passed:2}, {outcomes:starter.outcomes.slice(1)},
    {outcomes:[starter.outcomes[1], ...starter.outcomes.slice(1)]},
    mixed('01','runner-error'), mixed('01','invalid-input')
  ]) {
    writeFileSync(right, JSON.stringify({...starter, ...change}))
    const rejected = run('compare', left, right)
    assert.equal(rejected.status, 1)
    assert.match(rejected.stderr, /mismatch|total does not match|Incomplete run|unscored exercise/)
  }
  console.log('PASS: 50 starter and 50 reference grades, matched differences, Windows encoding and 7 rejected comparisons')
} finally {
  rmSync(work, {recursive:true, force:true, maxRetries:5})
}
