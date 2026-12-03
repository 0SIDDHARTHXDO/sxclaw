import { useRef, useState } from 'react'
import { Modal } from '../../primitives/Modal'
import { Button } from '../../primitives/Button'
import { TextField } from '../../primitives/TextField'
import { historyActionSucceeded, type HistoryLabels } from './history-model'

export interface HistoryActionDialogProps {
  readonly kind: 'rename' | 'delete'
  readonly name: string
  readonly labels: HistoryLabels
  readonly onClose: () => void
  readonly onConfirm: (title: string) => Promise<boolean>
}

/** The form stays mounted, with its draft and error, until persistence confirms success. */
export function HistoryActionDialog({ kind, name, labels, onClose, onConfirm }: HistoryActionDialogProps): React.JSX.Element {
  const [title, setTitle] = useState(name)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)
  const submit = async (): Promise<void> => {
    if (inFlight.current || (kind === 'rename' && (!title.trim() || title.trim().length > 200))) return
    inFlight.current = true; setPending(true); setFailed(false)
    const succeeded = await historyActionSucceeded(() => onConfirm(title.trim()))
    inFlight.current = false; setPending(false)
    if (succeeded) onClose()
    else setFailed(true)
  }
  return <Modal open onClose={() => { if (!inFlight.current) onClose() }} size="s"
    title={kind === 'rename' ? labels.historyRenameTitle : labels.historyDeleteTitle}
    description={kind === 'delete' ? labels.historyDeleteDescription : name}
    role={kind === 'delete' ? 'alertdialog' : 'dialog'} destructive={kind === 'delete'} blocking={pending}
    footer={<>
      <Button data-modal-cancel onClick={onClose} disabled={pending}>{labels.historyCancel}</Button>
      <Button data-modal-primary variant={kind === 'delete' ? 'danger' : 'primary'} loading={pending}
        disabled={kind === 'rename' && (!title.trim() || title.trim().length > 200)} onClick={() => { void submit() }}>
        {kind === 'delete' ? labels.historyDelete : labels.historySave}
      </Button>
    </>}>
    {kind === 'rename' ? <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <TextField label={labels.historyTitleLabel} value={title} onChange={setTitle} disabled={pending} />
    </form> : <p className="history-delete-name">{name}</p>}
    {failed && <p role="alert">{labels.historyActionFailed}</p>}
  </Modal>
}
