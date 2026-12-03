import { AsyncLocalStorage } from 'node:async_hooks'
import type { Workspace } from '@openassist/shared-contracts'

/**
 * Session H — the active window/workspace scope for one IPC call.
 *
 * A single Electron main process serves every native window. Security-
 * sensitive lookups (`readWorkspace`, trust, service proxies) must therefore
 * never read one global "active workspace": they read the scope attached to
 * the sender-derived call. The scope mutates in place when that window opens
 * or closes a project, so background work started by the same call sees the
 * project it started for.
 */
export interface WindowWorkspaceScope {
  readonly windowId: string
  readonly workspace: Workspace | null
  /** Update this window's project. Persistence and broadcasts are the caller's job. */
  setWorkspace(workspace: Workspace | null): void
}

const storage = new AsyncLocalStorage<WindowWorkspaceScope>()

export const runWithWindowScope = <T>(scope: WindowWorkspaceScope, run: () => T): T =>
  storage.run(scope, run)

export const currentWindowScope = (): WindowWorkspaceScope | undefined => storage.getStore()

/**
 * `undefined` means "no window context"; callers may then use the legacy
 * app-level pointer. A window with no project intentionally returns `null`,
 * so it can never inherit another window's folder.
 */
export const currentWindowWorkspace = (): Workspace | null | undefined => storage.getStore()?.workspace
