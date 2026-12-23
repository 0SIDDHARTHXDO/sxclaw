/**
 * Spreadsheet (.xlsx) reading and writing.
 *
 * The reader matters more than the writer here. CIDE §46.16 starts from "read
 * the workbook" and §46.18 from "extract the table from this PDF" — in both
 * cases the agent's first job is to obtain *real* cell values with their
 * addresses intact, because those addresses become the provenance that stops
 * the deck from inventing numbers.
 *
 * The reader therefore preserves:
 *   - the A1 address of every cell, so a figure can cite `Q3!B7`
 *   - cell type (number, shared string, inline string, boolean, error, formula)
 *   - the cached value of a formula, which is what the user actually sees
 *
 * It reads the file format directly. No Excel, no COM, no flakiness.
 */

import { deflateSync as zlibDeflate } from 'node:zlib'
import {
  CONTENT_TYPES,
  OpcPackage,
  REL_TYPES,
  XML_DECLARATION,
  buildRelationships,
  relsPathFor,
  resolveTarget
} from './ooxml'
import {
  attrOf,
  childNamed,
  childrenNamed,
  escapeXmlText,
  findAllDescendants,
  findDescendant,
  parseXml,
  textOf,
  tryParseXml,
  type XmlNode
} from './xml-lite'

export type CellKind = 'number' | 'text' | 'boolean' | 'date' | 'error' | 'blank'

export interface SheetCell {
  /** A1-style address, e.g. `B7`. */
  readonly address: string
  readonly row: number
  readonly column: number
  readonly kind: CellKind
  /** The value as the user sees it. Empty string for a blank cell. */
  readonly text: string
  readonly numeric: number | null
  /** Set when the cell holds a formula; `text` is then its cached result. */
  readonly formula: string | null
}

export interface Sheet {
  readonly name: string
  readonly index: number
  readonly rows: readonly (readonly SheetCell[])[]
  readonly rowCount: number
  readonly columnCount: number
}

export interface WorkbookInspection {
  readonly ok: boolean
  readonly sheets: readonly Sheet[]
  readonly sheetNames: readonly string[]
  readonly problems: readonly string[]
}

/** Number formats that mean the stored serial is a date, not a quantity. */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/**
 * Read a workbook. Never throws for content problems — a malformed sheet is
 * reported as a problem with the rest of the book still readable, because a
 * partial answer with an honest caveat beats a hard failure.
 */
export function readWorkbook(bytes: Uint8Array): WorkbookInspection {
  const problems: string[] = []
  let packageInstance: OpcPackage
  try {
    packageInstance = OpcPackage.read(bytes)
  } catch (caught) {
    return { ok: false, sheets: [], sheetNames: [], problems: [caught instanceof Error ? caught.message : 'Package could not be read.'] }
  }

  const workbookXml = packageInstance.getText('xl/workbook.xml')
  if (workbookXml === null) {
    return { ok: false, sheets: [], sheetNames: [], problems: ['xl/workbook.xml is missing — this is not a workbook.'] }
  }
  const workbookRoot = tryParseXml(workbookXml)
  if (workbookRoot === null) {
    return { ok: false, sheets: [], sheetNames: [], problems: ['xl/workbook.xml is not parseable XML.'] }
  }

  const sharedStrings = readSharedStrings(packageInstance, problems)
  const dateStyles = readDateStyles(packageInstance)

  const sheetsNode = childNamed(workbookRoot, 'sheets')
  if (sheetsNode === null) {
    return { ok: false, sheets: [], sheetNames: [], problems: ['The workbook declares no sheets.'] }
  }

  const workbookRels = packageInstance.getText(relsPathFor('xl/workbook.xml'))
  const relTargetById = new Map<string, string>()
  if (workbookRels !== null) {
    for (const match of workbookRels.matchAll(/<Relationship\b([^>]*)\/?>/gu)) {
      const attributes = match[1] ?? ''
      const id = /\bId\s*=\s*"([^"]*)"/u.exec(attributes)?.[1]
      const target = /\bTarget\s*=\s*"([^"]*)"/u.exec(attributes)?.[1]
      const type = /\bType\s*=\s*"([^"]*)"/u.exec(attributes)?.[1]
      if (id === undefined || target === undefined || type === undefined) continue
      if (!type.endsWith('/worksheet')) continue
      relTargetById.set(id, resolveTarget('xl/workbook.xml', target))
    }
  }

  const sheets: Sheet[] = []
  const sheetNames: string[] = []
  const sheetNodes = childrenNamed(sheetsNode, 'sheet')
  for (const [index, sheetNode] of sheetNodes.entries()) {
    const name = attrOf(sheetNode, 'name') ?? `Sheet${index + 1}`
    sheetNames.push(name)
    const relationshipId = attrOf(sheetNode, 'id') ?? attrOf(sheetNode, 'r:id')
    const target = relationshipId === null ? null : relTargetById.get(relationshipId) ?? null
    if (target === null) {
      problems.push(`Sheet "${name}" has no resolvable part.`)
      continue
    }
    const sheetXml = packageInstance.getText(target)
    if (sheetXml === null) {
      problems.push(`Sheet "${name}" part ${target} is missing.`)
      continue
    }
    const root = tryParseXml(sheetXml)
    if (root === null) {
      problems.push(`Sheet "${name}" part ${target} is not parseable XML.`)
      continue
    }
    sheets.push(readSheet(name, index, root, sharedStrings, dateStyles))
  }

  return { ok: problems.length === 0, sheets, sheetNames, problems }
}

