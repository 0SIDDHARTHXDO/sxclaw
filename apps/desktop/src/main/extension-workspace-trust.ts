/**
 * The workspace-trust intersection for extension code.
 *
 * A granted `workspace-read` permission is necessary but not sufficient: the folder
 * must also carry the app's existing trust verdict. This mirrors the managed task
 * runner's rule and keeps an untrusted folder from being read by extension timers.
 */

export const WORKSPACE_READ_TRUST_REFUSAL =
  'The workspace is not trusted; grant trust before running an extension with workspace-read.'

export function extensionWorkspaceReadAllowed(
  permissions: readonly string[],
  workspaceTrusted: boolean
): boolean {
  return workspaceTrusted || (!permissions.includes('workspace-read') && !permissions.includes('workspace-edit') && !permissions.includes('workspace-save'))
}

export function extensionWorkspaceTrustRefusal(
  permissions: readonly string[],
  workspaceTrusted: boolean
): string | null {
  return extensionWorkspaceReadAllowed(permissions, workspaceTrusted) ? null : WORKSPACE_READ_TRUST_REFUSAL
}
