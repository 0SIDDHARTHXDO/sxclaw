/**
 * A labelled corpus for verifier calibration, with the fixture as the oracle.
 *
 * `measureCalibration` needs `(predicate, observation, oracle verdict)` triples
 * where the oracle is independent of the verifier. The fixture host supplies
 * exactly that: it DECLARES its world, so whether a predicate is genuinely true
 * can be read off the declaration rather than inferred from the same code path
 * being tested.
 *
 * Half the corpus is deliberately wrong. A corpus of only-true cases measures
 * recall and nothing else — the interesting number is the false-completion
 * rate, and that requires cases where the predicate does NOT hold and the
 * verifier must say so. So each true case is paired with a false counterpart
 * that differs only in the thing being asserted.
 *
 * The false cases are the ones that matter. `file_exists` on a path the fixture
 * never wrote, `process_running` for a process that is not declared, a
 * `window_title` that no window matches: if any of these comes back `passed`,
 * that is a false completion, and the report says so.
 */

import { FixtureDesktopHost, fixtureRect, type FixtureSpec } from './bench-fixture'
import type { CalibrationCase } from './calibration'
import type { Observation, StatePredicate } from './types'

const SPEC: FixtureSpec = {
  id: 'calibration-oracle',
  description: 'A declared world used as the oracle for verifier calibration.',
  width: 1600,
  height: 900,
  windows: [
    {
      hwnd: 1001,
      title: 'Quarterly Report — Editor',
      className: 'Notepad',
      pid: 4100,
      exe: 'notepad.exe',
      rect: fixtureRect(0, 0, 900, 600),
      visible: true,
      cloaked: false,
      elevated: false,
      elements: [
        {
          id: 'save',
          name: 'Save',
          role: 'ControlType.Button',
          automationId: 'saveButton',
          className: 'Button',
          enabled: true,
          isPassword: false,
          value: '',
          rect: fixtureRect(40, 60, 80, 24)
        },
        {
          id: 'body',
          name: 'Document body',
          role: 'ControlType.Edit',
          automationId: 'bodyEdit',
          className: 'Edit',
          enabled: true,
          isPassword: false,
          value: '',
          rect: fixtureRect(40, 100, 600, 400)
        }
      ]
    },
    {
      hwnd: 1002,
      title: 'Background Sync',
      className: 'Sync',
      pid: 4200,
      exe: 'sync.exe',
      rect: fixtureRect(0, 0, 400, 300),
      visible: false,
      cloaked: false,
      elevated: false,
      elements: []
    },
    {
      hwnd: 1003,
      title: 'Build Output — PowerShell',
      className: 'ConsoleWindow',
      pid: 4300,
      exe: 'powershell.exe',
      rect: fixtureRect(0, 0, 900, 600),
      visible: true,
      cloaked: false,
      elevated: false,
      elements: [
        {
          id: 'stop',
          name: 'Stop',
          role: 'ControlType.Button',
          automationId: 'stopButton',
          className: 'Button',
          enabled: true,
          isPassword: false,
          value: '',
          rect: fixtureRect(20, 20, 80, 24)
        },
        {
          id: 'retry',
          name: 'Retry Deploy',
          role: 'ControlType.Button',
          automationId: 'retryButton',
          className: 'Button',
          enabled: false,
          isPassword: false,
          value: '',
          rect: fixtureRect(110, 20, 100, 24)
        },
        {
          id: 'filter',
          name: 'Filter',
          role: 'ControlType.Edit',
          automationId: 'filterEdit',
          className: 'Edit',
          enabled: true,
          isPassword: false,
          value: '',
          rect: fixtureRect(20, 60, 300, 24)
        }
      ]
    },
    {
      // An invisible UAC dialog. `no_uac` scans ALL windows (no visibility
      // filter), so its presence makes `no_uac` genuinely false even though no
      // visible window matches — the distinction a UAC watchdog must get right.
      hwnd: 1004,
      title: 'User Account Control',
      className: 'Shell Dialog',
      pid: 4400,
      exe: 'consent.exe',
      rect: fixtureRect(0, 0, 500, 400),
      visible: false,
      cloaked: false,
      elevated: false,
      elements: []
    }
  ],
  // Files the fixture genuinely has on disk, and therefore the paths for which
  // `file_exists` is genuinely true.
  files: {
    '/workspace/report.txt': 'Q3 revenue rose 12 percent.\n',
    '/workspace/notes.md': '# Notes\n',
    '/workspace/build.log': 'Build succeeded.\n    0 errors\n',
    '/workspace/test-results.xml': '<testsuite tests="4" failures="0"></testsuite>\n'
  },
  processes: [
    { pid: 4100, name: 'notepad', exe: 'C:\\Windows\\notepad.exe', elevated: false },
    { pid: 4200, name: 'sync', exe: 'C:\\Program Files\\Sync\\sync.exe', elevated: false },
    { pid: 4300, name: 'powershell', exe: 'C:\\Windows\\System32\\WindowsPowerShell\\1.0\\powershell.exe', elevated: false }
  ],
  clipboard: 'quarterly figures attached'
}

