import type { EnvironmentToolRecord } from '@openassist/tools'
import type { EnvironmentService } from './environment-service'

/** Read cached, main-owned records only; never search PATH or execute a probe here. */
export function environmentToolRecords(environment: EnvironmentService, workspacePath: string | null): EnvironmentToolRecord[] {
  const state = environment.stateFor(workspacePath)
  return environment.compose(workspacePath).plan.resolved.map(resolved => {
    const record = state.toolchains.find(tool => tool.id === resolved.toolchainId)
    return { tool: resolved.tool, path: resolved.path, version: resolved.version,
      health: record?.health ?? 'unverified', fingerprint: record?.fingerprint ?? null }
  })
}
