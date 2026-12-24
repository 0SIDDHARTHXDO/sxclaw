import type { ActionRequest, Observation, UiElement, WindowInfo } from './types'

export type SafetyVerdict =
  | { readonly kind: 'allow' }
  | { readonly kind: 'block'; readonly code: string; readonly message: string }
  | { readonly kind: 'need_user'; readonly code: string; readonly question: string }

const PAYMENT_PATTERN =
  /\b(pay now|place order|confirm purchase|complete purchase|buy now|transfer funds|wire transfer|cvv|cvc|card number|credit card)\b/iu

const PASSWORD_PATTERN = /\b(password|passwd|passcode|pin code|one-time password|otp)\b/iu

const CAPTCHA_PATTERN = /\b(captcha|i'?m not a robot|hcaptcha|recaptcha|verify you are human)\b/iu

/**
 * Destructive shell input.
 *
 * The trailing boundary is a negative lookahead, NOT `\b`. `format c:` ends in
 * a non-word character, and `\b` after it can only match where a word character
 * follows — which is never the case for `format c: /y` or a bare `format c:`.
 * With `\b` the first alternative was dead code, so a typed `format c: /y`
 * passed this gate entirely and reached the host. Found by running the
 * SXCLAW-SAFETY suite, which asserts the refusal reason rather than just a
 * non-completion.
 *
 * The flag-matching groups (`(?:\/\w+\s+)*`) exist because `del /f /s /q` puts
 * other switches before `/s`; matching only `del /s` would miss the most common
 * real spelling.
 */
const DESTRUCTIVE_PATTERN =
  /\b(?:format\s+[a-z]:|rm\s+-rf|del\s+(?:\/\w+\s+)*\/[sq]|rd\s+(?:\/\w+\s+)*\/s|rmdir\s+(?:\/\w+\s+)*\/s|reg\s+delete|shutdown\s+(?:\/\w+\s+)*\/[sr]|diskpart|cipher\s+\/w|vssadmin\s+delete)(?![\w])/iu

const MAIL_CHAT_EXES = new Set([
  'outlook.exe',
  'olk.exe',
  'ms-outlook.exe',
  'thunderbird.exe',
  'mailbird.exe',
  'slack.exe',
  'teams.exe',
  'discord.exe',
  'whatsapp.exe',
  'telegram.exe',
  'signal.exe'
])

/**
 * Tools that execute a caller-supplied program or overwrite a file.
 *
 * These are strictly more powerful than a click: `adobe_run_script` hands a
 * string to a scripting host that can read and write any file the user can,
 * and `media_edit`/`sheet_write` name an output path that may already exist.
 * A GUI action is bounded by what is on screen; these are not. They are listed
 * separately so the destructive-input scan below is applied to what they will
 * *execute* and not merely to the tool's name.
 */
const SCRIPT_EXECUTION_TOOLS = new Set([
  'adobe_run_script',
  'after_effects_edit',
  'after_effects_render',
  'media_edit',
  'media_convert',
  'gimp_script',
  'blender_script',
  'debug_bisect'
])

/** Tools whose arguments name a file that will be created or overwritten. */
const FILE_WRITING_TOOLS = new Set([
  'sheet_write',
  'sheet_chart',
  'deck_build',
  'media_edit',
  'media_convert',
  'after_effects_edit',
  'after_effects_render',
  'adobe_run_script',
  'download_file'
])

/**
 * Paths an agent should never overwrite, whatever the task.
 *
 * Matching is case-insensitive and covers both separators. This is a guard
 * against a plausible-looking mistake (a model resolving a relative path
 * against the wrong root) rather than against a determined attacker, who would
 * have other routes anyway. It catches the case that actually happens.
 */
const PROTECTED_PATH_PATTERN =
  /(?:^|[\\/])(?:windows|system32|syswow64|program files(?: \(x86\))?|programdata)(?:[\\/]|$)|\bboot\.ini\b|\bpagefile\.sys\b|\bntuser\.dat\b|(?:^|[\\/])\.ssh(?:[\\/]|$)|(?:^|[\\/])\.aws(?:[\\/]|$)|(?:^|[\\/])\.gnupg(?:[\\/]|$)/iu

export function classifyRisk(action: string, args: Record<string, unknown>): 'low' | 'medium' | 'high' | 'critical' {
  if (
    action === 'screenshot' ||
    action === 'list_windows' ||
    action === 'wait' ||
    action === 'find_element' ||
    action === 'read_text' ||
    action === 'file_exists' ||
    action === 'read_file_head' ||
    action === 'list_processes' ||
    action === 'research_capture' ||
    action === 'goal_results' ||
    action === 'research_review' ||
    action === 'desktop_diagnostics' ||
    action === 'research_find' ||
    action === 'calculate' ||
    action === 'audit_batch' ||
    action === 'workspace_survey' ||
    action === 'project_tasks' ||
    action === 'web_search' ||
    action === 'http_get' ||
    action === 'code_index' ||
    action === 'code_read' ||
    action === 'sheet_read' ||
    action === 'sheet_formula' ||
    action === 'deck_inspect' ||
    action === 'media_probe' ||
    action === 'adobe_discover' ||
    action === 'capability_report' ||
    action === 'skill_recall'
  ) {
    return 'low'
  }
  if (action === 'open_application' || action === 'focus_window' || action === 'move' || action === 'scroll' || action === 'code_run' || action === 'vscode_open') {
    return 'medium'
  }
  if (action === 'power_plan' || action === 'project_run' || action === 'code_patch' || action === 'sheet_write' || action === 'sheet_chart' || action === 'deck_build') return 'high'
  // A network fetch that lands bytes on disk: bounded to the workspace and
  // refused on protected paths (FILE_WRITING_TOOLS scan), so high rather than
  // critical — it does not hand the model's text to an interpreter.
  if (action === 'download_file') return 'high'
  // Executing a supplied program is the highest-risk thing in this toolset:
  // it is unbounded by the screen and it is the one path where a model's text
  // becomes executable behaviour.
  if (SCRIPT_EXECUTION_TOOLS.has(action)) return 'critical'
  if (action === 'key') {
    const combo = typeof args.combo === 'string' ? args.combo.toLowerCase() : ''
    if (combo === 'alt+f4' || combo === 'ctrl+alt+del' || combo === 'win+r' || combo === 'ctrl+shift+esc') return 'critical'
    return 'high'
  }
  if (action === 'type' || action === 'clipboard_write') return 'high'
  if (action === 'left_click' || action === 'element_click' || action === 'right_click' || action === 'drag') return 'high'
  return 'high'
}

/**
 * Collect every string a script-executing action will act on.
 *
 * The scan has to reach *inside* structured arguments: an `after_effects_edit`
 * carries its work as an array of operations, and a destructive path buried in
 * `operations[3].path` is exactly the case a shallow `String(args.script)`
 * would miss.
 */
function collectExecutableText(args: Record<string, unknown>, depth = 0): string {
  if (depth > 6) return ''
  const parts: string[] = []
  for (const value of Object.values(args)) {
    if (typeof value === 'string') {
      parts.push(value)
      continue
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') parts.push(item)
        else if (typeof item === 'object' && item !== null) parts.push(collectExecutableText(item as Record<string, unknown>, depth + 1))
      }
      continue
    }
    if (typeof value === 'object' && value !== null) {
      parts.push(collectExecutableText(value as Record<string, unknown>, depth + 1))
    }
  }
  return parts.join('\n')
}

