import { describe, it, expect } from 'vitest'
import {
  readWorkbook,
  writeWorkbook,
  parseAddress,
  columnLetter,
  formatExcelSerialDate,
  detectTable,
  columnStats,
  collectFormulas,
  renderColumnChartPng,
  type Sheet,
  type SheetInput
} from './spreadsheet'
import {
  OpcPackage,
  buildRelationships,
  relsPathFor,
  REL_TYPES,
  CONTENT_TYPES,
  XML_DECLARATION
} from './ooxml'

// TEST-ONLY: fences spreadsheet.ts — the SPREADSHEET semantics layer (.xlsx
// cell/row/sheet reading + writing, A1 addressing, the Excel 1900 serial-date
// system, table/column analysis, and a pure-JS column-chart PNG) that sits ON
// TOP of the now-fenced ooxml.ts OPC container. Genuinely NEW dimension vs
// ooxml.test.ts (container/path/relationship mechanics) and vs xml-lite: this
// suite never re-asserts an ooxml or xml-lite primitive — it uses OpcPackage,
// buildRelationships, relsPathFor et al ONLY as a construction tool to craft
// .xlsx fixtures, and targets spreadsheet.ts's own emit/parse/format/aggregate
// logic. RULE-A: NO prior spreadsheet.test.ts; spreadsheet.ts is imported only
// by documents.ts/index.ts/orchestrator.ts as a LIVE collaborator, never fenced.
// Full transitive graph (node:zlib + fflate + pure xml-lite + node globals) is
// node-safe; no source change.

// Read the first sheet out of a workbook, failing loudly if none came back.
function firstSheet(bytes: Uint8Array): Sheet {
  const inspection = readWorkbook(bytes)
  const sheet = inspection.sheets[0]
  if (sheet === undefined) throw new Error('fixture produced no sheet')
  return sheet
}

// A concrete cell, past noUncheckedIndexedAccess — or a loud failure.
function cellAt(sheet: Sheet, rowIndex: number, columnIndex: number) {
  const cell = sheet.rows[rowIndex]?.[columnIndex]
  if (cell === undefined) throw new Error(`no cell at [${rowIndex}][${columnIndex}]`)
  return cell
}

