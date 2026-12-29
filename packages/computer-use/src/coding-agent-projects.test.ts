import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyPatch, detectProjectKind, RepoIndex, selectOracle } from './coding-agent'

const fixtures: string[] = []
afterEach(async () => {
  for (const root of fixtures.splice(0)) await rm(root, {recursive: true, force: true})
})

async function fixture(files: readonly string[]) {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-oracle-'))
  fixtures.push(root)
  for (const file of files) {
    const target = join(root, file)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, '')
  }
  return root
}

describe('language-aware coding oracles', () => {
  it('selects specific project kinds before generic fallbacks', async () => {
    expect(detectProjectKind(await fixture(['pubspec.yaml']))).toBe('flutter')
    expect(detectProjectKind(await fixture(['Cargo.toml']))).toBe('rust')
    expect(detectProjectKind(await fixture(['go.mod']))).toBe('go')
    expect(detectProjectKind(await fixture(['app/build.gradle', 'settings.gradle', 'app/src/main/AndroidManifest.xml']))).toBe('android')
    expect(detectProjectKind(await fixture(['app/build.gradle', 'settings.gradle']))).toBe('java')
    expect(detectProjectKind(await fixture(['build.gradle', 'settings.gradle']))).toBe('java')
    expect(detectProjectKind(await fixture(['src/Program.cs']))).toBe('dotnet')
    expect(detectProjectKind(await fixture(['CMakeLists.txt']))).toBe('cpp')
    expect(detectProjectKind(await fixture(['package.json']))).toBe('node')
    expect(detectProjectKind(await fixture(['pyproject.toml']))).toBe('python')
  })

  it('returns a build or test oracle for supported project families', async () => {
    const cases: readonly [string, string, string][] = [
      ['dotnet', 'App.csproj', 'dotnet'],
      ['cpp', 'build/CMakeCache.txt', 'cmake'],
      ['rust', 'Cargo.toml', 'cargo'],
      ['go', 'go.mod', 'go']
    ]
    for (const [kind, marker, command] of cases) {
      const root = await fixture([marker])
      const oracle = selectOracle(kind as Parameters<typeof selectOracle>[0], root)
      expect(oracle?.command).toBe(command)
      expect(oracle?.cwd).toBe(root)
    }
  })

  it('does not fabricate a TypeScript oracle for plain JavaScript projects', async () => {
    const root = await fixture(['package.json'])
    expect(selectOracle('node', root)).toBeNull()
  })

  it('uses root metadata before source fragments and refuses ambiguous targets', async () => {
    expect(detectProjectKind(await fixture(['package.json','Makefile','src/plugin.cpp']))).toBe('node')
    const root = await fixture(['a.csproj','b.csproj'])
    expect(selectOracle('dotnet', root)).toBeNull()
    await writeFile(join(root, 'App.sln'), '')
    expect(selectOracle('dotnet', root)?.args[1]).toBe('./App.sln')
    expect(selectOracle('cpp', await fixture(['CMakeLists.txt']))).toBeNull()
  })

  it('indexes native and mobile code within budget and preserves the last scan on cancellation', async () => {
    const index = new RepoIndex(await fixture(['main.cpp','app/src/A.kt','src/lib.rs','ui.dart','target/no.rs','.env.json']))
    await index.build(2)
    expect(index.truncated).toBe(true)
    await index.build()
    expect(index.truncated).toBe(false)
    expect(index.files.map(f => f.path).sort()).toEqual(['app/src/A.kt','main.cpp','src/lib.rs','ui.dart'])
    await expect(index.build(1, AbortSignal.abort())).rejects.toThrow()
    expect(index.files).toHaveLength(4)
  })

  it('reuses unchanged files on a second scan and rescans only changed metadata', async () => {
    const root = await fixture(['src/a.ts', 'src/b.ts', 'README.md'])
    const index = new RepoIndex(root)
    await index.build()
    expect(index.stats).toMatchObject({ files: 3, scanned: 3, reused: 0 })
    await index.build()
    expect(index.stats).toMatchObject({ files: 3, scanned: 0, reused: 3 })
    await writeFile(join(root, 'src/a.ts'), 'export const changed = true\n')
    await index.build()
    expect(index.stats).toMatchObject({ files: 3, scanned: 1, reused: 2 })
  })

  it('requires unique context and keeps replacement text literal', async () => {
    const root = await fixture(['a.ts'])
    await writeFile(join(root, 'a.ts'), 'x x')
    const patch = {path:'a.ts',oldText:'x',newText:'$&'}
    expect((await applyPatch(root,patch)).ok).toBe(false)
    expect((await applyPatch(root,{...patch, path:'../other/a.ts'})).ok).toBe(false)
    expect((await applyPatch(root,{...patch,oldText:'x x'})).ok).toBe(true)
    expect(await readFile(join(root, 'a.ts'), 'utf8')).toBe('$&')
  })
})
