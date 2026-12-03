import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IdeService } from './ide-service'

// Isolated fixture only; never installs tools as a side effect of running tests.
const fixture = process.env.SXCLAW_E2E_LSP_FIXTURE
const bin = fixture ? join(fixture, 'node_modules', '.bin') : ''
const available = !!fixture && existsSync(join(bin, process.platform === 'win32' ? 'vscode-html-language-server.cmd' : 'vscode-html-language-server'))

describe.skipIf(!available)('real HTML and CSS language servers', () => {
  it.each([
    ['index.html', '<di', 3, 'div', 'vscode-html-language-server'],
    ['style.css', 'a { col }', 7, 'color', 'vscode-css-language-server']
  ] as const)('initializes and provides actual completion for %s', async (file, text, character, expected, serverId) => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-web-lsp-'))
    await writeFile(join(root, file), text)
    const service = new IdeService({
      getWorkspaceRoot: () => root,
      getWorkspaceTrust: () => 'trusted',
      getChildEnv: () => ({ ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` }) as Record<string, string>,
      onEvent: () => undefined
    })
    try {
      const session = await service.openLspSession({ serverId: null, filePath: file })
      expect(session).toMatchObject({ state: 'ready', serverId })
      const result = await service.completion({ sessionId: session.id, line: 0, character })
      expect(result.items.some((entry) => entry.label === expected)).toBe(true)
      await service.disposeForWorkspaceChange()
      expect(service.listLspSessions()).toHaveLength(0)
    } finally {
      await service.shutdown()
      // Windows may retain the exited language server's cwd briefly. Cleanup
      // is bounded and still fails if the fixture remains locked.
      await rm(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
    }
  }, 60_000)
})
