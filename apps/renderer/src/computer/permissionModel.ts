// Permission model (PRD §13.18 permission dialog — "first use of a capability in a workspace").
// Pure + DOM-free so it runs under the renderer's node vitest env. <PermissionDialog> renders these
// strings over the §13.26 Modal primitive; the real grant/deny wiring (capability store, per-workspace
// grants) lands with the M7 computer-control runtime — until then the mock runtime drives the dialog.
import { CAPABILITY_LABEL, type CapabilityClass } from '../command/estimateModel'
import type { Residency } from '../aperture'

/** Capabilities that can trigger a first-use permission prompt (§9.3 capability classes). */
export type PermissionCapability = CapabilityClass

/** The three outcomes (§13.18 / §16 table): deny, grant for this run only, grant for the workspace. */
export type PermissionDecision = 'dont-allow' | 'allow-once' | 'allow-workspace'

/** Esc — and the scrim / close button — mean "Don't allow for this run" (§13.18). */
export const ESCAPE_DECISION: PermissionDecision = 'dont-allow'

/** A granted decision opens custody for the capability; the denied one holds it shut. */
export const isGrant = (d: PermissionDecision): boolean => d !== 'dont-allow'

/** Residency the capability implies by default: browser and email leave the device; the rest stay local. */
export function capabilityResidency(cap: PermissionCapability): Residency {
  return cap === 'browser' || cap === 'email' ? 'cloud' : 'local'
}

/** Title, phrased as the §13.18 question: "Allow SXCLAW to use Browser in Research?". */
export function permissionTitle(cap: PermissionCapability, workspaceName: string): string {
  return `Allow SXCLAW to use ${CAPABILITY_LABEL[cap]} in ${workspaceName}?`
}

/** Primary button label, naming the workspace: "Allow in Research". */
export function allowWorkspaceLabel(workspaceName: string): string {
  return `Allow in ${workspaceName}`
}

/** The two fixed button labels (§13.18). */
export const DONT_ALLOW_LABEL = "Don't allow"
export const ALLOW_ONCE_LABEL = 'Allow once (this run)'

/**
 * The "short list of what that permits" (§13.18), per capability. Kept concrete and honest: each
 * list ends with the guardrail that separates a capability grant from a blanket one — destructive or
 * outbound actions still raise a separate Approval Card (§13.18 first half), never this dialog.
 */
export const CAPABILITY_PERMITS: Record<PermissionCapability, readonly string[]> = {
  browser: [
    'Open and read websites you point it to',
    'Fill forms and click links on your behalf',
    'Nothing is bought or sent without a separate approval',
  ],
  files: [
    'Read files and folders in this workspace',
    'Create and edit files here',
    'Deletions go to the Trash and can be undone',
  ],
  spreadsheet: [
    'Open and read spreadsheets you attach',
    'Edit cells and add sheets',
    'Changes stay on this device',
  ],
  email: [
    'Read the inbox and threads you connect',
    'Draft replies and new messages',
    'Nothing is sent until you approve it',
  ],
  terminal: [
    'Run shell commands you can watch live',
    'Read their output',
    'Anything destructive asks first',
  ],
}

