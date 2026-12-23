import { it, expect } from 'vitest'
import { buildDeckFromWorkbook } from './documents'
import { writeWorkbook, readWorkbook } from './spreadsheet'
import { inspectDeck } from './presentation'
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

it('reopens a three-sheet operations workbook and traces exported figures to all 12,000 input rows', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'sxclaw-workload-'))
  try {
    const workbook = join(folder, 'operations.xlsx')
    const deck = join(folder, 'report.pptx')
    const names = ['North', 'Central', 'South']
    const sheets = names.map((name, region) => ({
      name,
      headerRow: true,
      rows: [
        ['Batch', 'Completed', 'Returned'],
        ...Array.from({ length: 4000 }, (_, i) => ['Batch ' + (i + 1), (i % 100) + region, i % 5])
      ]
    }))
    await writeFile(workbook, writeWorkbook(sheets))
    const bytes = await readFile(workbook)
    const book = readWorkbook(bytes)
    expect(book.problems).toEqual([])
    expect(book.sheets.map((s) => s.rows.length)).toEqual([4001, 4001, 4001])
    const build = buildDeckFromWorkbook(
      bytes,
      { title: 'Regional operations', author: 'SXCLAW test', headlineColumns: ['Completed', 'Returned'] },
      'operations.xlsx'
    )
    for (const [region, name] of names.entries()) {
      const columns = build.digest.columns.filter((c) => c.sheet === name)
      expect(columns.find((c) => c.name === 'Completed')).toMatchObject({
        numericCount: 4000,
        sum: 198000 + region * 4000
      })
      expect(columns.find((c) => c.name === 'Returned')).toMatchObject({ numericCount: 4000, sum: 8000 })
    }
    expect(build.verification.checks.filter((check) => !check.passed)).toEqual([])
    expect(build.verification.untraceableFigures).toEqual([])
    await writeFile(deck, build.bytes)
    const reopened = inspectDeck(await readFile(deck))
    expect(reopened).toEqual(build.verification.inspection)
    console.log(
      '12000 rows',
      build.verification.checks.length,
      'checks',
      bytes.length,
      'XLSX bytes',
      build.bytes.length,
      'PPTX bytes'
    )
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}, 60000)
