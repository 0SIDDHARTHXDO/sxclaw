// Usage: node scripts/phase1-vsix-report.mjs <qualification-folder> <report.txt> [dependency-folder]
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const [, , root, file] = process.argv
const load = async name => JSON.parse(await readFile(join(root, name+'.json'), 'utf8'))
const sample = await load('sample')
const results = await load('render')
const activation = await load('activation')
const assets = await load('host-assets')
const runtime = await load('runtime')
const extra = process.argv[4]
const registered = extra ? JSON.parse(await readFile(join(extra,'runtime.json'),'utf8')) : []
const dependencySet = extra ? JSON.parse(await readFile(join(extra,'activation.json'),'utf8')) : []
const lines = []
const tally = {}
const summary = (rows, keys) => keys.map(key => key + '=' + rows.reduce((total,r) => total+r[key],0)).join('  ')
const match = (entries,pkg) => entries.find(row => row.id === pkg.id && row.version === pkg.version)
assert.equal(new Set(sample.map(r => r.id)).size,sample.length)
assert.equal(results.length, sample.length)
assert.equal(activation.length, sample.length)
assert.equal(assets.length, runtime.length)
for (const pkg of sample) {
  const result = match(results,pkg)
  const native = match(activation,pkg)
  assert.equal(native.sha256,pkg.sha256)
  const state = result.state
  tally[state] = (tally[state] || 0) + 1
  lines.push('',pkg.id + '@' + pkg.version + '  |  ' + state.toUpperCase(), '  SHA-256  ' + pkg.sha256)
  if (state === 'editor' || state === 'inspect') {
    assert(native.usable)
    lines.push('  ' + summary([result],['themes','snippets','grammars','fallbackThemes']))
    for(const issue of result.issues) lines.push('  CHECK  ' + issue)
    for(const note of native.notes || []) if(!note.includes('engines.vscode')) lines.push('  NOTE  ' + note)
  } else if (state === 'rejected') {
    assert(!native.usable && !native.runtimeReviewed)
    lines.push('  ' + result.detail)
  } else {
    const host = match(runtime,pkg)
    const data = match(assets,pkg)
    assert.equal(data.sha256,pkg.sha256)
    assert(native.runtimeReviewed)
    assert.equal(state, host.installed ? 'host-registered' : 'bundled')
    if (!host.installed) lines.push('  Included host version  ' + host.bundled)
    lines.push('  Archive  ' + summary([data],['themes','icons','snippets','grammars']))
    for (const issue of data.issues) lines.push('  CHECK  ' + issue)
    for (const path of data.caseMismatch) lines.push('  CASE MISMATCH  ' + path)
    for (const name of data.dependencies) {
      const found = registered.find(r => r.id === name.toLowerCase() && r.installed)
      lines.push(found ? '  DEPENDENCY REGISTERED  ' + name + '@' + found.version : '  DEPENDENCY NOT EXERCISED  ' + name)
    }
  }
}
if (dependencySet.length) {
  lines.push('', 'Separate registration test in an isolated runtime profile. Publisher code was not executed.')
  for (const row of dependencySet) {
    assert(match(registered,row)?.installed)
    lines.push('  ' + row.id + '@' + row.version + '  REGISTERED  SHA-256  ' + row.sha256)
  }
  if (dependencySet.some(r => r.id === 'rust-lang.rust-analyzer' && r.version === '0.4.3114')) {
    lines.push('  Rust Analyzer 0.4.3114 is a pre-release used for this registration check.',
      '  The separately tested 0.4.3152 requires API ^1.144.0 and was refused by host 1.143.17232.')
  }
}
const header = [
  'SXCLAW  |  Phase 1  |  VSIX qualification on Windows x64',
  '',
  'Scope  ' + sample.length + ' pinned Open VSX archives with declarative contributions.',
  'The list excludes executable main/browser entries. Sidebar and command tests are separate.',
  'Each hash identifies the bytes tested. Counts describe individual installations in isolated profiles.',
  'No batch enabled all extensions in one workspace.',
  '',
  ...Object.entries(tally).map(([state,count]) => state.toUpperCase().padEnd(20) + count),
  '',
  'EDITOR  Installed by SXCLAW. Headless Chrome applied palettes to Monaco, parsed snippet bodies',
  'and TextMate tokenized a sample line per scope. Tokenization does not assess semantic accuracy.',
  'The app keeps Monaco tokenizers for its built-in languages. Checks cover active contributions.',
  summary(results.filter(r => r.state === 'editor'), ['themes','snippets','grammars','fallbackThemes']),
  '',
  'HOST-REGISTERED  Exact version listed by the bundled runtime in a disposable profile.',
  'BUNDLED  Host already ships this ID. The requested archive did not replace its installed version.',
  'For both groups the original archive was inspected offline, separately from registration.',
  'Counts cover parsed palettes, icon manifests, snippet definitions and tokenized grammar scopes.',
  'CHECK denotes missing references or parsing errors. Icon manifests can reference missing files.',
  'No claim about publisher account access, visual fidelity or optional dependencies follows from registration.',
  summary(assets, ['themes','icons','snippets','grammars']),
  '',
  'REJECTED  The specific version did not supply usable contributions. See its entry below.',
  'Package exceptions  ' + assets.filter(r => r.issues.length || r.caseMismatch.length || r.dependencies.length).map(r => r.id).join(', '),
  'Rejected archives  ' + results.filter(r => r.state === 'rejected').map(r => r.id).join(', '),
  '',
  'Reproduction order  extension-service.test.ts with SXCLAW_VSIX_CORPUS and SXCLAW_VSIX_DATA,',
  'phase1-host-install.mjs, phase1-host-assets.mjs, phase1-vsix-render.mjs, phase1-vsix-report.mjs.',
  'The asset checker reports nonzero status for broken publisher references. Consult the individual rows.',
  ''.padEnd(96,'-')
]
await writeFile(file, [...header,...lines,''].join('\n'))
console.log(header.slice(7,17).join('\n'))
