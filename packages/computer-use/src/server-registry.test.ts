import { describe, expect, it } from 'vitest'
import { IDE_SERVERS, languageIdForPath, lspServersFor, dapServersFor, probeIdeServers } from './server-registry'

it('probes only relevant servers and preserves registry order and availability', () => {
  const options={env:{},workspaceRoot:null}
  const all=probeIdeServers(options)
  for(const lang of new Set(IDE_SERVERS.flatMap(s=>s.languages))) {
    expect(lspServersFor(lang,options)).toEqual(all.filter(s=>s.kind==='lsp' && s.languages.includes(lang)))
    expect(dapServersFor(lang,options)).toEqual(all.filter(s=>s.kind==='dap' && s.languages.includes(lang)))
  }
  const unused = {get env():never {throw Error('unrelated environment probe')}}
  expect(lspServersFor('unknown-language',unused)).toEqual([])
  expect(dapServersFor('unknown-language',unused)).toEqual([])
})

/**
 * The compiled-language adapters are REGISTRY entries: they let SXCLAW resolve and
 * speak LSP to an already-installed server. Their presence must never be read as
 * "the language is fully supported" — availability needs the executable on disk.
 */
describe('IDE server registry — compiled-language adapters', () => {
  it('routes web, Go and Rust files to their registered servers without claiming installation', () => {
    for (const [extension, language, id] of [
      ['html', 'html', 'vscode-html-language-server'], ['htm', 'html', 'vscode-html-language-server'],
      ['css', 'css', 'vscode-css-language-server'], ['scss', 'scss', 'vscode-css-language-server'],
      ['less', 'less', 'vscode-css-language-server'], ['go', 'go', 'gopls'],
      ['rs', 'rust', 'rust-analyzer'], ['vue', 'vue', 'vue-language-server'], ['svelte', 'svelte', 'svelte-language-server']
    ]) {
      expect(languageIdForPath(`src/file.${extension}`)).toBe(language)
      const result = lspServersFor(language!, { env: {}, workspaceRoot: null }).find((entry) => entry.id === id)
      expect(result).toBeDefined()
      expect(result?.available).toBe(false)
    }
  })
  const byId = (id: string) => IDE_SERVERS.find((server) => server.id === id)

  it('declares clangd, gopls, rust-analyzer, jdtls, OmniSharp and the Vue/Svelte servers as LSP', () => {
    for (const [id, language] of [
      ['clangd', 'cpp'],
      ['gopls', 'go'],
      ['rust-analyzer', 'rust'],
      ['jdtls', 'java'],
      ['omnisharp', 'csharp'],
      ['vue-language-server', 'vue'],
      ['svelte-language-server', 'svelte']
    ] as const) {
      const server = byId(id)
      expect(server, id).toBeDefined()
      expect(server?.kind).toBe('lsp')
      expect(server?.languages).toContain(language)
      expect(server?.installHint.length).toBeGreaterThan(0)
    }
  })

  it('keeps the preference order: cpp resolves clangd, go gopls, rust rust-analyzer', () => {
    const emptyEnv = { env: {} as Record<string, string>, workspaceRoot: null }
    expect(lspServersFor('cpp', emptyEnv).map((server) => server.id)).toContain('clangd')
    expect(lspServersFor('go', emptyEnv).map((server) => server.id)).toContain('gopls')
    expect(lspServersFor('rust', emptyEnv).map((server) => server.id)).toContain('rust-analyzer')
    // A missing executable is reported honestly, never "available".
    for (const id of ['clangd', 'gopls', 'rust-analyzer', 'jdtls', 'omnisharp']) {
      const availability = lspServersFor(byId(id)?.languages[0] ?? '', emptyEnv).find((entry) => entry.id === id)
      expect(availability?.available).toBe(false)
      expect(availability?.resolvedPath).toBeNull()
    }
  })

  it('routes C#, C/C++ headers and Java source to registered language families', () => {
    expect(languageIdForPath('src/Program.cs')).toBe('csharp')
    expect(languageIdForPath('src/main.c')).toBe('c')
    for (const extension of ['cc', 'cpp', 'cxx', 'h', 'hpp']) expect(languageIdForPath(`src/file.${extension}`)).toBe('cpp')
    expect(languageIdForPath('src/Main.java')).toBe('java')
  })

  it('uses a config-disabled clangd baseline; main owns validated compile-command args', () => {
    expect(byId('clangd')?.args).toEqual(['--background-index', '--enable-config=false'])
    expect(byId('clangd')?.args.some((arg) => arg.startsWith('--compile-commands-dir'))).toBe(false)
  })

  it('uses versioned stdio native adapter arguments without unsupported LLDB flags', () => {
    expect(byId('lldb-dap')).toMatchObject({ transport: 'stdio', args: [], dapAdapterId: 'lldb-dap' })
    expect(byId('lldb-dap')).not.toHaveProperty('tcpArgs')
    expect(byId('gdb')).toMatchObject({ transport: 'stdio', args: ['--interpreter=dap', '-nx', '-nh', '--quiet'] })
  })

  it('offers approved existing binaries and correct LLVM licensing, not installer/fallback claims', () => {
    const lldb = byId('lldb-dap')!
    expect(lldb.installHint).toContain('Apache-2.0 WITH LLVM-exception')
    expect(lldb.installHint).not.toMatch(/UIUC|NCSA|official LLVM Windows release/u)
    expect(lldb.companionNote).not.toMatch(/used as a fallback/u)
    expect(lldb.companionNote).toContain('never silently replaced')
    for (const id of ['lldb-dap', 'gdb', 'clangd']) expect(byId(id)?.installHint).toContain('existing approved')
    expect(byId('gdb')?.companionNote).toContain('version banner alone does not prove')
  })

  it('does not invent servers for languages with no adapter', () => {
    expect(lspServersFor('sql', { env: {}, workspaceRoot: null })).toEqual([])
  })
})
