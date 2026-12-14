// Inspect alternatives without installing packages or automatically downgrading users.
// Usage: node scripts/openvsx-version-review.mjs <qualification-output-dir>
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { valid, rcompare, satisfies, prerelease } from 'semver'

const dir = process.argv[2]
const { summary, results } = JSON.parse(readFileSync(join(dir, 'catalog.json'), 'utf8'))
const path = join(dir, 'version-review.json')
const saved = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
const reviews = saved?.snapshot === summary.firstPageAt && saved?.host === summary.version ? saved.reviews : {}
const candidates = results.filter(row => row.status !== 'metadata-match')
const pending = candidates.filter(row => {
  const saved = reviews[row.id]
  return !saved || saved.error || row.builds.some(build => build.version === saved.candidate?.version)
})
async function review(id, builds) {
  const url = new URL('https://open-vsx.org/api/-/query')
  url.search = new URLSearchParams({ extensionId:id, includeAllVersions:'true', size:'40' })
  const response = await fetch(url, { signal:AbortSignal.timeout(20000) })
  if (!response.ok) {
    if (response.status === 429) await wait(1000 * (Number(response.headers.get('retry-after')) || 30))
    throw Error('HTTP ' + response.status)
  }
  const { extensions, totalSize } = await response.json()
  const versions = extensions.filter(p => (p.namespace + '.' + p.name).toLowerCase() === id)
  if (!versions.length) throw Error('No matching registry record')
  const found = versions.filter(p =>
    [summary.target, 'universal'].includes(p.targetPlatform ?? 'universal') &&
    !builds.some(b => b.version === p.version) && valid(p.version) && !prerelease(p.version) && !p.preRelease && !p.deprecated &&
    p.downloadable !== false && p.files?.download && p.files.sha256 &&
    p.engines?.vscode?.trim() && satisfies(summary.version, p.engines.vscode)
  ).sort((a,b) => rcompare(a.version, b.version))[0]
  return { checked:versions.length, totalSize, candidate: found ? {
    version:found.version, engine:found.engines.vscode, platform:found.targetPlatform ?? 'universal'
  } : null }
}
async function worker() {
  while (pending.length) {
    const {id, builds} = pending.shift()
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { reviews[id] = await review(id, builds); break }
      catch (err) {
        if (attempt === 3) reviews[id] = {error:err.message}
        else await wait(attempt * 2000)
      }
    }
    writeFileSync(path, JSON.stringify({
      snapshot:summary.firstPageAt, host:summary.version,
      scope:'First 40 returned builds per flagged ID, excluding already indexed versions from suggestions. API/platform hints only. Check security, dependencies and API behavior before using older versions.',
      reviews
    }, null, 2) + '\n')
    if (Object.keys(reviews).length % 25 === 0) console.log('Reviewed', Object.keys(reviews).length)
    await wait(300)
  }
}
await Promise.all([worker(), worker()])
const rows = Object.values(reviews)
console.log({flags:candidates.length, reviewed:rows.length, candidates:rows.filter(r => r.candidate).length, errors:rows.filter(r => r.error).length})
if (rows.some(r => r.error)) process.exitCode = 1
