import { NativeSelect } from "../primitives/Select"
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MemoryItem, MemoryManageInput, MemoryManageResult, MemoryPolicy } from '@openassist/shared-contracts'
import { memoryItemsExportSchema } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { memoryItemsErrorToSx, type MemoryItemsOp } from './memoryErrorModel'

type Text = Record<keyof typeof en, string>
export function MemoryItemsPanel({ text }: { text: Text }): React.JSX.Element {
  const [items, setItems] = useState<MemoryItem[]>([])
  const [policy, setPolicy] = useState<MemoryPolicy | null>(null)
  const [workspaceAvailable, setWorkspaceAvailable] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState<OpError<MemoryItemsOp> | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [scope, setScope] = useState<'global' | 'workspace'>('global')
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ token: string; expiresAt: number } | null>(null)
  const [importDocument, setImportDocument] = useState<Extract<MemoryManageInput, { action: 'import' }>['document'] | null>(null)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : memoryItemsErrorToSx(error, text)),
    [error, text]
  )

  const apply = async (input: MemoryManageInput): Promise<boolean> => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result: MemoryManageResult = await window.desktopApi.memory.manage(input)
      if (!result.ok) { setError(opError('manage', result.error)); return false }
      setItems(result.data.items)
      setPolicy(result.data.policy)
      setWorkspaceAvailable(result.data.workspaceAvailable)
      if (result.data.undo !== undefined) { setUndo(result.data.undo); setNotice(text.memoryItemDeleted) }
      if (input.action === 'undo') setUndo(null)
      if (result.data.exportPath !== undefined) setNotice(result.data.exportPath)
      return true
    } catch { setError(opError('manage', text.memoryItemsError)); return false }
    finally { lock.current = false; setBusy(false) }
  }
  useEffect(() => { void apply({ action: 'list' }) }, [])
  useEffect(() => {
    if (undo === null) return
    const timeout = window.setTimeout(() => setUndo(null), Math.max(0, undo.expiresAt - Date.now()))
    return () => window.clearTimeout(timeout)
  }, [undo])

  return <section className="memory-items" aria-labelledby="memory-items-title">
    <h3 id="memory-items-title">{text.memoryItemsTitle}</h3>
    <p>{text.memoryItemsDescription}</p>
    <div className="memory-items-policy">
      <label><input type="checkbox" checked={policy?.enabled ?? false} disabled={busy || policy === null} onChange={(event) => void apply({ action: 'policy', enabled: event.target.checked })} />{text.memoryUseGlobal}</label>
      <label><input type="checkbox" checked={policy?.workspaceEnabled ?? false} disabled={busy || policy === null || !workspaceAvailable} onChange={(event) => void apply({ action: 'policy', workspaceEnabled: event.target.checked })} />{text.memoryUseWorkspace}</label>
      {!workspaceAvailable && <p>{text.memoryWorkspaceRequired}</p>}
      <p>{text.memoryPolicyScope}</p>
    </div>
    {errorRecord !== null && (
      <ErrorAnatomy
        key={`${errorRecord.what}\u0000${errorRecord.why}`}
        error={errorRecord}
        chrome={errorChrome}
      />
    )}
    {notice !== null && <p role="status">{notice}</p>}
    {busy && <p role="status">{text.memoryItemsLoading}</p>}
    {undo !== null && <button type="button" disabled={busy} onClick={() => void apply({ action: 'undo', token: undo.token })}>{text.memoryItemUndo}</button>}
    <form onSubmit={(event) => {
      event.preventDefault()
      void apply(editing === null ? { action: 'create', text: draft, scope } : { action: 'update', id: editing, text: draft }).then((ok) => { if (ok) { setEditing(null); setDraft('') } })
    }}>
      <label>{text.memoryItemText}<textarea maxLength={10000} value={draft} disabled={busy} onChange={(event) => setDraft(event.target.value)} /></label>
      {editing === null && <label>{text.memoryItemScope}<NativeSelect value={scope} disabled={busy} onChange={(event) => setScope(event.target.value as 'global' | 'workspace')}><option value="global">{text.memoryScopeGlobal}</option><option value="workspace" disabled={!workspaceAvailable}>{text.memoryScopeWorkspace}</option></NativeSelect></label>}
      <button type="submit" disabled={busy || policy === null || draft.trim().length === 0}>{editing === null ? text.memoryItemAdd : text.memoryItemSave}</button>
      {editing !== null && <button type="button" disabled={busy} onClick={() => { setEditing(null); setDraft('') }}>{text.memoryItemCancel}</button>}
    </form>
    <ul aria-label={text.memoryItemsTitle}>{items.map((item) => <li key={item.id}>
      <p>{item.text}</p>
      <small>{item.scope === 'global' ? text.memoryScopeGlobal : text.memoryScopeWorkspace} · {text.memorySourceManual}</small>
      <div className="memory-item-actions">
        <label><input type="checkbox" checked={item.enabled} disabled={busy} onChange={(event) => void apply({ action: 'update', id: item.id, enabled: event.target.checked })} />{text.memoryItemEnabled}</label>
        <button type="button" disabled={busy} onClick={() => { setEditing(item.id); setDraft(item.text); setDeleting(null) }}>{text.memoryItemEdit}</button>
        <button type="button" disabled={busy} onClick={() => setDeleting(item.id)}>{text.memoryItemDelete}</button>
      </div>
      {deleting === item.id && <div role="group" aria-label={text.memoryItemDelete}>
        <p>{text.memoryItemDeleteWarning}</p>
        <button type="button" disabled={busy} onClick={() => setDeleting(null)}>{text.memoryItemCancel}</button>
        <button type="button" disabled={busy} onClick={() => void apply({ action: 'delete', id: item.id }).then((ok) => { if (ok) { setDeleting(null); if (editing === item.id) { setEditing(null); setDraft('') } } })}>{text.memoryItemConfirmDelete}</button>
      </div>}
    </li>)}</ul>
    {items.length === 0 && !busy && policy !== null && <p>{text.memoryItemsEmpty}</p>}
    <div className="memory-item-actions">
      <button type="button" disabled={busy || policy === null} onClick={() => void apply({ action: 'list' })}>{text.memoryItemsRefresh}</button>
      <button type="button" disabled={busy || policy === null} onClick={() => void apply({ action: 'export' })}>{text.memoryItemsExport}</button>
      <label>{text.memoryItemsImport}<input type="file" accept="application/json,.json" disabled={busy} onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file === undefined) return
        setImportDocument(null)
        // UTF-8 can use up to four bytes per character; accept our own
        // bounded 6M-character export even when notes contain non-Latin text.
        if (file.size > 24_000_000) { setError(opError('import', text.memoryItemsImportError)); return }
        void file.text().then((contents) => {
          const parsed = memoryItemsExportSchema.safeParse(JSON.parse(contents))
          if (!parsed.success) { setError(opError('import', text.memoryItemsImportError)); return }
          setError(null)
          setImportDocument(parsed.data)
        }).catch(() => setError(opError('import', text.memoryItemsImportError)))
      }} /></label>
    </div>
    {importDocument !== null && <div role="group" aria-label={text.memoryItemsImport}>
      <p>{text.memoryItemsImportWarning} ({importDocument.items.length})</p>
      <button type="button" disabled={busy} onClick={() => setImportDocument(null)}>{text.memoryItemCancel}</button>
      <button type="button" disabled={busy} onClick={() => void apply({ action: 'import', document: importDocument }).then((ok) => { if (ok) setImportDocument(null) })}>{text.memoryItemsConfirmImport}</button>
    </div>}
  </section>
}
