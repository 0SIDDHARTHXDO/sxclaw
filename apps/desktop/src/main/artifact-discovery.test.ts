import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { artifactRootsFor, discoverProjectArtifacts } from './artifact-discovery'

const roots: string[] = []
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

const makeWorkspace = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-artifacts-'))
  roots.push(root)
  return root
}

const write = (root: string, relative: string, content = 'x'): string => {
  const absolute = join(root, ...relative.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return absolute
}

const project = (kind: Parameters<typeof discoverProjectArtifacts>[1]['kind'], root = 'packages/app', buildSystems: Parameters<typeof discoverProjectArtifacts>[1]['buildSystems'] = []): Parameters<typeof discoverProjectArtifacts>[1] => ({
  id: root.length === 0 ? '.' : root,
  label: 'app',
  root,
  kind,
  buildSystems
})

describe('artifact discovery', () => {
  it('declares provider output roots per configuration, never a workspace-wide guess', () => {
    expect(artifactRootsFor('rust', [], 'debug').map((spec) => spec.path)).toEqual(['target/debug'])
    expect(artifactRootsFor('rust', [], 'release').map((spec) => spec.path)).toEqual(['target/release'])
    expect(artifactRootsFor('node', [], 'debug').map((spec) => spec.path)).toEqual(['dist', 'build'])
    expect(artifactRootsFor('python', [], 'debug')).toEqual([])
    expect(artifactRootsFor('csharp', ['csc'], 'debug').map((spec) => spec.path)).toEqual(['app.exe', 'bin'])
  })

  it('distinguishes discovered, stale, expected and missing outputs by real metadata', () => {
    const workspace = makeWorkspace()
    write(workspace, 'packages/app/dist/app.js')
    const now = Date.now()

    const discovered = discoverProjectArtifacts(workspace, project('node'), 'debug', now - 60_000)
    expect(discovered.roots.find((root) => root.root === 'dist')).toMatchObject({ state: 'discovered' })
    expect(discovered.roots.find((root) => root.root === 'dist')?.files[0]?.path).toBe('packages/app/dist/app.js')

    const stale = discoverProjectArtifacts(workspace, project('node'), 'debug', now + 60_000)
    expect(stale.roots.find((root) => root.root === 'dist')?.state).toBe('stale')

    const expected = discoverProjectArtifacts(workspace, project('node'), 'debug', null)
    expect(expected.roots.find((root) => root.root === 'dist')?.state).toBe('expected')
    expect(expected.roots.find((root) => root.root === 'build')).toMatchObject({ state: 'missing', files: [] })
  })

  it('keeps Debug and Release outputs independent', () => {
    const workspace = makeWorkspace()
    write(workspace, 'svc/target/debug/app')
    write(workspace, 'svc/target/release/app')
    const debug = discoverProjectArtifacts(workspace, project('rust', 'svc'), 'debug', Date.now() - 1_000)
    expect(debug.roots.map((root) => root.root)).toEqual(['target/debug'])
    expect(debug.roots[0]?.files.map((file) => file.path)).toEqual(['svc/target/debug/app'])
    const release = discoverProjectArtifacts(workspace, project('rust', 'svc'), 'release', Date.now() - 1_000)
    expect(release.roots[0]?.root).toBe('target/release')
  })

  it('reports multiple files and ignores symlinks instead of following them', () => {
    const workspace = makeWorkspace()
    const outside = makeWorkspace()
    write(outside, 'secret.txt', 'outside data')
    write(workspace, 'packages/app/dist/a.js')
    write(workspace, 'packages/app/dist/nested/b.js')
    // A directory junction needs no elevated privilege on Windows; it points outside the
    // workspace and must never be traversed.
    symlinkSync(outside, join(workspace, 'packages/app/dist', 'outside-link'), 'junction')
    const result = discoverProjectArtifacts(workspace, project('node'), 'debug', Date.now() - 10_000)
    const dist = result.roots.find((root) => root.root === 'dist')
    expect(dist?.files.map((file) => file.path).sort()).toEqual(['packages/app/dist/a.js', 'packages/app/dist/nested/b.js'])
    expect(dist?.files.every((file) => !file.path.includes('outside-link'))).toBe(true)
  })

  it('refuses an output root that is a symlink escaping the workspace', () => {
    const workspace = makeWorkspace()
    const outside = makeWorkspace()
    write(outside, 'dist/evil.js')
    mkdirSync(join(workspace, 'packages/app'), { recursive: true })
    symlinkSync(join(outside, 'dist'), join(workspace, 'packages/app/dist'), 'junction')
    const result = discoverProjectArtifacts(workspace, project('node'), 'debug', Date.now())
    const dist = result.roots.find((root) => root.root === 'dist')
    expect(dist?.state).toBe('inaccessible')
    expect(dist?.files).toEqual([])
  })

  it('refuses a single-file artifact that resolves outside the workspace', () => {
    const workspace = makeWorkspace()
    const outside = makeWorkspace()
    write(outside, 'payload.txt', 'outside data')
    mkdirSync(join(workspace, 'packages/app'), { recursive: true })
    symlinkSync(outside, join(workspace, 'packages/app/app.exe'), 'junction')
    const result = discoverProjectArtifacts(workspace, project('csharp', 'packages/app', ['csc']), 'debug', Date.now())
    expect(result.roots.find((root) => root.root === 'app.exe')?.state).toBe('inaccessible')
  })

  it('reports a project with no declared outputs as having none', () => {
    const workspace = makeWorkspace()
    expect(discoverProjectArtifacts(workspace, project('python', 'py'), 'debug', null).roots).toEqual([])
  })
})
