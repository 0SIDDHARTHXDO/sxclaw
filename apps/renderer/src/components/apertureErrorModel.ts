// §31 operation errors for the Aperture operator panels reachable from the production
// RightPanel (Debug ▸ DAP, Code ▸ LSP, Adapters ▸ phase-11). Same shape as the other
// per-surface models: a locale-free op id next to the normalized cause, with the
// localized "What happened" title supplied at render time via `presentOpError`.
import type { SxError } from '@openassist/shared-contracts'
import { presentOpError, type OpError } from '../errors/opError'

export type DebugPanelOp = 'launch' | 'control'
export type DebugPanelErrorKey = 'debugErrLaunch' | 'debugErrControl'

const DEBUG_PANEL_OP_TITLE: Record<DebugPanelOp, DebugPanelErrorKey> = {
  launch: 'debugErrLaunch',
  control: 'debugErrControl'
}

export function debugPanelErrorToSx(
  err: OpError<DebugPanelOp>,
  text: Record<DebugPanelErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[DEBUG_PANEL_OP_TITLE[op]])
}

export type CodePanelOp = 'servers' | 'open' | 'query'
export type CodePanelErrorKey = 'codePanelErrServers' | 'codePanelErrOpen' | 'codePanelErrQuery'

const CODE_PANEL_OP_TITLE: Record<CodePanelOp, CodePanelErrorKey> = {
  servers: 'codePanelErrServers',
  open: 'codePanelErrOpen',
  query: 'codePanelErrQuery'
}

export function codePanelErrorToSx(
  err: OpError<CodePanelOp>,
  text: Record<CodePanelErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[CODE_PANEL_OP_TITLE[op]])
}

export type AdaptersOp = 'scan' | 'resolve' | 'probe' | 'spike'
export type AdaptersErrorKey = 'adaptersErrScan' | 'adaptersErrResolve' | 'adaptersErrProbe' | 'adaptersErrSpike'

const ADAPTERS_OP_TITLE: Record<AdaptersOp, AdaptersErrorKey> = {
  scan: 'adaptersErrScan',
  resolve: 'adaptersErrResolve',
  probe: 'adaptersErrProbe',
  spike: 'adaptersErrSpike'
}

export function adaptersErrorToSx(
  err: OpError<AdaptersOp>,
  text: Record<AdaptersErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[ADAPTERS_OP_TITLE[op]])
}
