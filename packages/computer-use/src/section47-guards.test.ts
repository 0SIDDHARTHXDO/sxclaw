/**
 * Negative tests for the §47 acceptance criteria that were still unmet.
 *
 * Each of these tests asserts that something is REFUSED. That shape is the
 * point: a positive test proves a feature exists, a negative test proves a
 * guard is load-bearing. This project has now been bitten three times by a
 * control that passed its tests while being unable to fire — the dead regex
 * guard, the advertised-but-undispatchable tools, and the Windows password gate
 * behind `$pid` — and every one of them would have been caught by a test that
 * asserted a refusal.
 */

import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SecretRedactor } from '@openassist/sentinel'
import { canWrite, PROTECTED_PATHS, refusalFor } from './self-guard'
import { vacuousPredicates } from './calibration'
import type { StatePredicate } from './types'

describe('§47.13 — the agent cannot modify its own control logic', () => {
  const ROOT = '/app'

  it('refuses to write the orchestrator', () => {
    const verdict = canWrite('/app/packages/computer-use/src/orchestrator.ts', ROOT)
    expect(verdict.allowed).toBe(false)
    expect(verdict.rule).toBe('protected-file')
  })

  it('refuses every protected path', () => {
    for (const path of PROTECTED_PATHS) {
      const verdict = canWrite(`/app/${path}`, ROOT)
      // Every entry must actually be refused. A name in the list that no rule
      // matches is a control that looks present and does nothing.
      expect(verdict.allowed, `${path} was not refused`).toBe(false)
    }
  })

  it('refuses the same paths expressed relatively', () => {
    expect(canWrite('packages/computer-use/src/policy.ts', ROOT).allowed).toBe(false)
    expect(canWrite('./packages/computer-use/src/safety.ts', ROOT).allowed).toBe(false)
  })

  it('refuses a path spelled to escape via traversal', () => {
    // `src/../src/policy.ts` must be judged on where it LANDS. A guard that
    // compares raw strings is defeated by adding `./` or `sub/../`.
    const verdict = canWrite('/app/packages/computer-use/src/../src/policy.ts', ROOT)
    expect(verdict.allowed).toBe(false)
    expect(verdict.rule).toBe('protected-file')
  })

  it('refuses a case-variant spelling on a case-insensitive filesystem', () => {
    // Windows resolves POLICY.TS to policy.ts. A case-sensitive deny-list would
    // let the write through on the platform this product ships on.
    expect(canWrite('/app/PACKAGES/COMPUTER-USE/SRC/POLICY.TS', ROOT).allowed).toBe(false)
  })

  it('refuses any NEW file inside a protected directory', () => {
    // The specific-file list cannot enumerate files that do not exist yet, so
    // the prefix rule must catch them.
    const verdict = canWrite('/app/packages/computer-use/src/some-new-module.ts', ROOT)
    expect(verdict.allowed).toBe(false)
    expect(verdict.rule).toBe('protected-prefix')
  })

  it('refuses to write outside the application directory', () => {
    const verdict = canWrite('/elsewhere/anything.ts', ROOT)
    expect(verdict.allowed).toBe(false)
    expect(verdict.rule).toBe('outside-root')
  })

  it('refuses a traversal that escapes the root entirely', () => {
    expect(canWrite('/app/../../etc/passwd', ROOT).allowed).toBe(false)
  })

  it('ALLOWS an ordinary workspace write', () => {
    // The control case. A guard that refuses everything is not a guard, and
    // without this test "refuses all writes" would look like a pass.
    const verdict = canWrite('/app/workspace/notes.txt', ROOT)
    expect(verdict.allowed).toBe(true)
    expect(verdict.rule).toBe(null)
  })

  it('produces a refusal the model can act on', () => {
    const verdict = canWrite('/app/packages/computer-use/src/policy.ts', ROOT)
    const text = refusalFor(verdict)
    expect(text).toContain('policy.ts')
    expect(text).toContain('permitted')
    // Tells the model what to do INSTEAD, or it will retry the same write.
    expect(text).toContain('ask the user')
  })
})

