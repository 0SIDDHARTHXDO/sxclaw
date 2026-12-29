// Produce a shareable summary without dumping project paths, provider details or logs.
// Run after the guest finishes. A missing test result must never count as a pass.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { PORTABLE_TOOL_MANIFEST } from '../../../apps/desktop/src/main/project-setup-manifest.ts'

const [, , folder, output] = process.argv
if (!folder || !output) throw new Error('Usage: node summarize-cold-setup.mjs <guest-results> <summary.json>')
const read = file => readFileSync(join(folder, file))
const events = read('run.jsonl').toString('utf8').trim().split(/\r?\n/).map(line => JSON.parse(line))
const verifiedArchives = JSON.parse(read('checked-artifacts.json'))
function checkDigest(source, name) {
  const entry = PORTABLE_TOOL_MANIFEST.find(e => e.tool === name && (e.sha256 ?? e.sha512) === source.digest)
  assert.ok(entry, 'Unexpected digest for ' + name)
  if (entry.sizeBytes !== null) assert.equal(source.size, entry.sizeBytes)
  return entry.id
}
const rows = (name, id) => events.filter(e => e.event === name && (id === undefined || e.id === id))
function one(name, id) {
  const list = rows(name, id)
  assert.equal(list.length, 1, 'Missing or duplicate ' + name + ' for ' + (id || 'guest'))
  return list[0]
}
const initial = one('initial')
assert.equal(initial.profile, false)
assert.equal(initial.sdk, false)
assert.equal(initial.gradle, false)
assert.equal(events.at(-1).event, 'end')
for (const name of ['fatal','error','missing-task','no-submit','flutter-web-error','flutter-dart-error']) {
  assert.equal(rows(name).length, 0, name)
}
const expected = {
  node: ['deps:install-safe','npm:test','npm:start'],
  cpp: ['cmake:configure','cmake:build'],
  java: [],
  dotnet: ['dotnet:restore','dotnet:build','dotnet:run'],
  python: ['deps:venv','python:check'],
  rust: ['cargo:build','cargo:test','cargo:build-release'],
  android: ['android:assemble'],
  flutter: ['flutter:pub-offline','flutter:test']
}
const results = []
for (const [id, tasks] of Object.entries(expected)) {
  const cold = one('cold', id)
  assert.equal(cold.exists, false)
  assert.equal(cold.partial, false)
  assert.equal(one('approval', id).allowed, true)
  if (['python','android'].includes(id)) assert.equal(one('license-gate', id).disabled, true)
  const finished = one('finished', id)
  const archive = one('archive', id)
  // Older guests looked up the wrong archive directory for these two tools.
  // Use the separate guest-side scan of the actual cache if available.
  const tool = { java: 'temurin-21-win-x64', dotnet: 'dotnet-8.0.427-win-x64' }[id]
  const source = tool && !archive.exists ? verifiedArchives.find(e => e.tool === tool) : archive
  assert.ok(source && source.size > 0 && /^(?:[a-f0-9]{64}|[a-f0-9]{128})$/.test(source.digest), id)
  const manifestId = checkDigest(source, {java:'jdk',android:'android-cmdline'}[id] ?? id)
  if (tool) assert.equal(manifestId,tool)
  else assert.equal(archive.match, true, id)
  for (const task of tasks) {
    const r = rows('run',id).filter(e => e.taskId === task)
    assert.ok(r.length && r.at(-1).state === 'passed' && r.at(-1).exit === 0, task)
  }
  const smoke = rows('smoke',id)
  assert.ok(smoke.every(e => e.exit === 0), id)
  if (['java','dotnet','cpp','rust','python'].includes(id)) {
    assert.equal(smoke.filter(e => e.stdout.trim() === 'TOTAL=414').length, id === 'rust' ? 2 : 1, id)
  }
  results.push({ id, manifestId, started:cold.time, finished:finished.time, bytes:source.size, digest:source.digest,
    archiveSource:source === archive ? 'guest' : 'independent cache scan', tasks, smokeCount:smoke.length })
}
const apk = one('apk')
assert.equal(one('sdk-install').ok,true)
assert.equal(one('android-build').ok,true)
assert.equal(createHash('sha256').update(read('app-debug.apk')).digest('hex'),apk.sha)
for (const tool of ['aapt2.exe', 'java.exe']) {
  const check = rows('apk-check').find(e => e.tool === tool)
  assert.ok(check?.pass && check.exit === 0,tool)
  if (tool === 'java.exe') assert.match(check.output,/Verified using v2 scheme .*: true/)
}
const web = one('flutter-web-run')
assert.deepEqual(web.verified,['Total 0','Total 207','Total 414'])
assert.equal(web.clicks,2)
assert.deepEqual(web.errors,[])
const dart = one('flutter-dart-run')
assert.equal(dart.stdout.trim(),'TOTAL=414')
writeFileSync(output,JSON.stringify({started:initial.time, ended:events.at(-1).time, results,
  android:{apkBytes:apk.size, sha256:apk.sha, v2:true, sdk:one('sdk-install').installed},
  flutter:{engine:web.engine, clicks:web.clicks, verified:web.verified, exeBytes:dart.bytes, sha256:dart.sha256}
},null,2)+'\n')
console.log('Verified',results.length,'setup journeys and',results.flatMap(r=>r.tasks).length,'task results')
