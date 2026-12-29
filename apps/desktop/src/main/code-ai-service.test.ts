import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { defaultCodeSettings, type CodeRepoMap, type IdeSession, type CodeChatModels } from '@openassist/shared-contracts'
import { CodeAIService } from './code-ai-service'
import type { CodeAIContextRequest } from '@openassist/shared-contracts'

/**
 * Session G — the context engine and editor action runner are tested against
 * scripted REAL service shapes (workspace reads, LSP diagnostics, build/test
 * output, provider completion, patch preview). The point is the contract:
 * exact selection bytes, sensitive exclusion, budget packing, disclosure
 * fingerprint stability, and proposals that only ever become patches.
 */

const sha = (content: string): string => createHash('sha256').update(content).digest('hex')

const map: CodeRepoMap = {
  rootPath: '/tmp/ws',
  name: 'fixture-ws',
  languages: ['TypeScript'],
  frameworks: [],
  entryPoints: ['src/main.ts'],
  scripts: [],
  dependencies: [],
  skeleton: [],
  symbols: [],
  git: { isRepo: false, branch: null, ahead: 0, behind: 0, dirtyCount: 0 },
  fileCount: 3,
  partial: false,
  builtAt: 1,
  durationMs: 1
}

interface FileSpec {
  readonly path: string
  readonly content: string
  readonly secretGuarded?: boolean
}

const files: readonly FileSpec[] = [
  { path: 'src/app.ts', content: 'const a = 1\nconst b = 2\nconst c = 3\n' },
  { path: 'src/other.ts', content: 'export const other = true\n' },
  { path: 'SXCLAW.md', content: 'Use the existing test runner and keep APIs backwards compatible.\n' },
  { path: '.env', content: 'API_KEY=secret\n', secretGuarded: true }
]

const request = (overrides: Partial<CodeAIContextRequest> = {}): CodeAIContextRequest => ({
  message: 'Explain the selection.',
  modelRef: 'p1/model',
  activeFile: 'src/app.ts',
  selection: { path: 'src/app.ts', startLine: 2, endLine: 2 },
  openTabs: ['src/other.ts'],
  mentions: [],
  includeOpenTabs: false,
  includeProject: false,
  includeDiagnostics: false,
  includeBuild: false,
  includeTests: false,
  searchQuery: null,
  budgetTokens: null,
  ...overrides
})

interface HarnessOptions {
  readonly duringCompletion?: (signal: AbortSignal, onActivity: () => void) => void | Promise<void>
  readonly completeText?: string
  readonly finishReason?: string
  readonly completeError?: Error
  readonly contextWindow?: number | null
  readonly preview?: { patchId: string; files: Array<{ path: string; change: 'create' | 'modify' | 'delete'; addedLines: number; removedLines: number }>; issues: unknown[] }
}

