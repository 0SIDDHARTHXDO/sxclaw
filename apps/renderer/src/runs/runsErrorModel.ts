// §31 operation errors for the persistent Runs surface (Ledger actions + checkpoint
// review dialog). Same shape as the other error models: a locale-free op id next to the
// normalized cause, and the view supplies the localized "What happened" title via the
// shared generic `presentOpError`.
import type { SxError } from '@openassist/shared-contracts'
import { presentOpError, type OpError } from '../errors/opError'

export type RunActionOp = 'export' | 'action' | 'abort'
export type RunActionErrorKey = 'runErrExport' | 'runErrAction' | 'runErrAbort'

const RUN_ACTION_OP_TITLE: Record<RunActionOp, RunActionErrorKey> = {
  export: 'runErrExport',
  action: 'runErrAction',
  abort: 'runErrAbort'
}

export function runActionErrorToSx(
  err: OpError<RunActionOp>,
  text: Record<RunActionErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[RUN_ACTION_OP_TITLE[op]])
}

export type CheckpointOp = 'review' | 'restore'
export type CheckpointErrorKey = 'runErrCheckpointReview' | 'runErrCheckpointRestore'

const CHECKPOINT_OP_TITLE: Record<CheckpointOp, CheckpointErrorKey> = {
  review: 'runErrCheckpointReview',
  restore: 'runErrCheckpointRestore'
}

export function checkpointReviewErrorToSx(
  err: OpError<CheckpointOp>,
  text: Record<CheckpointErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[CHECKPOINT_OP_TITLE[op]])
}

/**
 * The Ledger store's load error. Unlike the other ops, a transport `catch` must NOT
 * carry the caught message (it can hold a raw secret), so the store keeps the cause
 * null for a redacted failure and the card supplies a localized, cause-free Why.
 * An IPC failure keeps its (redaction-gated) apiError as the cause.
 */
export type RunLedgerOp = 'list' | 'detail'
export type RunLedgerErrorKey = 'runErrLedgerList' | 'runErrLedgerDetail' | 'runErrLedgerUnreadableWhy'

export interface RunLedgerError {
  readonly op: RunLedgerOp
  readonly cause: SxError | null
}

const RUN_LEDGER_OP_TITLE: Record<RunLedgerOp, RunLedgerErrorKey> = {
  list: 'runErrLedgerList',
  detail: 'runErrLedgerDetail'
}

export function runLedgerErrorToSx(
  err: RunLedgerError,
  text: Record<RunLedgerErrorKey, string>
): SxError {
  const cause = err.cause
  return {
    code: cause?.code ?? 'E-LEDGER-UNREADABLE',
    what: text[RUN_LEDGER_OP_TITLE[err.op]],
    why: cause?.why ?? text.runErrLedgerUnreadableWhy,
    ...(cause?.tried === undefined ? {} : { tried: cause.tried }),
    ...(cause?.next === undefined ? {} : { next: cause.next }),
    ...(cause?.raw === undefined ? {} : { raw: cause.raw })
  }
}