// Assemble a valid single-sheet .xlsx around raw <sheetData> inner XML, using
// the ooxml OPC primitives purely as a fixture builder (never under assertion).
function xlsxFrom(sheetDataInner: string, sharedStrings: readonly string[] = []): Uint8Array {
  const pkg = new OpcPackage()
  pkg.addText('_rels/.rels', buildRelationships([{ id: 'rId1', type: REL_TYPES.officeDocument, target: 'xl/workbook.xml' }]), CONTENT_TYPES.rels)
  pkg.addText(
    'xl/workbook.xml',
    `${XML_DECLARATION}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    CONTENT_TYPES.workbook
  )
  pkg.addText(
    relsPathFor('xl/workbook.xml'),
    buildRelationships([{ id: 'rId1', type: REL_TYPES.worksheet, target: 'worksheets/sheet1.xml' }]),
    CONTENT_TYPES.rels
  )
  pkg.addText(
    'xl/worksheets/sheet1.xml',
    `${XML_DECLARATION}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetDataInner}</sheetData></worksheet>`,
    CONTENT_TYPES.worksheet
  )
  if (sharedStrings.length > 0) {
    pkg.addText(
      'xl/sharedStrings.xml',
      `${XML_DECLARATION}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sharedStrings.map((value) => `<si><t>${value}</t></si>`).join('')}</sst>`,
      CONTENT_TYPES.sharedStrings
    )
  }
  return pkg.serialize()
}

// A small, well-formed book: a text header row and two numeric data rows.
const DATA_BOOK: SheetInput = { name: 'Data', rows: [['Region', 'Sales'], ['North', 100], ['South', 200]], headerRow: true }
describe('parseAddress — A1 → column/row', () => {
  it('splits a plain cell reference', () => {
    expect(parseAddress('B7')).toEqual({ column: 2, row: 7 })
    expect(parseAddress('A1')).toEqual({ column: 1, row: 1 })
  })

  it('accumulates multi-letter columns in base-26', () => {
    expect(parseAddress('AA1')).toEqual({ column: 27, row: 1 })
    expect(parseAddress('ABC10')).toEqual({ column: 731, row: 10 })
  })

  it('trims surrounding whitespace and upper-cases letters', () => {
    expect(parseAddress('  c3 ')).toEqual({ column: 3, row: 3 })
    expect(parseAddress('b7')).toEqual({ column: 2, row: 7 })
  })

  it('rejects malformed references', () => {
    expect(parseAddress('7')).toBeNull()
    expect(parseAddress('B')).toBeNull()
    expect(parseAddress('B7B')).toBeNull()
    expect(parseAddress('AAAA1')).toBeNull()
    expect(parseAddress('A12345678')).toBeNull()
    expect(parseAddress('')).toBeNull()
  })
})

describe('columnLetter — column → A1 letters', () => {
  it('maps single and rolled-over columns', () => {
    expect(columnLetter(1)).toBe('A')
    expect(columnLetter(26)).toBe('Z')
    expect(columnLetter(27)).toBe('AA')
    expect(columnLetter(52)).toBe('AZ')
    expect(columnLetter(53)).toBe('BA')
    expect(columnLetter(702)).toBe('ZZ')
    expect(columnLetter(703)).toBe('AAA')
  })

  it('clamps non-positive and floors fractional columns', () => {
    expect(columnLetter(0)).toBe('A')
    expect(columnLetter(-5)).toBe('A')
    expect(columnLetter(2.9)).toBe('B')
  })

  it('round-trips against parseAddress', () => {
    for (const address of ['A1', 'Z9', 'AA1', 'ABC10']) {
      const parsed = parseAddress(address)
      expect(parsed).not.toBeNull()
      expect(columnLetter(parsed?.column ?? 0)).toBe(address.replace(/\d+$/u, ''))
    }
  })
})
describe('formatExcelSerialDate — 1900 date system + leap-year bug', () => {
  it('renders serials below the phantom leap day directly', () => {
    expect(formatExcelSerialDate(1)).toBe('1900-01-01')
    expect(formatExcelSerialDate(59)).toBe('1900-02-28')
  })

  it('subtracts a day from serials at or past 60 to absorb the fake 1900-02-29', () => {
    // 60 collapses onto 59's date; 61 lands on the real 1900-03-01.
    expect(formatExcelSerialDate(60)).toBe('1900-02-28')
    expect(formatExcelSerialDate(61)).toBe('1900-03-01')
  })

  it('renders a modern serial', () => {
    // 43831 is 2020-01-01 in Excel's serial calendar.
    expect(formatExcelSerialDate(43831)).toBe('2020-01-01')
  })

  it('returns empty string for non-finite input', () => {
    expect(formatExcelSerialDate(Number.NaN)).toBe('')
    expect(formatExcelSerialDate(Number.POSITIVE_INFINITY)).toBe('')
  })
})

describe('writeWorkbook — guards and byte shape', () => {
  it('refuses to write a book with no sheets', () => {
    expect(() => writeWorkbook([])).toThrow('Refusing to write a workbook with no sheets.')
  })

  it('emits a real ZIP container', () => {
    const bytes = writeWorkbook([DATA_BOOK])
    expect(Array.from(bytes.subarray(0, 2))).toEqual([0x50, 0x4b])
  })
})
describe('writeWorkbook → readWorkbook — value round-trip', () => {
  it('preserves sheet names, cell kinds, addresses and values', () => {
    const inspection = readWorkbook(writeWorkbook([DATA_BOOK]))
    expect(inspection.ok).toBe(true)
    expect(inspection.problems).toEqual([])
    expect(inspection.sheetNames).toEqual(['Data'])

    const sheet = inspection.sheets[0]
    expect(sheet?.name).toBe('Data')
    expect(sheet?.rowCount).toBe(3)
    expect(sheet?.columnCount).toBe(2)
    expect(sheet).toBeDefined()
    if (sheet === undefined) return

    const header = cellAt(sheet, 0, 0)
    expect(header.kind).toBe('text')
    expect(header.text).toBe('Region')
    expect(header.address).toBe('A1')
    expect(header.column).toBe(1)
    expect(header.row).toBe(1)

    const value = cellAt(sheet, 1, 1)
    expect(value.kind).toBe('number')
    expect(value.numeric).toBe(100)
    expect(value.address).toBe('B2')
    expect(cellAt(sheet, 2, 1).numeric).toBe(200)
  })

  it('round-trips booleans as TRUE/FALSE with 1/0 numerics', () => {
    const sheet = firstSheet(writeWorkbook([{ name: 'Flags', rows: [[true, false]] }]))
    const yes = cellAt(sheet, 0, 0)
    const no = cellAt(sheet, 0, 1)
    expect([yes.kind, yes.text, yes.numeric]).toEqual(['boolean', 'TRUE', 1])
    expect([no.kind, no.text, no.numeric]).toEqual(['boolean', 'FALSE', 0])
  })

  it('keeps every sheet in a multi-sheet book', () => {
    const inspection = readWorkbook(writeWorkbook([
      { name: 'One', rows: [['a', 1]] },
      { name: 'Two', rows: [['b', 2]] }
    ]))
    expect(inspection.sheetNames).toEqual(['One', 'Two'])
    expect(inspection.sheets.map((s) => s.name)).toEqual(['One', 'Two'])
  })
})
describe('readWorkbook — content problems never throw', () => {
  it('reports an unreadable (non-ZIP) package', () => {
    const inspection = readWorkbook(new Uint8Array([1, 2, 3, 4, 5]))
    expect(inspection.ok).toBe(false)
    expect(inspection.sheets).toEqual([])
    expect(inspection.problems[0]).toContain('Not a readable OPC/ZIP container')
  })

  it('reports a package with no xl/workbook.xml', () => {
    const pkg = new OpcPackage()
    pkg.addText('docProps/core.xml', '<core/>', CONTENT_TYPES.xml)
    const inspection = readWorkbook(pkg.serialize())
    expect(inspection.ok).toBe(false)
    expect(inspection.problems).toEqual(['xl/workbook.xml is missing — this is not a workbook.'])
  })
})

describe('readWorkbook — cell-kind decoding (hand-built fixtures)', () => {
  it('decodes a formula cell to its cached numeric result', () => {
    const sheet = firstSheet(xlsxFrom('<row r="1"><c r="A1"><f>SUM(B1:B2)</f><v>300</v></c></row>'))
    const cell = cellAt(sheet, 0, 0)
    expect(cell.kind).toBe('number')
    expect(cell.numeric).toBe(300)
    expect(cell.formula).toBe('SUM(B1:B2)')
  })

  it('decodes an error cell', () => {
    const cell = cellAt(firstSheet(xlsxFrom('<row r="1"><c r="A1" t="e"><v>#DIV/0!</v></c></row>')), 0, 0)
    expect(cell.kind).toBe('error')
    expect(cell.text).toBe('#DIV/0!')
    expect(cell.numeric).toBeNull()
  })

  it('decodes an inline string', () => {
    const cell = cellAt(firstSheet(xlsxFrom('<row r="1"><c r="A1" t="inlineStr"><is><t>Hi there</t></is></c></row>')), 0, 0)
    expect(cell.kind).toBe('text')
    expect(cell.text).toBe('Hi there')
  })

  it('decodes a shared-string reference and a formula-text result', () => {
    const shared = cellAt(firstSheet(xlsxFrom('<row r="1"><c r="A1" t="s"><v>0</v></c></row>', ['Hello'])), 0, 0)
    expect(shared.text).toBe('Hello')
    const str = cellAt(firstSheet(xlsxFrom('<row r="1"><c r="A1" t="str"><f>CONCAT()</f><v>joined</v></c></row>')), 0, 0)
    expect([str.kind, str.text, str.formula]).toEqual(['text', 'joined', 'CONCAT()'])
  })
})
describe('detectTable — find the header, address by name', () => {
  it('picks a text-dominant header row and the data below it', () => {
    const table = detectTable(firstSheet(writeWorkbook([DATA_BOOK])))
    expect(table).not.toBeNull()
    expect(table?.headerRow).toBe(0)
    expect(table?.columns.map((column) => column.name)).toEqual(['Region', 'Sales'])
    expect(table?.dataRows.length).toBe(2)
  })

  it('returns null when no row looks like a header', () => {
    // An all-numeric grid has no text-dominant, number-free row.
    expect(detectTable(firstSheet(writeWorkbook([{ name: 'Nums', rows: [[1, 2], [3, 4]] }])))).toBeNull()
  })

  it('honours maxHeaderSearchRows', () => {
    expect(detectTable(firstSheet(writeWorkbook([DATA_BOOK])), { maxHeaderSearchRows: 0 })).toBeNull()
  })
})

describe('columnStats — aggregate a numeric column', () => {
  it('sums, bounds, averages and computes first→last change', () => {
    const stats = columnStats(firstSheet(writeWorkbook([DATA_BOOK])), 0, 2, 'Sales')
    expect(stats).not.toBeNull()
    expect(stats?.numericCount).toBe(2)
    expect(stats?.sum).toBe(300)
    expect(stats?.min).toBe(100)
    expect(stats?.max).toBe(200)
    expect(stats?.mean).toBe(150)
    expect(stats?.changePercent).toBe(100)
  })

  it('returns null for a column with no numbers', () => {
    expect(columnStats(firstSheet(writeWorkbook([DATA_BOOK])), 0, 1, 'Region')).toBeNull()
  })

  it('leaves changePercent null when the first value is zero', () => {
    const sheet = firstSheet(writeWorkbook([{ name: 'Z', rows: [['Val'], [0], [50]], headerRow: true }]))
    const stats = columnStats(sheet, 0, 1, 'Val')
    expect(stats?.numericCount).toBe(2)
    expect(stats?.sum).toBe(50)
    expect(stats?.changePercent).toBeNull()
  })
})

describe('collectFormulas — every formula in the book', () => {
  it('finds formula cells across the workbook', () => {
    const inspection = readWorkbook(xlsxFrom('<row r="1"><c r="A1"><f>SUM(B1:B2)</f><v>300</v></c></row>'))
    expect(collectFormulas(inspection)).toEqual([{ sheet: 'S1', address: 'A1', formula: 'SUM(B1:B2)' }])
  })

  it('is empty for a formula-free book', () => {
    expect(collectFormulas(readWorkbook(writeWorkbook([DATA_BOOK])))).toEqual([])
  })
})
describe('renderColumnChartPng — a real, decodable PNG', () => {
  it('emits a PNG whose signature and IHDR match the returned size', () => {
    const chart = renderColumnChartPng({ values: [10, 20, 30], labels: ['a', 'b', 'c'], width: 200, height: 150 })
    expect(chart.width).toBe(200)
    expect(chart.height).toBe(150)
    expect(Array.from(chart.png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const view = new DataView(chart.png.buffer, chart.png.byteOffset, chart.png.byteLength)
    expect(view.getUint32(16, false)).toBe(200)
    expect(view.getUint32(20, false)).toBe(150)
  })

  it('clamps the canvas to a minimum of 120×90', () => {
    const chart = renderColumnChartPng({ values: [1], labels: [], width: 10, height: 10 })
    expect(chart.width).toBe(120)
    expect(chart.height).toBe(90)
  })

  it('handles an empty series without throwing', () => {
    const chart = renderColumnChartPng({ values: [], labels: [], width: 200, height: 150 })
    expect(Array.from(chart.png.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
    expect(chart.png.length).toBeGreaterThan(24)
  })

  it('accepts a custom accent colour', () => {
    const chart = renderColumnChartPng({ values: [5, 6], labels: ['x', 'y'], width: 160, height: 120, accent: [200, 40, 40] })
    expect(chart.width).toBe(160)
    expect(chart.height).toBe(120)
    expect(Array.from(chart.png.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
  })
})
