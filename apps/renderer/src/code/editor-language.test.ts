import { describe, expect, it } from 'vitest'
import { languageIdForPath, setContributedLanguageExtensions } from './editor-language'

describe('languageIdForPath', () => {
  it('maps common source extensions to Monaco language ids', () => {
    for (const path of ['app.manifest', 'App.config', 'app.vcxproj', 'app.vcxproj.filters']) expect(languageIdForPath(path)).toBe('xml')
    expect(languageIdForPath('src/index.ts')).toBe('typescript')
    expect(languageIdForPath('src/App.tsx')).toBe('typescript')
    expect(languageIdForPath('server.mjs')).toBe('javascript')
    expect(languageIdForPath('package.json')).toBe('json')
    expect(languageIdForPath('styles.scss')).toBe('scss')
    expect(languageIdForPath('index.html')).toBe('html')
    expect(languageIdForPath('README.md')).toBe('markdown')
    expect(languageIdForPath('app/build.gradle.kts')).toBe('kotlin')
    expect(languageIdForPath('settings.gradle.kts')).toBe('kotlin')
    expect(languageIdForPath('main.py')).toBe('python')
    expect(languageIdForPath('lib.rs')).toBe('rust')
    expect(languageIdForPath('cmd/main.go')).toBe('go')
    expect(languageIdForPath('native/main.cpp')).toBe('cpp')
    expect(languageIdForPath('render.c')).toBe('c')
    expect(languageIdForPath('compose.yml')).toBe('yaml')
    expect(languageIdForPath('run.ps1')).toBe('powershell')
  })

  it('maps well-known extensionless files', () => {
    expect(languageIdForPath('dockerfile')).toBe('dockerfile')
    expect(languageIdForPath('Makefile')).toBe('makefile')
  })

  it('falls back to plaintext for unknown, dotfiles, and key material', () => {
    expect(languageIdForPath('archive.xyz')).toBe('plaintext')
    expect(languageIdForPath('.gitignore')).toBe('plaintext')
    expect(languageIdForPath('secrets/server.pem')).toBe('plaintext')
    expect(languageIdForPath('id_rsa')).toBe('plaintext')
  })

  it('detects extensions contributed by enabled extensions, and forgets them when disabled', () => {
    setContributedLanguageExtensions([{ languageId: 'sample', extensions: ['.sample', '.smp'] }])
    expect(languageIdForPath('src/example.sample')).toBe('sample')
    expect(languageIdForPath('EXAMPLE.SMP')).toBe('sample')
    // A contributed extension may win over the built-in table (a language pack can
    // intentionally remap an existing suffix), and built-ins still resolve.
    expect(languageIdForPath('main.py')).toBe('python')

    setContributedLanguageExtensions([])
    expect(languageIdForPath('src/example.sample')).toBe('plaintext')
    expect(languageIdForPath('main.py')).toBe('python')
  })
})
