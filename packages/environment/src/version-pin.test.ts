import { describe, expect, it } from 'vitest'
import {
  chooseVersionFile,
  isExactVersion,
  renderVersionFile,
  versionFileCandidates
} from './version-pin'

/**
 * E15's pin renderer is the last place before a user's repository is written. These
 * tests fence the rules that keep that write honest:
 *
 *  - the chosen file is one the ecosystem actually reads, and an existing pin file is
 *    updated rather than shadowed by a second one;
 *  - only an exact version can be written (no ranges, channels, whitespace/newlines);
 *  - a structured file (rust-toolchain.toml, global.json) keeps everything it already
 *    says, or the write is refused rather than silently destroying it.
 */
describe('E15 version pinning — file choice', () => {
  it('uses each ecosystem’s real version file and prefers one that already exists', () => {
    expect(versionFileCandidates('node')).toEqual(['.nvmrc', '.node-version'])
    expect(chooseVersionFile('node', () => false)).toBe('.nvmrc')
    expect(chooseVersionFile('node', (file) => file === '.node-version')).toBe('.node-version')
    expect(chooseVersionFile('python', () => false)).toBe('.python-version')
    expect(chooseVersionFile('ruby', () => false)).toBe('.ruby-version')
    expect(chooseVersionFile('rust', () => true)).toBe('rust-toolchain.toml')
    expect(chooseVersionFile('rust', (file) => file === 'rust-toolchain')).toBe('rust-toolchain')
    expect(chooseVersionFile('dotnet', () => false)).toBe('global.json')
  })

  it('refuses a version that is not exactly one version', () => {
    for (const value of ['', '>=20', 'lts/*', '22.x', '22.11.0\nrm -rf /', ' 22.11.0', 'v22.11.0', 'latest']) {
      expect(isExactVersion(value)).toBe(false)
    }
    for (const value of ['22', '22.11.0', '1.79.0', '3.13.1', '8.0.204', '1.80.0-nightly']) {
      expect(isExactVersion(value)).toBe(true)
    }
  })
})

describe('E15 version pinning — rendering', () => {
  it('writes a single exact value plus a trailing newline for dotfiles', () => {
    expect(renderVersionFile({ tool: 'node', file: '.nvmrc', version: '22.11.0', currentContent: null }))
      .toEqual({ ok: true, content: '22.11.0\n' })
    expect(renderVersionFile({ tool: 'python', file: '.python-version', version: '3.13.1', currentContent: '3.12.0\n' }))
      .toEqual({ ok: true, content: '3.13.1\n' })
    expect(renderVersionFile({ tool: 'ruby', file: '.ruby-version', version: '3.3.1', currentContent: null }))
      .toEqual({ ok: true, content: '3.3.1\n' })
  })

  it('refuses to discard a multi-version dotfile', () => {
    const rendered = renderVersionFile({
      tool: 'python',
      file: '.python-version',
      version: '3.13.1',
      currentContent: '3.11.9\n3.12.4\n'
    })
    expect(rendered.ok).toBe(false)
    if (!rendered.ok) {
      expect(rendered.code).toBe('E-PIN-FORMAT')
      expect(rendered.message).toContain('3.11.9, 3.12.4')
    }
  })

  it('replaces only the channel in rust-toolchain.toml and keeps components/targets', () => {
    const current = '[toolchain]\nchannel = "1.78.0"\ncomponents = ["rustfmt", "clippy"]\ntargets = ["x86_64-unknown-linux-gnu"]\n'
    const rendered = renderVersionFile({ tool: 'rust', file: 'rust-toolchain.toml', version: '1.79.0', currentContent: current })
    expect(rendered).toEqual({
      ok: true,
      content: '[toolchain]\nchannel = "1.79.0"\ncomponents = ["rustfmt", "clippy"]\ntargets = ["x86_64-unknown-linux-gnu"]\n'
    })
  })

  it('adds a missing channel to an existing [toolchain] section', () => {
    const rendered = renderVersionFile({
      tool: 'rust',
      file: 'rust-toolchain.toml',
      version: '1.79.0',
      currentContent: '[toolchain]\ncomponents = ["clippy"]\n'
    })
    expect(rendered).toEqual({ ok: true, content: '[toolchain]\nchannel = "1.79.0"\ncomponents = ["clippy"]\n' })
  })

  it('creates rust-toolchain.toml, and treats the legacy bare file as one value', () => {
    expect(renderVersionFile({ tool: 'rust', file: 'rust-toolchain.toml', version: '1.79.0', currentContent: null }))
      .toEqual({ ok: true, content: '[toolchain]\nchannel = "1.79.0"\n' })
    expect(renderVersionFile({ tool: 'rust', file: 'rust-toolchain', version: '1.79.0', currentContent: '1.78.0\n' }))
      .toEqual({ ok: true, content: '1.79.0\n' })
  })

  it('updates global.json structurally, preserving unrelated keys and order', () => {
    const current = '{\n  "sdk": {\n    "version": "8.0.100",\n    "rollForward": "latestPatch"\n  },\n  "msbuild-sdks": {\n    "Example.Sdk": "1.0.0"\n  }\n}\n'
    const rendered = renderVersionFile({ tool: 'dotnet', file: 'global.json', version: '8.0.204', currentContent: current })
    expect(rendered.ok).toBe(true)
    if (!rendered.ok) return
    expect(JSON.parse(rendered.content)).toEqual({
      sdk: { version: '8.0.204', rollForward: 'latestPatch' },
      'msbuild-sdks': { 'Example.Sdk': '1.0.0' }
    })
    expect(rendered.content).toContain('"rollForward": "latestPatch"')
  })

  it('creates global.json when absent, and refuses one it cannot preserve', () => {
    expect(renderVersionFile({ tool: 'dotnet', file: 'global.json', version: '8.0.204', currentContent: null }))
      .toEqual({ ok: true, content: '{\n  "sdk": {\n    "version": "8.0.204"\n  }\n}\n' })

    const withComment = renderVersionFile({
      tool: 'dotnet',
      file: 'global.json',
      version: '8.0.204',
      currentContent: '{\n  // keep this note\n  "sdk": { "version": "8.0.100" }\n}\n'
    })
    expect(withComment.ok).toBe(false)
    if (!withComment.ok) expect(withComment.code).toBe('E-PIN-FORMAT')
  })

  it('refuses a file that is not that tool’s version file', () => {
    const rendered = renderVersionFile({ tool: 'node', file: '.python-version', version: '22.11.0', currentContent: null })
    expect(rendered.ok).toBe(false)
    if (!rendered.ok) expect(rendered.code).toBe('E-PIN-UNSUPPORTED')
  })
})