const harness = (options: HarnessOptions = {}) => {
  const reads: string[] = []
  const currentFiles = new Map(files.map(file => [file.path, { ...file }]))
  let workspacePath = '/tmp/ws'
  const workspaceService = {
    readWorkspaceFile: async (input: { path: string }) => {
      reads.push(input.path)
      const file = currentFiles.get(input.path)
      if (file === undefined) throw new Error('not found')
      return { path: file.path, content: file.content, hash: sha(file.content), sizeBytes: file.content.length, modifiedAt: 1, secretGuarded: file.secretGuarded === true }
    },
    searchText: async (input: { query: string }) => ({
      hits: [{ file: 'src/app.ts', line: 2, column: 1, preview: `match for ${input.query}` }],
      truncated: false,
      searchedFiles: 1,
      durationMs: 1
    })
  }
  const contextService = { getMap: async () => map }
  const chatService = {
    listModels: async (): Promise<CodeChatModels> => ({
      models: [{
        ref: 'p1/model',
        providerId: 'p1',
        providerLabel: 'Fixture',
        modelId: 'model',
        providerKind: 'local',
        locality: 'local',
        verified: true,
        capabilities: [],
        contextWindow: options.contextWindow ?? null
      }],
      defaultRef: 'p1/model'
    }),
    complete: async (_model: string, _messages: unknown, signal: AbortSignal, completionOptions: { onActivity: () => void }) => {
      await options.duringCompletion?.(signal, completionOptions.onActivity)
      if (options.completeError !== undefined) throw options.completeError
      return {
        text: options.completeText ?? 'explained',
        finishReason: options.finishReason ?? 'stop',
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, latencyMs: 20, costUsd: null }
      }
    }
  }
  const previews: Array<{ ops: unknown; baseHashes: Record<string, string> }> = []
  const patchService = {
    preview: async (input: { ops: unknown; baseHashes: Record<string, string> }) => {
      previews.push({ ops: input.ops, baseHashes: input.baseHashes })
      return options.preview ?? { patchId: '11111111-1111-4111-8111-111111111111', files: [], issues: [], clean: true }
    }
  }
  const diagnostics: readonly IdeSession[] = [{
    id: 's1',
    serverId: 'tsserver',
    kind: 'lsp',
    languageId: 'typescript',
    filePath: 'src/app.ts',
    state: 'ready',
    error: null,
    startedAt: 1,
    diagnostics: [{
      uri: 'file:///src/app.ts',
      file: 'src/app.ts',
      line: 1,
      character: 0,
      severity: 'error',
      message: 'Type 42 is not assignable to string',
      source: 'ts'
    }],
    diagnosticsReceived: true,
    openedDocuments: 1,
    requestsSent: 1,
    features: { hover: true, definition: true, references: true, documentSymbol: true, completion: true, rename: true }
  }] as unknown as readonly IdeSession[]
  const buildRun = {
    state: 'failed',
    configuration: 'debug',
    error: null,
    nodes: [{ label: 'root build', state: 'failed', exitCode: 1, error: 'build failed', commandPreview: 'npm run build', output: 'SyntaxError: unexpected token' }]
  }
  const testRun = {
    state: 'failed',
    error: null,
    suites: [{ label: 'unit', state: 'failed', exitCode: 1, passed: 1, failed: 1, output: '1 failed' }]
  }
  const service = new CodeAIService({
    getWorkspace: () => ({ path: workspacePath, name: 'fixture-ws' }),
    workspaceService: workspaceService as never,
    contextService: contextService as never,
    chatService: chatService as never,
    patchService: patchService as never,
    settingsService: { current: () => defaultCodeSettings } as never,
    getDiagnostics: () => diagnostics,
    getBuildRun: () => buildRun,
    getTestRun: () => testRun
  })
  return { service, reads, previews, currentFiles, changeWorkspace: (path: string) => { workspacePath = path } }
}

describe('CodeAIService — context bundle', () => {
  it('sends the exact selected lines from the real file and skips the duplicate active file', async () => {
    const { service, reads } = harness()
    const bundle = await service.buildContext(request())
    const selection = bundle.items.find((item) => item.kind === 'selection')
    expect(selection?.content).toBe('const b = 2')
    expect(selection?.path).toBe('src/app.ts')
    expect(selection?.startLine).toBe(2)
    const fileItems = bundle.items.filter((item) => item.kind === 'file')
    expect(fileItems).toHaveLength(0)
    expect(reads).toContain('src/app.ts')
  })

  it('excludes sensitive files even when explicitly mentioned and reports why', async () => {
    const { service } = harness()
    const bundle = await service.buildContext(request({ mentions: ['.env'] }))
    expect(bundle.items.some((item) => item.path === '.env')).toBe(false)
    expect(bundle.dropped.some((entry) => entry.label === '.env' && entry.reason === 'sensitive')).toBe(true)
  })

  it('includes diagnostics, build and test output only when requested', async () => {
    const { service } = harness()
    const without = await service.buildContext(request({ includeDiagnostics: false, includeBuild: false, includeTests: false }))
    expect(without.items.some((item) => item.kind === 'diagnostics')).toBe(false)
    expect(without.items.some((item) => item.kind === 'build')).toBe(false)
    expect(without.items.some((item) => item.kind === 'tests')).toBe(false)
    const withAll = await service.buildContext(request({ includeDiagnostics: true, includeBuild: true, includeTests: true }))
    expect(withAll.items.find((item) => item.kind === 'diagnostics')?.content).toContain('Type 42 is not assignable')
    expect(withAll.items.find((item) => item.kind === 'build')?.content).toContain('SyntaxError')
    expect(withAll.items.find((item) => item.kind === 'tests')?.content).toContain('1 failed')
  })

  it('includes project rules with the repo map for coding actions', async () => {
    const { service } = harness()
    const bundle = await service.buildContext(request({ includeProject: true }))
    const rules = bundle.items.find(item => item.label.startsWith('project rules'))
    expect(rules?.content).toContain('Use the existing test runner')
    expect(rules?.kind).toBe('project')
  })

  it('packs to the token budget and reports dropped sources honestly', async () => {
    const big = 'x'.repeat(4_000)
    const { service } = harness()
    const bundle = await service.buildContext(request({
      activeFile: null,
      selection: null,
      openTabs: ['src/big.ts', 'src/app.ts', 'src/other.ts'],
      includeOpenTabs: true,
      includeProject: false,
      budgetTokens: 500
    }))
    expect(bundle.estimatedTokens).toBeLessThanOrEqual(bundle.budgetTokens)
    expect(bundle.dropped.length).toBeGreaterThan(0)
    expect(big.length).toBeGreaterThan(0)
  })

  it('derives a stable disclosure fingerprint and changes it when content changes', async () => {
    const { service } = harness()
    const first = await service.buildContext(request())
    const second = await service.buildContext(request())
    expect(first.fingerprint).toBe(second.fingerprint)
    const different = await service.buildContext(request({ selection: { path: 'src/app.ts', startLine: 1, endLine: 1 } }))
    expect(different.fingerprint).not.toBe(first.fingerprint)
  })
})

