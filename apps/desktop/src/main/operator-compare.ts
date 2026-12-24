import { createHash } from 'node:crypto'
import { lstat, open, unlink } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { setImmediate as yieldToDesktop } from 'node:timers/promises'
import { readWorkbook, writeWorkbook, type SheetInput } from '@openassist/computer-use'

type Table = { headers: string[]; rows: string[][] }
type Ports = {
  pick: (side: 'original' | 'revised') => Promise<string | undefined>
  destination: () => Promise<string | undefined>
  check: () => void
  progress: (label: string) => void
}

const limit = 4 * 1024 * 1024
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

// Strict UTF-8 delimited text. Keep leading zeroes, embedded delimiters and
// multi-line quoted fields. Never evaluate source text as spreadsheet formulas.
export function parseExport(text: string, separator: string): Table {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(text))
    throw Error('Export as UTF-8 CSV or TSV without control characters.')
  const rows: string[][] = []
  let row: string[] = [],
    value = '',
    quoted = false,
    closed = false,
    cells = 0
  function field() {
    if (++cells > 300000 || row.length >= 128 || value.length > 32000)
      throw Error('Limit each file to 300,000 cells, 128 columns and 32,000 characters per field.')
    row.push(value)
    value = ''
    closed = false
  }
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === undefined) throw Error('Unclosed quote in record ' + (rows.length + 1) + '.')
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else value += c
      continue
    }
    if (c === separator) {
      field()
      continue
    }
    if (c === '\r' || c === '\n' || c === undefined) {
      if (row.length || value.length || closed) {
        field()
        if (rows.length && row.length !== rows[0]!.length)
          throw Error('Column count changed at record ' + (rows.length + 1) + '. Check the delimiter and quotes.')
        if (rows.length >= 25001) throw Error('Split files larger than 25,000 data rows.')
        rows.push(row)
        row = []
      }
      if (c === '\r' && text[i + 1] === '\n') i++
      continue
    }
    if (closed || (c === '"' && value.length))
      throw Error('Unexpected character in record ' + (rows.length + 1) + '. Check quoted fields.')
    if (c === '"') quoted = true
    else value += c
  }
  const headers = rows.shift()?.map((h) => h.trim()) ?? []
  if (headers.length < 2 || headers.some((h) => !h) || new Set(headers).size !== headers.length)
    throw Error('Use at least two uniquely named columns. The first column in the original must contain the ID.')
  return { headers, rows }
}

export async function readSelectedText(path: string) {
  const handle = await open(path, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > limit) throw Error('Choose a regular export file up to 4 MB.')
    const bytes = Buffer.alloc(stat.size + 1)
    let end = 0
    while (end < bytes.length) {
      const { bytesRead } = await handle.read(bytes, end, bytes.length - end, end)
      if (!bytesRead) break
      end += bytesRead
    }
    const after = await handle.stat()
    if (end !== stat.size || after.mtimeMs !== stat.mtimeMs || after.size !== stat.size)
      throw Error('The selected file changed during reading. Retry after saving it.')
    return bytes.subarray(0, end)
  } finally {
    await handle.close()
  }
}

async function readExport(path: string) {
  const extension = extname(path).toLowerCase()
  if (extension !== '.csv' && extension !== '.tsv') throw Error('Select a CSV or TSV export.')
  return readSelectedText(path)
}

export function decodeExport(path: string, bytes: Buffer) {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('Save the selected file as UTF-8 and try again.')
  }
  return parseExport(text.replace(/\r\n?/g, '\n'), extname(path).toLowerCase() === '.tsv' ? '\t' : ',')
}

function indexRows(table: Table, key: number) {
  const index = new Map<string, number[]>()
  for (const [i, row] of table.rows.entries()) {
    const id = row[key]!
    if (!id.trim()) continue
    const matches = index.get(id)
    if (matches) matches.push(i)
    else index.set(id, [i])
  }
  return index
}

