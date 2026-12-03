/**
 * diagnostic-fix — the pure core of "Ask AI to Fix" (PRDIDE FR-CODE-030).
 *
 * A diagnostic row in the Problems panel can hand its exact problem to the
 * coding agent. The two builders here are deterministic and self-contained:
 * given a real IdeDiagnostic they produce the instruction the agent receives
 * and the `diagnostics` context block that pins the model to the precise issue.
 * Nothing is invented — every field comes straight off the diagnostic, so what
 * the agent is told is exactly what the language server reported (RULE A).
 */

import type { CodeChatContextBlock, IdeDiagnostic } from '@openassist/shared-contracts'

const SEVERITY_WORD: Record<IdeDiagnostic['severity'], string> = {
  error: 'error',
  warning: 'warning',
  info: 'info',
  hint: 'hint'
}

/**
 * A human "file:line:col" location. LSP positions are 0-based; the UI and the
 * prompt both speak 1-based, so we add one to each — matching what the Problems
 * row shows and what an editor's go-to-line expects.
 */
export function formatDiagnosticLocation(diagnostic: IdeDiagnostic, fileLabel: string): string {
  return `${fileLabel}:${diagnostic.line + 1}:${diagnostic.character + 1}`
}

/** " (reported by eslint)" when the diagnostic names its source, else "". */
function sourceNote(diagnostic: IdeDiagnostic): string {
  const source = diagnostic.source?.trim() ?? ''
  return source.length > 0 ? ` (reported by ${source})` : ''
}

/**
 * The exact instruction sent to the coding agent. It names the severity, the
 * reporting tool, the 1-based location and the verbatim message, then asks for
 * the smallest correct fix with a rationale — never a rewrite of unrelated code.
 */
export function buildDiagnosticFixPrompt(diagnostic: IdeDiagnostic, fileLabel: string): string {
  return [
    `Fix this ${SEVERITY_WORD[diagnostic.severity]}${sourceNote(diagnostic)} at ${formatDiagnosticLocation(diagnostic, fileLabel)}:`,
    '',
    diagnostic.message.trim(),
    '',
    'Propose the smallest change that resolves it without altering unrelated behaviour, and explain why the change fixes the problem.'
  ].join('\n')
}

/**
 * The `diagnostics` context block carrying the one diagnostic to the model. The
 * label is short enough for a chip; the content is the full, exact record so the
 * model is grounded on the real problem and not the label alone.
 */
export function buildDiagnosticContextBlock(
  diagnostic: IdeDiagnostic,
  fileLabel: string
): CodeChatContextBlock {
  const location = formatDiagnosticLocation(diagnostic, fileLabel)
  const source = diagnostic.source?.trim() ?? ''
  const tag = source.length > 0 ? source : 'diagnostic'
  return {
    type: 'diagnostics',
    label: `${SEVERITY_WORD[diagnostic.severity]} @ ${location}`,
    content: `${SEVERITY_WORD[diagnostic.severity]} at ${location} [${tag}]: ${diagnostic.message.trim()}`
  }
}
