import { describe, expect, it } from 'vitest'
import {
  buildAndVerifyDeck,
  buildDeckFromWorkbook,
  digestWorkbook,
  fillTableSlideFromSheet,
  planDeckFromWorkbook,
  type ColumnDigest,
  type DeckSpec,
  type Sheet,
  type WorkbookDigest
} from './documents'
import { readWorkbook, writeWorkbook } from './spreadsheet'

// documents.ts is the §46.16 workbook→deck PIPELINE (digest → plan → build →
// verify). These tests fence its OWN logic; presentation.ts (buildDeck /
// inspectDeck / findUntraceableFigures) and spreadsheet.ts (readWorkbook /
// detectTable / columnStats) are exercised only as live collaborators.

const Q3_ROWS: readonly (readonly (string | number)[])[] = [
  ['Month', 'Revenue', 'Costs'],
  ['Jan', 100, 40],
  ['Feb', 150, 45],
  ['Mar', 200, 50]
]

const SINGLE_BOOK = writeWorkbook([{ name: 'Q3', headerRow: true, rows: Q3_ROWS }])
const TWO_BOOK = writeWorkbook([
  { name: 'Q3', headerRow: true, rows: Q3_ROWS },
  { name: 'Raw', rows: [[1, 2], [3, 4]] }
])

