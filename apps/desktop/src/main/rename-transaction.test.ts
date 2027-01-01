import { statSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { commitRename, sourceHash } from './rename-transaction'

it('renews staging markers between disk operations and marks the destination only at publication', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sx-notify-'))
  try {
    const absolute = join(root, 'main.ts')
    const file = { path: 'main.ts', absolute, baseHash: sourceHash('old'), next: 'new' }
    await writeFile(absolute, 'old')
    const stages: (number | undefined)[] = []
    const targets: string[] = []
    await commitRename([file], async () => undefined, () => undefined, (...paths) => {
      if (paths.includes(absolute)) targets.push(absolute)
      else for (const path of paths) stages.push(statSync(path, { throwIfNoEntry: false })?.size)
    })
    expect(stages).toEqual([undefined, 0, Buffer.byteLength(file.next)])
    expect(targets).toEqual([absolute])
    expect(await readFile(absolute, 'utf8')).toBe(file.next)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it.each([true, false])('rolls back a mid-commit conflict, preserving concurrent edits (%s)', async edited => {
  const root = await mkdtemp(join(tmpdir(), 'sx-rollback-'))
  try {
    const files = ['a.ts', 'b.ts', 'c.ts'].map(path => ({
      path, absolute: join(root, path), next: 'new', baseHash: sourceHash('original')
    }))
    await Promise.all(files.map(file => writeFile(file.absolute, 'original')))
    let checks = 0
    await expect(commitRename(files, async file => {
      if (file.path === 'c.ts' && ++checks === 2) {
        // a and b are already published. Simulate another editor saving a and c.
        if (edited) await writeFile(join(root, 'a.ts'), 'mine')
        await writeFile(join(root, 'c.ts'), 'changed')
      }
    }, () => undefined)).rejects.toMatchObject({
      code: 'E-RENAME-PARTIAL', message: expect.stringContaining(edited ? 'unrestored file(s) including a.ts' : '2 written files were restored')
    })
    expect(await Promise.all(files.map(file => readFile(file.absolute, 'utf8'))))
      .toEqual([edited ? 'mine' : 'original', 'original', 'changed'])
    expect((await readdir(root)).sort()).toEqual(['a.ts', 'b.ts', 'c.ts'])
  } finally { await rm(root, {recursive:true, force:true}) }
})

it('cleans up the rest of a failed staging batch without publishing any source', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sx-staging-'))
  try {
    const files = Array.from({ length: 18 }, (_, i) => ({
      path: i + '.ts', absolute: join(root, i + '.ts'), next: 'new', baseHash: sourceHash('original')
    }))
    await Promise.all(files.map(file => writeFile(file.absolute, file.path === '11.ts' ? 'mine' : 'original')))
    await expect(commitRename(files, async () => undefined, () => undefined))
      .rejects.toMatchObject({ code: 'E-RENAME-CONFLICT' })
    expect(await readdir(root)).toHaveLength(files.length)
    for (const file of files) expect(await readFile(file.absolute, 'utf8')).toBe(file.path === '11.ts' ? 'mine' : 'original')
  } finally { await rm(root, {recursive:true, force:true}) }
})

it('never overwrites a file that appeared after move review and preserves edits before undo', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sx-move-'))
  try {
    const file = {path:'target.ts', absolute:join(root,'target.ts'), next:'export const price = 2', baseHash:sourceHash(''), created:true}
    const apply = () => commitRename([file], async () => undefined, () => undefined)
    await apply()
    expect(await readFile(file.absolute,'utf8')).toBe(file.next)
    await expect(apply()).rejects.toMatchObject({code:'E-RENAME-CONFLICT'})
    const undo = { ...file, created:false, removeCreated:true, baseHash:sourceHash(file.next), next:'' }
    await writeFile(file.absolute,'external change')
    await expect(commitRename([undo], async () => undefined, () => undefined)).rejects.toMatchObject({code:'E-RENAME-CONFLICT'})
    expect(await readFile(file.absolute,'utf8')).toBe('external change')
    expect(await readdir(root)).toEqual(['target.ts'])
  } finally { await rm(root, {recursive:true, force:true}) }
})

it.each([false,true])('rolls back creation or removal when the next file changed (undo=%s)', async undo => {
  const root = await mkdtemp(join(tmpdir(),'sx-rollback-move-'))
  try {
    const target = {path:'new.ts',absolute:join(root,'new.ts'),created:!undo,removeCreated:undo,
      baseHash:sourceHash(undo ? 'before' : ''), next:undo ? '' : 'after'}
    const main = {path:'app.ts',absolute:join(root,'app.ts'),baseHash:sourceHash('old'),next:'new'}
    if (undo) await writeFile(target.absolute,'before')
    await writeFile(main.absolute,'old')
    let count = 0
    await expect(commitRename([target,main], async item => {
      if (item.path==='app.ts' && ++count === 2) await writeFile(item.absolute,'changed')
    },() => undefined)).rejects.toMatchObject({code:'E-RENAME-PARTIAL',message:expect.stringContaining('were restored')})
    expect(await readFile(main.absolute,'utf8')).toBe('changed')
    expect((await readdir(root)).sort()).toEqual(undo ? ['app.ts','new.ts'] : ['app.ts'])
    if (undo) expect(await readFile(target.absolute,'utf8')).toBe('before')
  } finally { await rm(root,{recursive:true,force:true}) }
})
