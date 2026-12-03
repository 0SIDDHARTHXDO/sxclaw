import { describe, expect, it } from 'vitest'
import { classifyBusy } from './busy-indicator'
import type { PixelDiff, WindowInfo } from './types'

function win(title: string, visible = true): WindowInfo {
  return {
    hwnd: 1,
    title,
    className: 'C',
    pid: 1,
    exe: 'x.exe',
    rect: { x: 0, y: 0, width: 1, height: 1 },
    visible,
    cloaked: false,
    elevated: false,
    tier: 'full'
  }
}

const diffOf = (changedPercent: number): PixelDiff => ({ changedPercent, dirtyRect: null, note: 'n' })

function verdict(input: { stateText?: string; windows?: WindowInfo[]; diff?: PixelDiff | null }) {
  return classifyBusy({
    stateText: input.stateText ?? '',
    windows: input.windows ?? [],
    diff: input.diff ?? null
  })
}

const kinds = (v: ReturnType<typeof verdict>): string[] => v.signals.map((s) => s.kind)

describe('classifyBusy — progress from percent text', () => {
  it('extracts a percent into a progress signal and marks busy', () => {
    const v = verdict({ stateText: 'export 42% complete' })
    expect(kinds(v)).toContain('progress')
    expect(v.progressPct).toBe(42)
    expect(v.busy).toBe(true)
  })

  it('clamps a percent above 100 to 100', () => {
    expect(verdict({ stateText: 'buffer 150%' }).progressPct).toBe(100)
  })

  it('lets the percent path win over a fraction in the same text', () => {
    const v = verdict({ stateText: 'sync 50% (3 of 4)' })
    expect(v.progressPct).toBe(50) // percent branch runs, fraction else-branch skipped
    expect(v.signals.filter((s) => s.kind === 'progress')).toHaveLength(1)
  })
})

describe('classifyBusy — progress from fraction text', () => {
  it('converts a "N of M" fraction to a rounded percent', () => {
    expect(verdict({ stateText: 'step 3 of 4' }).progressPct).toBe(75)
  })

  it('converts an "N/M" fraction to a rounded percent', () => {
    expect(verdict({ stateText: 'tiles 1/3 built' }).progressPct).toBe(33)
  })

  it('ignores a fraction whose total is zero', () => {
    const v = verdict({ stateText: 'batch 3 of 0' })
    expect(kinds(v)).not.toContain('progress')
    expect(v.progressPct).toBeNull()
    expect(v.busy).toBe(false)
  })

  it('ignores a fraction where done exceeds total', () => {
    const v = verdict({ stateText: 'item 9 of 4' })
    expect(kinds(v)).not.toContain('progress')
    expect(v.progressPct).toBeNull()
  })
})

describe('classifyBusy — spinner and busy-phrase signals', () => {
  it('flags a busy phrase as a spinner signal', () => {
    const v = verdict({ stateText: 'Loading files' }) // "loading" ∈ BUSY_PHRASES
    expect(kinds(v)).toContain('spinner')
    expect(v.busy).toBe(true)
  })

  it('flags a braille spinner glyph', () => {
    expect(kinds(verdict({ stateText: '⠹ crunching' }))).toContain('spinner')
  })

  it('flags a line that ends with an ellipsis glyph', () => {
    expect(kinds(verdict({ stateText: 'Thinking…' }))).toContain('spinner') // …$ branch
  })

  it('flags a bare slash bounded by whitespace', () => {
    expect(kinds(verdict({ stateText: 'a / b' }))).toContain('spinner')
  })
})

describe('classifyBusy — idle baseline', () => {
  it('reports not busy with no signals for plain text and no windows or diff', () => {
    const v = verdict({ stateText: 'Ready.' })
    expect(v.busy).toBe(false)
    expect(v.signals).toHaveLength(0)
    expect(v.progressPct).toBeNull()
  })
})

describe('classifyBusy — not-responding windows', () => {
  it('flags a visible window whose title reports not responding', () => {
    const v = verdict({ stateText: 'idle', windows: [win('Editor (Not Responding)')] })
    expect(kinds(v)).toContain('not_responding')
    expect(v.busy).toBe(true)
  })

  it('ignores a not-responding title on an invisible window', () => {
    const v = verdict({ stateText: 'idle', windows: [win('Editor (not responding)', false)] })
    expect(kinds(v)).not.toContain('not_responding')
    expect(v.busy).toBe(false)
  })
})

describe('classifyBusy — animated frame and busy aggregation', () => {
  it('adds an animated_frame signal but stays not-busy for a small frame change', () => {
    const v = verdict({ stateText: 'idle', diff: diffOf(10) }) // 1 <= 10 < 15
    expect(kinds(v)).toEqual(['animated_frame'])
    expect(v.busy).toBe(false) // only animated_frame and changed < 15
  })

  it('marks busy when the frame change reaches the 15% threshold', () => {
    expect(verdict({ stateText: 'idle', diff: diffOf(15) }).busy).toBe(true)
  })

  it('adds no animated_frame signal for a null diff or a sub-1% change', () => {
    expect(kinds(verdict({ stateText: 'idle', diff: null }))).not.toContain('animated_frame')
    expect(kinds(verdict({ stateText: 'idle', diff: diffOf(0) }))).not.toContain('animated_frame')
  })

  it('aggregates multiple signals and sources progressPct from the progress one', () => {
    const v = verdict({ stateText: 'Loading 30%' }) // "loading" ⇒ spinner, "30%" ⇒ progress
    expect(kinds(v).sort()).toEqual(['progress', 'spinner'])
    expect(v.progressPct).toBe(30)
    expect(v.busy).toBe(true)
  })
})
