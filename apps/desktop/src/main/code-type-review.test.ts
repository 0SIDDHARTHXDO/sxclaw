import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CodePatchPreview } from '@openassist/shared-contracts'
import { ProjectClient } from './code-project-client'
import { reviewSources } from './code-type-review'
import { reviewScriptTypes } from './project-refactor'

function patch(before: string, after: string): CodePatchPreview {
  return {patchId:'test',clean:true,issues:[], files:[{path:'price.ts',toPath:null,change:'modify',
    before,after,binary:false,addedLines:1,removedLines:1}]}
}

describe('Local proposal type review', () => {
  it('shows caller regressions with a warm index and ignores shifted existing errors', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-tscheck-'))
    const client = new ProjectClient(root, null)
    try {
      const old = 'export const price = (n: number) => n + 1'
      const caller = 'import { price } from "./price"\nexport const quoted = price(2)\nconst oldError: string = 1'
      await writeFile(join(root,'price.ts'), old)
      await writeFile(join(root,'cart.ts'), caller)
      await writeFile(join(root,'unrelated.ts'),'throw new Error("must never run")')
      await client.query('price',undefined,true,new AbortController().signal)
      const read = vi.fn(async () => ({content:caller, secretGuarded:false}))
      const review = await reviewSources(patch(old, 'export const price = (n: string) => n'),client,
        {readWorkspaceFile:read as unknown as Parameters<typeof reviewSources>[2]['readWorkspaceFile']}, () => {})
      expect(read).toHaveBeenCalledTimes(1)
      expect(read).toHaveBeenCalledWith({path:'cart.ts'})
      const report = reviewScriptTypes(review)
      expect(report).toMatchObject({checked:2,added:1,unresolved:0,findings:[{path:'cart.ts',line:2,code:2345}]})
    } finally {
      client.close()
      await rm(root,{recursive:true,force:true,maxRetries:3})
    }
  }, 30_000)

  it('counts repeated diagnostics and distinguishes missing modules in a JS + TS snapshot', () => {
    const bad = 'export const bad: number = "s"\n'
    const before = new Map([['/src/file.ts',bad]])
    const after = new Map([['/src/file.ts','\n'+bad+'export const second: number = "s"'],
      ['/app.js','import {missing} from "./src/file"\nimport display from "display"\nconsole.log(display,missing)']])
    const report = reviewScriptTypes({before,after,renames:new Map()})
    expect(report.findings.map(f => f.code).sort()).toEqual([2305,2307,2322])
    expect(report.unresolved).toBe(1)
    expect(report.findings.find(f => f.code === 2322)?.line).toBe(3)
  })

  it('reports removals and does not re-report errors just because a file moved', () => {
    const before = new Map([['/src/file.ts','export const bad: string = 2'],['/src/app.ts','import { bad } from "./file"']])
    const after = new Map([['/src/new.ts',before.get('/src/file.ts')!],['/src/app.ts',before.get('/src/app.ts')!]])
    const report = reviewScriptTypes({before,after,renames:new Map([['/src/new.ts','/src/file.ts']])})
    expect(report.added).toBe(1)
    expect(report.findings[0]).toMatchObject({path:'src/app.ts',code:2307})
  })

  it('refuses conflicted, ambiguous and oversized snapshots without running a worker', async () => {
    const readWorkspaceFile = vi.fn()
    const prepare = (preview:CodePatchPreview) => reviewSources(preview,undefined,{readWorkspaceFile},()=>{})
    const preview = patch('before','after')
    await expect(prepare({...preview,clean:false})).rejects.toThrow('conflicts')
    await expect(prepare({...preview,files:[...preview.files,...preview.files]})).rejects.toThrow('one change')
    await expect(prepare(patch('a'.repeat(2*1024*1024),'after'))).rejects.toThrow('2 MiB')
    expect(readWorkspaceFile).not.toHaveBeenCalled()
  })
})
