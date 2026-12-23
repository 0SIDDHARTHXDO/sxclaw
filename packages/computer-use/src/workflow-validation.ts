/**
 * A workflow is only a suggestion. Rehearse the recorded outcomes in memory,
 * without access to a host, a network, arguments, screen data or user input.
 * This checks consistency of the receipts. It cannot predict whether a button
 * will still be present in a later version of the app.
 */
export interface WorkflowReceipt {
  readonly action: string
  readonly success: boolean
  readonly verified: boolean
}

export const workflowSetup = new Set(['list_windows', 'focus_window', 'find_element', 'move', 'scroll', 'browser_page'])
export const workflowStepLimit = 64

const singleChecks = new Set(['desktop_diagnostics', 'workspace_survey', 'calculate'])
const desktopActions = new Set([
  'left_click', 'right_click', 'middle_click', 'drag', 'element_click', 'fill_field', 'key', 'type'
])

export function rehearseWorkflow(
  receipts: readonly WorkflowReceipt[],
  available: ReadonlySet<string>,
  demonstration: boolean
): string[] | undefined {
  if (receipts.length > workflowStepLimit) return
  const actions: string[] = []
  let verified = false
  let interacted = false
  let recovered = true
  for (const step of receipts) {
    if (!available.has(step.action)) return
    if (!step.success) {
      verified = false
      recovered = false
      continue
    }
    // Navigating to a control cannot prove that an edit succeeded. A failed
    // action needs a fresh verified result before a replacement can be saved.
    if (!workflowSetup.has(step.action)) {
      verified = step.verified
      if (verified) recovered = true
    }
    if (desktopActions.has(step.action)) {
      if (!step.verified) return
      interacted = true
    }
    actions.push(step.action)
  }
  if (!verified || !recovered || (demonstration && !interacted)) return
  if (actions.length < 2 && !singleChecks.has(actions[0]!)) return
  return actions
}
