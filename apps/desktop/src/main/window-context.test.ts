import { describe, expect, it } from 'vitest'
import type { Workspace } from '@openassist/shared-contracts'
import { currentWindowScope, currentWindowWorkspace, runWithWindowScope } from './window-context'

const workspace = (path: string): Workspace => ({ path, name: path.split(/[\\/]/u).pop() ?? path })

describe('window scope', () => {
  it('keeps two native windows independent, including a deliberately empty one', async () => {
    const a: Workspace | null = workspace('C:\\work\\a')
    const b: Workspace | null = null
    const scopeA = { windowId: 'a', get workspace() { return a }, setWorkspace: () => undefined }
    const scopeB = { windowId: 'b', get workspace() { return b }, setWorkspace: () => undefined }
    const readings = await Promise.all([
      runWithWindowScope(scopeA, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        return currentWindowWorkspace()
      }),
      runWithWindowScope(scopeB, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1))
        return currentWindowWorkspace()
      })
    ])
    expect(readings).toEqual([workspace('C:\\work\\a'), null])
  })

  it('nests scopes and restores the outer window afterwards', () => {
    const outer = { windowId: 'outer', workspace: workspace('C:\\outer'), setWorkspace: () => undefined }
    const inner = { windowId: 'inner', workspace: workspace('C:\\inner'), setWorkspace: () => undefined }
    expect(runWithWindowScope(outer, () => runWithWindowScope(inner, () => currentWindowScope()?.windowId))).toBe('inner')
    expect(runWithWindowScope(outer, () => currentWindowScope()?.windowId)).toBe('outer')
    expect(currentWindowWorkspace()).toBeUndefined()
  })
})