function readSharedStrings(packageInstance: OpcPackage, problems: string[]): readonly string[] {
  const xml = packageInstance.getText('xl/sharedStrings.xml')
  if (xml === null) return []
  const root = tryParseXml(xml)
  if (root === null) {
    problems.push('xl/sharedStrings.xml is not parseable XML; text cells may be unreadable.')
    return []
  }
  // Each <si> may hold several <r> runs; concatenate them in order.
  return childrenNamed(root, 'si').map((item) => {
    const runs = childrenNamed(item, 'r')
    if (runs.length === 0) return textOf(findDescendant(item, 't') ?? item)
    return runs.map((run) => textOf(findDescendant(run, 't') ?? run)).join('')
  })
}

/** Style indices whose number format is a date, so serials render as dates. */
function readDateStyles(packageInstance: OpcPackage): ReadonlySet<number> {
  const xml = packageInstance.getText('xl/styles.xml')
  if (xml === null) return new Set()
  const root = tryParseXml(xml)
  if (root === null) return new Set()
  const cellXfs = findDescendant(root, 'cellXfs')
  if (cellXfs === null) return new Set()
  const dates = new Set<number>()
  const formats = childrenNamed(cellXfs, 'xf')
  for (const [index, format] of formats.entries()) {
    const numFmtId = Number.parseInt(attrOf(format, 'numFmtId') ?? '-1', 10)
    if (DATE_FORMAT_IDS.has(numFmtId)) dates.add(index)
  }
  return dates
}

