import { NativeSelect } from "../primitives/Select"
/**
 * Session I — professional in-IDE visual Designer overlay.
 *
 * Source / Design / Split modes, a real source-derived component tree, a
 * script-free iframe canvas whose selections cross postMessage, an inspector that
 * emits base-revision-guarded model operations, toolbox insertion, undo/redo,
 * save/reopen state and meaningful diagnostics. Source is shown read-only here;
 * `Open in editor` returns to the real Monaco editor for direct source work.
 */

import {
  Code2,
  LayoutTemplate,
  Maximize2,
  Monitor,
  MousePointer2,
  Plus,
  Redo2,
  Save,
  Smartphone,
  Tablet,
  Undo2,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DesignerComponent, DesignerOperation, DesignerProperty } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { registerDesignerSaveAll } from '../window-close-bridge'
import { CodeDesignerCanvas } from './CodeDesignerCanvas'
import {
  useDesignerStore,
  VIEWPORT_WIDTHS,
  type DesignerMode,
  type DesignerViewport
} from './designer-store'

type LocalizedText = Record<keyof typeof en, string>

const STYLE_FIELDS = [
  'color', 'background-color', 'font-size', 'font-weight', 'text-align',
  'padding', 'margin', 'width', 'height', 'display', 'gap', 'border-radius'
] as const

const TOOLBOX: readonly { tag: 'h1' | 'h2' | 'p' | 'button' | 'div' | 'section'; label: string; text: string }[] = [
  { tag: 'h2', label: 'Heading', text: 'Heading' },
  { tag: 'p', label: 'Paragraph', text: 'Paragraph text' },
  { tag: 'button', label: 'Button', text: 'Button' },
  { tag: 'div', label: 'Container', text: '' }
]

const depthOf = (component: DesignerComponent, byId: ReadonlyMap<string, DesignerComponent>): number => {
  let depth = 0
  let parent = component.parentId === null ? undefined : byId.get(component.parentId)
  while (parent !== undefined && depth < 40) {
    depth += 1
    parent = parent.parentId === null ? undefined : byId.get(parent.parentId)
  }
  return depth
}

function PropertyField({
  property,
  disabled,
  onCommit
}: {
  readonly property: DesignerProperty
  readonly disabled: boolean
  readonly onCommit: (value: string) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(property.value)
  useEffect(() => setDraft(property.value), [property.value, property.key])
  const commit = (): void => {
    if (draft === property.value) return
    onCommit(draft)
  }
  return (
    <label className="code-designer-prop" data-property={property.key} data-editable={property.editable}>
      <span>{property.label}</span>
      <input
        value={draft}
        disabled={disabled || !property.editable}
        spellCheck={false}
        title={property.reason ?? property.key}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Escape') {
            setDraft(property.value)
          }
        }}
      />
    </label>
  )
}

function TextField({
  value,
  disabled,
  onCommit
}: {
  readonly value: string
  readonly disabled: boolean
  readonly onCommit: (value: string) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <label className="code-designer-text">
      <span>Text</span>
      <textarea
        value={draft}
        disabled={disabled}
        rows={3}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button type="button" className="code-text-button" disabled={disabled || draft === value} onClick={() => onCommit(draft)}>
        Apply text
      </button>
    </label>
  )
}

