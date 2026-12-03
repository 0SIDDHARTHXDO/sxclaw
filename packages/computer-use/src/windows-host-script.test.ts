/**
 * The PowerShell host script must not assign to automatic variables.
 *
 * This test exists because of a defect found by running the host against a real
 * desktop on 2026-09-18. `Convert-Element` began
 *
 *     $pid = 0
 *     try { $pid = $el.Current.ProcessId } catch {}
 *
 * PowerShell variable names are case-insensitive, and `$PID` is a read-only
 * automatic variable holding the current process id. The assignment throws
 * "Cannot overwrite variable PID because it is read-only or constant", which
 * killed `Convert-Element` — and with it `Invoke-Find` and the `focusedElement`
 * op. `focusedElement` is the *only* source of the `isPassword` signal the
 * safety gate consults, so the password-field guard could not fire at all on
 * Windows. It failed closed (the orchestrator catches and treats the field as
 * unknown), which is why nothing looked broken: the guard's own tests passed by
 * never executing.
 *
 * No unit test noticed, because every unit test stubs the host. The defect was
 * visible only as a live throw. This test is the cheap static stand-in: it
 * cannot prove the script runs, but it does pin the exact class of mistake that
 * silently disabled a security control.
 *
 * The read-only list below is not copied from documentation. It was derived by
 * running `Set-Variable -Name <n> -Value 0` against a real PowerShell and
 * recording which names threw. That distinction matters: `$null = ...` is the
 * idiomatic output-discard and is perfectly legal, so a naive "reserved words"
 * list would flag line 96 and cry wolf.
 */

import { describe, expect, it } from 'vitest'
import { HOST_SCRIPT } from './windows-host'

/** Names verified to THROW on assignment in a real PowerShell. */
const READ_ONLY_AUTOMATIC: readonly string[] = [
  'pid',
  'host',
  'home',
  'error',
  'myinvocation',
  'psboundparameters',
  'pscmdlet',
  'shellid',
  'executioncontext',
  'psversiontable',
  'true',
  'false'
]

/**
 * Assignable, but silently clobbers a value the engine maintains. Assigning
 * these does not throw, so it would pass the check above while corrupting
 * state — `$matches`, for instance, holds the result of the last `-match`.
 */
const SILENTLY_CLOBBERED: readonly string[] = [
  'matches',
  'lastexitcode',
  'args',
  'input',
  'psitem',
  'this',
  '_',
  'stacktrace'
]

/**
 * Assignment targets of the form `$name = ...`.
 *
 * Property writes (`$row.value = ''`) and scope qualifiers (`$script:x = 1`)
 * are deliberately not matched: the first is a member assignment, the second
 * targets the scope, and neither can collide with an automatic variable.
 */
function assignmentTargets(script: string): string[] {
  const matches = script.matchAll(/(?<![\w$])\$([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/g)
  return [...matches].map((m) => m[1]!.toLowerCase())
}

describe('embedded PowerShell host script', () => {
  const targets = new Set(assignmentTargets(HOST_SCRIPT))

  it('assigns to no read-only automatic variable', () => {
    const collisions = READ_ONLY_AUTOMATIC.filter((name) => targets.has(name))
    // Any hit here is a live throw that takes a whole function down with it,
    // and the function it takes down is likely to be one the safety gate
    // depends on. Rename to something descriptive.
    expect(collisions).toEqual([])
  })

  it('assigns to no variable the engine maintains', () => {
    const clobbered = SILENTLY_CLOBBERED.filter((name) => targets.has(name))
    expect(clobbered).toEqual([])
  })

  it('still parses assignments at all', () => {
    // Guards the guard: if the regex or the export ever stops matching, both
    // assertions above would pass vacuously over an empty set.
    expect(targets.size).toBeGreaterThan(20)
  })
})