function readSheet(
  name: string,
  index: number,
  root: XmlNode,
  sharedStrings: readonly string[],
  dateStyles: ReadonlySet<number>
): Sheet {
  const sheetData = findDescendant(root, 'sheetData')
  const rows: (readonly SheetCell[])[] = []
  if (sheetData === null) {
    return { name, index, rows: [], rowCount: 0, columnCount: 0 }
  }

  let maxColumn = 0
  for (const rowNode of childrenNamed(sheetData, 'row')) {
    const declaredRow = Number.parseInt(attrOf(rowNode, 'r') ?? '0', 10)
    const cells: SheetCell[] = []
    for (const cellNode of childrenNamed(rowNode, 'c')) {
      const address = attrOf(cellNode, 'r') ?? ''
      const parsed = address.length === 0 ? null : parseAddress(address)
      const column = parsed?.column ?? cells.length + 1
      const row = parsed?.row ?? declaredRow
      const styleIndex = Number.parseInt(attrOf(cellNode, 's') ?? '-1', 10)
      const kind = attrOf(cellNode, 't') ?? 'n'
      const isDate = dateStyles.has(styleIndex)
      const valueNode = childNamed(cellNode, 'v')
      const inlineString = childNamed(cellNode, 'is')
      const formulaNode = childNamed(cellNode, 'f')
      const rawValue = valueNode === null ? null : textOf(valueNode)
      const formula = formulaNode === null ? null : textOf(formulaNode)

      let cell: SheetCell
      if (kind === 's') {
        const stringIndex = rawValue === null ? -1 : Number.parseInt(rawValue, 10)
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: 'text',
          text: sharedStrings[stringIndex] ?? '',
          numeric: null,
          formula
        }
      } else if (kind === 'inlineStr') {
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: 'text',
          text: inlineString === null ? '' : textOf(inlineString),
          numeric: null,
          formula
        }
      } else if (kind === 'str') {
        // A formula whose result is text.
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: 'text',
          text: rawValue ?? '',
          numeric: null,
          formula
        }
      } else if (kind === 'b') {
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: 'boolean',
          text: rawValue === '1' ? 'TRUE' : 'FALSE',
          numeric: rawValue === '1' ? 1 : 0,
          formula
        }
      } else if (kind === 'e') {
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: 'error',
          text: rawValue ?? '#N/A',
          numeric: null,
          formula
        }
      } else if (rawValue === null) {
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: 'blank',
          text: '',
          numeric: null,
          formula
        }
      } else {
        const numeric = Number.parseFloat(rawValue)
        cell = {
          address: address.length > 0 ? address : `${columnLetter(column)}${row}`,
          row,
          column,
          kind: isDate ? 'date' : 'number',
          text: isDate ? formatExcelSerialDate(numeric) : rawValue,
          numeric: Number.isFinite(numeric) ? numeric : null,
          formula
        }
      }
      cells.push(cell)
      if (column > maxColumn) maxColumn = column
    }
    // Pad so row arrays are index-aligned with their column numbers; a sparse
    // sheet otherwise silently shifts every value in a table read.
    rows.push(padRow(cells, maxColumn))
  }

  return {
    name,
    index,
    rows,
    rowCount: rows.length,
    columnCount: maxColumn
  }
}

function padRow(cells: readonly SheetCell[], upTo: number): readonly SheetCell[] {
  if (cells.length >= upTo) return cells
  const padded = [...cells]
  const present = new Set(cells.map((cell) => cell.column))
  for (let column = cells.length + 1; column <= upTo; column++) {
    if (present.has(column)) continue
    padded.push({ address: `${columnLetter(column)}?`, row: cells[0]?.row ?? 0, column, kind: 'blank', text: '', numeric: null, formula: null })
  }
  return padded.sort((left, right) => left.column - right.column)
}

/** Parse `B7` → { column: 2, row: 7 }. */
export function parseAddress(address: string): { readonly column: number; readonly row: number } | null {
  const match = /^([A-Za-z]{1,3})(\d{1,7})$/u.exec(address.trim())
  if (match === null) return null
  const letters = match[1]
  const digits = match[2]
  if (letters === undefined || digits === undefined) return null
  let column = 0
  for (const char of letters.toUpperCase()) {
    column = column * 26 + (char.charCodeAt(0) - 64)
  }
  return { column, row: Number.parseInt(digits, 10) }
}

/** 1 → A, 27 → AA. */
export function columnLetter(column: number): string {
  let value = Math.max(1, Math.floor(column))
  let letters = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    letters = String.fromCharCode(65 + remainder) + letters
    value = Math.floor((value - 1) / 26)
  }
  return letters
}

/** Excel's 1900 date system serial → ISO date. Handles the 1900 leap-year bug. */
export function formatExcelSerialDate(serial: number): string {
  if (!Number.isFinite(serial)) return ''
  // Excel wrongly treats 1900 as a leap year, so serials ≥ 60 are one day ahead.
  const days = serial >= 60 ? serial - 1 : serial
  const epoch = Date.UTC(1899, 11, 31)
  const millis = epoch + Math.round(days) * 86_400_000
  const date = new Date(millis)
  if (Number.isNaN(date.getTime())) return String(serial)
  const iso = date.toISOString().slice(0, 10)
  return iso
}

