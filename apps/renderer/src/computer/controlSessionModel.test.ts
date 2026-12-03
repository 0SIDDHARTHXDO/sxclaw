// Control sessions model tests (PRD §11.2 point 7). Pure/node-env.
import { describe, expect, it } from 'vitest'
import {
  CONTROL_SESSION_LIMIT,
  controlSessionHref,
  controlSessionLabel,
  formatActionCount,
  formatDisplayList,
  recentControlSessions,
  type ControlSession,
} from './controlSessionModel'

const session = (id: string, over: Partial<ControlSession> = {}): ControlSession => ({
  id,
  taskId: `t-${id}`,
  runId: `r-${id}`,
  taskTitle: 'Rename invoices',
  startTime: '14:52',
  duration: '4m 12s',
  actionCount: 12,
  displays: ['Display 1'],
  ...over,
})

describe('control sessions', () => {
  it('deep-links to the run at the recorded moment', () => {
    expect(controlSessionHref({ taskId: 'abc', runId: 'r7' })).toBe('/tasks/abc/runs/r7?at=')
  })
  it('pluralises the action count', () => {
    expect(formatActionCount(1)).toBe('1 action')
    expect(formatActionCount(12)).toBe('12 actions')
    expect(formatActionCount(0)).toBe('0 actions')
  })
  it('lists displays, em dash when none', () => {
    expect(formatDisplayList(['Display 1', 'Display 2'])).toBe('Display 1, Display 2')
    expect(formatDisplayList([])).toBe('—')
  })
  it('keeps at most the last 20 sessions', () => {
    expect(CONTROL_SESSION_LIMIT).toBe(20)
    const many = Array.from({ length: 25 }, (_, i) => session(String(i)))
    expect(recentControlSessions(many)).toHaveLength(20)
    expect(recentControlSessions(many)[0]?.id).toBe('0')
  })
  it('builds an accessible row name', () => {
    expect(controlSessionLabel(session('a'))).toBe('Rename invoices, 14:52, 4m 12s, 12 actions')
  })
})
