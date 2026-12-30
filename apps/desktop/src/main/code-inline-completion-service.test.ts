import { rmSync } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { ModelAdapter, StreamEvent } from '@openassist/providers'
import type { ProviderRecord } from '@openassist/database'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { CodeInlineCompletionService, InlineCompletionError, cleanContinuation } from './code-inline-completion-service'
import { relatedExports } from '../../../renderer/src/code/related-exports'

it('uses direct imports only and sends bounded export names without private values', () => {
  const unseen = vi.fn(() => 'export const unseen = 99')
  const opened = new Map([
    ['shared/index.ts', () => 'export function price() {}\nexport const apiKey = 3\nexport interface Cart {}'],
    ['src/b.ts', () => 'export async function pay() {}\nexport const price = 3'],
    ['src/c.ts', unseen]
  ])
  const prefix = 'import { price } from "../shared"\nimport { pay } from "./b.js"\nimport "lib"'
  expect(relatedExports('src/a.ts', prefix, opened)).toEqual(['price','Cart','pay'])
  expect(relatedExports('src/a.ts', 'import "../../src/c"', opened)).toEqual([])
  expect(unseen).not.toHaveBeenCalled()
})

it('provides open dependency names in C++, Dart and Python without private identifiers', () => {
  const tabs = new Map([
    ['core/lib.hpp', () => 'struct Invoice {};\nusing api_key = int;'],
    ['ui/bill.dart', () => 'class Price {}\nclass _Hidden {}'],
    ['core/tax.py', () => 'def rate(): pass\ndef _internal(): pass']
  ])
  expect(relatedExports('ui/app.cpp','#include "../core/lib.hpp"',tabs)).toEqual(['Invoice'])
  expect(relatedExports('ui/main.dart',"import 'bill.dart';",tabs)).toEqual(['Price'])
  expect(relatedExports('core/service/client.py','from ..tax import rate',tabs)).toEqual(['rate'])
  expect(relatedExports('core/service/client.py','from ....tax import rate',tabs)).toEqual([])
})

it('keeps multi-line completions but removes echoed source and existing closing text', () => {
  const prefix = 'function sum() {\n  const total = '
  const answer = 'prices.reduce(add)\n  return total'
  expect(cleanContinuation(prefix + answer + '\n}', prefix, '\n}')).toBe(answer)
  expect(cleanContinuation('const total = 3', prefix, '')).toBe('3')
  expect(cleanContinuation('<CURSOR>42', prefix, '')).toBe('')
})

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

afterAll(() => {
  for (const database of openDatabases) database.close()
  for (const directory of temporaryDirectories) {
    try {
      rmSync(directory, { recursive: true, force: true })
    } catch {
      // Windows file-lock races in teardown are not test failures.
    }
  }
})

const seedProvider = (database: OpenAssistDatabase, modelId = 'qwen2.5-coder'): ProviderRecord =>
  database.providers.create({
    id: 'p1',
    kind: 'ollama',
    label: 'Local Ollama',
    baseUrl: 'http://localhost:11434',
    defaultModel: modelId,
    verification: {
      modelId,
      verifiedAt: 1,
      latencyMs: 1,
      capabilities: ['generation', 'streaming']
    }
  })

const adapterYielding = (chunks: readonly string[]): ModelAdapter => ({
  id: 'p1',
  label: 'Fake',
  baseUrl: 'http://localhost:11434',
  listModels: async () => [],
  // eslint-disable-next-line require-yield
  streamChat: async function* (): AsyncIterable<StreamEvent> {
    for (const chunk of chunks) yield { type: 'text_delta', text: chunk }
    yield { type: 'finish', reason: 'stop' }
  }
})

const makeService = (adapter: ModelAdapter | null): { service: CodeInlineCompletionService; database: OpenAssistDatabase } => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-inline-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  openDatabases.push(database)
  seedProvider(database)
  const service = new CodeInlineCompletionService({
    providers: database.providers,
    createAdapter: async () => adapter
  })
  return { service, database }
}

const input = {
  modelRef: 'p1/qwen2.5-coder',
  language: 'typescript',
  prefix: 'function add(a: number, b: number) {\n  ',
  suffix: '\n}'
}

describe('CodeInlineCompletionService (AI10)', () => {
  it('returns the model continuation with fences stripped', async () => {
    const { service } = makeService(adapterYielding(['```typescript\n', 'return a + b', '\n```']))
    const result = await service.complete(input)
    expect(result).toEqual({ text: 'return a + b', modelId: 'qwen2.5-coder' })
  })

  it('caps runaway output at 1000 characters', async () => {
    const { service } = makeService(adapterYielding(['x'.repeat(5_000)]))
    const result = await service.complete(input)
    expect(result.text.length).toBe(1_000)
  })

  it('uses an unverified selected model immediately but refuses a disabled provider', async () => {
    const { service, database } = makeService(adapterYielding(['ok']))
    database.providers.update('p1', { verification: null })
    await expect(service.complete({ ...input, modelRef: 'p1/other-model' })).resolves.toEqual({ text: 'ok', modelId: 'other-model' })
    database.providers.update('p1', { enabled: false })
    await expect(service.complete(input)).rejects.toMatchObject({ code: 'E-INLINE-PROVIDER' })
  })

  it('rejects truncated output even when the output cap was reached', async () => {
    const adapter = adapterYielding([])
    adapter.streamChat = async function* () { yield { type: 'text_delta', text: 'x'.repeat(1500) } }
    const { service } = makeService(adapter)
    await expect(service.complete(input)).rejects.toMatchObject({ code: 'MALFORMED_STREAM' })
  })

  it('does not turn unsupported tool requests into inline success', async () => {
    const adapter = adapterYielding([])
    adapter.streamChat = async function* () {
      yield { type: 'tool_call_delta', index: 0, id: 'call1', name: 'write_file', argumentsDelta: '{}' }
      yield { type: 'finish', reason: 'tool_calls' }
    }
    const { service } = makeService(adapter)
    await expect(service.complete(input)).rejects.toMatchObject({ code: 'E-INLINE-TOOLS' })
  })

  it('does not initialize an adapter for an already cancelled request', async () => {
    const createAdapter = vi.fn(async () => adapterYielding(['stale']))
    const service = new CodeInlineCompletionService({ providers: { list: () => [] }, createAdapter })
    await expect(service.complete(input, AbortSignal.abort())).rejects.toMatchObject({ code: 'ABORTED' })
    expect(createAdapter).not.toHaveBeenCalled()
  })

  it('rejects an empty model identifier', async () => {
    const { service } = makeService(adapterYielding(['ok']))
    await expect(service.complete({ ...input, modelRef: 'p1/' })).rejects.toMatchObject({ code: 'E-INLINE-MODEL-REF' })
  })

  it('maps a missing credential to the adapter error', async () => {
    const { service } = makeService(null)
    await expect(service.complete(input)).rejects.toBeInstanceOf(InlineCompletionError)
  })
})