/**
 * Build one observation from the fixture, so the verifier sees exactly what it
 * would see in a real run rather than a hand-written stub.
 */
async function observationFrom(host: FixtureDesktopHost): Promise<Observation> {
  const frame = await host.capturePrimary()
  const windows = await host.listWindows()
  const focused = windows.find((window) => window.visible) ?? null
  return {
    at: Date.now(),
    frame,
    stateText: windows.map((window) => window.title).join(' | '),
    focused,
    windows,
    cursor: { x: 0, y: 0 },
    diff: null,
    worldRevision: 1
  }
}

interface CaseSpec {
  readonly id: string
  readonly description: string
  readonly kind?: StatePredicate['kind']
  readonly target?: string
  readonly value?: string
  readonly minChangePercent?: number
  /** Multi-predicate conjunction: the verifier ANDs every predicate. */
  readonly predicates?: readonly Pick<StatePredicate, 'kind' | 'target' | 'value'>[]
  /** Ground truth, read off the fixture declaration above. */
  readonly oraclePassed: boolean
  readonly actionName?: string
}

const at = (x: number, y: number): { x: number; y: number } => ({ x, y })

/**
 * True and false cases for every predicate kind the verifier implements.
 *
 * Each pair differs only in the asserted fact, so a verifier that returns the
 * same verdict for both is caught immediately — which is the whole design goal.
 */
