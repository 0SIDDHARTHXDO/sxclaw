// §31 operation errors for the Environment panel. Same pattern as the other renderer
// surfaces: the store records a locale-free op id next to the normalized cause, and
// the view resolves the localized "What happened" title through the shared
// presentOpError helper.
import type { SxError } from '@openassist/shared-contracts'
import { presentOpError, type OpError } from '../errors/opError'
import type { EnvironmentOp } from './environmentStore'

export type EnvironmentErrorKey =
  | 'envErrLoad'
  | 'envErrRefresh'
  | 'envErrCompose'
  | 'envErrVerify'
  | 'envErrExposure'
  | 'envErrRepair'
  | 'envErrDefault'
  | 'envErrInstall'
  | 'envErrCatalog'

const OP_TITLE: Record<EnvironmentOp, EnvironmentErrorKey> = {
  load: 'envErrLoad',
  refresh: 'envErrRefresh',
  compose: 'envErrCompose',
  verify: 'envErrVerify',
  exposure: 'envErrExposure',
  repair: 'envErrRepair',
  default: 'envErrDefault',
  install: 'envErrInstall',
  catalog: 'envErrCatalog'
}

export function environmentErrorToSx(
  err: OpError<EnvironmentOp>,
  text: Record<EnvironmentErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[OP_TITLE[op]])
}
