// node scripts/openvsx-evidence.mjs <coverage-dir> <corpus-dir> <publisher-activation.json> <new-report-dir> [verified-observations.json]
// Keep the version of every observation separate from the registry's latest version.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const [coverage, corpus, activations, output, observations] = process.argv.slice(2)
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const {summary, results} = read(join(coverage, 'catalog.json'))
const lookup = read(join(coverage, 'version-review.json'))
assert.equal(lookup.snapshot, summary.firstPageAt)
assert.equal(lookup.host, summary.version)
assert.equal(results.length, summary.uniqueIds)
assert.equal(new Set(results.map(r => r.id)).size, results.length)
const checked = new Map()
function add(id, version, result) {
  const key = id.toLowerCase()
  if (!checked.has(key)) checked.set(key, [])
  checked.get(key).push(version + ' ' + result)
}
for (const row of read(join(corpus, 'render.json'))) add(row.id, row.version, row.state)
for (const row of read(join(corpus, 'host-assets.json'))) {
  if (row.issues.length || row.caseMismatch.length) add(row.id, row.version, 'asset-warning')
  if (row.dependencies.length) add(row.id, row.version, 'dependency-required')
}
for (const row of read(activations)) add(row.id, row.version, row.active ? 'activated' : 'not-active')
if (observations) {
  for (const row of read(observations)) add(row.id, row.version, row.result)
}
const escape = raw => {
  const text = String(raw ?? '').replace(/[\r\n\t]/g,' ')
  // Prevent a spreadsheet from evaluating a registry-supplied value as a formula.
  return '"' + (/^\s*[=+\-@]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"'
}
const table = [['Extension ID','Windows x64 metadata','Indexed version / platform / API','Flags','Other targets',
  'Unresolved direct dependencies','Other version to review (metadata only)','Builds looked up','Separate package tests (version specific)']]
for (const row of results.sort((a,b) => a.id.localeCompare(b.id,'en'))) {
  const {id, builds, status} = row
  const history = lookup.reviews[id]
  if (status !== 'metadata-match') assert.ok(history && !history.error, 'Missing lookup for ' + id)
  const list = key => [...new Set(builds.flatMap(b => b[key]))].join(' | ')
  table.push([id,status,builds.map(b => [b.version,b.platform,b.engine].join(' / ')).join(' | '),
    list('issues'),row.targets?.join(' | '),list('dependencies'),history?.candidate?.version,
    history ? history.checked + ' of ' + history.totalSize : '',checked.get(id)?.join(' | ')])
  checked.delete(id)
}
for (const [id,tests] of checked) table.push([id,'outside-snapshot','','','','','','',tests.join(' | ')])
mkdirSync(output,{recursive:true})
writeFileSync(join(output,'extension-index.csv'),'\uFEFF'+table.map(row => row.map(escape).join(',')).join('\r\n')+'\r\n')
console.log('Indexed IDs',results.length,'additional packages',checked.size)
