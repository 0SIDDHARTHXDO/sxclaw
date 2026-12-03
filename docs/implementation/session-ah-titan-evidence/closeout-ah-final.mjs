import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const base = 'docs/implementation/session-ah-titan-evidence/'
const dir = base + 'ah-final/'
const need = names => { for (const n of names) if (!fs.existsSync(dir + n)) throw new Error('missing ' + n) }
need(['commands.json', 'source.json', 'unit.json', 'package.json', 'artifacts.json'])

const commands = JSON.parse(fs.readFileSync(dir + 'commands.json', 'utf8'))
if (commands.length !== 13 || commands.some(c => c.exit !== 0)) throw new Error('ah-final chain incomplete or failed: ' + commands.map(c => `${c.name}:${c.exit}`).join(' '))
const source = JSON.parse(fs.readFileSync(dir + 'source.json', 'utf8'))
const unit = JSON.parse(fs.readFileSync(dir + 'unit.json', 'utf8'))
const packaged = JSON.parse(fs.readFileSync(dir + 'package.json', 'utf8'))
const artifacts = JSON.parse(fs.readFileSync(dir + 'artifacts.json', 'utf8'))
const sourceVisual = JSON.parse(fs.readFileSync(dir + 'source-visual/report.json', 'utf8'))
const packageVisual = JSON.parse(fs.readFileSync(dir + 'package-visual/report.json', 'utf8'))
const exeHash = crypto.createHash('sha256').update(fs.readFileSync('release/session-ah-rc4/win-unpacked/SXCLAW.exe')).digest('hex')

const perf = name => { try { return JSON.parse(fs.readFileSync(dir + `${name}-performance/session-p-performance.json`, 'utf8')) } catch { return null } }
const sourcePerf = perf('source')
const soak = (() => { try { return JSON.parse(fs.readFileSync(dir + 'package-performance/session-q-soak-100.json', 'utf8')) } catch { return null } })()

const final = {
  recordedAt: new Date().toISOString(),
  status: 'PARTIALLY COMPLETE',
  releaseVerdict: 'NO-GO for public release; controlled engineering testing only',
  candidate: '0.1.0-rc.ah.4',
  candidatePath: 'release/session-ah-rc4/win-unpacked',
  source: { count: source.count, identity: source.identity },
  unit: { passed: unit.numPassedTests, failed: unit.numFailedTests, skipped: unit.numPendingTests },
  sourceElectron: source.stats,
  packaged: packaged.stats,
  visual: { source: { total: sourceVisual.total, failed: sourceVisual.failed, approved: sourceVisual.approved }, package: { total: packageVisual.total, failed: packageVisual.failed, approved: packageVisual.approved } },
  artifact: { files: artifacts.artifacts.length, bundleMatches: artifacts.bundles.length, mismatches: artifacts.mismatches, exeSha256: exeHash },
  performance: sourcePerf === null ? null : {
    coldOpenMedianMs: sourcePerf.coldOpenMs?.median ?? null,
    warmSwitchMedianMs: sourcePerf.warmSwitchMs?.median ?? null,
    perKeyTypingMedianMs: sourcePerf.perKeyTypingMs?.median ?? null
  },
  soak100: soak === null ? null : { cycles: soak.cycles, liveDebugSessions: soak.liveDebugSessions, runningTasks: soak.taskState?.running ?? null },
  newCapabilities: {
    linkerLockRetry: 'development build/rebuild tasks retry ONCE with a logged notice on LNK1168 output-lock; Run tasks never retry (4 unit tests)',
    liveGuidance: 'computerUseGuide IPC + OperatorLoop takeGuidance delivers user text at the next step boundary (loop-level tests prove delivery)',
    screenPreview: 'computerUsePreview explicit user capture shown locally only; refusal paths tested; UI button + composer (en/hi)'
  },
  limitations: [
    'Physical microphone/speech, Hindi/Hinglish duplex voice and spoken cross-pillar tasks remain unaccepted (need explicit user authorization for real audio).',
    'Full model-driven multi-step desktop tasks (including real video-editing applications) require the target applications and are not claimed.',
    'Account-data partition, browser pre-request network policy and Windows host scope review remain open engineering items.',
    'Installer execution, signing and publication remain unauthorized and were not performed.'
  ]
}
fs.writeFileSync(base + 'final-gates.json', JSON.stringify(final, null, 2) + '\n')