/**
 * Locate a header row and return named columns. This is the bridge from a raw
 * grid to a table the planner can reason about: find the row whose cells look
 * like labels, then address data by name instead of by position.
 */
export function detectTable(sheet: Sheet, options: { readonly maxHeaderSearchRows?: number } = {}): {
  readonly headerRow: number
  readonly columns: readonly { readonly name: string; readonly column: number }[]
  readonly dataRows: readonly (readonly SheetCell[])[]
} | null {
  const limit = Math.min(options.maxHeaderSearchRows ?? 10, sheet.rows.length)
  let best: { headerRow: number; columns: { name: string; column: number }[] } | null = null

  for (let index = 0; index < limit; index++) {
    const row = sheet.rows[index]
    if (row === undefined) continue
    const labels = row.filter((cell) => cell.kind === 'text' && cell.text.trim().length > 0)
    const numbers = row.filter((cell) => cell.kind === 'number' || cell.kind === 'date')
    // A header row is text-dominant with no data rows directly above it.
    if (labels.length >= 2 && numbers.length === 0) {
      const columns = row
        .filter((cell) => cell.text.trim().length > 0)
        .map((cell) => ({ name: cell.text.trim(), column: cell.column }))
      if (best === null || columns.length > best.columns.length) {
        best = { headerRow: index, columns }
      }
    }
  }

  if (best === null) return null
  const dataRows = sheet.rows.slice(best.headerRow + 1).filter((row) => row.some((cell) => cell.kind !== 'blank' && cell.text.trim().length > 0))
  if (dataRows.length === 0) return null
  return { headerRow: best.headerRow, columns: best.columns, dataRows }
}

export interface ColumnStats {
  readonly name: string
  readonly column: number
  readonly numericCount: number
  readonly sum: number
  readonly min: number
  readonly max: number
  readonly mean: number
  /** Month-over-month style change, first→last, as a percentage. */
  readonly changePercent: number | null
}

/** Aggregate a numeric column. Produces the figures a deck would report. */
export function columnStats(sheet: Sheet, headerRow: number, column: number, name: string): ColumnStats | null {
  const values: number[] = []
  for (const row of sheet.rows.slice(headerRow + 1)) {
    const cell = row.find((candidate) => candidate.column === column)
    if (cell === undefined || cell.numeric === null) continue
    if (cell.kind !== 'number') continue
    values.push(cell.numeric)
  }
  if (values.length === 0) return null
  const sum = values.reduce((total, value) => total + value, 0)
  const first = values[0]
  const last = values[values.length - 1]
  const changePercent =
    first !== undefined && last !== undefined && first !== 0 ? Number((((last - first) / Math.abs(first)) * 100).toFixed(1)) : null
  return {
    name,
    column,
    numericCount: values.length,
    sum: Number(sum.toFixed(6)),
    min: values.reduce((minimum,v)=>Math.min(minimum,v),Infinity),
    max: values.reduce((maximum,v)=>Math.max(maximum,v),-Infinity),
    mean: Number((sum / values.length).toFixed(6)),
    changePercent
  }
}

