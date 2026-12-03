// Custody Header model (PRD §11.2, point 1). The Computer screen opens with a 128 px header that
// shows custody at its largest: the 48 px glyph, the state title, a one-line explanation, the
// controlling task as a link when there is one, and the state's primary control(s) on the right.
// This is the pure, DOM-free mapping from a CustodyState to that header content — the §3.6 custody
// model owns the glyph/pill/frame; this owns only the screen-11.2 header wording and buttons, so it
// can be unit-tested in the node env while CustodyHeader.tsx renders it.
import { custodyColor, type CustodyState } from '../aperture/custodyModel'

/** The controls the §11.2 header can surface (a superset of the pill's, plus on/off + OS settings). */
export type ComputerControl =
  | 'turn-on'
  | 'turn-off'
  | 'pause'
  | 'takeover'
  | 'handback'
  | 'resume'
  | 'stop'
  | 'grant'
  | 'approve'
  | 'deny'
  | 'open-settings'

export const COMPUTER_CONTROL_LABEL: Record<ComputerControl, string> = {
  'turn-on': 'Turn on',
  'turn-off': 'Turn off',
  pause: 'Pause',
  takeover: 'Take over',
  handback: 'Hand back',
  resume: 'Resume',
  stop: 'Stop',
  grant: 'Grant access',
  approve: 'Approve',
  deny: 'Deny',
  'open-settings': 'Open settings',
}

export type ControlVariant = 'primary' | 'secondary' | 'danger-ghost'

export interface HeaderControl {
  control: ComputerControl
  variant: ControlVariant
  /** Keyboard hint caps rendered as <kbd> (e.g. ['Esc','Esc'] or ['Ctrl','Enter']). */
  keys?: readonly string[]
}

/* @APPEND-CUSTODY-HEADER-MODEL */

/** The §11.2 state titles (7 titles across the 8 states; 'approval' reuses the pill's "Needs you"). */
const HEADER_TITLE: Record<CustodyState, string> = {
  off: 'Computer access is off',
  permission: 'Needs permission',
  ready: 'Ready',
  agent: 'SXCLAW has control',
  user: 'You have control',
  paused: 'Paused',
  approval: 'Needs you',
  denied: 'Access denied',
}

/** Take over / Hand back carry keyboard hints in the header, matching the pill (§3.6 / §13.30). */
const CONTROL_KEYS: Partial<Record<ComputerControl, readonly string[]>> = {
  takeover: ['Esc', 'Esc'],
  handback: ['Ctrl', 'Enter'],
}

const control = (c: ComputerControl, variant: ControlVariant): HeaderControl => {
  const keys = CONTROL_KEYS[c]
  return keys ? { control: c, variant, keys } : { control: c, variant }
}

/** The header's right-aligned control(s) for a state, in display order (§11.2 point 1). */
export function custodyHeaderControls(state: CustodyState): readonly HeaderControl[] {
  switch (state) {
    case 'off':
      return [control('turn-on', 'primary')]
    case 'permission':
      return [control('grant', 'primary')]
    case 'ready':
      return [control('turn-off', 'secondary')]
    case 'agent':
      return [control('pause', 'secondary'), control('takeover', 'primary')]
    case 'user':
      return [control('handback', 'primary')]
    case 'paused':
      return [control('resume', 'primary'), control('stop', 'danger-ghost')]
    case 'approval':
      return [control('deny', 'secondary'), control('approve', 'primary')]
    case 'denied':
      return [control('open-settings', 'primary')]
  }
}

/* @APPEND-CUSTODY-HEADER-EXPLAIN */

/**
 * The one-line explanation under the title (§11.2 point 1 gives the 'ready' example verbatim,
 * naming the workspace: "…In Research it asks first."). Workspace name is interpolated only where
 * the scope is workspace-specific; the rest are global to the machine.
 */
export function custodyHeaderExplanation(state: CustodyState, workspaceName: string): string {
  switch (state) {
    case 'off':
      return 'SXCLAW cannot see or control this computer. Turn on access to let a task use your mouse and keyboard.'
    case 'permission':
      return 'SXCLAW needs your operating system’s permission before it can control this computer.'
    case 'ready':
      return `SXCLAW can use your mouse and keyboard when a task needs it. In ${workspaceName} it asks first.`
    case 'agent':
      return 'SXCLAW is controlling your computer for the current task. Take over at any time.'
    case 'user':
      return 'You have control. SXCLAW is waiting and will resume when you hand back.'
    case 'paused':
      return 'The run is paused and custody is yours. Resume to let SXCLAW continue, or stop the run.'
    case 'approval':
      return 'SXCLAW is waiting for your approval before it continues.'
    case 'denied':
      return 'The operating system denied control. Grant the missing permission to continue.'
  }
}

export interface CustodyHeaderContent {
  title: string
  explanation: string
  /** The state's accent colour, shared with the glyph, pill, and spine (§3.6). */
  color: string
  /** The controlling task shows as a link only while a control session exists. */
  showsTaskLink: boolean
  controls: readonly HeaderControl[]
}

/** Assemble the full §11.2 header content for a state + workspace. */
export function custodyHeaderContent(state: CustodyState, workspaceName: string): CustodyHeaderContent {
  return {
    title: HEADER_TITLE[state],
    explanation: custodyHeaderExplanation(state, workspaceName),
    color: custodyColor(state),
    showsTaskLink: state === 'agent' || state === 'user' || state === 'paused' || state === 'approval',
    controls: custodyHeaderControls(state),
  }
}