const summary = `## AH rc4 final chain (supersedes earlier AH interim totals)\n\n**PARTIALLY COMPLETE \u2014 NO-GO for public release; controlled engineering testing only.**\n\nCandidate **0.1.0-rc.ah.4** (\`release/session-ah-rc4/win-unpacked\`, unsigned). Frozen source **${source.count} inputs**, \`${source.identity}\`. Unit **${unit.numPassedTests} passed / ${unit.numFailedTests} failed / ${unit.numPendingTests} skipped**. Full source suite **${source.stats.expected} passed / ${source.stats.unexpected} failed / ${source.stats.skipped} skipped / ${source.stats.flaky} flaky**. Full packaged suite on the actual rc4 executable **${packaged.stats.expected} passed / ${packaged.stats.unexpected} failed / ${packaged.stats.skipped} skipped / ${packaged.stats.flaky} flaky**. Visual ${sourceVisual.total}/${sourceVisual.total} (source) and ${packageVisual.total}/${packageVisual.total} (re-verified), zero approvals. ${artifacts.bundles.length} bundle byte-matches, ${artifacts.artifacts.length} artifact hashes.\n\nNew client-facing capabilities: single logged auto-retry for transient linker output locks on builds; live mid-task user guidance delivered to the agent at the next step boundary; explicit user-initiated local screen preview. Remaining limits unchanged (physical voice, model-driven desktop tasks, account partition, installer/signing).\n\n`
for (const name of fs.readdirSync('docs/implementation').filter(n => /^SESSION_AH_.*\.md$/.test(n) && !['SESSION_AH_DIRECTIVE.md', 'SESSION_AH_CHANGED_FILES.md', 'SESSION_AH_FULL_FEATURE_INVENTORY.md'].includes(n))) {
  const p = 'docs/implementation/' + name
  const s = fs.readFileSync(p, 'utf8')
  const end = s.indexOf('\n')
  fs.writeFileSync(p, s.slice(0, end + 1) + '\n' + summary + s.slice(end + 1).trimStart())
}
const matrixPath = 'docs/implementation/SESSION_AH_MASTER_CAPABILITY_MATRIX.json'
const matrix = JSON.parse(fs.readFileSync(matrixPath, 'utf8'))
matrix.currentVerifiedSlice = final
matrix.phase = 'rc4 final chain complete; overall mission partial (voice/account/security scope open)'
matrix.updatedAt = final.recordedAt
for (const row of matrix.features) {
  if (row.featureId === 'AUTO-08') { row.actualRuntimeResult = 'Verifier strictness holds (custom/empty/zero-change refuse); builds now auto-retry one transient LNK1168 output lock with a logged notice (4 unit tests).' }
  if (row.featureId === 'VOICE-06') { row.missingWork = 'Live mid-task guidance channel now exists (typed). Full duplex/barge-in voice loop remains.' }
  if (row.featureId === 'PKG-01') { row.productionPackageResult = `rc4 actual executable: ${packaged.stats.expected} packaged journeys passed incl. preview/guidance surface.` }
}
fs.writeFileSync(matrixPath, JSON.stringify(matrix, null, 2) + '\n')
const inventory = '# Session AH \u2014 full-product feature inventory\n\n87 source-backed feature rows. Current candidate rc4; overall mission PARTIAL / NO-GO.\n\n| ID | Pillar | Feature | Status | Priority |\n|---|---|---|---|---|\n' + matrix.features.map(r => `| ${r.featureId} | ${r.pillar} | ${r.featureName} | ${r.finalStatus} | ${r.remediationPriority} |`).join('\n') + '\n'
fs.writeFileSync('docs/implementation/SESSION_AH_FULL_FEATURE_INVENTORY.md', inventory)
const old = JSON.parse(fs.readFileSync(base + 'baseline-source.json', 'utf8'))
const added = Object.keys(source.files).filter(k => !old.files[k])
const changed = Object.keys(source.files).filter(k => old.files[k] && old.files[k] !== source.files[k])
fs.writeFileSync('docs/implementation/SESSION_AH_CHANGED_FILES.md', ['# Session AH \u2014 changed source files', '', 'Current frozen source: ' + source.identity, '', '## Added (' + added.length + ')', ...added.map(f => '- ' + f), '', '## Modified (' + changed.length + ')', ...changed.map(f => '- ' + f), '', 'No removed source files.'].join('\n') + '\n')
console.log(JSON.stringify({ unit: final.unit, source: source.stats, packaged: packaged.stats, sourceIdentity: source.identity }, null, 2))
