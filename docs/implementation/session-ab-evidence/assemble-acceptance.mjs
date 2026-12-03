import fs from 'node:fs'
import path from 'node:path'

const evidence = path.resolve('docs/implementation/session-ab-evidence')
const final = path.join(evidence, process.argv[2] ?? 'final-attempt1')
const report = JSON.parse(fs.readFileSync(path.join(final, 'packaged.json'), 'utf8'))
const source = JSON.parse(fs.readFileSync(path.join(final, 'source-hashes.json'), 'utf8'))
const artifacts = JSON.parse(fs.readFileSync(path.join(final, 'artifact-manifest.json'), 'utf8'))
const mapping = JSON.parse(fs.readFileSync(path.join(evidence, 'acceptance-map.json'), 'utf8'))
const directive = fs.readFileSync('docs/implementation/SESSION_AB_DIRECTIVE.md', 'utf8')
const requirements = [...directive.matchAll(/\*\*(AB-[A-Z]+-\d+):\*\* (.+)/g)].map(m => ({ id: m[1], requirement: m[2] }))
const specs = []
function walk(suite) {
  for (const child of suite.suites ?? []) walk(child)
  for (const spec of suite.specs ?? []) specs.push(spec)
}
walk(report)
const statuses = new Set(['PASS', 'FAIL', 'BLOCKED', 'NOT TESTED', 'NOT APPLICABLE'])
const rows = requirements.map(({ id, requirement }) => {
  const entry = mapping[id]
  if (!entry) throw new Error(`Unmapped ${id}`)
  const selected = []
  for (const title of entry.tests ?? []) {
    const found = specs.filter(spec => spec.title.startsWith(title))
    if (!found.length) throw new Error(`${id}: no test starting with ${title}`)
    selected.push(...found)
  }
  const failed = selected.some(spec => spec.tests.some(test => test.status === 'unexpected'))
  const skipped = selected.some(spec => spec.tests.some(test => test.status === 'skipped'))
  let result = entry.result ?? (failed ? 'FAIL' : skipped ? 'BLOCKED' : 'PASS')
  if (!statuses.has(result)) throw new Error(`Invalid status for ${id}`)
  const refs = (entry.evidence ?? []).map(p => path.join(evidence, p))
  for (const file of refs) if (!fs.existsSync(file)) throw new Error(`${id}: missing evidence ${file}`)
  if (result === 'PASS' && !selected.length && !refs.length) throw new Error(`${id}: no positive evidence`)
  return { id, requirement, result, tests: selected.map(spec => ({ file: spec.file, title: spec.title, outcomes: spec.tests.map(test => test.status) })), evidence: [...(selected.length ? [path.relative(process.cwd(), path.join(final, 'packaged.json')).replaceAll('\\', '/')] : []), ...refs.map(file => path.relative(process.cwd(), file).replaceAll('\\', '/'))], environment: 'Windows 10 19045 x64; Electron 44.1.1; actual packaged SXCLAW 0.1.0-rc.ab.5; isolated userData on existing host, not clean VM', sourceIdentity: source.identity, buildIdentity: artifacts.artifacts.find(file => file.path.endsWith('/resources/app.asar'))?.sha256, scope: entry.scope ?? 'Named actual packaged journey, using controlled fixtures where applicable; no live hosted or unavailable SDK claim.', blocker: entry.blocker ?? (result === 'FAIL' ? 'Named test failed.' : null), severity: id.startsWith('AB-SEC') || id.startsWith('AB-EDIT') ? 'P1 release acceptance' : 'P2 scope acceptance', nextAction: result === 'PASS' || result === 'NOT APPLICABLE' ? 'Retain regression evidence.' : entry.blocker ?? 'Complete missing scenario; retain the partial result.', owner: result === 'BLOCKED' ? 'Project owner and release engineer' : 'Release engineer' }
})
const counts = Object.fromEntries([...statuses].map(status => [status, rows.filter(row => row.result === status).length]))
const matrix = { recordedAt: new Date().toISOString(), sourceIdentity: source.identity, version: artifacts.version, counts, total: rows.length, rule: 'Passing overall tests is not blanket requirement acceptance. BLOCKED/NOT TESTED scopes remain incomplete.', rows }
fs.writeFileSync(path.join(evidence, 'acceptance-matrix.json'), JSON.stringify(matrix, null, 2) + '\n', { flag: 'wx' })
const md = ['# Session AB — acceptance matrix', '', '**Local executable and installer generated; acceptance remains scoped/partial. Not v1.0 Stable or public-release certification.**', '', `All **${rows.length} directive IDs** are accounted for: ${Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(' · ')}.`, '', `Source identity: \`${source.identity}\`. Full machine-readable detail: \`session-ab-evidence/acceptance-matrix.json\`.`, '', '## Reading the results', '', 'PASS means the named observed scenario, not every possible variant. BLOCKED and NOT TESTED are not passes. Installer generation is separate from installation. Controlled AI/Marketplace/VSIX fixtures are not live service or arbitrary extension certification. Fresh profile is not cold OS startup; bounded soak is not multi-hour certification.', '', '| ID | Requirement | Result | Evidence / scope or blocker |', '|---|---|---|---|']
for (const row of rows) md.push(`| ${row.id} | ${row.requirement} | **${row.result}** | ${(row.blocker ?? row.scope).replaceAll('|', '/')} ${row.tests.map(test => `\`${test.file}\``).filter((v, i, a) => a.indexOf(v) === i).join(', ')} |`)
md.push('', 'Exact command exits, durations, source tests/skips, packaged test results and artifact hashes: `session-ab-evidence/final-gates.json`. Failed and investigative attempts remain in `attempt-history.md` and raw logs.', '')
fs.writeFileSync('docs/implementation/SESSION_AB_ACCEPTANCE.md', md.join('\n'), { flag: 'wx' })
console.log(JSON.stringify({ total: rows.length, counts }))
