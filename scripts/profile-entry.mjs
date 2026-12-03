/**
 * One-off (Milestone 33): attribute renderer startup CPU time to source modules.
 *
 * Method: launch the real app, attach the Chrome DevTools Protocol profiler to the
 * renderer, RELOAD the page (so the entry chunk is parsed and evaluated under the
 * profiler), then aggregate self time per call-frame position and map each position
 * through the emitted source map to the original module. Sampling, not guessing.
 *
 * Caveat this script reports honestly: a reload is not a first load (the HTTP cache
 * and V8 code cache are warm), so absolute times are lower than a cold launch. The
 * RELATIVE share per module is the finding; absolute totals are not compared with
 * the startup measurements.
 */
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const root = resolve(import.meta.dirname, '..')

// --- minimal source-map (v3) reader: base64 VLQ, global mappings only ----------
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const decodeVlq = (text) => {
  const values = []
  let value = 0
  let shift = 0
  for (const character of text) {
    const digit = BASE64.indexOf(character)
    if (digit === -1) continue
    const hasContinuation = (digit & 32) !== 0
    value += (digit & 31) << shift
    if (hasContinuation) {
      shift += 5
      continue
    }
    const negative = (value & 1) === 1
    value >>>= 1
    values.push(negative ? -value : value)
    value = 0
    shift = 0
  }
  return values
}

/** Map of `line:column` (0-based, generated) -> original source index. */
const readMappings = (mapPath) => {
  const map = JSON.parse(readFileSync(mapPath, 'utf8'))
  const lines = []
  let sourceIndex = 0
  let originalLine = 0
  let originalColumn = 0
  for (const lineText of map.mappings.split(';')) {
    const segments = []
    let generatedColumn = 0
    if (lineText.length > 0) {
      for (const segmentText of lineText.split(',')) {
        if (segmentText.length === 0) continue
        const fields = decodeVlq(segmentText)
        generatedColumn += fields[0] ?? 0
        if (fields.length >= 4) {
          sourceIndex += fields[1] ?? 0
          originalLine += fields[2] ?? 0
          originalColumn += fields[3] ?? 0
          segments.push({ generatedColumn, sourceIndex, originalLine, originalColumn })
        } else {
          segments.push({ generatedColumn, sourceIndex: null, originalLine: null, originalColumn: null })
        }
      }
    }
    lines.push(segments)
  }
  return { sources: map.sources, lines }
}

// The entry chunk name is whatever the last build produced; find it by size.
const { readdirSync, statSync } = await import('node:fs')
const assets = join(root, 'out', 'renderer', 'assets')
const entryFile = readdirSync(assets)
  .filter((name) => /^index-.*\.js$/u.test(name))
  .map((name) => ({ name, bytes: statSync(join(assets, name)).size }))
  .sort((left, right) => left.bytes - right.bytes)
  .find((candidate) => candidate.bytes < 3_000_000)
if (entryFile === undefined) throw new Error('entry chunk not found')
const mapPath = join(assets, `${entryFile.name}.map`)
const { sources, lines } = readMappings(mapPath)

const profile = await (async () => {
  const profileDir = await mkdtemp(join(tmpdir(), 'sxclaw-profile-'))
  const app = await electron.launch({
    executablePath: join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: [`--user-data-dir=${profileDir}`, root],
    env: { ...process.env, OPENASSIST_E2E: '1' }
  })
  try {
    const page = await app.firstWindow({ timeout: 120_000 })
    await page.getByRole('button', { name: /continue offline/i }).waitFor({ state: 'visible', timeout: 120_000 })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 })
    await cdp.send('Profiler.start')
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.getByRole('button', { name: /continue offline/i }).waitFor({ state: 'visible', timeout: 60_000 })
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_500))
    const result = await cdp.send('Profiler.stop')
    return result.profile
  } finally {
    await app.close().catch(() => undefined)
    await rm(profileDir, { recursive: true, force: true }).catch(() => undefined)
  }
})()

const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
const selfByNode = new Map()
for (let index = 0; index < profile.samples.length; index += 1) {
  const nodeId = profile.samples[index]
  const delta = profile.timeDeltas[index] ?? 0
  selfByNode.set(nodeId, (selfByNode.get(nodeId) ?? 0) + delta / 1000)
}

const sourceFor = (lineNumber, columnNumber) => {
  const segments = lines[lineNumber]
  if (segments === undefined) return null
  let match = null
  for (const segment of segments) {
    if (segment.generatedColumn > columnNumber) break
    if (segment.sourceIndex !== null) match = segment
  }
  return match === null ? null : sources[match.sourceIndex] ?? null
}

const bySource = new Map()
let attributedTotal = 0
for (const [nodeId, ms] of selfByNode) {
  const node = nodes.get(nodeId)
  if (node === undefined) continue
  const frame = node.callFrame
  const url = frame.url ?? ''
  if (!url.includes(entryFile.name)) continue
  attributedTotal += ms
  const source = sourceFor(frame.lineNumber, frame.columnNumber) ?? `${entryFile.name} (unmapped)`
  bySource.set(source, (bySource.get(source) ?? 0) + ms)
}

const total = profile.timeDeltas.reduce((sum, delta) => sum + delta / 1000, 0)
// Persist the aggregation (not the raw multi-megabyte profile) next to the report.
const summary = {
  measuredAt: new Date().toISOString(),
  method: 'CDP Profiler (100 us sampling) over page.reload() of the production build; positions mapped through the emitted source map',
  caveat: 'A reload runs with warm HTTP/V8 caches, so absolute milliseconds are lower than a cold launch; the per-module SHARE is the finding.',
  entryChunk: entryFile.name,
  profiledTotalMs: Math.round(total),
  entryChunkSelfMs: Math.round(attributedTotal),
  sources: Object.fromEntries(
    [...bySource.entries()].sort((left, right) => right[1] - left[1]).slice(0, 30)
      .map(([source, ms]) => [source, Math.round(ms * 10) / 10])
  )
}
const { writeFileSync, mkdirSync } = await import('node:fs')
mkdirSync(join(root, 'docs', 'perf'), { recursive: true })
writeFileSync(join(root, 'docs', 'perf', 'cpu-profile-2026-10-29.json'), `${JSON.stringify(summary, null, 2)}
`, 'utf8')
console.log(`entry ${entryFile.name} · profiled ${total.toFixed(0)} ms total, ${attributedTotal.toFixed(0)} ms inside the entry chunk`)
console.log('--- top modules by self time inside the entry chunk (ms) ---')
for (const [source, ms] of [...bySource.entries()].sort((left, right) => right[1] - left[1]).slice(0, 22)) {
  const label = source.replace(/.*(node_modules|apps|packages)[/\\]/u, '$1/').slice(0, 96)
  console.log(ms.toFixed(1).padStart(7), label)
}
