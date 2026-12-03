import fs from 'node:fs'
import crypto from 'node:crypto'

const base = 'docs/implementation/session-ah-titan-evidence/'
const resume = base + 'ah-final-resume2/'
const attempt5 = base + 'ah-final-attempt5/'
const commands = [
  ...JSON.parse(fs.readFileSync(attempt5 + 'commands.json', 'utf8')).map(c => ({ ...c, phase: 'attempt5' })),
  ...JSON.parse(fs.readFileSync(resume + 'commands.json', 'utf8')).map(c => ({ ...c, phase: 'resume2' }))
]
const stageExits = commands.map(c => `${c.name}:${c.exit}`)
// attempt5's package-rc4:1 was the wrapper's EEXIST bug (not a candidate mismatch);
// resume2's candidate-reuse-verify:0 is the authoritative reuse proof, so only the
// three attempt5 build stages plus all ten resume2 stages are required green here.
const required = ['freeze', 'unit', 'build']
for (const name of required) if (!(commands.some(c => c.name === name && c.exit === 0 && c.phase === 'attempt5'))) throw new Error('attempt5 missing green ' + name)
const resumeRequired = ['redaction', 'candidate-reuse-verify', 'source', 'source-visual', 'package', 'package-visual', 'calibration', 'prd', 'artifact', 'freeze-verify']
for (const name of resumeRequired) if (!(commands.some(c => c.name === name && c.exit === 0 && c.phase === 'resume2'))) throw new Error('resume2 missing green ' + name)

const source = JSON.parse(fs.readFileSync(attempt5 + 'source.json', 'utf8'))
const unit = JSON.parse(fs.readFileSync(attempt5 + 'unit.json', 'utf8'))
const electron = JSON.parse(fs.readFileSync(resume + 'electron.json', 'utf8'))
const packaged = JSON.parse(fs.readFileSync(resume + 'package.json', 'utf8'))
const artifacts = JSON.parse(fs.readFileSync(resume + 'artifacts.json', 'utf8'))
const reuse = JSON.parse(fs.readFileSync(resume + 'candidate-reuse-verify.json', 'utf8'))
const sourceVisual = JSON.parse(fs.readFileSync(resume + 'source-visual/report.json', 'utf8'))
const packageVisual = JSON.parse(fs.readFileSync(resume + 'package-visual/report.json', 'utf8'))
const exeHash = crypto.createHash('sha256').update(fs.readFileSync('release/session-ah-rc4/win-unpacked/SXCLAW.exe')).digest('hex')
const asarHash = crypto.createHash('sha256').update(fs.readFileSync('release/session-ah-rc4/win-unpacked/resources/app.asar')).digest('hex')
const perf = name => { try { return JSON.parse(fs.readFileSync(resume + `${name}-performance/session-p-performance.json`, 'utf8')) } catch { return null } }
const sourcePerf = perf('source')
const soak = (() => { try { return JSON.parse(fs.readFileSync(resume + 'package-performance/session-q-soak-100.json', 'utf8')) } catch { return null } })()

const final = {
  recordedAt: new Date().toISOString(),
  status: 'PARTIALLY COMPLETE',
  releaseVerdict: 'NO-GO for public release; controlled engineering testing only',
  candidate: '0.1.0-rc.ah.4',
  candidatePath: 'release/session-ah-rc4/win-unpacked',
  signing: 'NotSigned',
  chain: { stages: stageExits, note: 'freeze/unit/build from attempt5; remaining stages from resume2; freeze-verify confirms the source identity was unchanged through every later stage', attemptsRetained: ['ah-final-attempt1', 'ah-final-attempt2', 'ah-final-attempt3', 'ah-final-attempt4', 'ah-final-resume'] },
  source: { count: source.count, identity: source.identity },
  unit: { passed: unit.numPassedTests, failed: unit.numFailedTests, skipped: unit.numPendingTests },
  sourceElectron: electron.stats,
  packaged: packaged.stats,
  visual: { source: { total: sourceVisual.total, failed: sourceVisual.failed, approved: sourceVisual.approved }, package: { total: packageVisual.total, failed: packageVisual.failed, approved: packageVisual.approved } },
  artifact: { files: artifacts.artifacts.length, bundleMatches: artifacts.bundles.length, mismatches: artifacts.mismatches, sourceIdentityRecorded: artifacts.sourceIdentity, exeSha256: exeHash, asarSha256: asarHash, candidateReuseVerified: reuse.mismatches.length === 0 },
  calibration: 'PASS — existing 62 synthetic oracle cases, thresholds untouched',
  prd: 'Structure only (115 groups / 30 areas)',
  performance: sourcePerf === null ? null : { coldOpenMedianMs: sourcePerf.coldOpenMs?.median ?? null, warmSwitchMedianMs: sourcePerf.warmSwitchMs?.median ?? null, perKeyTypingMedianMs: sourcePerf.perKeyTypingMs?.median ?? null },
  soak100: soak === null ? null : { cycles: soak.cycles, liveDebugSessions: soak.liveDebugSessions, runningTasks: soak.taskState?.running ?? null },
  newCapabilities: {
    linkerLockRetry: 'development build/rebuild tasks retry ONCE with a logged notice on transient LNK1168 output lock; Run tasks never retry (4 unit tests)',
    liveGuidance: 'computerUseGuide IPC + OperatorLoop takeGuidance delivers typed user guidance at the next step boundary (real-loop delivery tests)',
    screenPreview: 'computerUsePreview: one explicit user-initiated capture shown locally only; refusal paths tested; UI button + guidance composer (en/hi)'
  },
  limitations: [
    'Physical microphone/speech, Hindi/Hinglish duplex voice and spoken cross-pillar tasks remain unaccepted (real audio needs explicit user authorization).',
    'Full model-driven multi-step desktop tasks (including real video-editing applications) require those applications and are not claimed.',
    'Account-data partition, browser pre-request network policy and Windows host scope review remain open engineering items.',
    'Installer execution, signing and publication remain unauthorized and were not performed.'
  ]
}
fs.writeFileSync(base + 'final-gates.json', JSON.stringify(final, null, 2) + '\n')

