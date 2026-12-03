import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const roots = ['apps', 'packages', 'services', 'tests', 'scripts']
const excluded = new Set(['node_modules', 'out', 'dist', '.git', 'test-results', 'playwright-report'])
const files = {}
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
function add(file) { files[file.replaceAll('\\', '/')] = sha256(fs.readFileSync(file)) }
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (excluded.has(entry.name) || entry.isSymbolicLink()) continue
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) walk(file)
    else if (entry.isFile()) add(file)
  }
}
for (const root of roots) walk(root)
for (const file of fs.readdirSync('.')) {
  if (/^(?:package(?:-lock)?\.json|electron.*\.(?:ts|yml)|playwright.*\.ts|vitest.*\.ts|tsconfig.*\.json|\.npmrc)$/.test(file)) add(file)
}
for (const file of ['build/windows/task-job.cs', 'build/icon.ico', 'build/icon.png', 'build/bundled/bundled-runtimes.json', 'build/bundled/node-v24.22.1-win-x64.zip']) if (fs.existsSync(file)) add(file)
const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
const identity = sha256(JSON.stringify(sorted))
if (process.argv[2] === '--verify') {
  const prior = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'))
  const changed = Object.keys(sorted).filter(file => prior.files[file] !== sorted[file])
  const removed = Object.keys(prior.files).filter(file => !sorted[file])
  console.log(JSON.stringify({ count: Object.keys(sorted).length, identity, expected: prior.identity, changed, removed }))
  if (identity !== prior.identity || changed.length || removed.length) process.exitCode = 1
} else {
  fs.writeFileSync(process.argv[2], JSON.stringify({ recordedAt: new Date().toISOString(), algorithm: 'sha256', scope: 'All regular source/test/script files under apps/packages/services/tests/scripts, root build/package/test configuration, icons and bundled runtime inputs; excludes node_modules/generated outputs/symlinks.', count: Object.keys(sorted).length, identity, files: sorted }, null, 2) + '\n', { flag: 'wx' })
  console.log(JSON.stringify({ count: Object.keys(sorted).length, identity }))
}
