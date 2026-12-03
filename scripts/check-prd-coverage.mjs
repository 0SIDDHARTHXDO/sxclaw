import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// Structural coverage only: this NEVER certifies feature completion or test evidence.
const root = resolve(import.meta.dirname, '..')
const document = await readFile(resolve(root, 'docs/arreui-coverage.md'), 'utf8')
const expected = [
  ...Array.from({ length: 43 }, (_, i) => `A${i}`),
  ...Array.from({ length: 26 }, (_, i) => `AI${i + 1}`),
  'API',
  ...Array.from({ length: 28 }, (_, i) => `E${i + 1}`),
  ...Array.from({ length: 15 }, (_, i) => `F${i + 1}`)
]
const allowed = new Set(['working', 'partial', 'missing', 'unverified', 'external-blocked'])
const rows = new Map()
const errors = []
for (const match of document.matchAll(/^\| \*\*((?:AI|A|E|F)\d+|API)(?=[\s/]|\.\d+–)[^|]*\| ([a-z-]+) \| ([^\n]+) \| ([^\n]+) \|$/gm)) {
  const [, id, status, owner, acceptance] = match
  if (rows.has(id)) errors.push(`Duplicate requirement row: ${id}`)
  if (!allowed.has(status)) errors.push(`Unknown status: ${id} = ${status}`)
  if (owner.trim().length === 0 || acceptance.trim().length === 0) errors.push(`Missing owner/acceptance: ${id}`)
  rows.set(id, status)
}
for (const id of expected) if (!rows.has(id)) errors.push(`Missing requirement row: ${id}`)
for (const id of rows.keys()) if (!expected.includes(id)) errors.push(`Unexpected requirement row: ${id}`)
for (const part of ['B', 'C']) {
  const match = document.match(new RegExp(`\\*\\*${part} roll-up: ([a-z-]+)\\.\\*\\*`))
  if (!match || !allowed.has(match[1])) errors.push(`Missing Part ${part} roll-up`)
  else rows.set(part, match[1])
}
const backlog = [...document.matchAll(/^### (\d+)\. P[012]/gm)].map((match) => Number(match[1]))
if (backlog.length !== 30 || backlog.some((id, index) => id !== index + 1)) errors.push('Backlog must retain items 1–30 in order; split work within these tracked areas.')
if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else {
  const counts = Object.fromEntries([...allowed].map((status) => [status, [...rows.values()].filter((value) => value === status).length]))
  console.log(`PRD coverage structure: OK — ${rows.size} section groups, ${backlog.length} backlog areas.`)
  console.log(JSON.stringify(counts))
  console.log('This validates traceability structure only, NOT implemented features or acceptance evidence.')
}
