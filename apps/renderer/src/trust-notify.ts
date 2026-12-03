import { WORKSPACE_TRUST_REQUEST_EVENT } from './code/WorkspaceTrustFlow'

/** The typed prefix the backend puts on trust-blocked tool results
 *  (tool-runner E-WORKSPACE-UNTRUSTED). */
export const WORKSPACE_UNTRUSTED_CODE = 'E-WORKSPACE-UNTRUSTED'

/** Tool runs blocked by the workspace trust policy carry this code. When one shows
 *  up in any surface (chat turn, IDE dock, agent panel), pop the real trust flow at
 *  the user instead of leaving them with a dead error and no next step. Safe to call
 *  with any text; fires only on the exact code. */
export function notifyIfWorkspaceTrustBlocked(text: string | null | undefined): void {
  if (typeof text !== 'string' || !text.includes(WORKSPACE_UNTRUSTED_CODE)) return
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  window.dispatchEvent(new Event(WORKSPACE_TRUST_REQUEST_EVENT))
}
