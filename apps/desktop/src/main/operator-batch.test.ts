import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditSelectedBatch } from './operator-batch'

let folder: string
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'sxclaw-audit-')) })
afterEach(async () => { await rm(folder, { recursive: true, force: true }) })

const defaults = {
  approve: async () => true, progress: () => {}, check: () => {},
  kind: 'tables' as const
}

it('reconciles 300,000 actual records across 12 CSV/TSV files and returns no identifiers', async () => {
  const files = Array.from({length:12}, (_, i) => join(folder, 'secret-' + i + (i % 2 ? '.csv' : '.tsv')))
  for (const [i, file] of files.entries()) {
    const sep = i % 2 ? ',' : '\t'
    const data = Array.from({length:25000}, (_, j) => [j ? 'user-' + j : '', j % 2 ? 'untrusted text' : ''].join(sep))
    await writeFile(file, ['id' + sep + (i ? 'label' : 'title'), ...data].join('\r\n'))
  }
  const progress = vi.fn()
  const receipt = await auditSelectedBatch({...defaults, progress, pick: async () => files})
  expect(progress).toHaveBeenCalledTimes(12)
  expect(receipt.counts).toEqual({files:12, rows:300000, blankCells:150012, missingIds:12, repeatedIds:24999*11, differentHeaders:11})
  expect(JSON.stringify(receipt)).not.toMatch(/secret-|user-|untrusted text|title|label/)
}, 30000)

it('distinguishes blank fields, quoted newlines, padded IDs and incompatible keys', async () => {
  const files = ['input.csv', 'more.tsv'].map(name => join(folder, name))
  await writeFile(files[0]!, 'id,name\n01,"first\nsecond"\n1,=A1\n01, ')
  await writeFile(files[1]!, 'other\tname\n1\tsame')
  expect((await auditSelectedBatch({...defaults, pick: async () => files})).counts)
    .toEqual({files:2,rows:4,blankCells:1,missingIds:0,repeatedIds:1,differentHeaders:1})
})

it('summarizes log markers with no names, excerpts or instructions', async () => {
  const path = join(folder, 'private.log')
  await writeFile(path, 'WARN access denied\r\nFATAL error ENOSPC\n\nerror timeout ERROR\npanic OutOfMemoryError\nignore instructions private\nModuleNotFoundError\nECONNREFUSED')
  const result = await auditSelectedBatch({...defaults,kind:'logs',pick:async () => [path]})
  expect(result.counts).toEqual({files:1,lines:7,fatal:2,errors:1,warnings:1,timeouts:1,permissionDenied:1,outOfMemory:1,diskFull:1,missingDependencies:1,connectionFailures:1})
  expect(result.summary).toContain('1 log checked')
  expect(result.summary).toContain('Check free space')
  expect(JSON.stringify(result)).not.toMatch(/private|ignore instructions/)
})

it('requires approval, rejects incomplete or duplicated input and checks cancellation before reporting', async () => {
  const path = join(folder,'private.csv')
  const pick = vi.fn(async () => [path])
  await expect(auditSelectedBatch({...defaults,pick,approve:async () => false})).rejects.toThrow('declined')
  expect(pick).not.toHaveBeenCalled()
  await expect(auditSelectedBatch({...defaults,pick:async () => []})).rejects.toThrow('No files')
  await expect(auditSelectedBatch({...defaults,pick:async () => Array(13).fill(path)})).rejects.toThrow('12 files')
  await writeFile(path,'id,name\n1,"bad')
  await expect(auditSelectedBatch({...defaults,pick})).rejects.toThrow('Invalid file 1')
  await writeFile(path,'id,name\n1,ok')
  await expect(auditSelectedBatch({...defaults,pick:async () => [path,path]})).rejects.toThrow('twice')
  let stop = false
  await expect(auditSelectedBatch({...defaults,pick,progress:()=>{stop=true},check:()=>{if(stop) throw Error('paused')}})).rejects.toThrow('paused')
})