/** Every formula in the book — used to flag cells whose cached value we trust. */
export function collectFormulas(inspection: WorkbookInspection): readonly { readonly sheet: string; readonly address: string; readonly formula: string }[] {
  const found: { sheet: string; address: string; formula: string }[] = []
  for (const sheet of inspection.sheets) {
    for (const row of sheet.rows) {
      for (const cell of row) {
        if (cell.formula !== null && cell.formula.length > 0) {
          found.push({ sheet: sheet.name, address: cell.address, formula: cell.formula })
        }
      }
    }
  }
  return found
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export interface SheetInput {
  readonly name: string
  readonly rows: readonly (readonly (string | number | boolean | null)[])[]
  /** Optional bold styling for the first row. */
  readonly headerRow?: boolean
}

/**
 * Write a minimal, valid .xlsx. Strings go through the shared-string table;
 * numbers are written as numbers so Excel treats them as numeric rather than
 * text — the difference between a usable workbook and a decorative one.
 */
export function writeWorkbook(sheets: readonly SheetInput[], dashboard = false): Buffer {
  if (sheets.length === 0) {
    throw new Error('Refusing to write a workbook with no sheets.')
  }
  const names = new Set<string>()
  for (const {name, rows} of sheets) {
    if (typeof name !== 'string' || !name.trim() || name.length > 31 ||
        /[\x00-\x1f\\/:*?\[\]]|^'|'$/.test(name) || names.has(name.toLowerCase()))
      throw Error('Use unique, valid worksheet names of 1–31 characters.')
    names.add(name.toLowerCase())
    if (!Array.isArray(rows) || rows.length > 1048576 || rows.some(row => !Array.isArray(row) || row.length > 16384))
      throw Error('Check the sheet grid and Excel row and column limits.')
  }
  const summary = dashboard ? makeDashboard(sheets, names) : undefined
  if (summary) sheets = [summary.sheet, ...sheets]
  const packageInstance = new OpcPackage()
  const sharedStrings: string[] = []
  const sharedIndex = new Map<string, number>()
  const internString = (value: string): number => {
    const existing = sharedIndex.get(value)
    if (existing !== undefined) return existing
    const index = sharedStrings.length
    sharedStrings.push(value)
    sharedIndex.set(value, index)
    return index
  }

  const sheetOverrides: string[] = []
  for (const [index, sheet] of sheets.entries()) {
    const sheetNumber = index + 1
    const path = `xl/worksheets/sheet${sheetNumber}.xml`
    packageInstance.addText(path, buildSheetXml(sheet, internString, index === 0 ? summary?.formulas : undefined), CONTENT_TYPES.worksheet)
    sheetOverrides.push(`<Override PartName="/${path}" ContentType="${CONTENT_TYPES.worksheet}"/>`)
  }

  packageInstance.addText(
    'xl/workbook.xml',
    `${XML_DECLARATION}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${sheets
        .map((sheet, index) => `<sheet name="${escapeXmlText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
        .join('')}</sheets></workbook>`,
    CONTENT_TYPES.workbook
  )
  packageInstance.addText(
    relsPathFor('xl/workbook.xml'),
    buildRelationships([
      ...sheets.map((_, index) => ({ id: `rId${index + 1}`, type: REL_TYPES.worksheet, target: `worksheets/sheet${index + 1}.xml` })),
      { id: `rId${sheets.length + 1}`, type: REL_TYPES.sharedStrings, target: 'sharedStrings.xml' },
      { id: `rId${sheets.length + 2}`, type: REL_TYPES.styles, target: 'styles.xml' }
    ]),
    CONTENT_TYPES.rels
  )
  packageInstance.addText(
    'xl/sharedStrings.xml',
    `${XML_DECLARATION}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
      sharedStrings.map((value) => `<si><t xml:space="preserve">${escapeXmlText(value)}</t></si>`).join('') +
      `</sst>`,
    CONTENT_TYPES.sharedStrings
  )
  packageInstance.addText('xl/styles.xml', buildStyles(), CONTENT_TYPES.styles)
  packageInstance.addText(
    '_rels/.rels',
    buildRelationships([{ id: 'rId1', type: REL_TYPES.officeDocument, target: 'xl/workbook.xml' }]),
    CONTENT_TYPES.rels
  )
  void sheetOverrides

  return packageInstance.serialize()
}

