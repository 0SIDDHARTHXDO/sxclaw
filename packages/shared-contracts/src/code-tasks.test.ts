import { describe, expect, it } from 'vitest'
import {
  codeTaskEventSchema,
  codeTaskIdInputSchema,
  codeTaskRunIdInputSchema,
  codeTaskRunSchema,
  codeTaskRunStateSchema,
  codeTaskSchema,
  codeTaskSourceSchema,
  codeTasksStateSchema
} from './code-tasks'

const runId = '123e4567-e89b-12d3-a456-426614174000'

const task = { id: 't1', label: 'Build', argv: ['npm', 'run', 'build'], commandPreview: 'npm run build', source: 'package.json' as const }

const run = { id: runId, taskId: 't1', label: 'Build', state: 'running' as const, exitCode: null, startedAt: 0, durationMs: null }

const state = { tasks: [task], runs: [run] }

describe('codeTaskSourceSchema / codeTaskSchema', () => {
  it('enumerates every detector source (manifest + project-system adapters)', () => {
    expect(codeTaskSourceSchema.options).toEqual([
      'package.json',
      'makefile',
      'composer',
      'bundler',
      'python',
      'cargo',
      'go',
      'dotnet',
      'cmake',
      'compiler',
      'gradle',
      'android',
      'maven',
      'flutter',
      'csc',
      'vscode'
    ])
    expect(codeTaskSourceSchema.safeParse('ruby').success).toBe(false)
  })

  it('accepts a static argv task and bounds the vector, id and preview', () => {
    expect(codeTaskSchema.safeParse(task).success).toBe(true)
    expect(codeTaskSchema.safeParse({ ...task, argv: [] }).success).toBe(false)
    expect(codeTaskSchema.safeParse({ ...task, argv: Array.from({ length: 64 }, () => 'x') }).success).toBe(true)
    expect(codeTaskSchema.safeParse({ ...task, argv: Array.from({ length: 65 }, () => 'x') }).success).toBe(false)
    expect(codeTaskSchema.safeParse({ ...task, argv: ['npm', ''] }).success).toBe(false)
    expect(codeTaskSchema.safeParse({ ...task, id: '' }).success).toBe(false)
    expect(codeTaskSchema.safeParse({ ...task, commandPreview: '' }).success).toBe(false)
    expect(codeTaskSchema.safeParse({ ...task, source: 'ruby' }).success).toBe(false)
    expect(codeTaskSchema.safeParse({ ...task, extra: 1 }).success).toBe(false)
  })
})

describe('codeTaskRunStateSchema / codeTaskRunSchema', () => {
  it('enumerates the run lifecycle states, including the waiting state', () => {
    expect(codeTaskRunStateSchema.options).toEqual(['queued', 'running', 'passed', 'failed', 'stopped'])
    expect(codeTaskRunStateSchema.safeParse('waiting').success).toBe(false)
  })

  it('accepts optional bounded terminal reasons without breaking older event producers', () => {
    for (const reason of ['exit', 'spawn-error', 'timeout', 'cancelled', 'stopped', 'shutdown', 'readiness-timeout', 'readiness-error']) {
      expect(codeTaskRunSchema.safeParse({ ...run, state: 'failed', durationMs: 10, reason }).success).toBe(true)
    }
    expect(codeTaskRunSchema.safeParse(run).success).toBe(true)
    expect(codeTaskRunSchema.safeParse({ ...run, reason: 'raw OS exception' }).success).toBe(false)
    expect(codeTaskRunSchema.safeParse({ ...run, durationMs: -1 }).success).toBe(false)
  })

  it('keeps exitCode/durationMs null while running and bounds the timestamps', () => {
    expect(codeTaskRunSchema.safeParse(run).success).toBe(true)
    expect(codeTaskRunSchema.safeParse({ ...run, state: 'passed', exitCode: 0, durationMs: 1200 }).success).toBe(true)
    expect(codeTaskRunSchema.safeParse({ ...run, exitCode: 1.5 }).success).toBe(false)
    expect(codeTaskRunSchema.safeParse({ ...run, durationMs: 1.5 }).success).toBe(false)
    expect(codeTaskRunSchema.safeParse({ ...run, id: 'not-a-uuid' }).success).toBe(false)
    expect(codeTaskRunSchema.safeParse({ ...run, startedAt: -1 }).success).toBe(false)
    expect(codeTaskRunSchema.safeParse({ ...run, startedAt: 1.5 }).success).toBe(false)
    expect(codeTaskRunSchema.safeParse({ ...run, extra: 1 }).success).toBe(false)
  })
})

describe('codeTasksStateSchema', () => {
  it('caps the task and run lists and rejects a nested bad task', () => {
    expect(codeTasksStateSchema.safeParse(state).success).toBe(true)
    expect(codeTasksStateSchema.safeParse({ tasks: Array.from({ length: 512 }, () => task), runs: [] }).success).toBe(true)
    expect(codeTasksStateSchema.safeParse({ tasks: Array.from({ length: 513 }, () => task), runs: [] }).success).toBe(false)
    expect(codeTasksStateSchema.safeParse({ tasks: [], runs: Array.from({ length: 24 }, () => run) }).success).toBe(true)
    expect(codeTasksStateSchema.safeParse({ tasks: [], runs: Array.from({ length: 25 }, () => run) }).success).toBe(false)
    expect(codeTasksStateSchema.safeParse({ tasks: [{ ...task, argv: [] }], runs: [] }).success).toBe(false)
    expect(codeTasksStateSchema.safeParse({ ...state, extra: 1 }).success).toBe(false)
  })
})

describe('codeTaskIdInputSchema / codeTaskRunIdInputSchema', () => {
  it('bounds the task id and requires a uuid run id', () => {
    expect(codeTaskIdInputSchema.safeParse({ taskId: 't1' }).success).toBe(true)
    expect(codeTaskIdInputSchema.safeParse({ taskId: '' }).success).toBe(false)
    expect(codeTaskIdInputSchema.safeParse({ taskId: 't1', extra: 1 }).success).toBe(false)
    expect(codeTaskRunIdInputSchema.safeParse({ runId }).success).toBe(true)
    expect(codeTaskRunIdInputSchema.safeParse({ runId: 'nope' }).success).toBe(false)
    expect(codeTaskRunIdInputSchema.safeParse({ runId, extra: 1 }).success).toBe(false)
  })
})

describe('codeTaskEventSchema', () => {
  it('discriminates run and output events and stays strict', () => {
    expect(codeTaskEventSchema.safeParse({ type: 'run', run }).success).toBe(true)
    expect(codeTaskEventSchema.safeParse({ type: 'output', runId, stream: 'stdout', chunk: 'hi' }).success).toBe(true)
    expect(codeTaskEventSchema.safeParse({ type: 'output', runId, stream: 'stderr', chunk: '' }).success).toBe(true)
    expect(codeTaskEventSchema.safeParse({ type: 'output', runId, stream: 'log', chunk: 'x' }).success).toBe(false)
    expect(codeTaskEventSchema.safeParse({ type: 'output', runId, stream: 'stdout', chunk: 'x'.repeat(32_001) }).success).toBe(false)
    expect(codeTaskEventSchema.safeParse({ type: 'output', stream: 'stdout', chunk: 'x' }).success).toBe(false)
    expect(codeTaskEventSchema.safeParse({ type: 'exit', run }).success).toBe(false)
    expect(codeTaskEventSchema.safeParse({}).success).toBe(false)
    expect(codeTaskEventSchema.safeParse({ type: 'run', run, extra: 1 }).success).toBe(false)
  })
})