function def<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what} to be defined`)
  return value
}
function firstSheet(book: Uint8Array): Sheet {
  return def(readWorkbook(book).sheets[0], 'first sheet')
}
function digestOf(book: Uint8Array, source: string): WorkbookDigest {
  return digestWorkbook(readWorkbook(book), source)
}
function columnNamed(digest: WorkbookDigest, name: string): ColumnDigest {
  return def(digest.columns.find((column) => column.name === name), `column ${name}`)
}
function slideTitles(spec: DeckSpec): readonly string[] {
  return spec.slides.map((slide) => slide.title)
}

const Q3_DIGEST = digestOf(SINGLE_BOOK, 'Q3.xlsx')
describe('digestWorkbook', () => {
  it('passes the source label, sheet names, and problems array straight through', () => {
    const inspection = readWorkbook(TWO_BOOK)
    const digest = digestWorkbook(inspection, 'report.xlsx')
    expect(digest.source).toBe('report.xlsx')
    expect(digest.sheetNames).toEqual(['Q3', 'Raw'])
    expect(digest.problems).toBe(inspection.problems)
  })

  it('summarises the table sheet with a 1-based header row and data-row count', () => {
    const digest = digestOf(TWO_BOOK, 'report.xlsx')
    expect(def(digest.sheets[0], 'Q3 sheet')).toEqual({
      name: 'Q3',
      rowCount: 4,
      columnCount: 3,
      headerRow: 1,
      columns: ['Month', 'Revenue', 'Costs'],
      dataRowCount: 3
    })
  })

  it('marks a sheet with no detectable table as headerless', () => {
    const raw = def(digestOf(TWO_BOOK, 'x').sheets[1], 'Raw sheet')
    expect(raw.name).toBe('Raw')
    expect(raw.headerRow).toBeNull()
    expect(raw.columns).toEqual([])
    expect(raw.dataRowCount).toBe(0)
  })

  it('aggregates each numeric column with an A1 range and skips text columns', () => {
    const digest = digestOf(TWO_BOOK, 'x')
    expect(digest.columns.map((column) => column.name)).toEqual(['Revenue', 'Costs'])
    expect(columnNamed(digest, 'Revenue')).toEqual({
      sheet: 'Q3', name: 'Revenue', column: 2, range: 'Q3!B2:B4',
      numericCount: 3, sum: 450, min: 100, max: 200, mean: 150, changePercent: 100
    })
    expect(columnNamed(digest, 'Costs').range).toBe('Q3!C2:C4')
    expect(columnNamed(digest, 'Costs').changePercent).toBe(25)
    expect(digest.columns.find((column) => column.name === 'Month')).toBeUndefined()
  })
})
describe('planDeckFromWorkbook', () => {
  const plan = planDeckFromWorkbook(Q3_DIGEST, { title: 'Q3 Review', author: 'Ada Lovelace' })

  it('throws when the digest has no numeric columns', () => {
    const empty: WorkbookDigest = {
      source: 'empty.xlsx',
      sheetNames: ['S'],
      sheets: [{ name: 'S', rowCount: 1, columnCount: 1, headerRow: null, columns: [], dataRowCount: 0 }],
      columns: [],
      problems: []
    }
    expect(() => planDeckFromWorkbook(empty, { title: 'T', author: 'A' })).toThrow(/no numeric columns/)
  })

  it('builds the fixed narrative arc, largest mover first', () => {
    expect(plan.spec.title).toBe('Q3 Review')
    expect(plan.spec.author).toBe('Ada Lovelace')
    expect(slideTitles(plan.spec)).toEqual([
      'Q3 Review', 'Headline numbers', 'What changed', 'Metric: Revenue', 'Metric: Costs', 'Sources'
    ])
    expect(plan.narrative.length).toBe(6)
    expect(plan.notes.some((note) => note.includes('left out'))).toBe(true)
    expect(def(plan.spec.slides[0], 'title slide').bullets).toEqual([
      '3 data rows across 1 sheet', '2 metrics analysed'
    ])
  })

  it('cites SUM ranges and describes each column on the headline slide', () => {
    const headline = def(plan.spec.slides[1], 'headline slide')
    expect(headline.metrics).toEqual([
      { label: 'Revenue', value: '450' }, { label: 'Costs', value: '135' }
    ])
    expect(headline.bullets).toEqual([
      'Revenue: total 450, up 100%', 'Costs: total 135, up 25%'
    ])
    expect(headline.provenance).toEqual([
      { label: 'Revenue', value: '450', source: 'SUM(Q3!B2:B4)' },
      { label: 'Costs', value: '135', source: 'SUM(Q3!C2:C4)' }
    ])
  })
  it('summarises first-to-last movement on the change slide', () => {
    const change = def(plan.spec.slides[2], 'change slide')
    expect(change.metrics).toEqual([
      { label: 'Revenue', value: '+100%' }, { label: 'Costs', value: '+25%' }
    ])
    expect(change.bullets).toEqual([
      'Revenue: up 100% first-to-last (Q3!B2:B4)', 'Costs: up 25% first-to-last (Q3!C2:C4)'
    ])
  })

  it('closes with a flagged, tabulated source appendix', () => {
    const sources = def(plan.spec.slides[plan.spec.slides.length - 1], 'appendix slide')
    expect(sources.title).toBe('Sources')
    expect(sources.isSourceAppendix).toBe(true)
    expect(sources.table?.rows).toEqual([
      [{ text: 'Revenue' }, { text: '450' }, { text: 'Q3!B2:B4' }],
      [{ text: 'Costs' }, { text: '135' }, { text: 'Q3!C2:C4' }]
    ])
    expect(sources.provenance).toEqual([
      { label: 'Revenue', value: '450', source: 'Q3!B2:B4' },
      { label: 'Costs', value: '135', source: 'Q3!C2:C4' }
    ])
  })

  it('promotes requested headline columns ahead of significance order', () => {
    const requested = planDeckFromWorkbook(Q3_DIGEST, { title: 'T', author: 'A', headlineColumns: ['costs'] })
    expect(def(requested.spec.slides[1], 'headline').metrics?.[0]).toEqual({ label: 'Costs', value: '135' })
    expect(slideTitles(requested.spec)).toContain('Metric: Costs')
  })

  it('notes a requested metric that is not in the workbook', () => {
    const missing = planDeckFromWorkbook(Q3_DIGEST, { title: 'T', author: 'A', headlineColumns: ['Profit'] })
    expect(missing.notes).toContain('Requested metric "profit" was not found in the workbook.')
  })

  it('always appends the source slide even when the slide budget is tight', () => {
    const tight = planDeckFromWorkbook(Q3_DIGEST, { title: 'T', author: 'A', maxSlides: 3 })
    expect(slideTitles(tight.spec)).toEqual(['T', 'Headline numbers', 'What changed', 'Sources'])
    expect(tight.notes.some((note) => note.includes('left out'))).toBe(false)
  })

  it('labels the subtitle for a board audience', () => {
    const board = planDeckFromWorkbook(Q3_DIGEST, { title: 'T', author: 'A', audience: 'board' })
    expect(def(board.spec.slides[0], 'title').subtitle).toBe('Board review · prepared from Q3.xlsx')
  })
})
describe('formatValue (exercised through headline metrics)', () => {
  it('renders millions with an M suffix', () => {
    const book = writeWorkbook([{ name: 'Big', headerRow: true, rows: [['Label', 'Amount'], ['a', 1_000_000], ['b', 1_500_000]] }])
    const plan = planDeckFromWorkbook(digestOf(book, 'big.xlsx'), { title: 'T', author: 'A' })
    expect(def(plan.spec.slides[1], 'headline').metrics).toEqual([{ label: 'Amount', value: '2.50M' }])
  })

  it('renders large thousands with a K suffix', () => {
    const book = writeWorkbook([{ name: 'K', headerRow: true, rows: [['L', 'V'], ['a', 12_000], ['b', 13_000]] }])
    const plan = planDeckFromWorkbook(digestOf(book, 'k.xlsx'), { title: 'T', author: 'A' })
    expect(def(plan.spec.slides[1], 'headline').metrics).toEqual([{ label: 'V', value: '25.0K' }])
  })
})

describe('fillTableSlideFromSheet', () => {
  it('builds a detail slide with real rows and per-cell provenance, excluding text cells', () => {
    const slide = fillTableSlideFromSheet(firstSheet(SINGLE_BOOK))
    expect(slide).not.toBeNull()
    const filled = def(slide ?? undefined, 'detail slide')
    expect(filled.title).toBe('Detail: Q3')
    expect(filled.subtitle).toBe('3 rows · showing 3 from row 2')
    expect(filled.table?.headers).toEqual(['Month', 'Revenue', 'Costs'])
    expect(filled.table?.rows).toEqual([
      [{ text: 'Jan' }, { text: '100' }, { text: '40' }],
      [{ text: 'Feb' }, { text: '150' }, { text: '45' }],
      [{ text: 'Mar' }, { text: '200' }, { text: '50' }]
    ])
    expect(filled.provenance?.length).toBe(6)
    expect(filled.provenance).toContainEqual({ label: 'Revenue B2', value: '100', source: 'Q3!B2' })
    expect(filled.provenance?.some((entry) => entry.label.startsWith('Month'))).toBe(false)
  })

  it('honours the row limit and updates the subtitle', () => {
    const filled = def(fillTableSlideFromSheet(firstSheet(SINGLE_BOOK), 6, 2) ?? undefined, 'row-limited slide')
    expect(filled.table?.rows.length).toBe(2)
    expect(filled.subtitle).toBe('3 rows · showing 2 from row 2')
    expect(filled.provenance?.length).toBe(4)
  })

  it('honours the column limit and drops text-only columns from provenance', () => {
    const filled = def(fillTableSlideFromSheet(firstSheet(SINGLE_BOOK), 2, 12) ?? undefined, 'col-limited slide')
    expect(filled.table?.headers).toEqual(['Month', 'Revenue'])
    expect(filled.provenance?.length).toBe(3)
    expect(filled.provenance?.every((entry) => entry.source.startsWith('Q3!B'))).toBe(true)
  })

  it('returns null for a sheet with no detectable table', () => {
    const rawSheet = def(readWorkbook(TWO_BOOK).sheets[1], 'Raw sheet')
    expect(fillTableSlideFromSheet(rawSheet)).toBeNull()
  })
})
const TIER_A_SPEC: DeckSpec = {
  title: 'Mini',
  author: 'A',
  slides: [{
    title: 'Only slide',
    metrics: [{ label: 'Sales', value: '42' }],
    provenance: [{ label: 'Sales', value: '42', source: 'Q3!B2' }]
  }]
}

describe('buildAndVerifyDeck', () => {
  it('assigns tier A and passes every check for a fully-traceable deck', () => {
    const result = buildAndVerifyDeck(TIER_A_SPEC)
    expect(result.bytes[0]).toBe(0x50)
    expect(result.bytes[1]).toBe(0x4b)
    expect(result.verification.tier).toBe('A')
    expect(result.verification.passed).toBe(true)
    expect(result.verification.untraceableFigures).toEqual([])
    expect(result.verification.inspection.slideCount).toBe(1)
  })

  it('runs the six §46.16 checks by name and passes them all here', () => {
    const result = buildAndVerifyDeck(TIER_A_SPEC)
    expect(result.verification.checks.map((check) => check.name)).toEqual([
      'package parses',
      'slide count matches',
      'every slide has a title',
      'every figure is traceable',
      'no shape overflows the canvas',
      'no shape sits off-canvas'
    ])
    expect(result.verification.checks.every((check) => check.passed)).toBe(true)
  })

  it('drops to tier B when a reported figure has no provenance', () => {
    const spec: DeckSpec = { title: 'Gap', author: 'A', slides: [{ title: 'S', metrics: [{ label: 'Mystery', value: '999' }] }] }
    const result = buildAndVerifyDeck(spec)
    expect(result.verification.tier).toBe('B')
    expect(result.verification.passed).toBe(false)
    expect(result.verification.untraceableFigures.length).toBeGreaterThan(0)
    const traceCheck = def(result.verification.checks.find((check) => check.name === 'every figure is traceable'), 'trace check')
    expect(traceCheck.passed).toBe(false)
  })

  it('writes a report naming the tier and each check result', () => {
    const result = buildAndVerifyDeck(TIER_A_SPEC)
    expect(result.report).toContain('Deck: Mini')
    expect(result.report).toContain('Evidence tier: A')
    expect(result.report).toContain('PASS  every figure is traceable')
  })
})
describe('buildDeckFromWorkbook', () => {
  it('runs the whole pipeline and returns a consistent digest, plan, and artifact', () => {
    const result = buildDeckFromWorkbook(TWO_BOOK, { title: 'Q3 Review', author: 'Ada' }, 'report.xlsx')
    expect(result.digest.source).toBe('report.xlsx')
    expect(result.digest.columns.map((column) => column.name)).toEqual(['Revenue', 'Costs'])
    expect(result.plan.spec.slides.length).toBe(result.verification.inspection.slideCount)
    expect(result.bytes[0]).toBe(0x50)
    expect(['A', 'B']).toContain(result.verification.tier)
    expect(result.verification.inspection.slideCount).toBeGreaterThan(0)
    expect(result.report).toContain('Q3 Review')
  })

  it('exposes the plan narrative on the result', () => {
    const result = buildDeckFromWorkbook(SINGLE_BOOK, { title: 'Q3 Review', author: 'Ada' }, 'Q3.xlsx')
    expect(result.narrative).toEqual(result.plan.narrative)
    expect(result.narrative.length).toBeGreaterThan(0)
  })

  it('throws when the workbook bytes cannot be read', () => {
    expect(() => buildDeckFromWorkbook(new Uint8Array([1, 2, 3, 4]), { title: 'T', author: 'A' })).toThrow(/could not be read/)
  })

  it('throws when a readable workbook has no numeric columns', () => {
    const textOnly = writeWorkbook([{ name: 'T', headerRow: true, rows: [['a', 'b'], ['c', 'd']] }])
    expect(() => buildDeckFromWorkbook(textOnly, { title: 'T', author: 'A' })).toThrow(/no numeric columns/)
  })
})
