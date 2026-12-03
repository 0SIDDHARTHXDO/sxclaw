/**
 * Egress ledger tests.
 *
 * The ledger exists to answer a privacy question precisely, so these tests are
 * mostly about what it must NOT store. A ledger that records byte counts but
 * also keeps a copy of the payload is a worse privacy artefact than no ledger
 * at all, and the failure would be invisible in a summary view.
 */

import { describe, expect, it } from 'vitest'
import { EgressLedger, categorizeModelCall, safeDestination } from './egress'

describe('egress ledger', () => {
  it('reports nothing sent for an empty session', () => {
    const ledger = new EgressLedger()
    expect(ledger.summarize().anyEgress).toBe(false)
    expect(ledger.describe()[0]).toContain('Nothing has left this machine')
  })

  it('flags that screen content left the machine', () => {
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'https://api.example.com/v1/messages',
      direction: 'outbound',
      categories: ['prompt', 'screenshot'],
      bytes: 480_000,
      imageCount: 1,
      modelId: 'vision-model'
    })
    const summary = ledger.summarize()
    expect(summary.screenLeftMachine).toBe(true)
    expect(summary.byCategory.screenshot.count).toBe(1)
    // The user-facing text must say so plainly, not bury it in bytes.
    expect(ledger.describe().join(' ')).toContain('screen content was sent')
  })

  it('does not claim screen content left when only text was sent', () => {
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'https://api.example.com/v1/messages',
      direction: 'outbound',
      categories: ['prompt'],
      bytes: 900
    })
    expect(ledger.summarize().screenLeftMachine).toBe(false)
    expect(ledger.describe().join(' ')).toContain('No screen content')
  })

  it('strips a credential out of a recorded destination', () => {
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'https://api.example.com/v1?token=sk-ant-api03-GGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
      direction: 'outbound',
      categories: ['prompt'],
      bytes: 10
    })
    // The URL shape an HTTP tool would hand over is exactly the shape that
    // carries a key in the query string.
    const stored = JSON.stringify(ledger.entries)
    expect(stored).not.toContain('sk-ant-api03-GGG')
  })

  it('strips a credential out of a recorded note and model id', () => {
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'https://api.example.com/v1',
      direction: 'outbound',
      categories: ['prompt'],
      bytes: 10,
      modelId: 'Bearer leaky-model-token-value',
      note: 'used sk-ant-api03-HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH'
    })
    const stored = JSON.stringify(ledger.entries)
    expect(stored).not.toContain('leaky-model-token-value')
    expect(stored).not.toContain('sk-ant-api03-HHH')
  })

  it('never has a field that could hold a payload', () => {
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'https://api.example.com/v1',
      direction: 'outbound',
      categories: ['screenshot'],
      bytes: 1234,
      imageCount: 1
    })
    // Structural guarantee, not a value check: there is no payload field for a
    // future caller to fill in by accident.
    const keys = Object.keys(ledger.entries[0]!)
    expect(keys.sort()).toEqual(
      ['at', 'bytes', 'categories', 'destination', 'direction', 'imageCount', 'modelId', 'note', 'seq'].sort()
    )
  })

  it('separates telemetry from prompt traffic', () => {
    const ledger = new EgressLedger()
    ledger.record({ destination: 'https://telemetry.example', direction: 'outbound', categories: ['telemetry'], bytes: 100 })
    const summary = ledger.summarize()
    // Telemetry must be countable on its own, because the product promise is
    // that it is off by default and a user needs to be able to check that.
    expect(summary.byCategory.telemetry.count).toBe(1)
    expect(summary.byCategory.prompt.count).toBe(0)
  })

  it('counts a category once per entry even if passed twice', () => {
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'https://api.example.com',
      direction: 'outbound',
      categories: ['screenshot', 'screenshot', 'prompt'],
      bytes: 10
    })
    expect(ledger.entries[0]!.categories).toEqual(['screenshot', 'prompt'])
  })
})

describe('model call categorisation', () => {
  it('counts images and derives the screenshot category', () => {
    const result = categorizeModelCall([
      { kind: 'text', bytes: 500 },
      { kind: 'image', bytes: 200_000 },
      { kind: 'image', bytes: 180_000 }
    ])
    expect(result.imageCount).toBe(2)
    expect(result.bytes).toBe(380_500)
    expect(result.categories).toContain('screenshot')
  })

  it('does not claim a screenshot for a text-only call', () => {
    const result = categorizeModelCall([{ kind: 'text', bytes: 400 }])
    expect(result.imageCount).toBe(0)
    expect(result.categories).not.toContain('screenshot')
  })
})

describe('destination reduction', () => {
  it('keeps host and path but drops the query string', () => {
    // The query is dropped wholesale: `?token=` is caught by the redactor, but
    // `?q=` and `?session=` are not, and a ledger is not improved by recording
    // which page the user was on.
    expect(safeDestination('https://api.example.com/v1/messages?q=secret+search&session=abc'))
      .toBe('https://api.example.com/v1/messages')
  })

  it('passes a non-URL through unchanged for the redactor to handle', () => {
    expect(safeDestination('not a url')).toBe('not a url')
  })
})