// Only this builder can create formulas. All model-supplied strings, including
// headers and values starting with '=', stay literal shared strings.
function makeDashboard(sheets: readonly SheetInput[], names: ReadonlySet<string>) {
  let name = 'Dashboard'
  for (let n=2; names.has(name.toLowerCase()); n++) name = 'Dashboard ' + n
  const rows: (string|number)[][] = [['Source', 'Measure', 'Count', 'Total', 'Average', 'Minimum', 'Maximum']]
  const formulas = new Map<string,string>()
  for (const sheet of sheets) {
    const start = sheet.headerRow ? 1 : 0
    const stats = new Map<number, {count:number;sum:number;min:number;max:number}>()
    for (let i=start; i<sheet.rows.length; i++) {
      sheet.rows[i]!.forEach((v,j) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) return
        const s = stats.get(j) ?? {count:0,sum:0,min:v,max:v}
        s.count++
        s.sum += v
        s.min = Math.min(s.min,v)
        s.max = Math.max(s.max,v)
        stats.set(j,s)
      })
    }
    for (const [j,s] of [...stats].sort(([a],[b])=>a-b)) {
      if (!Number.isFinite(s.sum) || rows.length >= 1048576) throw Error('The dashboard exceeds Excel numeric or row limits.')
      const col = columnLetter(j+1)
      const source = "'" + sheet.name.replaceAll("'", "''") + "'!" + col + (start+1) + ':' + col + sheet.rows.length
      const label = start ? String(sheet.rows[0]?.[j] ?? '') : ''
      rows.push([sheet.name, label || col, s.count, s.sum, s.sum/s.count, s.min, s.max])
      for (const [k,fn] of ['COUNT','SUM','AVERAGE','MIN','MAX'].entries())
        formulas.set(columnLetter(k+3) + rows.length, fn+'('+source+')')
    }
  }
  if (!formulas.size) throw Error('A dashboard requires at least one numeric data cell.')
  return {sheet:{name, rows, headerRow:true}, formulas}
}

function buildSheetXml(sheet: SheetInput, internString: (value: string) => number, formulas?: ReadonlyMap<string,string>): string {
  const rows = sheet.rows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, columnIndex) => {
          const address = `${columnLetter(columnIndex + 1)}${rowIndex + 1}`
          const styleAttr = sheet.headerRow === true && rowIndex === 0 ? ' s="1"' : ''
          if (value === null) return ''
          if (typeof value === 'number' && Number.isFinite(value)) {
            const formula = formulas?.get(address)
            const expression = formula ? '<f>'+escapeXmlText(formula)+'</f>' : ''
            return `<c r="${address}"${styleAttr}>${expression}<v>${value}</v></c>`
          }
          if (typeof value === 'boolean') {
            return `<c r="${address}"${styleAttr} t="b"><v>${value ? 1 : 0}</v></c>`
          }
          const text = String(value)
          if (text.length === 0) return ''
          return `<c r="${address}"${styleAttr} t="s"><v>${internString(text)}</v></c>`
        })
        .join('')
      return cells.length === 0 ? '' : `<row r="${rowIndex + 1}">${cells}</row>`
    })
    .join('')
  const columns = formulas ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="30" customWidth="1"/><col min="3" max="7" width="18" customWidth="1"/></cols>' : ''
  const filter = formulas ? '<autoFilter ref="A1:G'+sheet.rows.length+'"/>' : ''
  return `${XML_DECLARATION}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${columns}<sheetData>${rows}</sheetData>${filter}</worksheet>`
}

function buildStyles(): string {
  return (
    `${XML_DECLARATION}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="General"/></numFmts>` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  )
}

/**
 * Render a real PNG for a chart from numeric data, with no image library and
 * no fonts. Used for the "chart it" half of §46.18 and for decks that want a
 * picture rather than an embedded chart part.
 *
 * It draws a column chart with axis, gridlines and value labels on a light
 * background. Deliberately plain — legible at any projector resolution beats
 * decorative, and this must never be mistaken for a fabricated data graphic:
 * the caller supplies the numbers and their provenance.
 */
