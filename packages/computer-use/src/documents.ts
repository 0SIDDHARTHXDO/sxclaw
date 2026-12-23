/**
 * Document pipeline — the §46.16 workflow as one callable unit.
 *
 *   "Make me a 10-slide deck on our Q3 results from this spreadsheet"
 *   → read the workbook, extract metrics, detect trends
 *   → plan a narrative arc
 *   → build the .pptx by file-format construction
 *   → verify: file opens and parses, slide count is right, every number on a
 *     slide traces back to a cell reference, no text overflows the canvas
 *   → report, with a source-traceability appendix
 *
 * The verification step is the point. §46.16 singles out the traceability check
 * as "the check that prevents invented figures", and §47 requires that no task
 * completes without Tier A or Tier B evidence. So this module does not return
 * "built successfully"; it reopens what it wrote and reports what it found.
 *
 * Everything is deterministic and offline. No PowerPoint, no Excel, no COM.
 */

import { buildDeck, findUntraceableFigures, inspectDeck, type DeckInspection, type DeckSpec, type SlideSpec, type ValueProvenance } from './presentation'
import { columnStats, detectTable, readWorkbook, type Sheet, type WorkbookInspection } from './spreadsheet'
import type { EvidenceTier } from './types'

// ---------------------------------------------------------------------------
// Step 1 — digest the source
// ---------------------------------------------------------------------------

export interface ColumnDigest {
  readonly sheet: string
  readonly name: string
  readonly column: number
  /** A1 range covering the data, e.g. `Q3!B2:B13`. */
  readonly range: string
  readonly numericCount: number
  readonly sum: number
  readonly min: number
  readonly max: number
  readonly mean: number
  readonly changePercent: number | null
}

export interface SheetDigest {
  readonly name: string
  readonly rowCount: number
  readonly columnCount: number
  readonly headerRow: number | null
  readonly columns: readonly string[]
  readonly dataRowCount: number
}

export interface WorkbookDigest {
  readonly source: string
  readonly sheetNames: readonly string[]
  readonly sheets: readonly SheetDigest[]
  readonly columns: readonly ColumnDigest[]
  readonly problems: readonly string[]
}

/** Reduce a workbook to the facts a planner needs, with cell ranges attached. */
export function digestWorkbook(inspection: WorkbookInspection, source = 'workbook'): WorkbookDigest {
  const sheets: SheetDigest[] = []
  const columns: ColumnDigest[] = []

  for (const sheet of inspection.sheets) {
    // A generated summary contains the same observations as its sources.
    // Never treat its counts and totals as additional rows when reporting.
    if (inspection.sheets.length>1 && /^Dashboard(?: \d+)?$/.test(sheet.name)
        && sheet.rows[0]?.map(c=>c.text).join('|')==='Source|Measure|Count|Total|Average|Minimum|Maximum'
        && sheet.rows.length>1 && sheet.rows.slice(1).every(row=>
          row.length===7 && inspection.sheetNames.includes(row[0]!.text) && row[0]!.text!==sheet.name &&
          ['COUNT','SUM','AVERAGE','MIN','MAX'].every((fn,i)=>row[i+2]?.formula?.startsWith(fn+'(')))) continue
    const table = detectTable(sheet)
    if (table === null) {
      sheets.push({
        name: sheet.name,
        rowCount: sheet.rowCount,
        columnCount: sheet.columnCount,
        headerRow: null,
        columns: [],
        dataRowCount: 0
      })
      continue
    }
    sheets.push({
      name: sheet.name,
      rowCount: sheet.rowCount,
      columnCount: sheet.columnCount,
      headerRow: table.headerRow + 1,
      columns: table.columns.map((column) => column.name),
      dataRowCount: table.dataRows.length
    })
    for (const column of table.columns) {
      const stats = columnStats(sheet, table.headerRow, column.column, column.name)
      if (stats === null) continue
      const firstRow = table.headerRow + 2
      const lastRow = table.headerRow + 1 + table.dataRows.length
      columns.push({
        sheet: sheet.name,
        name: column.name,
        column: column.column,
        range: `${sheet.name}!${addressOf(column.column, firstRow)}:${addressOf(column.column, lastRow)}`,
        numericCount: stats.numericCount,
        sum: round(stats.sum),
        min: round(stats.min),
        max: round(stats.max),
        mean: round(stats.mean),
        changePercent: stats.changePercent
      })
    }
  }

  return {
    source,
    sheetNames: sheets.map(s=>s.name),
    sheets,
    columns,
    problems: inspection.problems
  }
}