export function compareTables(a: Table, b: Table) {
  const key = a.headers[0]!
  const order = a.headers.map((h) => b.headers.indexOf(h))
  if (a.headers.length !== b.headers.length || order.includes(-1))
    throw Error('Both exports must have the same column names. Column order can differ.')
  const before = indexRows(a, 0),
    after = indexRows(b, order[0]!)
  const edits: string[][] = [['ID', 'Field', 'Original', 'Revised']]
  const added: string[][] = [a.headers],
    removed: string[][] = [a.headers]
  const review: (string | number)[][] = [['Export', 'Record', 'ID', 'Reason']]
  let changed = 0,
    unchanged = 0,
    outputCells = 0
  for (const [table, column, label] of [
    [a, 0, 'Original'],
    [b, order[0]!, 'Revised']
  ] as const) {
    for (const [i, row] of table.rows.entries()) {
      const id = row[column]!
      if (!id.trim() || (before.get(id)?.length ?? 0) > 1 || (after.get(id)?.length ?? 0) > 1) {
        review.push([label, i + 2, id, !id.trim() ? 'Missing ID' : 'Duplicate ID in one or both exports'])
      }
    }
  }
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const left = before.get(id) ?? [],
      right = after.get(id) ?? []
    if (left.length > 1 || right.length > 1) continue
    if (!left.length) {
      added.push(order.map((c) => b.rows[right[0]!]![c]!))
      outputCells += order.length
    } else if (!right.length) {
      removed.push(a.rows[left[0]!]!)
      outputCells += order.length
    } else {
      const original = a.rows[left[0]!]!,
        revised = b.rows[right[0]!]!
      let edited = false
      for (let i = 1; i < order.length; i++) {
        const oldValue = original[i]!,
          newValue = revised[order[i]!]!
        if (oldValue === newValue) continue
        edited = true
        edits.push([id, a.headers[i]!, oldValue, newValue])
        outputCells += 4
      }
      if (edited) changed++
      else unchanged++
    }
  }
  if (outputCells + review.length * 4 > 160000)
    throw Error('Over 160,000 output cells. Split both exports by the same ID ranges and retry.')
  const counts = {
    original: a.rows.length,
    revised: b.rows.length,
    added: added.length - 1,
    removed: removed.length - 1,
    changed,
    unchanged,
    changedFields: edits.length - 1,
    reviewRows: review.length - 1
  }
  const sheets: SheetInput[] = [
    {
      name: 'Overview',
      headerRow: true,
      rows: [
        ['Metric', 'Value'],
        ['Matched by', key],
        ...Object.entries(counts),
        [
          'Method',
          'Exact text by ID. Missing and ambiguous records are listed in Review and excluded from counts of changes.'
        ]
      ]
    },
    { name: 'Changed fields', headerRow: true, rows: edits },
    { name: 'Added', headerRow: true, rows: added },
    { name: 'Removed', headerRow: true, rows: removed },
    { name: 'Review', headerRow: true, rows: review }
  ]
  return { counts, sheets }
}

export async function compareExports(p: Ports) {
  p.check()
  const original = await p.pick('original')
  p.check()
  if (!original) throw Error('Comparison cancelled. No files written.')
  const revised = await p.pick('revised')
  p.check()
  if (!revised) throw Error('Comparison cancelled. No files written.')
  if (resolve(original).toLowerCase() === resolve(revised).toLowerCase())
    throw Error('Select two different exports.')
  p.progress('Reading both exports')
  const [left, right] = await Promise.all([readExport(original), readExport(revised)])
  p.check()
  const { counts, sheets } = compareTables(decodeExport(original, left), decodeExport(revised, right))
  const summary =
    counts.added +
    ' added, ' +
    counts.removed +
    ' removed, ' +
    counts.changed +
    ' changed and ' +
    counts.unchanged +
    ' unchanged. ' +
    counts.reviewRows +
    ' records need review.'
  p.progress('Choose where to save the comparison')
  const output = await p.destination()
  p.check()
  if (!output) throw Error('Comparison cancelled. No files written.')
  if (extname(output).toLowerCase() !== '.xlsx') throw Error('Choose a new .xlsx file.')
  p.progress('Building the comparison workbook')
  await yieldToDesktop()
  p.check()
  const bytes = writeWorkbook(sheets)
  await yieldToDesktop()
  const inputsUnchanged = async () => {
    p.check()
    for (const [path, originalBytes] of [
      [original, left],
      [revised, right]
    ] as const) {
      if (hash(await readExport(path)) !== hash(originalBytes))
        throw Error('A source changed. Review your exports and compare again.')
    }
    p.check()
  }
  await inputsUnchanged()
  const handle = await open(output, 'wx+').catch((err) => {
    if (err.code === 'EEXIST') throw Error('Choose a new filename. Existing files are never overwritten.')
    throw Error('Could not create the workbook. Choose a writable folder.')
  })
  const sameOutput = async () => {
    const [saved, named] = await Promise.all([handle.stat({ bigint: true }), lstat(output, { bigint: true })])
    return named.isFile() && named.dev === saved.dev && named.ino === saved.ino && named.size === saved.size
  }
  let complete = false
  try {
    await handle.writeFile(bytes)
    await handle.sync()
    p.progress('Verifying the saved workbook')
    const check = Buffer.alloc(bytes.length)
    let pos = 0
    while (pos < bytes.length) {
      const { bytesRead } = await handle.read(check, pos, bytes.length - pos, pos)
      if (!bytesRead) throw Error('The workbook was not fully saved.')
      pos += bytesRead
    }
    const result = readWorkbook(check)
    if (
      !bytes.equals(check) ||
      (await handle.stat()).size !== bytes.length ||
      !result.ok ||
      result.sheets.length !== sheets.length ||
      result.sheets.some(
        (s, i) =>
          s.name !== sheets[i]?.name ||
          s.rows.length !== sheets[i]?.rows.length ||
          s.rows.some((row) => row.some((cell) => cell.formula !== null))
      )
    )
      throw Error('Workbook verification failed. Check the output folder and retry.')
    await inputsUnchanged()
    if (!(await sameOutput())) throw Error('The report moved during verification. Check the output folder.')
    p.check()
    complete = true
    return { output, summary, counts }
  } finally {
    const removePartial = !complete && (await sameOutput().catch(() => false))
    await handle.close()
    if (removePartial) await unlink(output).catch(() => {})
  }
}
