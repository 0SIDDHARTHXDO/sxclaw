import { describe, expect, it } from 'vitest'
import type { EnvLanguageService } from '@openassist/shared-contracts'
import {
  IdeService,
  describeFailure,
  advertisedCapabilities,
  dapRecorderState,
  lspRecorderState,
  type IdeLanguageServiceKind,
  type IdeLanguageServiceRecorder
} from './ide-service'

/**
 * E23 language-service persistence.
 *
 * These tests deliberately never spawn a language server or debug adapter. They pin
 * the parts that decide WHAT gets written — the state vocabulary projection, the
 * capability sanitiser, restart reconciliation, and the rule that a broken database
 * cannot break a working IDE session — because those are the parts a reviewer cannot
 * see by watching the UI.
 */

const row = (overrides: Partial<EnvLanguageService> = {}): EnvLanguageService => ({
  id: 'lsp:typescript',
  language: 'typescript',
  toolchainId: 'node-abc123',
  capabilities: { hoverProvider: true },
  state: 'ready',
  crashCount: 0,
  logRef: null,
  updatedAt: 1,
  ...overrides
})

/** An in-memory stand-in for the database adapter, so tests can observe every write. */
class FakeRecorder implements IdeLanguageServiceRecorder {
  readonly writes: { kind: IdeLanguageServiceKind; service: EnvLanguageService }[] = []
  readonly #rows: Map<IdeLanguageServiceKind, EnvLanguageService[]>

  constructor(rows: Partial<Record<IdeLanguageServiceKind, EnvLanguageService[]>> = {}) {
    this.#rows = new Map([
      ['lsp', rows.lsp ?? []],
      ['dap', rows.dap ?? []]
    ])
  }

  get(kind: IdeLanguageServiceKind, language: string): EnvLanguageService | undefined {
    return this.#rows.get(kind)?.find((entry) => entry.language === language)
  }

  list(kind: IdeLanguageServiceKind): readonly EnvLanguageService[] {
    return this.#rows.get(kind) ?? []
  }

  save(kind: IdeLanguageServiceKind, service: EnvLanguageService): void {
    this.writes.push({ kind, service })
    const rows = this.#rows.get(kind) ?? []
    const index = rows.findIndex((entry) => entry.language === service.language)
    if (index === -1) rows.push(service)
    else rows[index] = service
    this.#rows.set(kind, rows)
  }
}

const service = (recorder: IdeLanguageServiceRecorder | undefined, onRecordError?: (error: unknown) => void): IdeService =>
  new IdeService({
    getWorkspaceRoot: () => null,
    onEvent: () => undefined,
    ...(recorder === undefined ? {} : { languageServices: recorder }),
    ...(onRecordError === undefined ? {} : { onRecordError })
  })

describe('advertisedCapabilities', () => {
  it('keeps long adapter errors within the IPC budget and redacts credentials', () => {
    const message = describeFailure(new Error('Adapter failed'),['x'.repeat(7000),'Authorization: Bearer sample-secret-value','Missing symbol file'])
    expect(message.length).toBeLessThanOrEqual(2000)
    expect(message).toContain('Adapter failed')
    expect(message).toContain('Missing symbol file')
    expect(message).not.toContain('sample-secret-value')
  })
  it('returns an empty record for values that are not JSON objects', () => {
    expect(advertisedCapabilities(undefined)).toEqual({})
    expect(advertisedCapabilities(null)).toEqual({})
    expect(advertisedCapabilities('hoverProvider')).toEqual({})
    expect(advertisedCapabilities(['hoverProvider'])).toEqual({})
    expect(advertisedCapabilities(42)).toEqual({})
    expect(advertisedCapabilities(() => undefined)).toEqual({})
  })

  it('stores a detached JSON clone of what the server advertised', () => {
    const advertised = { hoverProvider: true, completionProvider: { triggerCharacters: ['.'] } }
    const stored = advertisedCapabilities(advertised)
    expect(stored).toEqual(advertised)
    expect(stored).not.toBe(advertised)

    // Mutating the server's object after recording must not rewrite the stored row.
    advertised.completionProvider.triggerCharacters.push('(')
    expect(stored).toEqual({ hoverProvider: true, completionProvider: { triggerCharacters: ['.'] } })
  })

  it('degrades to an empty record rather than throwing on an unserialisable value', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(advertisedCapabilities(circular)).toEqual({})
  })
})

describe('E23 state projection', () => {
  it('maps every LSP session state onto the stored vocabulary', () => {
    expect(lspRecorderState('starting')).toBe('starting')
    expect(lspRecorderState('ready')).toBe('ready')
    expect(lspRecorderState('failed')).toBe('error')
    expect(lspRecorderState('stopped')).toBe('stopped')
  })

  it('maps every DAP session state onto the stored vocabulary', () => {
    expect(dapRecorderState('starting')).toBe('starting')
    expect(dapRecorderState('launching')).toBe('starting')
    expect(dapRecorderState('running')).toBe('ready')
    // A breakpoint stop means the adapter is alive and responsive, not stopped.
    expect(dapRecorderState('stopped')).toBe('ready')
    expect(dapRecorderState('failed')).toBe('error')
    expect(dapRecorderState('exited')).toBe('stopped')
    expect(dapRecorderState('disconnected')).toBe('stopped')
  })
})

describe('restart reconciliation', () => {
  it('marks a row left active by a previous process as stopped with no capabilities', () => {
    const recorder = new FakeRecorder({
      lsp: [row()],
      dap: [row({ id: 'dap:python', language: 'python', state: 'starting', capabilities: { supportsConfigurationDoneRequest: true } })]
    })
    const before = Date.now()

    service(recorder)

    expect(recorder.writes).toHaveLength(2)
    for (const write of recorder.writes) {
      expect(write.service.state).toBe('stopped')
      expect(write.service.capabilities).toEqual({})
      expect(write.service.updatedAt).toBeGreaterThanOrEqual(before)
    }
    expect(recorder.writes.map((write) => write.kind).sort()).toEqual(['dap', 'lsp'])
    expect(recorder.get('lsp', 'typescript')?.id).toBe('lsp:typescript')
    expect(recorder.get('lsp', 'typescript')?.toolchainId).toBe('node-abc123')
  })

  it('leaves terminal and disabled rows alone', () => {
    const recorder = new FakeRecorder({
      lsp: [
        row({ id: 'lsp:a', language: 'a', state: 'stopped' }),
        row({ id: 'lsp:b', language: 'b', state: 'error' }),
        row({ id: 'lsp:c', language: 'c', state: 'disabled' })
      ]
    })

    service(recorder)

    expect(recorder.writes).toEqual([])
  })

  it('does nothing when no database adapter is supplied', () => {
    expect(() => service(undefined)).not.toThrow()
  })
})

describe('recording failures are isolated from the IDE session', () => {
  it('reports a list failure per kind and still constructs', () => {
    const errors: unknown[] = []
    const recorder: IdeLanguageServiceRecorder = {
      get: () => undefined,
      list: () => {
        throw new Error('database is locked')
      },
      save: () => undefined
    }

    expect(() => service(recorder, (error) => errors.push(error))).not.toThrow()
    expect(errors).toHaveLength(2)
  })

  it('reports a reconcile write failure and keeps going', () => {
    const errors: unknown[] = []
    const recorder: IdeLanguageServiceRecorder = {
      get: () => undefined,
      list: (kind) => (kind === 'lsp' ? [row()] : []),
      save: () => {
        throw new Error('disk full')
      }
    }

    expect(() => service(recorder, (error) => errors.push(error))).not.toThrow()
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe('disk full')
  })
})