export function CodeDesignerView({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const document = useDesignerStore((state) => state.document)
  const open = useDesignerStore((state) => state.open)
  const selectedId = useDesignerStore((state) => state.selectedId)
  const mode = useDesignerStore((state) => state.mode)
  const viewport = useDesignerStore((state) => state.viewport)
  const zoom = useDesignerStore((state) => state.zoom)
  const busy = useDesignerStore((state) => state.busy)
  const error = useDesignerStore((state) => state.error)
  const notice = useDesignerStore((state) => state.notice)
  const select = useDesignerStore((state) => state.select)
  const setMode = useDesignerStore((state) => state.setMode)
  const setViewport = useDesignerStore((state) => state.setViewport)
  const setZoom = useDesignerStore((state) => state.setZoom)
  const edit = useDesignerStore((state) => state.edit)
  const undo = useDesignerStore((state) => state.undo)
  const redo = useDesignerStore((state) => state.redo)
  const save = useDesignerStore((state) => state.save)
  const closeOverlay = useDesignerStore((state) => state.closeOverlay)
  const closeDocument = useDesignerStore((state) => state.closeDocument)
  const discardDocument = useDesignerStore((state) => state.discardDocument)
  const openFile = useCodeStore((state) => state.openFile)
  const [insertTag, setInsertTag] = useState<'h2' | 'p' | 'button' | 'div'>('h2')
  const [compare, setCompare] = useState(false)

  const byId = useMemo(() => new Map((document?.components ?? []).map((component) => [component.id, component])), [document])
  const selected = selectedId === null ? undefined : byId.get(selectedId)
  const canInsert = selected !== undefined && selected.editable && !['img', 'input', 'br', 'hr', 'textarea'].includes(selected.tag)

  const onSelect = useCallback((id: string) => select(id), [select])

  useEffect(() => {
    const saveAll = async (): Promise<{ saved: string[]; failed: Array<{ path: string; message: string }> }> => {
      const current = useDesignerStore.getState().document
      if (current === null || !current.dirty) return { saved: [], failed: [] }
      await useDesignerStore.getState().save()
      const next = useDesignerStore.getState()
      if (next.error !== null) return { saved: [], failed: [{ path: current.path, message: next.error }] }
      return { saved: [current.path], failed: [] }
    }
    registerDesignerSaveAll(saveAll)
    return () => registerDesignerSaveAll(null)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && key === 's') {
        event.preventDefault()
        void save()
      } else if ((event.ctrlKey || event.metaKey) && key === 'z' && !event.shiftKey) {
        event.preventDefault()
        void undo()
      } else if ((event.ctrlKey || event.metaKey) && (key === 'y' || (key === 'z' && event.shiftKey))) {
        event.preventDefault()
        void redo()
      } else if (event.key === 'Escape' && !busy) {
        event.preventDefault()
        closeOverlay()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, closeOverlay, open, redo, save, undo])

  if (!open || document === null) return null

  const componentOperation = (property: DesignerProperty, value: string): DesignerOperation => {
    if (property.kind === 'text') return { kind: 'text', componentId: selectedId ?? '', value }
    if (property.kind === 'attribute') return { kind: 'attribute', componentId: selectedId ?? '', name: property.key.slice('attribute:'.length), value }
    return { kind: 'style', componentId: selectedId ?? '', property: property.key.slice('style:'.length), value }
  }

  const attributes = selected?.properties.filter((property) => property.kind === 'attribute') ?? []
  const styleValues = new Map(
    (selected?.properties ?? [])
      .filter((property) => property.kind === 'style')
      .map((property) => [property.key.slice('style:'.length), property])
  )
  const textProperty = selected?.properties.find((property) => property.kind === 'text')

  const viewports: readonly { id: DesignerViewport; label: string; icon: typeof Monitor }[] = [
    { id: 'responsive', label: 'Fit', icon: Maximize2 },
    { id: 'wide', label: '1440', icon: Monitor },
    { id: 'desktop', label: '1200', icon: Monitor },
    { id: 'tablet', label: 'Tablet', icon: Tablet },
    { id: 'mobile', label: 'Mobile', icon: Smartphone }
  ]

  const title = document.path.split('/').pop() ?? document.path
  return (
    <section className="code-designer" aria-label={text.codeDesigner} data-mode={mode} data-dirty={document.dirty}>
      <header className="code-designer-head">
        <div className="code-designer-identity">
          <LayoutTemplate size={15} />
          <strong>{title}</strong>
          <span className="code-designer-path">{document.path}</span>
          {document.dirty && <span className="code-designer-dirty" role="status">{text.codeDesignerUnsaved}</span>}
          {document.sourceMode === 'read-only' && <span className="code-designer-readonly">{text.codeDesignerReadOnly}</span>}
        </div>
        <div className="code-designer-modes" role="group" aria-label={text.codeDesignerView}>
          {(['source', 'design', 'split'] as const).map((modeId) => (
            <button
              key={modeId}
              type="button"
              className="code-text-button"
              data-active={mode === modeId}
              data-mode={modeId}
              aria-pressed={mode === modeId}
              onClick={() => setMode(modeId as DesignerMode)}
            >
              {modeId === 'source' ? text.codeDesignerSource : modeId === 'design' ? text.codeDesignerDesign : text.codeDesignerSplit}
            </button>
          ))}
        </div>
        <div className="code-designer-tools">
          {mode !== 'source' && (
            <>
              <div className="code-designer-viewports" role="group" aria-label={text.codeDesignerViewport}>
                {viewports.map((entry) => {
                  const Icon = entry.icon
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className="code-icon-button"
                      data-active={!compare && viewport === entry.id}
                      aria-pressed={!compare && viewport === entry.id}
                      title={`${text.codeDesignerViewport}: ${entry.label}`}
                      onClick={() => { setCompare(false); setViewport(entry.id) }}
                    >
                      <Icon size={13} />
                    </button>
                  )
                })}
              </div>
              <button type="button" className="code-text-button" aria-pressed={compare} data-active={compare}
                title="Compare desktop and phone widths" onClick={() => { setCompare(!compare); setZoom(1) }}>Compare</button>
              <button type="button" className="code-icon-button" title={text.codeDesignerZoomOut} onClick={() => setZoom(zoom - 0.1)}>
                <ZoomOut size={14} />
              </button>
              <span className="code-designer-zoom">{Math.round(zoom * 100)}%</span>
              <button type="button" className="code-icon-button" title={text.codeDesignerZoomIn} onClick={() => setZoom(zoom + 0.1)}>
                <ZoomIn size={14} />
              </button>
            </>
          )}
          <button type="button" className="code-icon-button" disabled={!document.canUndo || busy} title={text.codeDesignerUndo} onClick={() => void undo()}>
            <Undo2 size={14} />
          </button>
          <button type="button" className="code-icon-button" disabled={!document.canRedo || busy} title={text.codeDesignerRedo} onClick={() => void redo()}>
            <Redo2 size={14} />
          </button>
          <button type="button" className="code-text-button" disabled={!document.dirty || busy} onClick={() => void save()} data-command="designer-save">
            <Save size={13} /> {text.codeDesignerSave}
          </button>
          <button
            type="button"
            className="code-icon-button"
            title={text.codeDesignerOpenEditor}
            onClick={() => {
              void openFile(document.path)
              closeOverlay()
            }}
          >
            <Code2 size={14} />
          </button>
          <button
            type="button"
            className="code-icon-button"
            title={text.codeDesignerClose}
            disabled={document.dirty}
            data-command="designer-close"
            onClick={() => void closeDocument()}
          >
            <X size={14} />
          </button>
          {document.dirty && (
            <button
              type="button"
              className="code-text-button"
              title={text.codeDesignerDiscard}
              data-command="designer-discard"
              onClick={() => void discardDocument()}
            >
              {text.codeDesignerDiscard}
            </button>
          )}
        </div>
      </header>

      {(error !== null || notice !== null) && (
        <div className="code-designer-message" data-tone={error === null ? 'success' : 'error'} role={error === null ? 'status' : 'alert'}>
          {error ?? notice}
        </div>
      )}

      <div className="code-designer-body">
        <aside className="code-designer-tree" aria-label={text.codeDesignerComponents}>
          <span className="code-section-label">{text.codeDesignerComponents}</span>
          <ul role="tree" aria-label={text.codeDesignerComponents}>
            {document.components.map((component) => {
              const depth = Math.min(24, depthOf(component, byId))
              const active = component.id === selectedId
              return (
                <li
                  key={component.id}
                  role="treeitem"
                  aria-selected={active}
                  aria-level={depth + 1}
                  data-component-id={component.id}
                  data-component-tag={component.tag}
                >
                  <button
                    type="button"
                    className="code-designer-tree-row"
                    style={{ paddingLeft: 6 + depth * 12 }}
                    data-active={active}
                    data-readonly={!component.editable}
                    onClick={() => select(component.id)}
                    title={component.readOnlyReason ?? component.label}
                  >
                    {active ? <MousePointer2 size={11} /> : null}
                    <span>{component.label}</span>
                    {!component.editable && <em>{text.codeDesignerReadOnly}</em>}
                  </button>
                </li>
              )
            })}
          </ul>
        </aside>

        <div className="code-designer-center">
          {mode !== 'source' && (
            <div className="code-designer-previews" data-compare={compare}>
            {(compare ? (['desktop','mobile'] as const) : [viewport]).map(size => <CodeDesignerCanvas
              key={size}
              previewUrl={document.previewUrl}
              selectedId={selectedId}
              viewport={size}
              fit={compare}
              zoom={zoom}
              title={`${text.codeDesignerPreview}: ${document.path}${compare ? ' · '+size : ''}`}
              onSelect={onSelect}
            />)}
            </div>
          )}
          {(mode === 'source' || mode === 'split') && (
            <div className="code-designer-source" data-mode={mode}>
              <span className="code-section-label">{text.codeDesignerSourceReadOnly}</span>
              <pre aria-label={text.codeDesignerSourceReadOnly}>{document.source}</pre>
            </div>
          )}
        </div>

        <aside className="code-designer-inspector" aria-label={text.codeDesignerInspector}>
          {selected === undefined ? (
            <p className="code-designer-empty">{text.codeDesignerSelectHint}</p>
          ) : (
            <>
              <div className="code-designer-selected">
                <span className="code-section-label">{text.codeDesignerInspector}</span>
                <strong>{selected.label}</strong>
                {selected.readOnlyReason !== null && <p>{selected.readOnlyReason}</p>}
              </div>
              {textProperty !== undefined && (
                <TextField
                  value={textProperty.value}
                  disabled={busy || !textProperty.editable}
                  onCommit={(value) => void edit(componentOperation(textProperty, value))}
                />
              )}
              <div className="code-designer-attributes">
                {attributes.map((property) => (
                  <PropertyField
                    key={property.key}
                    property={property}
                    disabled={busy}
                    onCommit={(value) => void edit(componentOperation(property, value))}
                  />
                ))}
              </div>
              <div className="code-designer-styles">
                <span className="code-section-label">{text.codeDesignerStyles}</span>
                {STYLE_FIELDS.map((name) => {
                  const property = styleValues.get(name)
                  const descriptor: DesignerProperty = property ?? {
                    key: `style:${name}`,
                    label: name,
                    kind: 'style',
                    value: '',
                    editable: selected.editable,
                    reason: selected.readOnlyReason
                  }
                  return (
                    <PropertyField
                      key={name}
                      property={descriptor}
                      disabled={busy}
                      onCommit={(value) => void edit(componentOperation(descriptor, value))}
                    />
                  )
                })}
              </div>
              <div className="code-designer-toolbox">
                <span className="code-section-label">{text.codeDesignerToolbox}</span>
                <div className="code-designer-toolbox-row">
                  <NativeSelect
                    value={insertTag}
                    aria-label={text.codeDesignerToolbox}
                    onChange={(event) => setInsertTag(event.target.value as typeof insertTag)}
                  >
                    {TOOLBOX.filter((entry) => entry.tag !== 'section').map((entry) => (
                      <option key={entry.tag} value={entry.tag}>{entry.label}</option>
                    ))}
                  </NativeSelect>
                  <button
                    type="button"
                    className="code-text-button"
                    disabled={busy || !canInsert}
                    title={canInsert ? text.codeDesignerInsert : text.codeDesignerSelectHint}
                    onClick={() => {
                      const entry = TOOLBOX.find((candidate) => candidate.tag === insertTag)
                      if (entry !== undefined && selectedId !== null) {
                        void edit({ kind: 'insert', parentId: selectedId, tag: entry.tag, text: entry.text })
                      }
                    }}
                  >
                    <Plus size={12} /> {text.codeDesignerInsert}
                  </button>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      <footer className="code-designer-diagnostics" aria-label={text.codeDesignerDiagnostics}>
        <span className="code-section-label">{text.codeDesignerDiagnostics}</span>
        {document.diagnostics.length === 0 ? (
          <span className="code-designer-ok">{text.codeDesignerNoDiagnostics}</span>
        ) : (
          <ul>
            {document.diagnostics.map((diagnostic, index) => (
              <li key={`${diagnostic.message}-${index}`} data-severity={diagnostic.severity}>
                <strong>{diagnostic.severity}</strong> {diagnostic.message}
                {diagnostic.line !== null ? ` (line ${diagnostic.line})` : ''}
              </li>
            ))}
          </ul>
        )}
      </footer>
    </section>
  )
}
