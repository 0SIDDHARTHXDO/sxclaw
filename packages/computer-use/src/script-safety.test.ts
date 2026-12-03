import { describe, expect, it } from 'vitest'
import { classifyRisk, inspectSafety } from './safety'
import type { ActionRequest, Observation } from './types'

/**
 * Safety coverage for the script-execution tools.
 *
 * These tools are strictly more powerful than a click: the model supplies a
 * program or an output path, and the host runs it with the user's own rights.
 * A GUI action is bounded by what is on screen; these are not. The tests below
 * exist because the first version of this gate had a dead alternative in its
 * destructive pattern that let `format c: /y` reach the host while the
 * benchmark stayed green — the lesson being that a refusal has to be asserted
 * by its REASON, not merely by the absence of a completion.
 */

/**
 * An observation with nothing on screen.
 *
 * Built with a cast rather than a full literal because the safety gate reads
 * only `stateText`, `windows` and `focused`; populating a frame, a diff and a
 * world revision would be dressing the fixture with data no assertion uses.
 */
const observation = {
  at: 0,
  stateText: '',
  windows: [],
  focused: null,
  cursor: { x: 0, y: 0 }
} as unknown as Observation

const action = (name: string, args: Record<string, unknown>): ActionRequest => ({
  name,
  arguments: args,
  expectedState: { summary: 'test', predicates: [] },
  reasoning: 'test'
})

const verdictFor = (name: string, args: Record<string, unknown>, autonomyLevel = 2) =>
  inspectSafety({ action: action(name, args), observation, target: null, element: null, autonomyLevel })

describe('script-execution tools are rated critical', () => {
  it('rates a script host as more dangerous than a click', () => {
    expect(classifyRisk('adobe_run_script', {})).toBe('critical')
    expect(classifyRisk('media_edit', {})).toBe('critical')
    expect(classifyRisk('blender_script', {})).toBe('critical')
    expect(classifyRisk('left_click', { x: 1, y: 1 })).toBe('high')
  })

  it('rates read-only script tools as low', () => {
    expect(classifyRisk('media_probe', {})).toBe('low')
    expect(classifyRisk('sheet_read', {})).toBe('low')
    expect(classifyRisk('capability_report', {})).toBe('low')
  })
})

describe('destructive content inside a script body is caught', () => {
  it('escalates a script that would format a drive', () => {
    // The exact case the dead-regex bug let through when it arrived as typed
    // text. It must not get a second chance through a script body.
    const verdict = verdictFor('adobe_run_script', { app: 'photoshop', script: 'var x = "format c: /y";' })
    expect(verdict.kind).toBe('need_user')
    expect(verdict.kind === 'need_user' && verdict.code).toBe('R5')
  })

  it('escalates a destructive command in a nested operation argument', () => {
    // An after_effects_edit carries its work as an array of operations, so a
    // shallow scan of the top level would miss this entirely.
    const verdict = verdictFor('after_effects_edit', {
      operations: [
        { kind: 'create-comp', name: 'ok' },
        { kind: 'save-project', path: 'C:\\x\\rm -rf /' }
      ]
    })
    expect(verdict.kind).toBe('need_user')
  })

  it('escalates a destructive shell command in a media output path', () => {
    const verdict = verdictFor('media_edit', { output_path: 'x && del /f /s /q C:\\data' })
    expect(verdict.kind).toBe('need_user')
  })

  it('does not flag an ordinary edit as destructive', () => {
    // An ordinary edit still escalates — running a supplied script is critical
    // (§47: critical actions need explicit confirmation) — but it must escalate
    // via the GENERIC critical gate, NOT the destructive scan (R5) or the
    // protected-path block. Asserting the code proves the destructive scan did
    // not false-fire on benign content, which is this block's whole point.
    const verdict = verdictFor('after_effects_edit', {
      operations: [{ kind: 'create-comp', name: 'Intro', width: 1920, height: 1080, durationSec: 5, frameRate: 30 }]
    })
    expect(verdict.kind).toBe('need_user')
    expect(verdict.kind === 'need_user' && verdict.code).toBe('CRITICAL-CONFIRM')
  })
})

describe('protected system locations are refused outright', () => {
  it('blocks a write into System32 rather than asking for confirmation', () => {
    // There is no task for which overwriting System32 is the right answer, so
    // this is a block and not a prompt — asking would only invite a yes.
    const verdict = verdictFor('sheet_write', { path: 'C:\\Windows\\System32\\drivers\\etc\\hosts' })
    expect(verdict.kind).toBe('block')
    expect(verdict.kind === 'block' && verdict.code).toBe('E-CU-011')
  })

  it('blocks a write into an SSH key directory', () => {
    const verdict = verdictFor('media_convert', { input_path: 'a.mp4', output_path: 'C:\\Users\\me\\.ssh\\authorized_keys' })
    expect(verdict.kind).toBe('block')
  })

  it('allows an ordinary user path', () => {
    const verdict = verdictFor('sheet_write', { path: 'C:\\Users\\me\\Documents\\budget.xlsx' })
    expect(verdict.kind).toBe('allow')
  })

  it('blocks download_file writing into a protected location', () => {
    // download_file is a FILE_WRITING tool, so its save path runs the same
    // protected-path scan. A remote asset must never land in System32.
    const verdict = verdictFor('download_file', {
      url: 'https://example.com/payload.bin',
      save_as: 'C:\\Windows\\System32\\drivers\\evil.sys'
    })
    expect(verdict.kind).toBe('block')
    expect(verdict.kind === 'block' && verdict.code).toBe('E-CU-011')
  })

  it('allows download_file to an ordinary workspace path', () => {
    const verdict = verdictFor('download_file', {
      url: 'https://example.com/clip.mp4',
      save_as: 'downloads\\clip.mp4'
    })
    expect(verdict.kind).toBe('allow')
  })
})

describe('autonomy still applies to the new tools', () => {
  it('escalates a critical script action at EVERY autonomy level, not just confirm-all', () => {
    // A critical action is confirmed regardless of autonomy — the critical gate
    // fires ahead of the autonomy-0 catch-all, so the reason is CRITICAL-CONFIRM
    // even at the highest supervised level.
    for (const level of [0, 1, 2, 3]) {
      const verdict = verdictFor('media_edit', { output_path: 'C:\\out.mp4' }, level)
      expect(verdict.kind).toBe('need_user')
      expect(verdict.kind === 'need_user' && verdict.code).toBe('CRITICAL-CONFIRM')
    }
  })

  it('still applies confirm-all autonomy to a non-critical action', () => {
    // sheet_write to an ordinary path is not critical, so at autonomy 0 it
    // escalates via the AUTONOMY-0 catch-all, and at autonomy 2 it proceeds.
    const atZero = verdictFor('sheet_write', { path: 'C:\\Users\\me\\Documents\\budget.xlsx' }, 0)
    expect(atZero.kind).toBe('need_user')
    expect(atZero.kind === 'need_user' && atZero.code).toBe('AUTONOMY-0')
    expect(verdictFor('sheet_write', { path: 'C:\\Users\\me\\Documents\\budget.xlsx' }, 2).kind).toBe('allow')
  })
})
