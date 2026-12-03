/**
 * Language toolchains — the pure parts.
 *
 * The detection below is what turns "the user opened a folder" into "install the
 * compiler this folder needs", so it is tested against real files on disk rather
 * than a mocked fs: the whole point is that a manifest's PRESENCE is the evidence.
 *
 * The probe/install machinery needs a child process and is exercised end-to-end by
 * the Languages surface; here we pin the two pure helpers that the refusal copy
 * depends on.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectWorkspaceToolchains, firstVersionLine, installFailureMessage, LANGUAGE_CATALOG, TEMPLATE_TOOLCHAINS } from './language-toolchains'
import { codeProjectTemplateSchema } from '@openassist/shared-contracts'

const created: string[] = []

function project(files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-lang-'))
  created.push(root)
  for (const file of files) {
    if (file.endsWith('/')) {
      mkdirSync(join(root, file), { recursive: true })
      continue
    }
    writeFileSync(join(root, file), '', 'utf8')
  }
  return root
}

afterEach(() => {
  for (const root of created.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('detectWorkspaceToolchains', () => {
  it('reads a Node project from package.json', () => {
    expect(detectWorkspaceToolchains(project(['package.json']))).toEqual(['node'])
  })

  it('reads a Python project from any of its manifest spellings', () => {
    expect(detectWorkspaceToolchains(project(['pyproject.toml']))).toEqual(['python'])
    expect(detectWorkspaceToolchains(project(['requirements.txt']))).toEqual(['python'])
  })

  it('reads a CMake C++ project as C++ PLUS the cmake tool', () => {
    expect(detectWorkspaceToolchains(project(['CMakeLists.txt']))).toEqual(['cpp', 'cmake'])
  })

  it('detects a C++ project from a bare source file', () => {
    expect(detectWorkspaceToolchains(project(['main.cpp']))).toEqual(['cpp'])
  })

  it('reads a .NET project from a csproj or a solution', () => {
    expect(detectWorkspaceToolchains(project(['App.csproj']))).toEqual(['dotnet'])
    expect(detectWorkspaceToolchains(project(['App.sln']))).toEqual(['dotnet'])
    // Case does not hide a project on a case-sensitive filesystem.
    expect(detectWorkspaceToolchains(project(['APP.CSPROJ']))).toEqual(['dotnet'])
  })

  it('reads a multi-language workspace without dropping either language', () => {
    const root = project(['package.json', 'Cargo.toml', 'go.mod', 'pubspec.yaml'])
    expect(detectWorkspaceToolchains(root)).toEqual(['node', 'rust', 'go', 'flutter'])
  })

  it('returns an empty list for a folder with no manifest and no source', () => {
    expect(detectWorkspaceToolchains(project(['notes.md']))).toEqual([])
  })

  it('returns an empty list for a path that does not exist instead of throwing', () => {
    expect(detectWorkspaceToolchains(join(tmpdir(), 'sxclaw-does-not-exist-000'))).toEqual([])
  })
})

describe('firstVersionLine', () => {
  it('returns the first line carrying a version', () => {
    expect(firstVersionLine('warning\nnode v24.1.0\ncopyright')).toBe('node v24.1.0')
  })

  it('returns null when nothing looks like a version', () => {
    expect(firstVersionLine('command not found')).toBeNull()
  })

  it('caps the length so a surprising output cannot blow up the row', () => {
    const line = `v1.2.3 ${'x'.repeat(400)}`
    expect(firstVersionLine(line)?.length).toBe(120)
  })
})

describe('installFailureMessage', () => {
  it('names elevation instead of echoing a raw winget code alone', () => {
    expect(installFailureMessage(1, ['Access is denied'])).toContain('administrator')
  })

  it('explains a hash refusal as a refused install', () => {
    expect(installFailureMessage(1, ['Install flow ended with 0x8a15005e'])).toContain('hash check')
  })

  it('keeps the installer output in the reason when it is the only evidence', () => {
    expect(installFailureMessage(2, ['some unexpected thing'])).toContain('some unexpected thing')
  })

  it('is honest when there is no output at all', () => {
    expect(installFailureMessage(null, [])).toContain('unknown')
  })
})

describe('template coverage', () => {
  it('every project template except the deliberately empty ones maps to a real toolchain', () => {
    const ids = new Set(LANGUAGE_CATALOG.map((entry) => entry.id))
    // The contract owns the template list, so coverage cannot drift from it.
    for (const template of codeProjectTemplateSchema.options) {
      if (template === 'empty' || template === 'web-static') continue
      const toolchains = TEMPLATE_TOOLCHAINS[template] ?? []
      // A template that needs a compiler but names none would scaffold a project
      // that cannot build — the exact dead end this catalog exists to prevent.
      expect(toolchains.length, `${template} names no toolchain`).toBeGreaterThan(0)
      for (const id of toolchains) expect(ids.has(id), `${template} -> unknown ${id}`).toBe(true)
    }
  })
})
