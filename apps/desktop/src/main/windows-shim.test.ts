import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isWindowsShim, nodeShimSpawn, resolveNodeShim } from './windows-shim'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock race */ } }
})

const fixture = (options: { shimName?: string; target?: string | null; body?: string; targetOutside?: boolean } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-shim-'))
  dirs.push(root)
  const pkgRoot = options.targetOutside === true ? root : join(root, 'node_modules')
  const binDir = options.targetOutside === true ? join(root, 'elsewhere', '.bin') : join(pkgRoot, '.bin')
  mkdirSync(binDir, { recursive: true })
  mkdirSync(join(pkgRoot, 'pkg', 'bin'), { recursive: true })
  if (options.target !== null) {
    writeFileSync(join(pkgRoot, 'pkg', 'bin', 'tool.js'), '#!/usr/bin/env node\nconsole.log("ok")\n')
  }
  const shimPath = join(binDir, options.shimName ?? 'tool.cmd')
  writeFileSync(shimPath, options.body ?? [
    '@ECHO off',
    'SETLOCAL',
    'CALL :find_dp0',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\..\\pkg\\bin\\tool.js" %*'
  ].join('\r\n'))
  return { root, shimPath, packageDir: pkgRoot }
}

const WINDOWS = process.platform === 'win32'

describe('windows-shim resolver (npm-style Node shims)', () => {
  it('resolves the real Node script behind a valid .cmd shim', () => {
    if (!WINDOWS) return expect(resolveNodeShim('x.cmd')).toBeNull()
    const { shimPath, packageDir } = fixture()
    expect(resolveNodeShim(shimPath)?.script).toBe(realpathSync(join(packageDir, 'pkg', 'bin', 'tool.js')))
    expect(isWindowsShim(shimPath)).toBe(true)
    expect(isWindowsShim(fixture({ shimName: 'tool.exe' }).shimPath)).toBe(false)
  })

  it('handles shims under a path containing spaces', () => {
    if (!WINDOWS) return
    const { shimPath, packageDir } = fixture({ shimName: 'my tool.cmd' })
    expect(resolveNodeShim(shimPath)?.script).toBe(realpathSync(join(packageDir, 'pkg', 'bin', 'tool.js')))
  })

  it('refuses missing targets, malformed bodies, ambiguity and out-of-root targets', () => {
    if (!WINDOWS) return
    expect(resolveNodeShim(fixture({ target: null }).shimPath)).toBeNull()
    expect(resolveNodeShim(fixture({ body: 'echo hello\r\n' }).shimPath)).toBeNull()
    // Two DISTINCT valid-looking target declarations → ambiguous, refused without
    // consulting the filesystem (the ambiguity branch is reached first).
    expect(resolveNodeShim(fixture({ body: '"%dp0%\\..\\a.js" %*\r\n"%dp0%\\..\\b.js" %*\r\n' }).shimPath)).toBeNull()
    const outside = fixture({ targetOutside: true })
    writeFileSync(join(outside.root, 'pkg', 'bin', 'tool.js'), 'console.log(1)\n')
    expect(resolveNodeShim(outside.shimPath)).toBeNull()
    expect(resolveNodeShim(fixture({ shimName: 'tool.bat' }).shimPath)).not.toBeNull()
  })
})

describe('nodeShimSpawn argument boundaries', () => {
  it('launches Electron as Node with the script first and argv exactly preserved', () => {
    const spawn = nodeShimSpawn('C:/pkg/bin/tool.js', ['--format', 'json', 'file with space.ts', 'a"b$c'])
    expect(spawn.file).toBe(process.execPath)
    expect(spawn.args).toEqual(['C:/pkg/bin/tool.js', '--format', 'json', 'file with space.ts', 'a"b$c'])
    expect(spawn.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' })
  })
})