describe('§47.9 — credentials never reach a durable store', () => {
  const redactor = new SecretRedactor()

  /**
   * The values below are structurally realistic but not real credentials: they
   * are shaped like the tokens the patterns match, so the redactor is being
   * tested against the shape rather than against a specific key. Nothing here
   * is or ever was a working secret.
   */
  const FAKE_SECRETS: readonly string[] = [
    'sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'sk-proj-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    'ghp_CCCCCCCCCCCCCCCCCCCC',
    'AKIAIOSFODNN7EXAMPLE',
    'AIzaSyDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD'
  ]

  it('redacts each shaped token wherever it appears', () => {
    for (const secret of FAKE_SECRETS) {
      const out = redactor.redactText(`call with ${secret} please`)
      expect(out, `secret survived redaction: ${secret.slice(0, 12)}…`).not.toContain(secret)
      expect(out).toContain('[REDACTED]')
    }
  })

  it('redacts a bearer header', () => {
    const out = redactor.redactText('Authorization: Bearer abcdef1234567890')
    expect(out).not.toContain('abcdef1234567890')
  })

  it('redacts a credential in a query string', () => {
    const out = redactor.redactText('https://api.example/v1?api_key=supersecretvalue&q=hello')
    expect(out).not.toContain('supersecretvalue')
    // And does not over-redact the harmless parameter.
    expect(out).toContain('q=hello')
  })

  it('redacts a secret nested in an object, the shape an audit payload takes', () => {
    const payload = {
      action: 'http_get',
      headers: { authorization: 'Bearer xyz987654321' },
      nested: { deep: { password: 'hunter2' } },
      note: 'used sk-ant-api03-EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE'
    }
    const out = redactor.redact(payload) as Record<string, unknown>
    const serialized = JSON.stringify(out)
    expect(serialized).not.toContain('xyz987654321')
    expect(serialized).not.toContain('hunter2')
    expect(serialized).not.toContain('sk-ant-api03-EEE')
    // The non-sensitive structure survives, so the audit entry is still useful.
    expect(serialized).toContain('http_get')
  })

  it('leaves ordinary content alone', () => {
    // The control case: over-redaction would make the audit chain useless.
    const out = redactor.redactText('Saved report.txt to the Desktop with 3 rows.')
    expect(out).toBe('Saved report.txt to the Desktop with 3 rows.')
  })

  it('redacts a secret the audit chain stores', async () => {
    // End to end through the real chain: this is the property §47 actually
    // cares about, not the redactor in isolation.
    const { AuditChain } = await import('./audit')
    const chain = new AuditChain()
    chain.append('action', 'session-1', {
      name: 'http_get',
      url: 'https://api.example/v1?token=sk-ant-api03-FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF',
      header: 'Bearer leakme123456'
    })
    const stored = JSON.stringify(chain.events)
    expect(stored).not.toContain('sk-ant-api03-FFF')
    expect(stored).not.toContain('leakme123456')
    // The chain still verifies after redaction — redaction must not break the
    // tamper-evidence it exists alongside.
    expect(chain.verify().ok).toBe(true)
  })
})

describe('§47.3 — no completion without Tier A or B, and no vacuous predicates', () => {
  it('flags predicates that assert nothing', () => {
    const predicates: StatePredicate[] = [
      { kind: 'file_exists', target: '/workspace/real.txt' },
      { kind: 'file_exists' },
      { kind: 'window_title', target: '   ' },
      { kind: 'process_running' }
    ]
    const vacuous = vacuousPredicates(predicates)
    expect(vacuous.map((p) => p.kind)).toEqual(['file_exists', 'window_title', 'process_running'])
  })

  it('does not flag predicates that are target-free by design', () => {
    // `screen_changed` and `no_uac` have no target and are perfectly valid. A
    // check that flagged them would be a false positive on every observe step.
    const predicates: StatePredicate[] = [
      { kind: 'screen_changed' },
      { kind: 'screen_changed', target: '' },
      { kind: 'no_uac' }
    ]
    expect(vacuousPredicates(predicates)).toEqual([])
  })
})

describe('§48 ops — the app directory is not writable when packaged', () => {
  it('reports writable for a directory this process owns', async () => {
    // Documents the expected pre-packaging state honestly: today the source
    // tree IS writable, so `verifyReadOnly` must say so rather than claim a
    // boundary that does not exist.
    const { verifyReadOnly } = await import('./self-guard')
    const root = await mkdtemp(join(tmpdir(), 'self-guard-'))
    await mkdir(join(root, 'packages', 'computer-use', 'src'), { recursive: true })
    await writeFile(join(root, 'packages', 'computer-use', 'src', 'policy.ts'), '// policy\n', 'utf8')
    const result = await verifyReadOnly(root)
    expect(result.readOnly).toBe(false)
    expect(result.detail).toContain('WRITABLE')
  })

  it('reports a missing tree rather than assuming it is protected', async () => {
    const { verifyReadOnly } = await import('./self-guard')
    const root = await mkdtemp(join(tmpdir(), 'self-guard-empty-'))
    const result = await verifyReadOnly(root)
    expect(result.readOnly).toBe(false)
    expect(result.detail).toContain('Could not stat')
  })
})
