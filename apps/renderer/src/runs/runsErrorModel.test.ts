import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { opError } from '../errors/opError'
import { checkpointReviewErrorToSx, runActionErrorToSx, runLedgerErrorToSx, type CheckpointOp, type RunActionOp } from './runsErrorModel'

describe('runActionErrorToSx', () => {
  it('titles export/action/abort distinctly and never uses a banned phrase', () => {
    const ops: readonly RunActionOp[] = ['export', 'action', 'abort']
    const titles = ops.map((op) => runActionErrorToSx(opError(op, { code: 'E-RUN', message: 'boom' }), en).what)
    expect(titles).toEqual([en.runErrExport, en.runErrAction, en.runErrAbort])
    expect(new Set(titles).size).toBe(3)
    for (const title of titles) for (const phrase of BANNED_ERROR_PHRASES) expect(title).not.toContain(phrase)
    expect(runActionErrorToSx(opError('abort', 'x'), hi).what).toBe(hi.runErrAbort)
  })
})

describe('checkpointReviewErrorToSx', () => {
  it('titles review vs restore, keeps the cause, and localizes to Hindi', () => {
    const ops: readonly CheckpointOp[] = ['review', 'restore']
    expect(ops.map((op) => checkpointReviewErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.runErrCheckpointReview, en.runErrCheckpointRestore
    ])
    expect(checkpointReviewErrorToSx(opError('restore', { code: 'E-RUN', message: 'hash mismatch' }), en).why).toBe('hash mismatch')
    expect(checkpointReviewErrorToSx(opError('review', 'x'), hi).what).toBe(hi.runErrCheckpointReview)
  })
})

describe('runLedgerErrorToSx', () => {
  it('uses the IPC cause when present and a localized cause-free reason when redacted', () => {
    const withCause = runLedgerErrorToSx({ op: 'list', cause: { code: 'E-RUN', what: 'x', why: 'disk unavailable' } }, en)
    expect(withCause).toMatchObject({ code: 'E-RUN', what: en.runErrLedgerList, why: 'disk unavailable' })
    // A redacted transport failure carries no cause → never leaks a raw message.
    const redacted = runLedgerErrorToSx({ op: 'detail', cause: null }, en)
    expect(redacted.what).toBe(en.runErrLedgerDetail)
    expect(redacted.why).toBe(en.runErrLedgerUnreadableWhy)
    expect(redacted.code).toBe('E-LEDGER-UNREADABLE')
    expect(runLedgerErrorToSx({ op: 'list', cause: null }, hi).what).toBe(hi.runErrLedgerList)
    for (const phrase of BANNED_ERROR_PHRASES) expect(redacted.what).not.toContain(phrase)
  })
})