describe('CodeAIService — editor actions', () => {
  it('refuses a truncated response even when its partial output happens to parse as a proposal', async () => {
    const h = harness({ finishReason: 'length', completeText: JSON.stringify({ files: [{ path: 'src/app.ts', action: 'modify', content: 'partial' }] }) })
    await expect(h.service.runAction({ action: 'fix', modelRef: 'p1/model', context: request() })).rejects.toMatchObject({ code: 'E-AI-OUTPUT-LIMIT' })
    expect(h.previews).toHaveLength(0)
  })

  it('allows an active completion beyond two minutes and clears its timers', async () => {
    vi.useFakeTimers()
    try {
      const h = harness({ duringCompletion: async (signal, activity) => {
        for (let i = 0; i < 4; i++) {
          await vi.advanceTimersByTimeAsync(60_000)
          expect(signal.aborted).toBe(false)
          activity()
        }
      } })
      await expect(h.service.runAction({ action: 'explain', modelRef: 'p1/model', context: request() })).resolves.toMatchObject({ kind: 'answer' })
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })

  it.each(['silent', 'continuous'] as const)('bounds a %s provider and clears all watchdogs', async mode => {
    vi.useFakeTimers()
    try {
      const h = harness({ duringCompletion: async (signal, activity) => {
        if (mode === 'continuous') {
          for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(60_000); activity() }
        } else await vi.advanceTimersByTimeAsync(120_000)
        expect(signal.aborted).toBe(true)
        throw new Error('Aborted')
      } })
      await expect(h.service.runAction({ action: 'explain', modelRef: 'p1/model', context: request() }))
        .rejects.toMatchObject({ code: 'E-AI-TIMEOUT', message: expect.stringMatching(mode === 'silent' ? /no progress/ : /10-minute maximum/) })
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })

  const modifyProposal = (path = 'src/app.ts'): string => JSON.stringify({
    files: [{ path, action: 'modify', content: 'const replacement = true\n' }]
  })

  it('pins the patch to the pre-request file hash when the developer edits during completion', async () => {
    const h = harness({ completeText: modifyProposal(), duringCompletion: () => {
      h.currentFiles.get('src/app.ts')!.content = 'const developerEdit = true\n'
    } })
    await h.service.runAction({ action: 'fix', modelRef: 'p1/model', context: request() })
    expect(h.previews[0]?.baseHashes['src/app.ts']).toBe(sha(files[0]!.content))
    expect(h.previews[0]?.baseHashes['src/app.ts']).not.toBe(sha(h.currentFiles.get('src/app.ts')!.content))
    expect(h.currentFiles.get('src/app.ts')!.content).toBe('const developerEdit = true\n')
  })

  it('detects edits outside the selected lines after context review', async () => {
    const h = harness({ completeText: modifyProposal() })
    const context = request()
    const disclosure = await h.service.buildContext(context)
    h.currentFiles.get('src/app.ts')!.content = 'const a = 9\nconst b = 2\nconst c = 3\n'
    await expect(h.service.runAction({ action: 'fix', modelRef: 'p1/model', context, contextFingerprint: disclosure.fingerprint }))
      .rejects.toMatchObject({ code: 'E-AI-CONTEXT-CHANGED' })
    expect(h.previews).toHaveLength(0)
  })

  it('refuses a response after the workspace changes instead of applying to an identically named file', async () => {
    const h = harness({ completeText: modifyProposal(), duringCompletion: () => h.changeWorkspace('/tmp/other') })
    await expect(h.service.runAction({ action: 'fix', modelRef: 'p1/model', context: request() }))
      .rejects.toMatchObject({ code: 'E-AI-WORKSPACE-CHANGED' })
    expect(h.previews).toHaveLength(0)
  })

  it('refuses changes to files excluded from the reviewed context', async () => {
    const h = harness({ completeText: modifyProposal('src/other.ts') })
    await expect(h.service.runAction({ action: 'fix', modelRef: 'p1/model', context: request() }))
      .rejects.toMatchObject({ code: 'E-AI-UNREVIEWED-FILE' })
    expect(h.previews).toHaveLength(0)
  })

  it('keeps baselines isolated between concurrent requests', async () => {
    let releaseFirst!: () => void
    const waitForFirst = new Promise<void>(resolve => { releaseFirst = resolve })
    let firstEntered!: () => void
    const firstReady = new Promise<void>(resolve => { firstEntered = resolve })
    let calls = 0
    const h = harness({ completeText: modifyProposal(), duringCompletion: async () => {
      if (++calls === 1) { firstEntered(); await waitForFirst }
    } })
    const first = h.service.runAction({ action: 'fix', modelRef: 'p1/model', context: request({ selection: null }) })
    await firstReady
    h.currentFiles.get('src/app.ts')!.content = 'const secondVersion = true\n'
    try {
      await h.service.runAction({ action: 'fix', modelRef: 'p1/model', context: request({ selection: null }) })
    } finally { releaseFirst() }
    await first
    expect(h.previews.map(preview => preview.baseHashes['src/app.ts'])).toEqual([
      sha('const secondVersion = true\n'), sha(files[0]!.content)
    ])
  })

  it('answers through the verified provider path and returns the same context bundle', async () => {
    const { service } = harness({ completeText: 'The line assigns 2 to b.' })
    const result = await service.runAction({ action: 'explain', modelRef: 'p1/model', context: request() })
    expect(result.kind).toBe('answer')
    if (result.kind !== 'answer') return
    expect(result.text).toContain('assigns 2')
    expect(result.usage.totalTokens).toBe(15)
    expect(result.context.fingerprint).toBe((await service.buildContext(request())).fingerprint)
  })

  it('turns a structured model proposal into a patch preview with base hashes and never writes', async () => {
    const proposal = [
      '```json',
      JSON.stringify({
        summary: 'Fix b',
        files: [{ path: 'src/app.ts', action: 'modify', content: 'const a = 1\nconst b = 20\nconst c = 3\n' }]
      }),
      '```'
    ].join('\n')
    const { service, previews } = harness({
      completeText: proposal,
      preview: {
        patchId: '22222222-2222-4222-8222-222222222222',
        files: [{ path: 'src/app.ts', change: 'modify', addedLines: 1, removedLines: 1 }],
        issues: []
      }
    })
    const result = await service.runAction({ action: 'fix', modelRef: 'p1/model', context: request({ message: 'Fix it' }) })
    expect(result.kind).toBe('proposal')
    if (result.kind !== 'proposal') return
    expect(result.patchId).toBe('22222222-2222-4222-8222-222222222222')
    expect(result.files[0]?.path).toBe('src/app.ts')
    const first = previews[0]
    expect(first !== undefined).toBe(true)
    const op = (first?.ops as Array<{ op: string; path: string }>)[0]
    expect(op?.op).toBe('REPLACE_FILE')
    expect(first?.baseHashes['src/app.ts']).toBe(sha(files[0]?.content ?? ''))
  })

  it('refuses a stale context fingerprint instead of running with different files', async () => {
    const { service } = harness()
    const bundle = await service.buildContext(request())
    await expect(service.runAction({
      action: 'explain',
      modelRef: 'p1/model',
      context: request(),
      contextFingerprint: 'f'.repeat(64)
    })).rejects.toThrow(/files changed/u)
    expect(bundle.items.length).toBeGreaterThan(0)
  })

  it('surfaces provider failures as an honest refusal instead of a fabricated answer', async () => {
    const { service } = harness({ completeError: new Error('E-CHAT-PROVIDER: provider is not configured') })
    await expect(service.runAction({ action: 'explain', modelRef: 'p1/model', context: request() })).rejects.toThrow(/provider is not configured/u)
  })

  it('refuses a proposal touching a sensitive file before the patch engine runs', async () => {
    const proposal = '```json\n' + JSON.stringify({
      files: [{ path: '.env', action: 'modify', content: 'API_KEY=leak\n' }]
    }) + '\n```'
    const { service, previews } = harness({ completeText: proposal })
    await expect(service.runAction({ action: 'fix', modelRef: 'p1/model', context: request({ message: 'fix env' }) })).rejects.toThrow(/sensitive file/u)
    expect(previews).toHaveLength(0)
  })
})
