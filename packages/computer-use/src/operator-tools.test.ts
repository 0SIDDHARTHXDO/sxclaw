import { describe, expect, it } from 'vitest'
import { OPERATOR_TOOLS, parseActionRequest } from './operator-tools'

describe('parseActionRequest', () => {
  it('advertises health and accepts only named diagnostic topics', () => {
    const tool = OPERATOR_TOOLS.find(item => item.name === 'desktop_diagnostics')
    expect(tool?.inputSchema).toMatchObject({ properties: { topic: { enum: expect.arrayContaining(['health', 'resources', 'storage']) } } })
    const check = (topic: string) => parseActionRequest('desktop_diagnostics', JSON.stringify({
      topic, reasoning: 'Inspect', expected_state: { summary: 'Report', predicates: [] }
    }))
    expect(check('health')).toMatchObject({ name: 'desktop_diagnostics' })
    expect(check('health; Get-WinEvent')).toHaveProperty('error')
  })

  it('rejects non-terminal actions without an explicit expected state', () => {
    expect(parseActionRequest('left_click', JSON.stringify({ x: 5, y: 7, reasoning: 'click it' }))).toEqual({
      error: 'expected_state must be an object with a summary.'
    })
  })

  it('rejects non-terminal actions whose expected state has no summary', () => {
    expect(parseActionRequest('type', JSON.stringify({ text: 'hello', expected_state: {} }))).toEqual({
      error: 'No action executes without a declared expected_state.summary.'
    })
  })

  it('preserves an explicitly declared expected state', () => {
    const parsed = parseActionRequest('left_click', JSON.stringify({
      x: 5,
      y: 7,
      reasoning: 'Open the file menu.',
      expected_state: {
        summary: 'The File menu is visible.',
        predicates: [{ kind: 'screen_changed', minChangePercent: 1 }]
      }
    }))

    expect(parsed).toMatchObject({
      name: 'left_click',
      reasoning: 'Open the file menu.',
      expectedState: {
        summary: 'The File menu is visible.',
        predicates: [{ kind: 'screen_changed', minChangePercent: 1 }]
      }
    })
  })

  it('permits terminal control actions without an expected state', () => {
    expect(parseActionRequest('task_complete', JSON.stringify({
      summary: 'Saved the file.',
      reasoning: 'Tier A file evidence exists.'
    }))).toMatchObject({
      name: 'task_complete',
      expectedState: { summary: 'Terminal control action.', predicates: [] }
    })
  })
})