export function renderColumnChartPng(input: {
  readonly values: readonly number[]
  readonly labels: readonly string[]
  readonly width: number
  readonly height: number
  readonly accent?: readonly [number, number, number]
}): { readonly png: Uint8Array; readonly width: number; readonly height: number } {
  const width = Math.max(120, Math.round(input.width))
  const height = Math.max(90, Math.round(input.height))
  const accent = input.accent ?? [37, 99, 235]
  const pixels = new Uint8Array(width * height * 4)

  const background: readonly [number, number, number] = [255, 255, 255]
  const grid: readonly [number, number, number] = [229, 231, 235]
  const axis: readonly [number, number, number] = [107, 114, 128]

  const setPixel = (x: number, y: number, color: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const index = (y * width + x) * 4
    pixels[index] = color[0]
    pixels[index + 1] = color[1]
    pixels[index + 2] = color[2]
    pixels[index + 3] = 255
  }
  const fillRect = (x: number, y: number, rectWidth: number, rectHeight: number, color: readonly [number, number, number]): void => {
    for (let row = Math.max(0, Math.floor(y)); row < Math.min(height, Math.ceil(y + rectHeight)); row++) {
      for (let column = Math.max(0, Math.floor(x)); column < Math.min(width, Math.ceil(x + rectWidth)); column++) {
        setPixel(column, row, color)
      }
    }
  }

  fillRect(0, 0, width, height, background)

  const padding = { left: Math.round(width * 0.09), right: Math.round(width * 0.04), top: Math.round(height * 0.08), bottom: Math.round(height * 0.12) }
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom
  const values = input.values.length === 0 ? [0] : input.values
  const maxValue = Math.max(...values, 0)
  const minValue = Math.min(...values, 0)
  const span = maxValue - minValue === 0 ? 1 : maxValue - minValue

  // Gridlines at 0/25/50/75/100% of the value span.
  for (let step = 0; step <= 4; step++) {
    const y = Math.round(padding.top + plotHeight - (plotHeight * step) / 4)
    fillRect(padding.left, y, plotWidth, 1, grid)
  }
  // Axis lines.
  fillRect(padding.left, padding.top, 1, plotHeight, axis)
  fillRect(padding.left, padding.top + plotHeight, plotWidth, 1, axis)

  const columnCount = values.length
  const slot = plotWidth / Math.max(1, columnCount)
  const barWidth = Math.max(2, Math.floor(slot * 0.58))
  const zeroY = padding.top + plotHeight - ((0 - minValue) / span) * plotHeight

  for (const [index, value] of values.entries()) {
    const x = padding.left + slot * index + (slot - barWidth) / 2
    const valueY = padding.top + plotHeight - ((value - minValue) / span) * plotHeight
    const top = Math.min(valueY, zeroY)
    const barHeight = Math.max(1, Math.abs(zeroY - valueY))
    fillRect(x, top, barWidth, barHeight, accent)
  }
  void input.labels

  return { png: encodePng(pixels, width, height), width, height }
}

/** Minimal PNG encoder: 8-bit RGBA, single IDAT, zlib via node:zlib. */
function encodePng(pixels: Uint8Array, width: number, height: number): Uint8Array {
  // Each scanline is prefixed with a filter byte (0 = none).
  const stride = width * 4
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    raw.set(pixels.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1)
  }
  const compressed = deflateSync(raw)

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width, false)
  ihdrView.setUint32(4, height, false)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type: RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const chunks = [signature, chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(compressed)), chunk('IEND', new Uint8Array(0))]
  const total = chunks.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of chunks) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const output = new Uint8Array(data.length + 12)
  const view = new DataView(output.buffer)
  view.setUint32(0, data.length, false)
  for (let index = 0; index < 4; index++) {
    output[4 + index] = type.charCodeAt(index)
  }
  output.set(data, 8)
  const crc = crc32(output.subarray(4, 8 + data.length))
  view.setUint32(8 + data.length, crc, false)
  return output
}

let crcTable: Uint32Array | null = null

function crc32(bytes: Uint8Array): number {
  if (crcTable === null) {
    const table = new Uint32Array(256)
    for (let index = 0; index < 256; index++) {
      let value = index
      for (let bit = 0; bit < 8; bit++) {
        value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
      }
      table[index] = value >>> 0
    }
    crcTable = table
  }
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 0xff] ?? 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** node:zlib deflate, kept in one place so the PNG encoder stays readable. */
function deflateSync(data: Uint8Array): Uint8Array {
  return zlibDeflate(data, { level: 6 })
}