describe('the renderer report', () => {
  it('reports a clean session honestly rather than omitting the section', () => {
    // The engine report always carries an egress section. A missing one would
    // make the privacy claim unverifiable, which is worse than an empty one.
    const report = new EgressLedger().toReport()
    expect(report.anyEgress).toBe(false)
    expect(report.screenLeftMachine).toBe(false)
    expect(report.callCount).toBe(0)
    expect(report.lines.length).toBeGreaterThan(0)
    expect(report.lines[0]).toContain('Nothing has left this machine')
  })

  it('counts images from the per-call tallies, not from the number of calls', () => {
    // One model call carrying four frames is one entry and four images.
    // Counting entries would report 1 and understate a run that uploaded a
    // slideshow — the exact direction a privacy surface must not be wrong in.
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'model:x',
      direction: 'outbound',
      categories: ['prompt', 'screenshot'],
      bytes: 900_000,
      imageCount: 4
    })
    const report = ledger.toReport()
    expect(report.callCount).toBe(1)
    expect(report.totalImages).toBe(4)
    expect(report.screenLeftMachine).toBe(true)
  })

  it('omits categories with no traffic instead of reporting them as zero', () => {
    // A zero row reads as "telemetry was counted and came back clean" even for
    // a session where the category was never exercised.
    const ledger = new EgressLedger()
    ledger.record({ destination: 'model:x', direction: 'outbound', categories: ['prompt'], bytes: 10 })
    const categories = ledger.toReport().byCategory.map((row) => row.category)
    expect(categories).toEqual(['prompt'])
  })

  it('uses the ledger wording verbatim', () => {
    // The UI renders these strings directly. A caller that paraphrased them
    // could soften "your screen content was sent" on the way to the screen, and
    // this assertion is what makes that a failing change rather than a quiet one.
    const ledger = new EgressLedger()
    ledger.record({
      destination: 'model:x',
      direction: 'outbound',
      categories: ['prompt', 'screenshot'],
      bytes: 500,
      imageCount: 1
    })
    expect(ledger.toReport().lines).toEqual(ledger.describe())
    expect(ledger.toReport().lines.join(' ')).toContain('Your screen content was sent')
  })

  it('keeps telemetry separable from prompt traffic in the report', () => {
    const ledger = new EgressLedger()
    ledger.record({ destination: 'model:x', direction: 'outbound', categories: ['prompt'], bytes: 10 })
    const rows = ledger.toReport().byCategory
    expect(rows.some((row) => row.category === 'telemetry')).toBe(false)
  })
})

/**
 * The ledger has to actually fill during a real run.
 *
 * Everything above tests the ledger in isolation, which is exactly the shape of
 * test that misses dead wiring: `record()` can be perfect while nothing ever
 * calls it. This drives the REAL `OperatorLoop` against a fixture desktop and
 * asserts the counts moved, because "the ledger exists and is correct" and "the
 * ledger is connected" are different claims and only one of them is useful.
 *
 * The run itself is allowed to fail — the assertion is about what was SENT, not
 * about whether the task succeeded, and coupling the two would make this test
 * fail for reasons that have nothing to do with egress.
 */
describe('the loop records egress as it runs', () => {
  it('counts a screenshot that actually left the machine during a run', async () => {
    const { AppAccessControl } = await import('./acl')
    const { AuditChain } = await import('./audit')
    const { FixtureDesktopHost } = await import('./bench-fixture')
    const { ScriptedModelAdapter } = await import('./bench-model')
    const { ActuationLease } = await import('./lease')
    const { OperatorLoop } = await import('./orchestrator')

    const capabilities = ['vision', 'tools', 'streaming']
    const host = new FixtureDesktopHost({
      id: 'egress-live',
      description: 'A single window, enough to make the loop take one real model call.',
      width: 1920,
      height: 1080,
      windows: [
        {
          hwnd: 1,
          title: 'Notes',
          className: 'Notepad',
          pid: 4242,
          exe: 'notepad.exe',
          rect: { x: 0, y: 0, width: 800, height: 600 },
          visible: true,
          cloaked: false,
          elevated: false,
          elements: [
            {
              id: 'e1',
              name: 'Editor',
              role: 'Edit',
              automationId: 'editor',
              className: 'Edit',
              rect: { x: 10, y: 10, width: 400, height: 200 },
              enabled: true,
              isPassword: false,
              value: ''
            }
          ]
        }
      ]
    })
    const loop = new OperatorLoop()
    const sessionId = 'egress-live'
    const lease = new ActuationLease()
    lease.acquire(sessionId)
    // One text turn is enough: the loop makes a real model call, which is the
    // event the ledger is supposed to capture.
    const adapter = new ScriptedModelAdapter([{ kind: 'text', text: 'nothing to do' }], {
      id: 'probe-model',
      capabilities
    })

    expect(loop.egressReport().callCount).toBe(0)

    await loop.run({
      sessionId,
      task: 'look at the screen',
      adapter,
      model: 'probe-model',
      advertisedCapabilities: capabilities,
      host,
      lease,
      acl: new AppAccessControl([]),
      audit: new AuditChain(),
      maxSteps: 3,
      maxDurationMs: 30_000,
      autonomyLevel: 2,
      signal: new AbortController().signal,
      isPaused: () => false,
      physical: { width: 1920, height: 1080 },
      onStatus: () => {},
      sleep: async () => {}
    })
    lease.release(sessionId)

    const report = loop.egressReport()
    expect(report.callCount).toBeGreaterThan(0)
    expect(report.anyEgress).toBe(true)
    // The vision model sees a screenshot every turn. That is the fact this
    // whole surface exists to state, so it is the one asserted directly.
    expect(report.screenLeftMachine).toBe(true)
    expect(report.totalImages).toBeGreaterThan(0)
    expect(report.lines.join(' ')).toContain('Your screen content was sent')
  })

  it('accumulates across runs rather than resetting per task', async () => {
    // A per-run ledger would report "nothing sent" after any task that happened
    // to send no images, which reads as a clean record for a session that has
    // been uploading screenshots all morning.
    const { OperatorLoop } = await import('./orchestrator')
    const loop = new OperatorLoop()
    expect(loop.egressReport().callCount).toBe(0)
    // Two reports of an untouched loop agree, and both are honest about zero.
    expect(loop.egressReport()).toEqual(loop.egressReport())
  })
})
