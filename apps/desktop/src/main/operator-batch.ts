import { lstat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import { setImmediate as yieldToDesktop } from 'node:timers/promises'
import type { BatchKind, BatchReceipt } from '@openassist/computer-use'
import { decodeExport, readSelectedText } from './operator-compare'

type Audit = {
  kind: BatchKind
  approve: (question: string) => Promise<boolean>
  pick: (extensions: string[]) => Promise<string[]>
  check: () => void
  progress: (label: string) => void
}

function quantity(n: number, noun: string) {
  return n.toLocaleString('en-US') + ' ' + noun + (n === 1 ? '' : 's')
}

function tableAudit() {
  const counts = { files: 0, rows: 0, blankCells: 0, missingIds: 0, repeatedIds: 0, differentHeaders: 0 }
  let schema: string | undefined
  const seen = new Set<string>()
  return {
    add(path: string, bytes: Buffer) {
      const { headers, rows } = decodeExport(path, bytes)
      const signature = JSON.stringify(headers)
      schema ??= signature
      if (schema !== signature) counts.differentHeaders++
      counts.files++
      counts.rows += rows.length
      for (const row of rows) {
        for (const cell of row) if (!cell.trim()) counts.blankCells++
        const id = row[0]!
        if (!id.trim()) {
          counts.missingIds++
          continue
        }
        // Scope by exact first header. Preserve leading zeros, case and spaces.
        const key = createHash('sha256').update(headers[0]!).update('\0').update(id).digest('hex')
        if (seen.has(key)) counts.repeatedIds++
        else seen.add(key)
      }
    },
    result(): BatchReceipt {
      const summary = [
        quantity(counts.files, 'file') + ' checked · ' + quantity(counts.rows, 'data row') + ' · ' + quantity(counts.blankCells, 'blank cell'),
        quantity(counts.missingIds, 'missing ID') + ' · ' + quantity(counts.repeatedIds, 'repeated ID') + ' after the first occurrence.',
        'IDs match exactly within the same first-column name.',
        ...(counts.differentHeaders ? [quantity(counts.differentHeaders, 'file') + ' with a different header or column order. Align columns before combining files.'] : []),
        ...(counts.repeatedIds || counts.missingIds ? ['Review ID conflicts before merging. No records were changed.'] : [])
      ].join('\n')
      return { kind: 'tables', counts, summary }
    }
  }
}

function logAudit() {
  const counts = { files: 0, lines: 0, fatal: 0, errors: 0, warnings: 0, timeouts: 0, permissionDenied: 0,
    outOfMemory: 0, diskFull: 0, missingDependencies: 0, connectionFailures: 0 }
  return {
    add(_path: string, bytes: Buffer) {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (text.includes('\0')) throw Error('Binary log')
      counts.files++
      // Markers indicate candidate symptoms, never a diagnosis. No snippets leave this scope.
      for (const match of text.matchAll(/[^\r\n]+/g)) {
        const line = match[0]
        if (!line.trim()) continue
        counts.lines++
        if (/\b(?:fatal|panic|critical)\b/i.test(line)) counts.fatal++
        else if (/\b(?:err|error|exception|failed)\b/i.test(line)) counts.errors++
        else if (/\bwarn(?:ing)?\b/i.test(line)) counts.warnings++
        if (/\b(?:timed? out|timeout|etimedout)\b/i.test(line)) counts.timeouts++
        if (/\b(?:permission denied|access is denied|access denied|eacces|eperm)\b/i.test(line)) counts.permissionDenied++
        if (/\b(?:oom|out of memory|OutOfMemoryError|enomem)\b/i.test(line)) counts.outOfMemory++
        if (/\b(?:enospc|disk full|no space left)\b/i.test(line)) counts.diskFull++
        if (/\b(?:module[_ ]not[_ ]found|modulenotfounderror|cannot find module|no module named|could not resolve dependency|dllnotfoundexception|classnotfoundexception)\b/i.test(line)) counts.missingDependencies++
        if (/\b(?:econnrefused|econnreset|connection refused|connection reset|enotfound|name resolution failed)\b/i.test(line)) counts.connectionFailures++
      }
    },
    result(): BatchReceipt {
      const symptoms: [number,string,string][] = [
        [counts.diskFull, 'disk space', 'Check free space on the destination drive.'],
        [counts.outOfMemory, 'memory', 'Compare memory use with the available limit.'],
        [counts.permissionDenied, 'permission', 'Check access to the affected file or folder.'],
        [counts.missingDependencies, 'dependency', 'Compare the active runtime and installed packages with the project requirements.'],
        [counts.connectionFailures, 'connection', 'Check the service address and availability.'],
        [counts.timeouts, 'timeout', 'Check the duration and the last successful step before retrying.']
      ]
      const matches = symptoms.filter(([n]) => n > 0).sort(([a],[b]) => b - a)
      const summary = [
        quantity(counts.files, 'log') + ' checked · ' + quantity(counts.lines, 'non-empty line'),
        'Highest severity per line · ' + counts.fatal + ' fatal · ' + counts.errors + ' error · ' + counts.warnings + ' warning',
        ...(matches.length ? [
          'Matching lines · ' + matches.map(([n, label]) => n.toLocaleString('en-US') + ' ' + label).join(' · '),
          ...matches.slice(0, 2).map(([, , hint]) => hint)
        ] : []),
        'Log markers may overlap. Confirm the cause before changing settings.'
      ].join('\n')
      return { kind: 'logs', counts, summary }
    }
  }
}

export async function auditSelectedBatch(p: Audit): Promise<BatchReceipt> {
  const tables = p.kind === 'tables'
  const extensions = tables ? ['csv', 'tsv'] : ['log', 'txt']
  const scope = tables ? 'CSV or TSV files for missing fields, repeated IDs and changed headers' : 'log files for severity and common error markers'
  p.check()
  if (!await p.approve('Check selected ' + scope + '? Choose up to 12 UTF-8 files, 4 MB each. This tool returns counts only to the model.')) {
    throw Error('File review declined. Stop this task.')
  }
  p.check()
  const selected = await p.pick(extensions)
  p.check()
  if (!selected.length) throw Error('No files selected. Stop this task.')
  if (selected.length > 12) throw Error('Select up to 12 files per audit.')
  const audit = tables ? tableAudit() : logAudit()
  const sources = new Set<string>()
  for (const [index, path] of selected.entries()) {
    p.check()
    p.progress('Checking file ' + (index + 1) + ' of ' + selected.length)
    if (!extensions.includes(extname(path).slice(1).toLowerCase()))
      throw Error('Choose only ' + extensions.join(' or ') + ' files.')
    const stat = await lstat(path, { bigint: true }).catch(() => null)
    if (!stat?.isFile() || stat.size > 4194304n) throw Error('Select regular files up to 4 MB each.')
    const id = stat.dev + '/' + stat.ino
    if (sources.has(id)) throw Error('The same file was selected twice. Select distinct files.')
    sources.add(id)
    p.check()
    const bytes = await readSelectedText(path).catch(() => { throw Error('Could not read file ' + (index + 1) + '. Check access and save it before retrying.') })
    p.check()
    try {
      audit.add(path, bytes)
    } catch {
      // Native I/O and parser errors may include file paths or actual input.
      throw Error('Invalid file ' + (index + 1) + '. Check UTF-8 encoding.' +
        (tables ? ' Use at least two uniquely named columns, consistent records and at most 25,000 data rows and 300,000 cells.' : ''))
    }
    await yieldToDesktop()
  }
  p.check()
  return audit.result()
}