function addressOf(column: number, row: number): string {
  let value = Math.max(1, Math.floor(column))
  let letters = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    letters = String.fromCharCode(65 + remainder) + letters
    value = Math.floor((value - 1) / 26)
  }
  return `${letters}${row}`
}

function round(value: number): number {
  return Number(value.toFixed(4))
}

// ---------------------------------------------------------------------------
// Step 2 — plan the narrative
// ---------------------------------------------------------------------------

export type DeckAudience = 'executive' | 'team' | 'board'

export interface DeckPlanOptions {
  readonly title: string
  readonly author: string
  readonly audience?: DeckAudience
  readonly maxSlides?: number
  /** Metrics the user explicitly asked to feature, matched against column names. */
  readonly headlineColumns?: readonly string[]
  /**
   * Pre-built detail slides carrying real rows from the source sheets. The
   * planner cannot build these itself — it only sees the digest, not the grid —
   * and inventing placeholder rows would put empty tables in a shipped deck.
   */
  readonly detailSlides?: readonly SlideSpec[]
}

export interface PlannedDeck {
  readonly spec: DeckSpec
  /** Plain-language description of the arc, for the report and the audit trail. */
  readonly narrative: readonly string[]
  readonly notes: readonly string[]
}

/**
 * Turn a digest into a deck plan. The arc is fixed and honest: title, headline
 * numbers, one slide per significant metric with its trend, a detail table, and
 * a source appendix so every figure can be chased down.
 *
 * Metrics are chosen by significance — variance and movement — not by column
 * order, so the deck leads with what actually changed.
 */
