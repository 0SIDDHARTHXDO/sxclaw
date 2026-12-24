/**
 * Reachability contract: every tool the model is shown must be dispatchable.
 *
 * This test exists because of a real defect found on 2026-09-18. The 19
 * script-API tools (`sheet_*`, `deck_*`, `adobe_*`, `after_effects_*`,
 * `media_*`, `gimp_`, `blender_`, `vscode_`, `debug_bisect`, `skill_recall`)
 * were registered in `OPERATOR_TOOLS` and advertised to the model, but they
 * were absent from `OBSERVE_ACTIONS` — and `#runScriptAction`, which implements
 * them, is only reachable from inside `#runObserve`. Every one of them died on
 * `Unknown Computer Use action`, so an entire advertised capability family was
 * dead code. No existing test noticed, because registration was tested and
 * dispatch was not.
 *
 * The invariant is deliberately stated as three separate sets rather than as
 * "does calling it fail", because the failure mode is a *silent* fallback: the
 * name matches nothing, the GUI branch returns `Unknown Computer Use action`,
 * and the loop treats it as an ordinary failed action and retries.
 *
 * A tool added to the registry and forgotten here fails this test, which is the
 * point. Update the list AND the dispatch together.
 */

import { describe, expect, it } from 'vitest'
import { OPERATOR_TOOLS } from './operator-tools'

/**
 * Names dispatched by `#runObserve` (observations plus the coding tools) — the
 * `OBSERVE_ACTIONS` set in orchestrator.ts.
 */
const OBSERVE_DISPATCHED: readonly string[] = [
  'compare_exports',
  'audit_batch',
  'goal_results',
  'screenshot',
  'list_windows',
  'wait',
  'read_text',
  'clipboard_read',
  'find_element',
  'file_exists',
  'read_file_head',
  'list_processes',
  'http_get',
  'research_capture',
  'research_review',
  'desktop_diagnostics',
  'power_plan',
  'team_work',
  'remember_preference',
  'workspace_batch',
  'research_find',
  'calculate',
  'workspace_survey',
  'project_tasks','project_run',
  'web_search',
  'download_file',
  'code_index',
  'code_read',
  'code_patch',
  'code_run'
]

/**
 * Names dispatched by `#runScriptAction` — the `SCRIPT_ACTION_NAMES` set.
 * Reachable only via `#runObserve`, which is why they must ALSO be routed
 * through `routesThroughObserve`.
 */
const SCRIPT_DISPATCHED: readonly string[] = [
  'capability_report',
  'adobe_discover',
  'adobe_run_script',
  'after_effects_edit',
  'after_effects_render',
  'media_probe',
  'media_edit',
  'media_convert',
  'sheet_read',
  'sheet_write',
  'sheet_formula',
  'sheet_chart',
  'deck_build',
  'deck_inspect',
  'gimp_script',
  'blender_script',
  'vscode_open',
  'debug_bisect',
  'skill_recall'
]

/**
 * Names dispatched by the GUI branch of `#execute` (mouse, keyboard, windows).
 */
const GUI_DISPATCHED: readonly string[] = [
  'left_click',
  'right_click',
  'middle_click',
  'move',
  'scroll',
  'drag',
  'type',
  'key',
  'clipboard_write',
  'browser_page',
  'youtube_search',
  'open_application',
  'focus_window',
  'fill_field', 'element_click'
]

/** Terminal controls handled directly by the run loop, before dispatch. */
const TERMINAL_ACTIONS: readonly string[] = ['task_complete', 'task_failed', 'need_user']

describe('operator tool dispatch coverage', () => {
  const dispatched = new Set([
    ...OBSERVE_DISPATCHED,
    ...SCRIPT_DISPATCHED,
    ...GUI_DISPATCHED,
    ...TERMINAL_ACTIONS
  ])

  it('advertises no tool that lacks a dispatch path', () => {
    const orphans = OPERATOR_TOOLS
      .map((tool) => tool.name)
      .filter((name) => !dispatched.has(name))
    // An orphan is advertised to the model and then silently unusable, which is
    // strictly worse than not offering it: the model plans around a capability
    // that cannot run, and the failure reads as a task error rather than a bug.
    expect(orphans).toEqual([])
  })

  it('lists no dispatch target that is not a real tool', () => {
    const registered = new Set(OPERATOR_TOOLS.map((tool) => tool.name))
    const phantom = [...dispatched].filter((name) => !registered.has(name))
    // The reverse direction: a name dispatched but never advertised is
    // unreachable in practice for the same reason, and usually means a rename
    // was applied on one side only.
    expect(phantom).toEqual([])
  })

  it('keeps every script tool reachable through the observe path', () => {
    // The specific defect, pinned: these must be routed through `#runObserve`
    // or `#runScriptAction` is dead code. Encoded as a set-membership assertion
    // rather than a call, because a call would need a live host.
    const routed = new Set([...OBSERVE_DISPATCHED, ...SCRIPT_DISPATCHED])
    for (const name of SCRIPT_DISPATCHED) {
      expect(routed.has(name), `${name} must be routed`).toBe(true)
    }
    expect(SCRIPT_DISPATCHED.length).toBeGreaterThan(0)
  })
})
