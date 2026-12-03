/**
 * End-to-end proof that the newly exposed Office path does real work.
 *
 * This is not a unit test — it exercises the actual shipped modules through
 * their public entry points, writes real files to disk, reads them back, and
 * checks the bytes. It is the Tier A evidence for the claim "the agent can
 * produce a workbook and a chart", run on the user's machine.
 */
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { collectFormulas, readWorkbook, renderColumnChartPng, writeWorkbook } from '../packages/computer-use/src/spreadsheet.ts'

const out = 'C:/Users/SIDHU/AppData/Local/Temp/xlproof'
mkdirSync(out, { recursive: true })

// 1. Build a real .xlsx with numbers, text, and a header row.
const workbookPath = join(out, 'quarterly.xlsx')
const bytes = writeWorkbook([
  {
    name: 'Q3',
    headerRow: true,
    rows: [
      ['Region', 'Revenue', 'Units'],
      ['North', 124500, 830],
      ['South', 98750, 612],
      ['East', 152300, 1024],
      ['West', 76100, 455]
    ]
  }
])
writeFileSync(workbookPath, bytes)
const size = statSync(workbookPath).size
console.log(`wrote ${workbookPath} (${size} bytes)`)

// 2. Read it back and confirm the values survived the round trip.
const inspection = readWorkbook(readFileSync(workbookPath))
console.log(`read back: ok=${inspection.ok} sheets=[${inspection.sheetNames.join(', ')}] problems=${inspection.problems.length}`)

const sheet = inspection.sheets[0]
if (sheet === undefined) throw new Error('no sheet came back')
console.log(`sheet "${sheet.name}" is ${sheet.rowCount} rows x ${sheet.columnCount} columns`)

// 3. Assert specific cells. A workbook that round-trips but loses the numbers
//    is not a workbook, so the values themselves are checked, not just the shape.
const cell = (address) => {
  for (const row of sheet.rows) for (const c of row) if (c.address === address) return c
  return null
}
const checks = [
  ['A1', 'Region', 'text'],
  ['B2', '124500', 'number'],
  ['C5', '455', 'number']
]
let failed = 0
for (const [address, expected, kind] of checks) {
  const c = cell(address)
  const actual = c === null ? '(missing)' : c.text
  const numeric = c !== null && c.numeric !== null ? String(c.numeric) : '(none)'
  const got = kind === 'number' ? numeric : actual
  const pass = got === expected
  if (!pass) failed += 1
  console.log(`  ${pass ? 'PASS' : 'FAIL'} ${address} (${kind}) = ${got}${pass ? '' : ` expected ${expected}`}`)
}

// 4. Render a real chart PNG and confirm it is a valid PNG by its magic bytes.
const chartPath = join(out, 'revenue-chart.png')
const chart = renderColumnChartPng({
  values: [124500, 98750, 152300, 76100],
  labels: ['North', 'South', 'East', 'West'],
  width: 900,
  height: 480
})
writeFileSync(chartPath, chart.png)
const png = readFileSync(chartPath)
const isPng = png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47
console.log(`${isPng ? 'PASS' : 'FAIL'} chart ${chartPath} (${chart.width}x${chart.height}, ${png.length} bytes, PNG magic ${isPng ? 'valid' : 'INVALID'})`)
if (!isPng) failed += 1

// 5. The formula reader is part of the exposed surface; confirm it runs.
console.log(`formulas found: ${collectFormulas(inspection).length}`)

console.log(failed === 0 ? '\nRESULT: all checks passed' : `\nRESULT: ${failed} check(s) failed`)
process.exit(failed === 0 ? 0 : 1)