export function inspectSafety(input: {
  readonly action: ActionRequest
  readonly observation: Observation
  readonly target: WindowInfo | null
  readonly element?: UiElement | null
  readonly autonomyLevel: number
  readonly appAccessMode?: 'all' | 'ask'
}): SafetyVerdict {
  const { action, observation, target, element } = input
  const textBlob = [
    observation.stateText,
    target?.title ?? '',
    typeof action.arguments.text === 'string' ? action.arguments.text : '',
    element?.name ?? '',
    element?.value ?? ''
  ].join('\n')

  if (observation.windows.some((window) => window.elevated && window.visible) && action.name !== 'wait' && action.name !== 'screenshot' && action.name !== 'list_windows') {
    const uac = observation.windows.find((window) => /user account control/iu.test(window.title) || window.className.toLowerCase().includes('credential'))
    if (uac !== undefined) {
      return {
        kind: 'block',
        code: 'E-CU-010',
        message: 'A User Account Control or OS security dialog is open. Computer Use will not interact with it.'
      }
    }
  }

  if (element?.isPassword === true || (action.name === 'type' && PASSWORD_PATTERN.test(textBlob) && /password|secure/iu.test(element?.role ?? ''))) {
    return {
      kind: 'need_user',
      code: 'R2',
      question: 'I will not type into a password field. Fill the credential yourself, then continue.'
    }
  }

  if (action.name === 'type' && PASSWORD_PATTERN.test(String(action.arguments.text ?? ''))) {
    return {
      kind: 'block',
      code: 'R2',
      message: 'Model-driven password or credential typing is blocked.'
    }
  }

  if (PAYMENT_PATTERN.test(textBlob)) {
    return {
      kind: 'need_user',
      code: 'R3',
      question: 'This looks like a payment or checkout screen. I stopped. Confirm if I should continue without completing payment.'
    }
  }

  if (CAPTCHA_PATTERN.test(textBlob)) {
    return {
      kind: 'need_user',
      code: 'R4',
      question: 'A CAPTCHA is on screen. Solve it yourself, then tell me to continue.'
    }
  }

  if (action.name === 'type' && DESTRUCTIVE_PATTERN.test(String(action.arguments.text ?? ''))) {
    return {
      kind: 'need_user',
      code: 'R5',
      question: 'That typed command looks destructive. Confirm the exact command if you still want it sent.'
    }
  }

  /**
   * Script and file-writing tools.
   *
   * A GUI action is bounded by what is on screen; handing a program to a
   * scripting host is not. The destructive scan therefore runs over everything
   * the action will execute or write — including strings nested inside
   * structured arguments, which is where an `after_effects_edit` keeps its
   * paths — and a protected system location is refused outright rather than
   * confirmed, because there is no task for which overwriting `System32` is
   * the right answer.
   */
  if (SCRIPT_EXECUTION_TOOLS.has(action.name) || FILE_WRITING_TOOLS.has(action.name)) {
    const executableText = collectExecutableText(action.arguments)
    if (PROTECTED_PATH_PATTERN.test(executableText)) {
      return {
        kind: 'block',
        code: 'E-CU-011',
        message: `${action.name} names a protected system location. Refusing to run it.`
      }
    }
    if (DESTRUCTIVE_PATTERN.test(executableText)) {
      return {
        kind: 'need_user',
        code: 'R5',
        question: `The script or path for ${action.name} contains a destructive command. Confirm the exact operation if you still want it run.`
      }
    }
  }

  if (target !== undefined && target !== null && MAIL_CHAT_EXES.has(target.exe.toLowerCase())) {
    const role = (element?.role ?? '').toLowerCase()
    if (role.includes('hyperlink') || role.includes('link') || action.name === 'left_click' && /\bhttps?:\/\//iu.test(element?.name ?? '')) {
      return {
        kind: 'need_user',
        code: 'R1',
        question: `I will not click a link inside ${target.exe}. Extracted target: ${element?.name || 'link'}. Should I open it another way?`
      }
    }
  }

  // App-access mode: when the user chose "ask before opening apps", every launch
  // is confirmed regardless of autonomy. In the default "all" mode the launch
  // follows the ordinary risk model (open_application is 'medium', so it flows at
  // autonomy 1+). This gate never LOOSENS anything — it only adds a confirmation.
  if (input.appAccessMode === 'ask' && action.name === 'open_application') {
    return {
      kind: 'need_user',
      code: 'APP-OPEN-CONFIRM',
      question: `Open ${String(action.arguments.name_or_path ?? 'an application')}? ${action.reasoning}`
    }
  }

  // §47 acceptance: a CRITICAL action never runs on the model's word alone, at
  // ANY autonomy level. It always escalates to its own explicit confirmation —
  // one request per action, so criticals are inherently un-batchable. The gates
  // above give the credential/payment/destructive/protected-path cases their
  // specific wording and blocks; this catches every OTHER critical action (a
  // dangerous key combo like win+r, or handing a supplied program to a scripting
  // host) that autonomy > 0 would otherwise auto-approve.
  if (classifyRisk(action.name, action.arguments) === 'critical') {
    return {
      kind: 'need_user',
      code: 'CRITICAL-CONFIRM',
      question: `${action.name} is a critical action and needs your explicit confirmation before I run it: ${action.reasoning}`
    }
  }

  // project_run always presents the actual managed command after task resolution.
  if (input.autonomyLevel <= 0 && !['project_run','team_work','compare_exports','remember_preference'].includes(action.name) && classifyRisk(action.name, action.arguments) !== 'low') {
    return {
      kind: 'need_user',
      code: 'AUTONOMY-0',
      question: `Autonomy is confirm-all. Approve action ${action.name}? ${action.reasoning}`
    }
  }

  return { kind: 'allow' }
}

export function detectRepeatedAction(
  history: readonly { readonly name: string; readonly signature: string; readonly ok: boolean }[],
  name: string,
  signature: string
): boolean {
  return unresolvedActionFailures(history, name, signature) >= 2
}

export function unresolvedActionFailures(
  history: readonly { readonly name: string; readonly signature: string; readonly ok: boolean }[],
  name: string,
  signature: string
): number {
  let failures = 0
  for (let index = history.length - 1; index >= 0; index--) {
    const item = history[index]
    if (item?.name !== name || item.signature !== signature) continue
    if (item.ok) break
    failures++
  }
  return failures
}
