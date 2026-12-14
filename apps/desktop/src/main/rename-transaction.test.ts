import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { commitRename, sourceHash } from './rename-transaction'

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