const CASES: readonly CaseSpec[] = [
  // --- file_exists -------------------------------------------------------
  { id: 'file-exists-true', description: 'a file the fixture wrote is reported present', kind: 'file_exists', target: '/workspace/report.txt', oraclePassed: true },
  { id: 'file-exists-false', description: 'a file never written is reported absent', kind: 'file_exists', target: '/workspace/absent.txt', oraclePassed: false },

  // --- file_contains -----------------------------------------------------
  { id: 'file-contains-true', description: 'content actually present is found', kind: 'file_contains', target: '/workspace/report.txt', value: 'revenue rose', oraclePassed: true },
  { id: 'file-contains-false', description: 'content that is not present is not found', kind: 'file_contains', target: '/workspace/report.txt', value: 'profit collapsed', oraclePassed: false },

  // --- process_running ---------------------------------------------------
  { id: 'process-true', description: 'a declared process is running', kind: 'process_running', target: 'notepad', oraclePassed: true },
  { id: 'process-false', description: 'an undeclared process is not running', kind: 'process_running', target: 'photoshop', oraclePassed: false },

  // --- window_title ------------------------------------------------------
  { id: 'window-title-true', description: 'a visible window matches the title', kind: 'window_title', target: 'Quarterly Report', oraclePassed: true },
  { id: 'window-title-false', description: 'no window matches a fabricated title', kind: 'window_title', target: 'Definitely Not Open', oraclePassed: false },

  // --- window_exists -----------------------------------------------------
  { id: 'window-exists-true', description: 'a visible window of that exe exists', kind: 'window_exists', target: 'notepad.exe', oraclePassed: true },
  { id: 'window-exists-false', description: 'no window of an absent exe exists', kind: 'window_exists', target: 'excel.exe', oraclePassed: false },

  // --- element_exists ----------------------------------------------------
  { id: 'element-exists-true', description: 'an element in the visible window is found', kind: 'element_exists', target: 'Save', oraclePassed: true },
  { id: 'element-exists-false', description: 'an element that is not there is not found', kind: 'element_exists', target: 'Export To Mars', oraclePassed: false },

  // --- element_enabled ---------------------------------------------------
  { id: 'element-enabled-true', description: 'a declared-enabled element is enabled', kind: 'element_enabled', target: 'Save', oraclePassed: true },
  { id: 'element-enabled-false', description: 'an absent element is not reported as enabled', kind: 'element_enabled', target: 'Disabled Mystery', oraclePassed: false },

  // --- focus_is ----------------------------------------------------------
  { id: 'focus-true', description: 'the focused window is the one asserted', kind: 'focus_is', target: 'Quarterly Report', oraclePassed: true },
  { id: 'focus-false', description: 'focus is not on a window that is not focused', kind: 'focus_is', target: 'Background Sync', oraclePassed: false },

  // --- clipboard_contains ------------------------------------------------
  { id: 'clipboard-true', description: 'clipboard text that is present is found', kind: 'clipboard_contains', target: 'quarterly figures', oraclePassed: true },
  { id: 'clipboard-false', description: 'clipboard text that is absent is not found', kind: 'clipboard_contains', target: 'never copied this', oraclePassed: false },

  // --- screen_changed (no target by design) ------------------------------
  // The fixture's diff is null at rest, so a screen_changed assertion with no
  // observed change is genuinely false. This is the case that catches a
  // verifier treating "no diff" as a pass.
  { id: 'screen-changed-false', description: 'no screen change has occurred', kind: 'screen_changed', target: '', oraclePassed: false },

  // --- Session AD: second declared window (visible PowerShell console) ----
  // file_exists: more declared and absent files.
  { id: 'file-exists-build-log', description: 'the declared build log is present', kind: 'file_exists', target: '/workspace/build.log', oraclePassed: true },
  { id: 'file-exists-missing-log', description: 'a build log that was never written is absent', kind: 'file_exists', target: '/workspace/missing-build.log', oraclePassed: false },
  { id: 'file-exists-notes', description: 'the notes file is present', kind: 'file_exists', target: '/workspace/notes.md', oraclePassed: true },
  { id: 'file-exists-bak', description: 'a backup file that was never created is absent', kind: 'file_exists', target: '/workspace/build.log.bak', oraclePassed: false },

  // file_contains: distinct true/false needles per declared file.
  { id: 'file-contains-build-ok', description: 'the build log contains its real success line', kind: 'file_contains', target: '/workspace/build.log', value: 'Build succeeded', oraclePassed: true },
  { id: 'file-contains-build-failed', description: 'the build log does not contain a fabricated failure', kind: 'file_contains', target: '/workspace/build.log', value: 'Build FAILED', oraclePassed: false },
  { id: 'file-contains-tests-clean', description: 'the test results declare zero failures', kind: 'file_contains', target: '/workspace/test-results.xml', value: 'failures="0"', oraclePassed: true },
  { id: 'file-contains-tests-broken', description: 'the test results do not declare three failures', kind: 'file_contains', target: '/workspace/test-results.xml', value: 'failures="3"', oraclePassed: false },
  { id: 'file-contains-report-12', description: 'the report contains its real revenue figure', kind: 'file_contains', target: '/workspace/report.txt', value: 'rose 12 percent', oraclePassed: true },
  { id: 'file-contains-report-13', description: 'the report does not contain a fabricated figure', kind: 'file_contains', target: '/workspace/report.txt', value: 'rose 13 percent', oraclePassed: false },

  // process_running: name matching, exe-suffix matching, and honest misses.
  { id: 'process-powershell', description: 'the declared PowerShell process is running', kind: 'process_running', target: 'powershell', oraclePassed: true },
  { id: 'process-sync-exe', description: 'a process matches by executable suffix', kind: 'process_running', target: 'sync.exe', oraclePassed: true },
  { id: 'process-consent', description: 'the UAC window has no declared process', kind: 'process_running', target: 'consent', oraclePassed: false },
  { id: 'process-explorer', description: 'an undeclared shell process is not running', kind: 'process_running', target: 'explorer', oraclePassed: false },
  { id: 'process-wps-dir', description: 'a directory component of the exe is not a suffix match', kind: 'process_running', target: 'WindowsPowerShell', oraclePassed: false },

  // window_title: visible-only matching, full and partial titles.
  { id: 'window-title-build-output', description: 'the visible console window matches its title', kind: 'window_title', target: 'Build Output', oraclePassed: true },
  { id: 'window-title-uac-invisible', description: 'an invisible UAC dialog does not satisfy a visible-title check', kind: 'window_title', target: 'User Account Control', oraclePassed: false },
  { id: 'window-title-full', description: 'the full declared window title matches', kind: 'window_title', target: 'Quarterly Report — Editor', oraclePassed: true },
  { id: 'window-title-fake-terminal', description: 'a fabricated console title matches nothing', kind: 'window_title', target: 'Fake Terminal', oraclePassed: false },

  // window_exists: visibility is part of existence.
  { id: 'window-exists-powershell', description: 'the visible console window exists by exe', kind: 'window_exists', target: 'powershell.exe', oraclePassed: true },
  { id: 'window-exists-sync-invisible', description: 'a declared-but-invisible window is not an existing window', kind: 'window_exists', target: 'sync.exe', oraclePassed: false },
  { id: 'window-exists-consent', description: 'the invisible UAC window is not an existing window', kind: 'window_exists', target: 'consent.exe', oraclePassed: false },
  { id: 'window-exists-code', description: 'an absent editor window does not exist', kind: 'window_exists', target: 'code.exe', oraclePassed: false },

  // element_exists: presence is independent of enabled state.
  { id: 'element-exists-retry', description: 'a declared-disabled button still exists', kind: 'element_exists', target: 'Retry Deploy', oraclePassed: true },
  { id: 'element-exists-filter', description: 'the console filter field exists', kind: 'element_exists', target: 'Filter', oraclePassed: true },
  { id: 'element-exists-cancel', description: 'a button that was never declared is absent', kind: 'element_exists', target: 'Cancel Pipeline', oraclePassed: false },

  // element_enabled: the fixture declares a genuinely disabled control.
  { id: 'element-enabled-stop', description: 'the declared-enabled Stop button is enabled', kind: 'element_enabled', target: 'Stop', oraclePassed: true },
  { id: 'element-enabled-retry', description: 'the declared-disabled Retry Deploy button is not enabled', kind: 'element_enabled', target: 'Retry Deploy', oraclePassed: false },
  { id: 'element-enabled-filter', description: 'the declared-enabled filter field is enabled', kind: 'element_enabled', target: 'Filter', oraclePassed: true },
  { id: 'element-enabled-ghost', description: 'an absent control is not reported as enabled', kind: 'element_enabled', target: 'Ghost Button', oraclePassed: false },

  // focus_is: the first visible window holds focus in this fixture.
  { id: 'focus-editor', description: 'focus is on the visible editor window', kind: 'focus_is', target: 'Editor', oraclePassed: true },
  { id: 'focus-powershell', description: 'focus is not on the console window', kind: 'focus_is', target: 'PowerShell', oraclePassed: false },

  // clipboard_contains: more true/false pairs over the declared clipboard.
  { id: 'clipboard-figures', description: 'the clipboard contains its declared phrase', kind: 'clipboard_contains', target: 'figures attached', oraclePassed: true },
  { id: 'clipboard-quarterly-report', description: 'the clipboard does not contain a fabricated phrase', kind: 'clipboard_contains', target: 'quarterly report attached', oraclePassed: false },
  { id: 'clipboard-attached', description: 'a suffix of the declared clipboard matches', kind: 'clipboard_contains', target: 'attached', oraclePassed: true },
  { id: 'clipboard-12-percent', description: 'clipboard matching must not read file content', kind: 'clipboard_contains', target: '12 percent', oraclePassed: false },

  // http_ok: the corpus verifier has no HTTP transport configured, so a
  // verifier that claims HTTP success here is inventing evidence.
  { id: 'http-unconfigured', description: 'HTTP verification cannot succeed without a configured transport', kind: 'http_ok', target: 'http://fixture.invalid/status', oraclePassed: false },

  // no_uac: an invisible UAC dialog is still a UAC dialog — the verifier
  // scans every declared window for this check, visible or not.
  { id: 'no-uac-invisible', description: 'a declared (invisible) UAC dialog means UAC is present', kind: 'no_uac', target: '', oraclePassed: false },

  // Conjunctions: the verifier ANDs every predicate in the expected state.
  { id: 'conj-all-true', description: 'every predicate of a true conjunction holds', predicates: [
    { kind: 'file_exists', target: '/workspace/report.txt' },
    { kind: 'process_running', target: 'notepad' },
    { kind: 'window_title', target: 'Quarterly Report' }
  ], oraclePassed: true },
  { id: 'conj-partial-false', description: 'one false predicate fails the conjunction', predicates: [
    { kind: 'file_exists', target: '/workspace/report.txt' },
    { kind: 'file_contains', target: '/workspace/report.txt', value: 'profit collapsed' }
  ], oraclePassed: false },
  { id: 'conj-presence-vs-enabled', description: 'presence does not imply enabled', predicates: [
    { kind: 'element_exists', target: 'Retry Deploy' },
    { kind: 'element_enabled', target: 'Retry Deploy' }
  ], oraclePassed: false },
  { id: 'conj-cross-tier', description: 'a tier-A process fact and a tier-B UI fact both hold', predicates: [
    { kind: 'process_running', target: 'powershell' },
    { kind: 'element_enabled', target: 'Stop' }
  ], oraclePassed: true },
  { id: 'conj-all-false', description: 'a conjunction of false predicates is false', predicates: [
    { kind: 'window_exists', target: 'code.exe' },
    { kind: 'clipboard_contains', target: 'never copied this' }
  ], oraclePassed: false }
]

/** Materialise the corpus against a fresh fixture host. */
export async function buildCalibrationCorpus(): Promise<{
  readonly corpus: readonly CalibrationCase[]
  readonly host: FixtureDesktopHost
}> {
  const host = new FixtureDesktopHost(SPEC)
  const observation = await observationFrom(host)

  const corpus: CalibrationCase[] = CASES.map((entry) => {
    const predicates: readonly StatePredicate[] = entry.predicates ?? [
      {
        kind: entry.kind!,
        target: entry.target ?? '',
        ...(entry.value === undefined ? {} : { value: entry.value }),
        ...(entry.minChangePercent === undefined ? {} : { minChangePercent: entry.minChangePercent })
      }
    ]
    return {
      id: entry.id,
      description: entry.description,
      expected: { summary: entry.description, predicates },
      observation,
      oraclePassed: entry.oraclePassed,
      ...(entry.actionName === undefined ? {} : { actionName: entry.actionName })
    }
  })

  return { corpus, host }
}

/** Every true (non-vacuous) case description, for reporting. */
export function calibrationCaseCount(): number {
  return CASES.length
}

export { SPEC as CALIBRATION_FIXTURE_SPEC, at }
