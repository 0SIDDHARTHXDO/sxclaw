import { Check, FileCode2, Files, GitCompare } from 'lucide-react'
import type { CodePatchStatus } from '@openassist/shared-contracts'
import { usePatchStore } from './patch-store'

type Change = { path: string; addedLines: number; removedLines: number }
const labels: Record<CodePatchStatus, string> = {
  proposed: 'Proposed', applied: 'Applied', 'partially-applied': 'Partially applied',
  rejected: 'Rejected', conflicted: 'Conflict'
}

export function ConversationChanges({ files, patchId, turnId, live }: {
  files: readonly Change[]
  patchId?: string | undefined
  turnId?: string | undefined
  live?: boolean
}) {
  const match = usePatchStore(state => patchId ? state.decisions.get(patchId) : undefined)
  const decision = match?.turnId === turnId || live ? match : undefined
  const status = decision?.status
  const reviewable = live || status === 'proposed' || status === 'conflicted' || status === 'partially-applied'
  if (!files.length) return null
  const title = status ? labels[status] : live ? 'Proposed' : 'Proposal history'
  return <section className="ide-change-card" data-status={status ?? 'history'}>
    <div className="ide-change-heading">
      {status === 'applied' ? <Check size={15}/> : <Files size={15}/>}
      <strong>{title}</strong>
      <span>{files.length} {files.length === 1 ? 'file' : 'files'}</span>
      {reviewable && patchId && <button type="button" className="ide-review-link"
        onClick={() => void usePatchStore.getState().previewInline(patchId, true)}
        title="Review in editor"><GitCompare size={14}/>Review</button>}
    </div>
    <ul className="ide-change-list" aria-label="Proposed file changes">
      {files.map(file => {
        const fileStatus = decision?.fileStatuses[file.path]
        return <li key={file.path}>
          <FileCode2 size={14} aria-hidden/>
          <span title={file.path} dir="auto">{file.path}</span>
          {fileStatus && fileStatus !== status && <small data-status={fileStatus}>{labels[fileStatus]}</small>}
          <b title="Lines added in the proposal">+{file.addedLines}</b>
          <em title="Lines removed in the proposal">−{file.removedLines}</em>
        </li>
      })}
    </ul>
  </section>
}
