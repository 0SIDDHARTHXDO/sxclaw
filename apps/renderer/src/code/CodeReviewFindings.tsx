import type { CodePatchFileDiff, PatchTypeReport } from '@openassist/shared-contracts'
import { useState } from 'react'
import { Braces, LoaderCircle } from 'lucide-react'

type Snapshot = readonly CodePatchFileDiff[]
function sameDiff(files: Snapshot, reviewed: Snapshot) {
  return files.length === reviewed.length && files.every(file => reviewed.some(other =>
    file.path === other.path && file.toPath === other.toPath && file.change === other.change &&
    file.before === other.before && file.after === other.after))
}

export function PatchTypeCheck({patchId, files}: {patchId:string; files:Snapshot}) {
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<{files:Snapshot; value:PatchTypeReport | string}>()
  if (!files.some(file => !file.binary && /\.[cm]?[jt]sx?$/i.test(file.toPath ?? file.path))) return null
  const report = result?.files === files ? result.value : undefined
  const run = async () => {
    if (pending) return
    setPending(true)
    setResult(undefined)
    try {
      const response = await window.desktopApi.codepatch.review({patchId,checkTypes:true})
      if (!response.ok) setResult({files,value:response.error.message})
      else if (!sameDiff(files, response.data.files)) setResult({files,value:'The proposal changed. Reopen the diff to check it again.'})
      else setResult({files,value:response.data.typeReport ?? 'Type check unavailable.'})
    } catch {
      setResult({files,value:'Could not check this proposal. Reopen the diff and try again.'})
    } finally { setPending(false) }
  }
  return <div className="ide-check-types" aria-live="polite">
    <button type="button" className="code-agent-btn" onClick={() => void run()} disabled={pending}
      title="Compare the proposed JS/TS changes with saved files using the local compiler">
      {pending ? <LoaderCircle className="code-spin" size={14}/> : <Braces size={14}/>}
      {pending ? 'Checking types…' : report ? 'Recheck types' : 'Check types'}
    </button>
    {typeof report === 'string' ? <span role="alert">{report}</span> : report && <>
      <span>{report.checked} {report.checked === 1 ? 'file' : 'files'} · {report.added} new {report.added === 1 ? 'diagnostic' : 'diagnostics'}</span>
      {!!report.findings.length && <ul>{report.findings.map((item,i) =>
        <li key={i}><strong>{item.path}:{item.line} · TS{item.code}</strong> {item.message}</li>)}</ul>}
      <small>{report.added > report.findings.length && 'Showing the first 12. '}
        Snapshot of changed JS/TS and available direct neighbors. Uses compiler defaults and excludes installed packages.
        {report.unresolved > 0 && ' Unresolved imports or declarations · ' + report.unresolved}
      </small>
    </>}
  </div>
}

export function CodeReviewFindings({ file, showPath = false }: { file: CodePatchFileDiff; showPath?: boolean }) {
  if (!file.review?.length) return null
  return (
    <details className="code-review-findings" open={file.review.some(item => item.severity === 'error')}>
      <summary>
        {showPath ? file.path : 'Local review'} · {file.review.length} {file.review.length === 1 ? 'finding' : 'findings'}
      </summary>
      <ul>{file.review.map(({ severity, line, message }, index) => (
        <li key={index} data-severity={severity}><strong>Line {line}</strong> {message}</li>
      ))}</ul>
    </details>
  )
}
