import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readWorkbook } from '@openassist/computer-use'
import { compareExports, compareTables, parseExport } from './operator-compare'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sx-report-'))
})
afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})
function fixture() {
  const original = join(root, 'before.csv'),
    revised = join(root, 'after.tsv'),
    output = join(root, 'review.xlsx')
  const ports = {
    pick: async (side: 'original' | 'revised') => (side === 'original' ? original : revised),
    destination: async () => output,
    check: () => {},
    progress: () => {}
  }
  return { original, revised, output, ports }
}
it('reconciles quoted fields, leading zeroes, changes, additions and ambiguous IDs by name', async () => {
  const { original, revised, output, ports } = fixture()
  await writeFile(
    original,
    '\uFEFFId,Note,Count\r\n001,"line 1\r\nline 2",4\r\n1,"x,y",12\r\n2,Z,0\r\n2,Z,5\r\n,Unknown,0\r\n4,A,3'
  )
  await writeFile(revised, 'Count\tId\tNote\n4\t001\t"line 1\nline 2"\n12\t1\t=1+1\n0\t2\tZ\n2\t3\tnew')
  const result = await compareExports(ports)
  expect(result.counts).toEqual({
    original: 6,
    revised: 4,
    changedFields: 1,
    changed: 1,
    added: 1,
    removed: 1,
    unchanged: 1,
    reviewRows: 4
  })
  const reopened = readWorkbook(await readFile(output))
  expect(reopened.sheetNames).toEqual(['Overview', 'Changed fields', 'Added', 'Removed', 'Review'])
  expect(reopened.sheets[1]?.rows[1]?.map((cell) => cell.text)).toEqual(['1', 'Note', 'x,y', '=1+1'])
  expect(reopened.sheets[1]?.rows[1]?.[3]?.formula).toBeNull()
  expect(reopened.sheets[2]?.rows[1]?.map((cell) => cell.text)).toEqual(['3', 'new', '2'])
})
it('refuses overwrites and source changes before save', async () => {
  const { original, revised, output, ports } = fixture()
  await writeFile(original, 'ID,A\n1,a')
  await writeFile(revised, 'ID\tA\n1\tb')
  await expect(
    compareExports({
      ...ports,
      destination: async () => {
        await writeFile(original, 'ID,A\n1,x')
        return output
      }
    })
  ).rejects.toThrow('source changed')
  expect(await readdir(root)).not.toContain('review.xlsx')
  await writeFile(output, 'User data')
  await expect(compareExports(ports)).rejects.toThrow('never overwritten')
  expect(await readFile(output, 'utf8')).toBe('User data')
})
it('does not write an output when a selection is cancelled or approval is withdrawn', async () => {
  const { original, revised, output, ports } = fixture()
  await writeFile(original, 'ID,A\n1,a')
  await writeFile(revised, 'ID\tA\n1\tb')
  await expect(compareExports({ ...ports, pick: async () => undefined })).rejects.toThrow('cancelled')
  let cancel = false
  await expect(
    compareExports({
      ...ports,
      destination: async () => {
        cancel = true
        return output
      },
      check: () => {
        if (cancel) throw Error('stop')
      }
    })
  ).rejects.toThrow('stop')
  expect(await readdir(root)).not.toContain('review.xlsx')
})
it.each([
  'ID,ID\n1,a',
  'ID,A\n1,"abc',
  'ID,A\n1,abc,extra',
  'ID,,B\n1,2,3',
  'Id,A\n1,abc"de',
  'Id,A\n2,"q"r',
  'Id,A\n1,a\0'
])('rejects malformed export %s', (text) => {
  expect(() => parseExport(text, ',')).toThrow()
})
it('detects header mismatches and incomplete final records', () => {
  expect(() => compareTables(parseExport('a,b\n1,3', ','), parseExport('a,c\n1,3', ','))).toThrow('column names')
  expect(parseExport('ID,A\n1,"a""b"', ',').rows).toEqual([['1', 'a"b']])
})
it('matches 25,000 records in reverse order with 2,500 changes', async () => {
  const { original, revised, ports } = fixture()
  const rows = Array.from({ length: 25000 }, (_, i) => i + 1)
  await writeFile(original, 'ID,Total\n' + rows.map((i) => i + ',' + i).join('\n'))
  await writeFile(
    revised,
    'ID\tTotal\n' +
      rows
        .reverse()
        .map((i) => i + '\t' + (i % 10 === 0 ? 0 : i))
        .join('\n')
  )
  const result = await compareExports(ports)
  expect(result.counts).toMatchObject({ changed: 2500, unchanged: 22500, reviewRows: 0 })
}, 30000)
