import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

const base = path.resolve('docs/implementation/session-ab-evidence')
const final = path.join(base, process.argv[2] ?? 'final-attempt1')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const clean = text => text.replace(/\x1b\[[0-9;]*m/g, '')
const log = name => clean(fs.readFileSync(path.join(final, `${name}.log`), 'utf8'))
const commands = read(path.join(final, 'commands.json'))
const source = read(path.join(final, 'source-hashes.json'))
const artifactManifest = read(path.join(final, 'artifact-manifest.json'))
function suiteSummary(name) {
  const report = read(path.join(final, name + '.json'))
  const skipped = [], failed = [], attachments = []
  function walk(suite) {
    for (const child of suite.suites ?? []) walk(child)
    for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) {
      if (test.status === 'skipped') skipped.push({ file: spec.file, title: spec.title, annotations: test.annotations ?? [] })
      if (test.status === 'unexpected') failed.push({ file: spec.file, title: spec.title, errors: test.results.flatMap(result => result.errors ?? []) })
      for (const result of test.results ?? []) for (const attachment of result.attachments ?? []) {
        if (attachment.name === 'packaged-runtime-evidence' && attachment.body) attachments.push(JSON.parse(Buffer.from(attachment.body, 'base64').toString()))
      }
    }
  }
  walk(report)
  return { ...report.stats, skippedDetails: skipped, failedDetails: failed, runtimeEvidence: attachments }
}
const unit = log('unit')
const unitCounts = unit.match(/Tests\s+(\d+) passed\s*\|\s*(\d+) skipped\s*\((\d+)\)/)
const fileCounts = unit.match(/Test Files\s+(\d+) passed\s*\|\s*(\d+) skipped\s*\((\d+)\)/)
const unitDuration = unit.match(/Duration\s+([\d.]+)s/)
const redaction = log('redaction')
const redactionCounts = redaction.match(/scanned (\d+) shipped file\(s\) \((\d+) bytes\)/)
const perfDir = path.join(base, 'final-packaged-performance')
fs.mkdirSync(perfDir, { recursive: true })
for (const sourceFile of ['docs/perf/session-p-performance.json', 'docs/perf/session-p-soak.json', 'docs/perf/session-q-marketplace.json', 'docs/perf/session-q-soak-100.json', 'docs/perf/session-q-ai-typing.json', '.utim_tmp/perf/session-j.json']) {
  if (fs.existsSync(sourceFile)) fs.copyFileSync(sourceFile, path.join(perfDir, path.basename(sourceFile)), fs.constants.COPYFILE_EXCL)
}
const result = {
  session: 'AB', recordedAt: new Date().toISOString(), version: artifactManifest.version,
  environment: { platform: os.platform(), architecture: os.arch(), osRelease: os.release(), node: process.version, versions: Object.fromEntries(['electron', 'electron-builder', 'electron-vite', 'playwright', 'vitest', 'typescript', 'vite'].map(name => [name, read(`node_modules/${name}/package.json`).version])) },
  source: { count: source.count, identity: source.identity, scope: source.scope, freezeVerified: commands.find(command => command.name === 'verify-freeze')?.exit === 0 },
  commands,
  unit: { passed: Number(unitCounts?.[1]), skipped: Number(unitCounts?.[2]), total: Number(unitCounts?.[3]), filesPassed: Number(fileCounts?.[1]), filesSkipped: Number(fileCounts?.[2]), filesTotal: Number(fileCounts?.[3]), durationSeconds: Number(unitDuration?.[1]), skippedFileLines: unit.split('\n').filter(line => line.includes('↓') && line.includes('skipped')) },
  electron: suiteSummary('electron'), packaged: suiteSummary('packaged'),
  visual: { output: log('visual').trim(), baselineApprovals: 0 },
  redaction: { files: Number(redactionCounts?.[1]), bytes: Number(redactionCounts?.[2]), output: redaction.trim() },
  calibration: { verdict: 'INSUFFICIENT-EVIDENCE', scoredCases: 19, corpusTarget: 60, gatesEarned: false, output: log('calibration').trim() },
  prd: { output: log('prd').trim(), meaning: 'Structure only, not feature acceptance.' },
  packageScan: read(path.join(base, 'supply-chain-rc5/package-scan.json')),
  executable: read(path.join(base, 'executable-identity-rc5.json')),
  installer: read(path.join(base, 'installer-identity-rc5.json')),
  artifactManifest: { path: path.relative(process.cwd(), path.join(final, 'artifact-manifest.json')), sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(final, 'artifact-manifest.json'))).digest('hex'), files: artifactManifest.artifacts.length, allComparedBundlesIdentical: artifactManifest.packageContentsMatchFinalBuild, mismatchFiles: artifactManifest.mismatches },
  acceptanceMatrix: 'docs/implementation/session-ab-evidence/acceptance-matrix.json',
  attempts: 'docs/implementation/session-ab-evidence/attempt-history.md',
  limitations: ['Installer not executed; clean-machine/install/upgrade/uninstall blocked.', 'Unsigned, no publication or update-feed acceptance.', 'No live hosted-provider acceptance; controlled local fixtures only.', 'ONNX notice texts and full binary/transitive license/advisory review incomplete.', 'Source skips are real environment/package-only skips, not passes.', 'Fresh-profile startup is not cold OS startup; bounded soak is not multi-hour certification.', 'See 100-ID matrix for NOT TESTED/BLOCKED requirements.'],
  repositorySafety: 'No Git cleanup, staging, commit, push, backup replacement, SDK installation, global PATH/virtualization change, signing or publication performed. Pre-existing Git temp objects and release files retained.'
}
fs.writeFileSync(path.join(base, 'final-gates.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ unit: result.unit, electron: result.electron.expected, electronSkipped: result.electron.skipped, packaged: result.packaged.expected, packagedFailed: result.packaged.unexpected, freeze: result.source, bundlesMatch: result.artifactManifest.allComparedBundlesIdentical }, null, 2))
