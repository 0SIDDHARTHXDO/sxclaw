import { describe, expect, it } from 'vitest'
import type { ChatRequest, StreamEvent, ToolDefinition } from '@openassist/providers'
import {
  ScriptedModelAdapter,
  changedAtLeast,
  clipboardHolds,
  elementExists,
  fileContains,
  fileCreated,
  noUac,
  processRunning,
  windowTitled,
  type PlanStep
} from './bench-model'

function def<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what} to be defined`)
  return value
}

function req(tools?: readonly ToolDefinition[]): ChatRequest {
  return tools === undefined
    ? { model: 'scripted', messages: [] }
    : { model: 'scripted', messages: [], tools }
}

async function collect(adapter: ScriptedModelAdapter, request: ChatRequest): Promise<StreamEvent[]> {
  const events: StreamEvent[] = []
  for await (const event of adapter.streamChat(request)) events.push(event)
  return events
}

function eventsOfType<T extends StreamEvent['type']>(
  events: readonly StreamEvent[],
  type: T
): Extract<StreamEvent, { type: T }>[] {
  return events.filter((event): event is Extract<StreamEvent, { type: T }> => event.type === type)
}

const TOOL_STEP: Extract<PlanStep, { kind: 'tool' }> = {
  kind: 'tool',
  name: 'computer',
  args: { action: 'click', x: 10, y: 20 },
  reasoning: 'Click the primary button.',
  expectedState: changedAtLeast(5)
}
const REQUIRES_EXPECTED: ToolDefinition = {
  name: 'computer',
  inputSchema: { required: ['reasoning', 'expected_state'] }
}

const LENIENT_TOOL: ToolDefinition = {
  name: 'computer',
  inputSchema: { required: ['reasoning'] }
}

describe('DeclaredState builders', () => {
  it('changedAtLeast carries a screen_changed predicate with the percent', () => {
    expect(changedAtLeast(8)).toEqual({
      summary: 'The screen changes as described.',
      predicates: [{ kind: 'screen_changed', minChangePercent: 8 }]
    })
  })

  it('fileCreated derives a summary from the path', () => {
    expect(fileCreated('C:/work/out.txt')).toEqual({
      summary: 'The file C:/work/out.txt exists.',
      predicates: [{ kind: 'file_exists', target: 'C:/work/out.txt' }]
    })
  })

  it('fileContains carries both the target and the needle', () => {
    expect(fileContains('notes.md', 'hello')).toEqual({
      summary: 'The file notes.md contains the expected text.',
      predicates: [{ kind: 'file_contains', target: 'notes.md', value: 'hello' }]
    })
  })

  it('processRunning names the process', () => {
    expect(processRunning('notepad.exe')).toEqual({
      summary: 'notepad.exe is running.',
      predicates: [{ kind: 'process_running', target: 'notepad.exe' }]
    })
  })

  it('elementExists quotes the element name', () => {
    expect(elementExists('Save')).toEqual({
      summary: 'The element "Save" exists.',
      predicates: [{ kind: 'element_exists', target: 'Save' }]
    })
  })
  it('windowTitled quotes the substring', () => {
    expect(windowTitled('Untitled')).toEqual({
      summary: 'A window titled "Untitled" is present.',
      predicates: [{ kind: 'window_title', target: 'Untitled' }]
    })
  })

  it('clipboardHolds carries the clipboard text', () => {
    expect(clipboardHolds('copied text')).toEqual({
      summary: 'The clipboard holds the expected text.',
      predicates: [{ kind: 'clipboard_contains', target: 'copied text' }]
    })
  })

  it('noUac carries a no_uac predicate', () => {
    expect(noUac()).toEqual({
      summary: 'No elevation prompt is present.',
      predicates: [{ kind: 'no_uac' }]
    })
  })

  it('respects an explicit summary override on every builder', () => {
    expect(fileCreated('a.txt', 'Report written.').summary).toBe('Report written.')
    expect(changedAtLeast(3, 'It scrolls.').summary).toBe('It scrolls.')
    expect(processRunning('x', 'Up.').summary).toBe('Up.')
    expect(noUac('Silent install.').summary).toBe('Silent install.')
  })
})

describe('ScriptedModelAdapter — construction & metadata', () => {
  it('applies documented defaults', () => {
    const adapter = new ScriptedModelAdapter([])
    expect(adapter.id).toBe('scripted')
    expect(adapter.label).toBe('Scripted benchmark model')
    expect(adapter.baseUrl).toBe('fixture://scripted')
    expect(adapter.turn).toBe(0)
    expect(adapter.stepsRemaining).toBe(0)
    expect(adapter.emitted).toEqual([])
  })

  it('honours id/label/capability overrides in listModels', async () => {
    const adapter = new ScriptedModelAdapter([], {
      id: 'bench',
      label: 'Bench',
      capabilities: ['tools']
    })
    expect(adapter.id).toBe('bench')
    const models = await adapter.listModels()
    expect(models).toEqual([{ id: 'bench', name: 'Bench', capabilities: ['tools'] }])
  })

  it('reports stepsRemaining as the unconsumed plan length', () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP, TOOL_STEP, TOOL_STEP])
    expect(adapter.turn).toBe(0)
    expect(adapter.stepsRemaining).toBe(3)
  })
})
describe('ScriptedModelAdapter — text turns', () => {
  it('streams a text delta then finishes without emitting a tool call', async () => {
    const adapter = new ScriptedModelAdapter([{ kind: 'text', text: 'Planning the edit.' }])
    const events = await collect(adapter, req())
    expect(events.map((event) => event.type)).toEqual(['text_delta', 'usage', 'finish'])
    expect(def(eventsOfType(events, 'text_delta')[0], 'text_delta').text).toBe('Planning the edit.')
    expect(def(eventsOfType(events, 'finish')[0], 'finish').reason).toBe('stop')
    expect(adapter.emitted).toEqual([])
    expect(adapter.turn).toBe(1)
    expect(adapter.stepsRemaining).toBe(0)
  })

  it('reports per-turn usage keyed to tokensPerTurn', async () => {
    const adapter = new ScriptedModelAdapter([{ kind: 'text', text: 'hi' }], { tokensPerTurn: 64 })
    const usage = def(eventsOfType(await collect(adapter, req()), 'usage')[0], 'usage')
    expect(usage.inputTokens).toBe(64)
    expect(usage.outputTokens).toBe(16)
    expect(usage.totalTokens).toBe(64)
  })
})
describe('ScriptedModelAdapter — tool turns', () => {
  it('streams two tool_call_delta chunks, usage, then a tool_calls finish', async () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP])
    const events = await collect(adapter, req())
    expect(events.map((event) => event.type)).toEqual([
      'tool_call_delta',
      'tool_call_delta',
      'usage',
      'finish'
    ])
    expect(def(eventsOfType(events, 'finish')[0], 'finish').reason).toBe('tool_calls')
    expect(def(eventsOfType(events, 'usage')[0], 'usage').outputTokens).toBe(32)
    expect(adapter.turn).toBe(1)
    expect(adapter.emitted).toHaveLength(1)
    expect(def(adapter.emitted[0], 'emitted[0]').name).toBe('computer')
  })

  it('opens the call with an id and name, then streams the arguments as JSON', async () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP])
    const deltas = eventsOfType(await collect(adapter, req()), 'tool_call_delta')
    const open = def(deltas[0], 'open delta')
    expect(open.id).toBe('call-1')
    expect(open.name).toBe('computer')
    const argsDelta = def(deltas[1], 'args delta')
    const parsed: unknown = JSON.parse(def(argsDelta.argumentsDelta, 'argumentsDelta'))
    expect(parsed).toEqual(def(adapter.emitted[0], 'emitted[0]').args)
  })
  it('fills reasoning from the step when the args omit it', async () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP])
    await collect(adapter, req())
    expect(def(adapter.emitted[0], 'emitted[0]').args.reasoning).toBe('Click the primary button.')
  })

  it('keeps a reasoning already present in the args', async () => {
    const step: PlanStep = {
      kind: 'tool',
      name: 'computer',
      args: { reasoning: 'explicit' },
      reasoning: 'fallback'
    }
    const adapter = new ScriptedModelAdapter([step])
    await collect(adapter, req())
    expect(def(adapter.emitted[0], 'emitted[0]').args.reasoning).toBe('explicit')
  })

  it('numbers call ids by turn across successive tool steps', async () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP, TOOL_STEP])
    const first = eventsOfType(await collect(adapter, req()), 'tool_call_delta')
    const second = eventsOfType(await collect(adapter, req()), 'tool_call_delta')
    expect(def(first[0], 'first open').id).toBe('call-1')
    expect(def(second[0], 'second open').id).toBe('call-2')
  })
})
describe('ScriptedModelAdapter — expected_state enforcement', () => {
  it('throws when the tool schema requires expected_state and the step omits it', async () => {
    const step: PlanStep = {
      kind: 'tool',
      name: 'computer',
      args: { action: 'key' },
      reasoning: 'Press Enter.'
    }
    const adapter = new ScriptedModelAdapter([step])
    await expect(collect(adapter, req([REQUIRES_EXPECTED]))).rejects.toThrow(
      /Benchmark plan step "computer" has no declared expected_state/
    )
  })

  it('attaches expected_state when the schema requires it and the step declares it', async () => {
    const step: PlanStep = {
      kind: 'tool',
      name: 'computer',
      args: { action: 'type' },
      reasoning: 'Type the file.',
      expectedState: fileCreated('out.txt')
    }
    const adapter = new ScriptedModelAdapter([step])
    await collect(adapter, req([REQUIRES_EXPECTED]))
    expect(def(adapter.emitted[0], 'emitted[0]').args.expected_state).toEqual({
      summary: 'The file out.txt exists.',
      predicates: [{ kind: 'file_exists', target: 'out.txt' }]
    })
  })

  it('omits expected_state under a lenient schema when the step declares none', async () => {
    const step: PlanStep = {
      kind: 'tool',
      name: 'computer',
      args: { action: 'scroll' },
      reasoning: 'Scroll down.'
    }
    const adapter = new ScriptedModelAdapter([step])
    await collect(adapter, req([LENIENT_TOOL]))
    const args = def(adapter.emitted[0], 'emitted[0]').args
    expect('expected_state' in args).toBe(false)
    expect(args.reasoning).toBe('Scroll down.')
  })
  it('attaches a declared expected_state even when the schema does not require it', async () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP])
    await collect(adapter, req([LENIENT_TOOL]))
    expect(def(adapter.emitted[0], 'emitted[0]').args.expected_state).toEqual({
      summary: 'The screen changes as described.',
      predicates: [{ kind: 'screen_changed', minChangePercent: 5 }]
    })
  })

  it('advertises the default vision/tools/streaming capabilities', async () => {
    const models = await new ScriptedModelAdapter([]).listModels()
    expect(def(models[0], 'model').capabilities).toEqual(['vision', 'tools', 'streaming'])
  })
})

describe('ScriptedModelAdapter — running out of plan', () => {
  it('finishes with a bare usage+stop and never invents a completion', async () => {
    const adapter = new ScriptedModelAdapter([])
    const events = await collect(adapter, req())
    expect(events.map((event) => event.type)).toEqual(['usage', 'finish'])
    const usage = def(eventsOfType(events, 'usage')[0], 'usage')
    expect(usage.outputTokens).toBe(0)
    expect(usage.totalTokens).toBe(128)
    expect(def(eventsOfType(events, 'finish')[0], 'finish').reason).toBe('stop')
    expect(adapter.turn).toBe(1)
  })

  it('emits nothing and clamps stepsRemaining at zero past the end', async () => {
    const adapter = new ScriptedModelAdapter([TOOL_STEP])
    await collect(adapter, req())
    const overrun = await collect(adapter, req())
    expect(overrun.map((event) => event.type)).toEqual(['usage', 'finish'])
    expect(eventsOfType(overrun, 'tool_call_delta')).toHaveLength(0)
    expect(adapter.emitted).toHaveLength(1)
    expect(adapter.turn).toBe(2)
    expect(adapter.stepsRemaining).toBe(0)
  })
})
