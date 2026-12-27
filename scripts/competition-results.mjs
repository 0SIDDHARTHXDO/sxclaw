// Generate an offline results page from the same run as the local demo kit.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

export function resultsPage(folder, attempts) {
  assert.equal(attempts.journal, 'wal')
  assert.ok(attempts.restart && attempts.services === 2)
  const rounds = attempts.rounds.map(({requests,capacity,schools,total,confirmed,waiting}) => {
    assert.ok([requests,capacity,schools,total,confirmed,waiting].every(Number.isSafeInteger))
    assert.equal(requests, schools * 2)
    assert.equal(total, schools)
    assert.equal(confirmed, capacity)
    assert.equal(waiting, schools - confirmed)
    return {requests, schools, confirmed, waiting}
  })
  assert.equal(rounds.at(-1).requests, 200)
  const logs = readdirSync(join(folder,'Runs')).filter(f=>f.endsWith('.json'))
    .map(f=>JSON.parse(readFileSync(join(folder,'Runs',f),'utf8')))
  const before = logs.find(f=>f.project==='Rehearsal' && f.sourcePassed===false)
  const after = logs.find(f=>f.project==='ScienceFair' && f.buildPassed===true && f.sourcePassed===true)
  assert.ok(before && after)
  const digest = createHash('sha256').update(readFileSync(join(folder,'ScienceFair','check.cjs'))).digest('hex')
  assert.equal(before.unchangedCheck,digest)
  assert.equal(after.unchangedCheck,digest)
  for (const f of [before,after]) assert.match(f.revision,/^[a-f0-9]{64}$/)
  const data = {rounds,digest,before:before.revision,after:after.revision}
  return readFileSync(new URL('./competition-results.html',import.meta.url),'utf8')
    .replace('/* VERIFIED_RUN */null',JSON.stringify(data))
}
