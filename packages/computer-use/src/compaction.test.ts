import { describe, expect, it } from 'vitest'
import { compactMessages, type CompactableMessage } from './compaction'

// Mirrors the module-private SUMMARY_PREFIX literal in compaction.ts.
const SUMMARY_PREFIX = '(earlier step summarized) '

const sys = (text: string): CompactableMessage => ({ role: 'system', text })
const user = (text: string): CompactableMessage => ({ role: 'user', text })
const asst = (text: string): CompactableMessage => ({ role: 'assistant', text })
const tool = (text: string): CompactableMessage => ({ role: 'tool', text })

// Canonical compaction fixture (keepRecentTurns = 2, length 7 > 4 ⇒ triggers):
//   [0 sys]  [1 user]           → head (protected: system + first user)
//   [2 tool 200ch]  [3 asst]  [4 tool 160ch]  → middle (tailStart = max(2,5)=5)
//   [5 tool]  [6 asst]         → tail (last keepRecentTurns)
function scenario() {
  const longTool = 'x'.repeat(200) // single line, length 200 (> 160) → summarized
  const shortTool = 'z'.repeat(160) // exactly 160 → kept (boundary is <=160)
  const msgs: CompactableMessage[] = [
    sys('S'),
    user('T'),
    tool(longTool),
    asst('A1'),
    tool(shortTool),
    tool('TL'),
    asst('A2')
  ]
  return { msgs, longTool, shortTool }
}

describe('compactMessages — pass-through when short', () => {
  it('returns a distinct copy with zero counters when length <= keepRecentTurns + 2', () => {
    const input: CompactableMessage[] = [sys('S'), user('T'), asst('A1'), tool('t')]
    const result = compactMessages(input, 2) // 4 <= 2 + 2 ⇒ no compaction
    expect(result.messages).toEqual(input)
    expect(result.messages).not.toBe(input) // a copy, not the same reference
    expect(result.droppedTurns).toBe(0)
    expect(result.savedChars).toBe(0)
  })

  it('passes through exactly at the boundary and compacts one message past it', () => {
    const atBoundary: CompactableMessage[] = [sys('S'), user('T'), asst('A1'), tool('x'.repeat(300))]
    expect(compactMessages(atBoundary, 2).droppedTurns).toBe(0) // length 4 === 2 + 2

    const overBoundary: CompactableMessage[] = [...atBoundary, asst('A2')]
    expect(compactMessages(overBoundary, 2).droppedTurns).toBeGreaterThan(0) // length 5 > 4
  })
})

describe('compactMessages — head protection', () => {
  it('protects a leading system message and the first user turn', () => {
    const { msgs } = scenario()
    const result = compactMessages(msgs, 2)
    expect(result.messages[0]).toEqual(sys('S'))
    expect(result.messages[1]).toEqual(user('T'))
  })

  it('protects the first user turn when there is no leading system message', () => {
    const msgs: CompactableMessage[] = [user('T'), tool('x'.repeat(200)), asst('A1'), tool('TL'), asst('A2')]
    const result = compactMessages(msgs, 2) // systemCount 0, first is user ⇒ protectedCount 1
    expect(result.messages[0]).toEqual(user('T'))
  })

  it('protects only the system message when the second message is not a user turn', () => {
    const msgs: CompactableMessage[] = [sys('S'), asst('X'), tool('x'.repeat(200)), asst('A1'), tool('TL'), asst('A2')]
    const result = compactMessages(msgs, 2) // systemCount 1, first is assistant ⇒ protectedCount 1
    expect(result.messages[0]).toEqual(sys('S'))
    expect(result.messages[1]).toEqual(asst('X')) // assistant is middle-but-kept, not dropped
  })

  it('protects nothing when there is no system and the first message is not a user turn', () => {
    const msgs: CompactableMessage[] = [asst('X'), tool('x'.repeat(200)), asst('A1'), tool('TL'), asst('A2')]
    const result = compactMessages(msgs, 2) // protectedCount 0 ⇒ head empty, first 3 are middle
    expect(result.messages[0]).toEqual(asst('X')) // non-tool middle is kept in place
    expect(result.droppedTurns).toBe(3) // asst X, long tool, asst A1
  })
})

describe('compactMessages — middle compaction', () => {
  it('summarizes a long (>160) tool message to the prefixed first line sliced to 140', () => {
    const { msgs } = scenario()
    const result = compactMessages(msgs, 2)
    expect(result.messages[2]).toEqual(tool(`${SUMMARY_PREFIX}${'x'.repeat(140)}`))
  })

  it('uses only the first line of a multi-line tool message', () => {
    const multi = `${'a'.repeat(200)}\n${'b'.repeat(50)}` // length 251 (>160)
    const msgs: CompactableMessage[] = [sys('S'), user('T'), tool(multi), asst('A1'), tool('TL'), asst('A2')]
    const result = compactMessages(msgs, 2)
    expect(result.messages[2]).toEqual(tool(`${SUMMARY_PREFIX}${'a'.repeat(140)}`))
  })

  it('keeps a tool message of exactly 160 chars but summarizes one of 161', () => {
    const { msgs } = scenario()
    const kept = compactMessages(msgs, 2)
    expect(kept.messages[4]).toEqual(tool('z'.repeat(160))) // 160 is <=160 ⇒ untouched

    const over: CompactableMessage[] = [sys('S'), user('T'), tool('q'.repeat(161)), asst('A1'), tool('TL'), asst('A2')]
    const summarized = compactMessages(over, 2)
    expect(summarized.messages[2]).toEqual(tool(`${SUMMARY_PREFIX}${'q'.repeat(140)}`))
  })

  it('leaves non-tool middle messages untouched', () => {
    const { msgs } = scenario()
    const result = compactMessages(msgs, 2)
    expect(result.messages[3]).toEqual(asst('A1'))
  })

  it('keeps the last keepRecentTurns messages as an untouched tail', () => {
    const { msgs } = scenario()
    const result = compactMessages(msgs, 2)
    expect(result.messages[5]).toEqual(tool('TL')) // tail tool NOT summarized despite being a tool
    expect(result.messages[6]).toEqual(asst('A2'))
    expect(result.messages).toHaveLength(7) // head 2 + middle 3 + tail 2
  })
})

describe('compactMessages — counters', () => {
  it('droppedTurns counts non-tool middles and long tool middles, not short tool middles', () => {
    const { msgs } = scenario()
    // middle = [tool 200 (>160 ✓), asst A1 (non-tool ✓), tool 160 (<=160 ✗)] ⇒ 2
    expect(compactMessages(msgs, 2).droppedTurns).toBe(2)
  })

  it('savedChars equals before-length minus after-length for the summarized tool', () => {
    const { msgs } = scenario()
    // only the 200-char tool changes: 200 → 26 (prefix) + 140 = 166, saved 34
    expect(compactMessages(msgs, 2).savedChars).toBe(34)
  })

  it('reports zero savedChars but still counts dropped turns when nothing is summarized', () => {
    const msgs: CompactableMessage[] = [sys('S'), user('T'), asst('M1'), tool('short'), asst('M2'), tool('TL'), asst('A2')]
    const result = compactMessages(msgs, 2)
    // middle = [asst M1, tool 'short' (<=160), asst M2] ⇒ nothing summarized
    expect(result.savedChars).toBe(0)
    expect(result.droppedTurns).toBe(2) // asst M1, asst M2
    expect(result.messages).toEqual(msgs) // content unchanged when no tool exceeds the cap
  })
})
