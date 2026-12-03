import type { CheckpointRecord, CheckpointReview } from '@openassist/shared-contracts'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { checkpointReviewErrorToSx, type CheckpointOp } from './runsErrorModel'
import { useDialogFocus } from '../useDialogFocus'

type Text = Record<keyof typeof en, string>

/** File bytes never enter the renderer. A selection change invalidates its review;
 * the user explicitly reviews again before confirming against those exact hashes. */
export function CheckpointReviewDialog({ checkpoint, text, onClose, onRestored }: {
  checkpoint: CheckpointRecord
  text: Text
  onClose: () => void
  onRestored: () => void
}): React.JSX.Element {
  const [paths, setPaths] = useState(checkpoint.files.map((file) => file.path))
  const [review, setReview] = useState<CheckpointReview | null>(null)
  const [busy, setBusy] = useState<'review' | 'restore' | null>('review')
  const [error, setError] = useState<OpError<CheckpointOp> | null>(null)
  const serial = useRef(0)
  const restoring = useRef(false)
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(true, () => { if (!restoring.current) onClose() }, ref)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : checkpointReviewErrorToSx(error, text)

  const readReview = async (selection: string[]): Promise<void> => {
    const request = ++serial.current
    setBusy('review')
    setReview(null)
    setError(null)
    try {
      const result = await window.desktopApi.runs.reviewCheckpoint({ runId: checkpoint.runId, checkpointId: checkpoint.id, paths: selection })
      if (request !== serial.current) return
      if (result.ok) setReview(result.data)
      else setError(opError('review', result.error))
    } catch {
      if (request === serial.current) setError(opError('review', text.runsCheckpointError))
    } finally {
      if (request === serial.current) setBusy(null)
    }
  }
  useEffect(() => {
    void readReview(checkpoint.files.map((file) => file.path))
    return () => { serial.current += 1 }
  }, [checkpoint.id])

  const restore = async (): Promise<void> => {
    if (review === null || busy !== null || restoring.current) return
    restoring.current = true
    setBusy('restore')
    setError(null)
    try {
      const result = await window.desktopApi.runs.revertCheckpoint({ runId: checkpoint.runId, checkpointId: checkpoint.id, reviewToken: review.reviewToken, paths })
      if (result.ok) onRestored()
      else { setError(opError('restore', result.error)); setReview(null) }
    } catch {
      setError(opError('restore', text.runsCheckpointError))
      setReview(null)
    } finally {
      restoring.current = false
      setBusy(null)
    }
  }

  return createPortal(<div className="run-ledger-modal-backdrop">
    <div ref={ref} tabIndex={-1} className="run-ledger-review" role="dialog" aria-modal="true" aria-labelledby="run-ledger-review-title" aria-describedby="run-ledger-review-warning">
      <h4 id="run-ledger-review-title">{text.runsCheckpointReview}</h4>
      <p id="run-ledger-review-warning">{text.runsCheckpointWarning}</p>
      <p>{text.runsCheckpointMetadataOnly}</p>
      {errorRecord !== null && <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />}
      {busy !== null && <p role="status">{busy === 'review' ? text.runsCheckpointReviewLoading : text.runsCheckpointRestoring}</p>}
      <div>{checkpoint.files.map((file) => {
        const metadata = review?.files.find((entry) => entry.path === file.path)
        const same = metadata !== undefined && metadata.currentExists === metadata.restoreExists && metadata.currentHash === metadata.restoreHash
        return <label key={file.path}>
          <input type="checkbox" aria-label={file.path} checked={paths.includes(file.path)} disabled={busy !== null} onChange={(event) => {
            setPaths((current) => event.target.checked ? [...current, file.path] : current.filter((path) => path !== file.path))
            setReview(null)
          }} />
          <span>{file.path}</span>
          <small>{metadata === undefined ? text.runsCheckpointReviewRequired : `${same ? text.runsCheckpointUnchanged : text.runsCheckpointChanged} · ${metadata.currentExists ? text.runsCheckpointCurrent : text.runsCheckpointMissing} → ${metadata.restoreExists ? text.runsCheckpointRestore : text.runsCheckpointDelete}`}</small>
        </label>
      })}</div>
      <footer>
        <button type="button" data-autofocus onClick={onClose} disabled={busy === 'restore'}>{text.runsCheckpointCancel}</button>
        {review === null && <button type="button" onClick={() => void readReview(paths)} disabled={busy !== null || paths.length === 0}>{text.runsCheckpointReviewSelected}</button>}
        <button type="button" onClick={() => void restore()} disabled={busy !== null || review === null || paths.length === 0}>{text.runsCheckpointConfirm}</button>
      </footer>
    </div>
  </div>, document.body)
}
