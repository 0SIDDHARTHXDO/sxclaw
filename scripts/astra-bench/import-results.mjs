import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Keep navigation accuracy separate from model, editing and build scores.
export function gradeImports(items, rows) {
  assert.equal(items.length, 200)
  assert.equal(new Set(items.map(item => item.target)).size, items.length, 'Repeated target')
  assert.equal(rows.length, items.length)
  assert.equal(new Set(rows.map(row => row.index)).size, items.length, 'Repeated query')
  const missed = []
  for (const { index, targets, ms } of rows) {
    assert.ok(Number.isInteger(index) && index >= 0 && index < items.length, 'Invalid query index')
    assert.ok(Number.isFinite(ms) && ms >= 0, 'Invalid latency')
    assert.ok(Array.isArray(targets) && targets.every(target => typeof target === 'string'))
    if (targets.length !== 1 || targets[0] !== items[index].target) missed.push(index)
  }
  const times = rows.map(row => row.ms).sort((a,b) => a-b)
  return { correct: items.length-missed.length, missed, p50Ms: times[99], p95Ms: times[189] }
}

export function checkRuns(reports) {
  assert.ok(reports.length >= 2, 'A repeat measurement is required')
  const first = reports[0]
  const seen = new Set()
  const editors = new Map()
  for (const report of reports) {
    const { runId, sha256, workerSha256, editor, apiVersion, items, engineRows, editorRows } = report
    assert.ok(runId && !seen.has(runId), 'Missing or repeated run ID')
    seen.add(runId)
    for (const digest of [sha256,workerSha256]) assert.match(digest,/^[a-f0-9]{64}$/)
    assert.equal(sha256, first.sha256, 'Different fixture')
    assert.equal(workerSha256, first.workerSha256, 'Different worker')
    assert.deepEqual(items, first.items, 'Different query list')
    assert.equal(report.queries, items.length)
    assert.ok(editor && apiVersion)
    assert.deepEqual(gradeImports(items, engineRows), report.sxclaw, 'SXCLAW score mismatch')
    assert.deepEqual(gradeImports(items, editorRows), report.other, 'Editor score mismatch')
    assert.deepEqual(engineRows.map(row=>row.index),editorRows.map(row=>row.index),'Query order mismatch')
    const key = editor+' '+apiVersion
    if (!editors.has(key)) editors.set(key, [])
    editors.get(key).push({ sxclaw: report.sxclaw, editor: report.other })
  }
  for (const group of editors.values()) assert.ok(group.length >= 2, 'Each editor version needs a repeat')
  return { scope: 'Static import resolution only', queries:first.items.length, workerSha256:first.workerSha256,
    allImportsResolved:reports.every(report => !report.sxclaw.missed.length), editors:Object.fromEntries(editors) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = checkRuns(await Promise.all(process.argv.slice(2).map(async path => JSON.parse(await readFile(path,'utf8')))))
  console.log(JSON.stringify(result,null,2))
  if (!result.allImportsResolved) process.exitCode = 2
}
