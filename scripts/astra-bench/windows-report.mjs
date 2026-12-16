// Validate both sides before computing a median. Accept Playwright's list
// reporter redirected by Windows PowerShell (UTF-16LE) or modern shells.
import {readFileSync, writeFileSync} from 'node:fs'

const [log, output, mode] = process.argv.slice(2)
const followup = mode === '--sxclaw-only'
const products = followup ? ['SXCLAW'] : ['VisualStudio', 'SXCLAW']
if (!log) throw Error('Usage: node windows-report.mjs <test log> [samples.json]')
const bytes = readFileSync(log)
const lines = bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8')
  .replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/)
const rows = lines.filter(line => line.startsWith('Windows build sample '))
  .map(line => JSON.parse(line.slice('Windows build sample '.length)))
const count = products.length * 5
if (rows.length !== count * 2 || !lines.some(line => line.trimStart().startsWith(count + ' passed ('))) {
  throw Error('Expected a complete five-round run with every build test passing')
}
const results = []
for (const product of products) {
  for (const incremental of [false, true]) {
    const group = rows.filter(row => row.product === product && row.incremental === incremental)
    if (group.map(row => row.round).sort().join() !== '1,2,3,4,5') throw Error('Invalid or duplicate rounds')
    if (!group.every(row => Number.isSafeInteger(row.elapsed) && row.elapsed > 0 &&
        row.actual === (incremental ? '32641' : '32640') && typeof row.forcedClose === 'boolean')) {
      throw Error('Invalid time, output or process cleanup record')
    }
    const times = group.map(row => row.elapsed).sort((a,b) => a-b)
    const breakdown = {}
    if (followup) {
      for (const key of ['appReadyMs','workspaceMs','startTaskMs','buildMs']) {
        const values = group.map(row => row.phases?.[key])
        if (!values.every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Missing phase times')
        breakdown[key] = values.sort((a,b) => a-b)[2]
      }
    }
    results.push({ product, incremental, minMs:times[0], medianMs:times[2], maxMs:times[4], ...breakdown,
      forcedClose:group.filter(row => row.forcedClose).length })
  }
}
console.table(results)
if (output) writeFileSync(output, JSON.stringify({results,rows}, null, 2) + '\n')