export function planDeckFromWorkbook(digest: WorkbookDigest, options: DeckPlanOptions): PlannedDeck {
  const audience = options.audience ?? 'executive'
  const maxSlides = Math.max(3, options.maxSlides ?? 10)
  const notes: string[] = []
  const narrative: string[] = []

  if (digest.columns.length === 0) {
    throw new Error('Cannot plan a deck: the workbook has no numeric columns to report on.')
  }

  const requested = new Set((options.headlineColumns ?? []).map((name) => name.toLowerCase()))
  const ranked = [...digest.columns].sort((left, right) => {
    const leftRequested = requested.has(left.name.toLowerCase()) ? 1 : 0
    const rightRequested = requested.has(right.name.toLowerCase()) ? 1 : 0
    if (leftRequested !== rightRequested) return rightRequested - leftRequested
    return significance(right) - significance(left)
  })

  if (requested.size > 0) {
    const found = new Set(ranked.filter((column) => requested.has(column.name.toLowerCase())).map((column) => column.name.toLowerCase()))
    for (const name of requested) {
      if (!found.has(name)) notes.push(`Requested metric "${name}" was not found in the workbook.`)
    }
  }

  const slides: SlideSpec[] = []
  const primary = ranked[0]
  if (primary === undefined) throw new Error('Cannot plan a deck: no usable columns.')

  // 1. Title slide.
  slides.push({
    cover: true,
    title: options.title,
    subtitle: `${audience === 'board' ? 'Board review' : audience === 'team' ? 'Team update' : 'Summary'} · prepared from ${digest.source}`,
    bullets: [
      `${digest.sheets.reduce((total, sheet) => total + sheet.dataRowCount, 0)} data rows across ${digest.sheets.length} sheet${digest.sheets.length === 1 ? '' : 's'}`,
      `${digest.columns.length} metrics analysed`
    ],
    notes: 'Title slide. Every figure in this deck cites its source cell.'
  })
  narrative.push('Opened with scope: how much data and how many metrics.')

  // 2. Headline numbers.
  const headline = ranked.slice(0, Math.min(4, ranked.length))
  slides.push({
    title: 'Headline numbers',
    metrics: headline.map((column) => ({ label: column.name, value: formatValue(column.sum) })),
    bullets: headline.map((column) => describeColumn(column)),
    provenance: headline.map((column) => ({ label: column.name, value: formatValue(column.sum), source: `SUM(${column.range})` })),
    notes: 'Totals for the most significant metrics.'
  })
  narrative.push(`Led with totals for ${headline.map((column) => column.name).join(', ')}.`)

  // 3. Trend slide — only when something actually moved.
  const movers = ranked.filter((column) => column.changePercent !== null && Math.abs(column.changePercent) >= 1).slice(0, 5)
  if (movers.length > 0) {
    slides.push({
      title: 'What changed',
      metrics: movers.slice(0, 4).map((column) => ({
        label: column.name,
        value: `${column.changePercent !== null && column.changePercent > 0 ? '+' : ''}${column.changePercent ?? 0}%`
      })),
      bullets: movers.map(
        (column) =>
          `${column.name}: ${column.changePercent !== null && column.changePercent > 0 ? 'up' : 'down'} ${Math.abs(column.changePercent ?? 0)}% first-to-last (${column.range})`
      ),
      provenance: movers.map((column) => ({
        label: column.name,
        value: `${column.changePercent !== null && column.changePercent > 0 ? '+' : ''}${column.changePercent ?? 0}%`,
        source: `(${firstCellOf(column.range)} - ${lastCellOf(column.range)}) / ${firstCellOf(column.range)} (${column.range})`
      })),
      notes: 'Movement from the first to the last value in each series.'
    })
    narrative.push(`Called out movement in ${movers.length} metric${movers.length === 1 ? '' : 's'}, largest first.`)
  } else {
    notes.push('No metric moved by 1% or more, so the change slide was omitted rather than padded.')
  }

  // 4. Per-metric detail slides, up to the budget.
  const usedTitles = new Set(slides.map((slide) => slide.title))
  for (const column of ranked) {
    if (slides.length >= maxSlides - 2) break
    const title = `Metric: ${column.name}`
    if (usedTitles.has(title)) continue
    slides.push({
      title,
      metrics: [
        { label: 'Total', value: formatValue(column.sum) },
        { label: 'Mean', value: formatValue(column.mean) },
        { label: 'Lowest', value: formatValue(column.min) },
        { label: 'Highest', value: formatValue(column.max) }
      ],
      bullets: [
        `Source column: ${column.range}`,
        `${column.numericCount} numeric values`,
        column.changePercent === null ? 'No first-to-last comparison available' : `Change: ${column.changePercent > 0 ? '+' : ''}${column.changePercent}%`
      ],
      provenance: [
        { label: 'Total', value: formatValue(column.sum), source: `SUM(${column.range})` },
        { label: 'Mean', value: formatValue(column.mean), source: `AVERAGE(${column.range})` },
        { label: 'Lowest', value: formatValue(column.min), source: `MIN(${column.range})` },
        { label: 'Highest', value: formatValue(column.max), source: `MAX(${column.range})` }
      ],
      notes: `Detail for ${column.name}.`
    })
    usedTitles.add(title)
    narrative.push(`Expanded ${column.name} with totals and its range.`)
  }

  // 5. Detail table slides — real rows from the source sheets, up to the budget.
  for (const detail of options.detailSlides ?? []) {
    if (slides.length >= maxSlides - 1) break
    if (usedTitles.has(detail.title)) continue
    slides.push(detail)
    usedTitles.add(detail.title)
    narrative.push(`Included a detail table from ${detail.title}.`)
  }
  if ((options.detailSlides ?? []).length === 0) {
    notes.push('No detail table was included: no source sheet was tabulatable.')
  }

  // 6. Source appendix — always last, always present.
  const appendixRows = digest.columns.slice(0, 12).map((column) => [
    { text: column.name },
    { text: formatValue(column.sum) },
    { text: column.range }
  ])
  slides.push({
    title: 'Sources',
    subtitle: 'Every figure in this deck resolves to a cell range',
    table: { headers: ['Metric', 'Total', 'Source range'], rows: appendixRows },
    provenance: digest.columns.slice(0, 12).map((column) => ({ label: column.name, value: formatValue(column.sum), source: column.range })),
    isSourceAppendix: true,
    notes: 'Traceability appendix.'
  })
  narrative.push('Closed with a source appendix listing every metric and its range.')

  if (slides.length < maxSlides) {
    notes.push(`Deck has ${slides.length} slides; ${maxSlides - slides.length} of the requested ${maxSlides} were left out because there was not enough real content to fill them honestly.`)
  }

  return {
    spec: { title: options.title, author: options.author, slides },
    narrative,
    notes
  }
}

/** Significance = how much movement and spread a metric shows. */
function significance(column: ColumnDigest): number {
  const movement = Math.abs(column.changePercent ?? 0)
  const spread = column.mean === 0 ? 0 : (column.max - column.min) / Math.abs(column.mean)
  return movement + spread * 10
}

