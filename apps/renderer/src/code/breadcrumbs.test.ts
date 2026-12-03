import { describe, expect, it } from 'vitest'
import { buildBreadcrumbs } from './breadcrumbs'

/**
 * buildBreadcrumbs is pure, so it is tested directly with no DOM. The dropdown
 * fetch that CodeBreadcrumbs.tsx layers on top is a thin wrapper over the real
 * codefs.listDir IPC and is exercised in the app, not stubbed here.
 */
describe('buildBreadcrumbs', () => {
  it('splits a nested file path into root + folder + file crumbs', () => {
    const crumbs = buildBreadcrumbs('src/code/foo.ts', 'proj')
    expect(crumbs.map((crumb) => crumb.name)).toEqual(['proj', 'src', 'code', 'foo.ts'])
    expect(crumbs.map((crumb) => crumb.listDir)).toEqual(['', 'src', 'src/code', 'src/code'])
    expect(crumbs.map((crumb) => crumb.isFile)).toEqual([false, false, false, true])
    expect(crumbs.at(-1)?.filePath).toBe('src/code/foo.ts')
  })

  it('lists the parent for the file crumb so its siblings are reachable', () => {
    // The file crumb must not list itself — a file has no children.
    expect(buildBreadcrumbs('a/b/c.ts', 'w').at(-1)?.listDir).toBe('a/b')
  })

  it('yields root + file for a top-level file', () => {
    const crumbs = buildBreadcrumbs('readme.md', 'proj')
    expect(crumbs.map((crumb) => crumb.name)).toEqual(['proj', 'readme.md'])
    expect(crumbs[1]?.listDir).toBe('')
    expect(crumbs[1]?.filePath).toBe('readme.md')
  })

  it('returns only the root crumb for an empty path', () => {
    const crumbs = buildBreadcrumbs('', 'proj')
    expect(crumbs).toHaveLength(1)
    expect(crumbs[0]).toEqual({ name: 'proj', listDir: '', filePath: null, isFile: false })
  })

  it('drops stray/duplicate slashes rather than emitting blank crumbs', () => {
    expect(buildBreadcrumbs('src//deep/', 'w').map((crumb) => crumb.name)).toEqual(['w', 'src', 'deep'])
  })
})
