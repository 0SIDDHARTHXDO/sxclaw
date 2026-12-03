import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { NativeSelect, Select } from '../../apps/renderer/src/primitives/Select'
import { Menu } from '../../apps/renderer/src/primitives/Menu'
import { useDialogFocus } from '../../apps/renderer/src/useDialogFocus'
import { CodeContextMenu } from '../../apps/renderer/src/code/CodeContextMenu'
import '../../apps/renderer/src/styles/tokens.css'

function Fixture(): React.JSX.Element {
  const [modal, setModal] = useState(false)
  const [nested, setNested] = useState(false)
  const [contextMenu, setContextMenu] = useState(false)
  const nestedDialog = useRef<HTMLDivElement>(null)
  useDialogFocus(nested, () => setNested(false), nestedDialog)
  const [value, setValue] = useState('2')
  const [snapshot, setSnapshot] = useState('')
  const [menu, setMenu] = useState(false)
  const [action, setAction] = useState('none')
  const [rect, setRect] = useState<DOMRect | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(modal, () => setModal(false), dialog)
  return <main style={{ padding: 24, fontFamily: 'var(--font-sans)', color: 'var(--text-primary)', background: 'var(--surface-base)', minHeight: '100vh' }}>
    <button onClick={() => setModal(true)}>Open dialog</button>
    <form onSubmit={(event) => { event.preventDefault(); setSnapshot(JSON.stringify(Array.from(new FormData(event.currentTarget)))) }}>
      <label>Numeric value<NativeSelect name="number" value={value} onChange={(event) => { setValue(event.currentTarget.value); setSnapshot(`${Number(event.target.value)}:${event.currentTarget.selectedOptions[0]?.text}`) }}>
        <option value={2}>Two</option><option value={3}>Three</option>
      </NativeSelect></label>
      <label>Required choice<NativeSelect name="required" required defaultValue=""><option value="">Choose</option><option value="valid">Valid</option></NativeSelect></label>
      <label>Multiple tools<NativeSelect name="tools" multiple defaultValue={['alpha']}><option value="alpha">Alpha</option><option value="beta">Beta</option><option value="disabled" disabled>Disabled</option></NativeSelect></label>
      <button type="submit">Submit</button><button type="reset">Reset</button>
    </form>
    <output aria-label="Event result">{snapshot}</output>
    <button onClick={(event) => { setRect(event.currentTarget.getBoundingClientRect()); setMenu(true) }}>Actions</button>
    <Menu open={menu} anchorRect={rect} onClose={() => setMenu(false)} items={[
      { id: 'disabled', label: 'Disabled action', disabled: true },
      { id: 'first', label: 'First action', onSelect: () => setAction('first') },
      { id: 'sub', label: 'More actions', kind: 'submenu', items: [{ id: 'nested', label: 'Nested action', onSelect: () => setAction('nested') }] },
    ]} />
    <output aria-label="Action result">{action}</output>
    <button onClick={() => setContextMenu(true)}>Explorer actions</button>
    {contextMenu && <CodeContextMenu x={12} y={120} items={[{ id: 'disabled', label: 'Unavailable action', disabled: true }, { id: 'rename', label: 'Rename file' }, { id: 'delete', label: 'Delete file', danger: true }]} onClose={() => setContextMenu(false)} onAction={setAction} />}
    <Select label="Model metadata" searchable options={[{ value: 'gateway/model-a', label: 'Readable Model', description: 'Exact ID gateway/model-a', badge: 'Local' }, { value: 'gateway/model-b', label: 'Another Model', description: 'Vision and tools declared' }]} />
    {nested && <div ref={nestedDialog} role="dialog" aria-modal="true" aria-label="Nested dialog" tabIndex={-1} style={{ position: 'fixed', zIndex: 2000, left: 40, top: 40, padding: 20, background: 'var(--surface-raised)' }}><button onClick={() => setNested(false)}>Close nested</button></div>}
    {modal ? <div ref={dialog} role="dialog" aria-modal="true" aria-label="Dropdown dialog" tabIndex={-1}
      style={{ position: 'fixed', right: 10, bottom: 10, width: 320, height: 220, padding: 16, overflow: 'hidden', transform: 'translateZ(0)', background: 'var(--surface-raised)' }}>
      <button>Before</button>
      <Select label="Searchable model" searchable value="0" options={Array.from({ length: 35 }, (_, index) => ({ value: String(index), label: index === 4 ? 'Blue bird' : `Model ${String(index).padStart(2, '0')}`, disabled: index === 1, group: index < 10 ? 'Installed' : 'Available' }))} />
      <button>After</button><button onClick={() => setNested(true)}>Open nested</button><button onClick={() => setModal(false)}>Close dialog</button>
    </div> : null}
  </main>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