function describeColumn(column: ColumnDigest): string {
  if (column.changePercent === null) return `${column.name}: total ${formatValue(column.sum)} over ${column.numericCount} values`
  const direction = column.changePercent > 0 ? 'up' : column.changePercent < 0 ? 'down' : 'flat'
  return `${column.name}: total ${formatValue(column.sum)}, ${direction} ${Math.abs(column.changePercent)}%`
}

function formatValue(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const magnitude = Math.abs(value)
  if (magnitude >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (magnitude >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (magnitude >= 10_000) return `${(value / 1_000).toFixed(1)}K`
  if (Number.isInteger(value)) return String(value)
  return String(Number(value.toFixed(2)))
}

function firstCellOf(range: string): string {
  const afterSheet = range.includes('!') ? range.slice(range.indexOf('!') + 1) : range
  return afterSheet.split(':')[0] ?? afterSheet
}

function lastCellOf(range: string): string {
  const afterSheet = range.includes('!') ? range.slice(range.indexOf('!') + 1) : range
  return afterSheet.split(':')[1] ?? afterSheet
}

// ---------------------------------------------------------------------------
// Step 3 — build and verify
// ---------------------------------------------------------------------------

export interface DeckVerification {
  readonly passed: boolean
  readonly tier: EvidenceTier
  readonly checks: readonly { readonly name: string; readonly passed: boolean; readonly detail: string }[]
  readonly inspection: DeckInspection
  readonly untraceableFigures: readonly string[]
}

export interface DocumentBuildResult {
  readonly bytes: Buffer
  readonly verification: DeckVerification
  readonly narrative: readonly string[]
  readonly warnings: readonly string[]
  readonly report: string
}

/**
 * Build a deck and verify it by reading it back. The checks mirror §46.16:
 * the file parses, the slide count is right, every number traces to a source,
 * and nothing overflows the canvas.
 *
 * The returned tier is the evidence tier for the whole artifact:
 *   A — built, reopened, parsed, and every content check passed
 *   B — built and reopened, but a content check flagged something
 *   D — the artifact could not be reopened at all (never a success)
 */
export function buildAndVerifyDeck(spec: DeckSpec): DocumentBuildResult {
  const build = buildDeck(spec)
  const inspection = inspectDeck(build.bytes)
  const untraceable = findUntraceableFigures(spec)

  const checks: { name: string; passed: boolean; detail: string }[] = []
  checks.push({
    name: 'package parses',
    passed: inspection.slideCount > 0 && inspection.problems.length === 0,
    detail: inspection.problems.length === 0 ? `read ${inspection.slideCount} slides from the artifact` : inspection.problems.join('; ')
  })
  checks.push({
    name: 'slide count matches',
    passed: inspection.slideCount === build.slideCount,
    detail: `expected ${build.slideCount}, found ${inspection.slideCount}`
  })

  const titlesMatch = inspection.slides.filter((slide) => slide.title.trim().length > 0).length
  checks.push({
    name: 'every slide has a title',
    passed: titlesMatch === inspection.slides.length && inspection.slides.length > 0,
    detail: `${titlesMatch}/${inspection.slides.length} slides carry readable title text`
  })

  checks.push({
    name: 'every figure is traceable',
    passed: untraceable.length === 0,
    detail: untraceable.length === 0 ? 'all reported figures cite a source cell range' : untraceable.slice(0, 4).join('; ')
  })

  const overflow = inspection.slides.flatMap((slide) => slide.overflowShapes.map((shape) => `slide ${slide.index}: ${shape}`))
  checks.push({
    name: 'no shape overflows the canvas',
    passed: overflow.length === 0,
    detail: overflow.length === 0 ? 'all shapes fit inside the slide bounds' : overflow.slice(0, 4).join('; ')
  })

  const offCanvas = inspection.slides.flatMap((slide) => slide.offCanvasShapes.map((shape) => `slide ${slide.index}: ${shape}`))
  checks.push({
    name: 'no shape sits off-canvas',
    passed: offCanvas.length === 0,
    detail: offCanvas.length === 0 ? 'all shapes are positioned inside the slide' : offCanvas.slice(0, 4).join('; ')
  })

  const passed = checks.every((check) => check.passed)
  const tier: EvidenceTier = inspection.slideCount === 0 ? 'D' : passed ? 'A' : 'B'

  const report = formatDocumentReport(spec, inspection, checks, build.warnings, tier)
  return {
    bytes: build.bytes,
    verification: { passed, tier, checks, inspection, untraceableFigures: untraceable },
    narrative: [],
    warnings: [...build.warnings, ...untraceable],
    report
  }
}

/** Run the whole pipeline: digest → plan → build → verify. */
export function buildDeckFromWorkbook(
  workbookBytes: Uint8Array,
  options: DeckPlanOptions,
  source = 'workbook'
): DocumentBuildResult & { readonly digest: WorkbookDigest; readonly plan: PlannedDeck } {
  const inspection = readWorkbook(workbookBytes)
  if (inspection.sheets.length === 0) {
    throw new Error(`Cannot build a deck: the workbook could not be read. ${inspection.problems.join('; ')}`)
  }
  const digest = digestWorkbook(inspection, source)
  const plan = planDeckFromWorkbook(digest, options)
  const result = buildAndVerifyDeck(plan.spec)
  return { ...result, narrative: plan.narrative, digest, plan }
}

/**
 * Fill a detail table slide from a sheet. Split out because the planner cannot
 * do it without the sheet data, and pulling the whole sheet into the plan would
 * make the plan enormous for a large workbook.
 */
export function fillTableSlideFromSheet(sheet: Sheet, columnLimit = 6, rowLimit = 12): SlideSpec | null {
  const table = detectTable(sheet)
  if (table === null) return null
  const columns = table.columns.slice(0, columnLimit)
  const dataRows = table.dataRows.slice(0, rowLimit)
  const rows = dataRows.map((row) =>
    columns.map((column) => {
      const cell = row.find((candidate) => candidate.column === column.column)
      return { text: cell?.text ?? '' }
    })
  )
  if (rows.length === 0) return null

  // Every figure shown in this table cites the cell it came from. Without this
  // the slide would display numbers that the deck's own traceability check
  // cannot resolve — precisely the invented-figure failure §46.16 guards
  // against, caught here rather than by a reader who notices it later.
  const provenance: ValueProvenance[] = []
  for (const row of dataRows) {
    for (const column of columns) {
      const cell = row.find((candidate) => candidate.column === column.column)
      if (cell === undefined) continue
      // Only numeric-looking values are treated as figures, and a synthesised
      // padding address (ending in "?") is never cited as a source.
      if (!/\d/u.test(cell.text) || cell.address.includes('?')) continue
      provenance.push({
        label: `${column.name} ${cell.address}`,
        value: cell.text,
        source: `${sheet.name}!${cell.address}`
      })
    }
  }

  return {
    title: `Detail: ${sheet.name}`,
    subtitle: `${table.dataRows.length} rows · showing ${rows.length} from row ${table.headerRow + 2}`,
    table: { headers: columns.map((column) => column.name), rows },
    provenance,
    notes: `Detail table from ${sheet.name}, rows ${table.headerRow + 2}–${table.headerRow + 1 + rows.length}.`
  }
}

function formatDocumentReport(
  spec: DeckSpec,
  inspection: DeckInspection,
  checks: readonly { readonly name: string; readonly passed: boolean; readonly detail: string }[],
  warnings: readonly string[],
  tier: EvidenceTier
): string {
  const lines: string[] = []
  lines.push(`Deck: ${spec.title}`)
  lines.push(`Slides: ${inspection.slideCount} · Evidence tier: ${tier}`)
  lines.push('')
  lines.push('Verified by reading the artifact back:')
  for (const check of checks) {
    lines.push(`  ${check.passed ? 'PASS' : 'FAIL'}  ${check.name} — ${check.detail}`)
  }
  lines.push('')
  const figures = spec.slides.flatMap((slide) => (slide.provenance ?? []).map((entry) => `${entry.label} = ${entry.value}  ←  ${entry.source}`))
  if (figures.length > 0) {
    lines.push('Source traceability:')
    for (const figure of figures.slice(0, 20)) lines.push(`  ${figure}`)
  }
  if (warnings.length > 0) {
    lines.push('')
    lines.push('Warnings:')
    for (const warning of warnings) lines.push(`  ${warning}`)
  }
  return lines.join('\n')
}

export type { Sheet, WorkbookInspection, SlideSpec, ValueProvenance, DeckSpec, DeckInspection }