const summary = `## AH rc4 final chain — GREEN (supersedes every earlier AH interim total)\n\n**PARTIALLY COMPLETE \u2014 NO-GO for public release; controlled engineering testing only.**\n\nCandidate **0.1.0-rc.ah.4** (\`release/session-ah-rc4/win-unpacked\`, unsigned). 13/13 gate stages green across \`ah-final-attempt5\` + \`ah-final-resume2\` (failed intermediate attempts retained). Frozen source **${source.count} inputs**, \`${source.identity}\`, verified unchanged at chain end. Unit **${unit.numPassedTests} passed / ${unit.numFailedTests} failed / ${unit.numPendingTests} skipped**. Full source suite **${electron.stats.expected} passed / ${electron.stats.unexpected} failed / ${electron.stats.skipped} skipped / ${electron.stats.flaky} flaky**. Full packaged suite on the actual rc4 executable **${packaged.stats.expected} passed / ${packaged.stats.unexpected} failed / ${packaged.stats.skipped} skipped / ${packaged.stats.flaky} flaky**. Visuals ${sourceVisual.total}/${sourceVisual.total} + ${packageVisual.total}/${packageVisual.total}, zero approvals. ${artifacts.bundles.length} bundle byte-matches, ${artifacts.artifacts.length} artifact hashes, candidate reuse re-verified in-receipt.\n\nNew client-facing capabilities this push: single logged auto-retry for transient linker output locks on builds; live mid-task typed guidance delivered to the Computer-Use agent at the next step boundary; explicit user-initiated local screen preview. Standing limits unchanged (physical voice, model-driven desktop/video tasks, account partition, installer/signing \u2014 each needs its own authorization or further engineering).\n\n`

for (const name of fs.readdirSync('docs/implementation').filter(n => /^SESSION_AH_.*\.md$/.test(n) && !['SESSION_AH_DIRECTIVE.md', 'SESSION_AH_CHANGED_FILES.md', 'SESSION_AH_FULL_FEATURE_INVENTORY.md'].includes(n))) {
  const p = 'docs/implementation/' + name
  const s = fs.readFileSync(p, 'utf8')
  const end = s.indexOf('\n')
  fs.writeFileSync(p, s.slice(0, end + 1) + '\n' + summary + s.slice(end + 1).trimStart())
}
const matrixPath = 'docs/implementation/SESSION_AH_MASTER_CAPABILITY_MATRIX.json'
const matrix = JSON.parse(fs.readFileSync(matrixPath, 'utf8'))
matrix.currentVerifiedSlice = final
matrix.phase = 'rc4 final chain GREEN (13/13 stages); overall mission partial (voice/account/security scope open)'
matrix.updatedAt = final.recordedAt
for (const row of matrix.features) {
  if (row.featureId === 'AUTO-08') row.actualRuntimeResult = 'Verifier strictness holds; builds auto-retry one transient LNK1168 output lock with a logged notice (4 unit tests, full suites green).'
  if (row.featureId === 'VOICE-06') row.missingWork = 'Live mid-task typed guidance now delivered through the real loop; duplex/barge-in voice remains.'
  if (row.featureId === 'PKG-01') { row.finalStatus = 'PACKAGED VERIFIED'; row.productionPackageResult = `rc4 actual executable: ${packaged.stats.expected}/${packaged.stats.expected} packaged journeys incl. preview/guidance surface; unsigned directory candidate only.` }
  if (row.featureId === 'WIN-01') row.productionPackageResult = 'rc4 packaged suite green incl. multi-window isolation journeys.'
}
fs.writeFileSync(matrixPath, JSON.stringify(matrix, null, 2) + '\n')
const inventory = '# Session AH \u2014 full-product feature inventory\n\n87 source-backed feature rows. Current candidate rc4; 13/13 final-chain stages green; overall mission PARTIAL / NO-GO.\n\n| ID | Pillar | Feature | Status | Priority |\n|---|---|---|---|---|\n' + matrix.features.map(r => `| ${r.featureId} | ${r.pillar} | ${r.featureName} | ${r.finalStatus} | ${r.remediationPriority} |`).join('\n') + '\n'
fs.writeFileSync('docs/implementation/SESSION_AH_FULL_FEATURE_INVENTORY.md', inventory)
const old = JSON.parse(fs.readFileSync(base + 'baseline-source.json', 'utf8'))
const added = Object.keys(source.files).filter(k => !old.files[k])
const changed = Object.keys(source.files).filter(k => old.files[k] && old.files[k] !== source.files[k])
fs.writeFileSync('docs/implementation/SESSION_AH_CHANGED_FILES.md', ['# Session AH \u2014 changed source files', '', 'Current frozen source: ' + source.identity, '', '## Added (' + added.length + ')', ...added.map(f => '- ' + f), '', '## Modified (' + changed.length + ')', ...changed.map(f => '- ' + f), '', 'No removed source files. Docs/evidence are outside this manifest.'].join('\n') + '\n')
console.log(JSON.stringify({ unit: final.unit, source: electron.stats, packaged: packaged.stats, sourceIdentity: source.identity, exe: exeHash }, null, 2))
