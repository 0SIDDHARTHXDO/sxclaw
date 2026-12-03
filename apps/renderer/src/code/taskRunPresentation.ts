import type { CodeTaskRun } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'

type Text = Record<keyof typeof en, string>
export function taskRunReason(run: CodeTaskRun, text: Text): string | null {
  // A compiled task refused BEFORE spawning: name the toolchain that is missing.
  if (run.reason === 'spawn-error' && typeof run.missingTool === 'string' && run.missingTool.length > 0) {
    return fill(text.codeTaskMissingTool, { tool: run.missingTool })
  }
  switch (run.reason) {
    case 'spawn-error': return text.codeTaskSpawnError
    case 'timeout': return text.codeTaskTimedOut
    case 'readiness-timeout': return text.codeTaskReadinessTimeout
    case 'readiness-error': return text.codeTaskReadinessError
    case 'cancelled': return text.codeTaskCancelled
    case 'shutdown': return text.codeTaskShutdown
    case 'stopped': return text.codeTaskStopped
    default: return null
  }
}

/**
 * Strip ANSI/VT control sequences for DISPLAY in the Tasks output pane.
 *
 * Run output is captured verbatim (it is also what the agent and the ledger read),
 * but the pane is a plain <pre>, not a terminal emulator — with colour enabled in
 * the composed environment a task's `console.log` arrives as
 * `OK \u001B[33m42\u001B[39m`, and the raw escape bytes render as "[33m" noise
 * around the real text. Stripping here keeps the capture faithful while the pane
 * shows what the program printed.
 */
export const stripAnsi = (value: string): string =>
  value
    // CSI: ESC [ params intermediates final
    .replace(/\u001B\[[0-9;?]*[ -/]*[@-~]/gu, '')
    // OSC: ESC ] ... BEL or ESC \
    .replace(/\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/gu, '')
    // Any remaining two-character escape.
    .replace(/\u001B[@-_]/gu, '')
