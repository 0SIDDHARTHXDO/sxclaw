import { useEffect, useMemo, useState } from 'react'
import type { editor } from 'monaco-editor'

type Control = {
  name: string; kind: string; x: number; y: number; width: number; height: number
  caption: string; literal?: { start: number; end: number; original: string }
}

const types = new Set(['Button', 'Label', 'TextBox', 'CheckBox', 'RadioButton', 'ComboBox', 'ListBox', 'NumericUpDown', 'ProgressBar'])
const size = (value: string, maximum: number): number => Math.min(maximum, Math.max(0, Number(value)))

/** Read direct children with literal designer properties. Never evaluate project code. */
export function readFormLayout(source: string): Control[] {
  if (source.length > 512_000) return []
  const children = new Set(Array.from(source.matchAll(/^\s*(?:this\.)?Controls\.Add\(\s*(?:this\.)?(\w+)\s*\);/gmu), hit => hit[1]))
  const controls = new Map<string, Control>()
  for (const hit of source.matchAll(/^\s*(?:this\.)?(\w+)\s*=\s*new\s+(?:(?:global::)?System\.Windows\.Forms\.)?(\w+)\s*\(\s*\)\s*;/gmu)) {
    const name = hit[1]!, kind = hit[2]!
    if (children.has(name) && types.has(kind)) controls.set(name, { name, kind, x: 0, y: 0, width: 100, height: 24, caption: name })
  }
  for (const hit of source.matchAll(/^\s*(?:this\.)?(\w+)\.(Location|Size)\s*=\s*new\s+(?:(?:global::)?System\.Drawing\.)?(?:Point|Size)\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*;/gmu)) {
    const control = controls.get(hit[1]!)
    if (!control) continue
    const x = size(hit[3]!,4096), y = size(hit[4]!,4096)
    if (hit[2] === 'Location') { control.x = x; control.y = y }
    else { control.width = x; control.height = y }
  }
  for (const hit of source.matchAll(/^\s*(?:this\.)?(\w+)\.Text\s*=\s*("(?:[^"\\\r\n]|\\.)*")\s*;/gmu)) {
    const control = controls.get(hit[1]!), original = hit[2]!
    if (!control) continue
    try {
      control.caption = JSON.parse(original) as string
      const start = hit.index + hit[0].indexOf(original)
      control.literal = { start, end: start + original.length, original }
    } catch { /* Some C# escape sequences have no JSON equivalent. Keep the control name. */ }
  }
  return [...controls.values()]
}

export function WinFormsLayout({ model }: { model: editor.ITextModel }): React.JSX.Element {
  const [source, setSource] = useState(() => model.getValue())
  const [selected, setSelected] = useState('')
  const [caption, setCaption] = useState('')
  useEffect(() => {
    setSource(model.getValue())
    const listener = model.onDidChangeContent(() => setSource(model.getValue()))
    return () => listener.dispose()
  }, [model])
  const controls = useMemo(() => readFormLayout(source), [source])
  const control = controls.find(item => item.name === selected)
  useEffect(() => setCaption(control?.caption ?? ''), [control?.name, control?.caption])
  const saveCaption = (): void => {
    const literal = control?.literal
    if (!literal || model.isDisposed() || model.getValue() !== source) return
    const a = model.getPositionAt(literal.start), b = model.getPositionAt(literal.end)
    model.pushStackElement()
    model.pushEditOperations([], [{range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},
      text:JSON.stringify(caption)}], () => null)
    model.pushStackElement()
  }
  return <section className="ide-form-layout" aria-label="Windows Forms layout">
    <header><strong>Form layout</strong><span>Direct controls · design coordinates</span></header>
    {controls.length ? <div className="ide-form-scroll"><div className="ide-form-canvas" style={{
      width:Math.max(180,...controls.map(item=>item.x + item.width + 12)), height:Math.max(90,...controls.map(item=>item.y + item.height + 12))}}>
      {controls.map(item => <button type="button" key={item.name} title={item.kind + ' · ' + item.name}
        aria-pressed={selected === item.name} data-kind={item.kind} onClick={() => setSelected(item.name)}
        style={{left:item.x, top:item.y, width:item.width, height:item.height}}>{item.caption}</button>)}
    </div></div> : <p>This file has no supported direct controls with literal layout values. Run the project to see its runtime layout.</p>}
    {control && <footer><label>{control.name}<input aria-label="Control caption" value={caption} disabled={!control.literal} maxLength={2048} onChange={e=>setCaption(e.target.value)} /></label>
      <button type="button" disabled={!control.literal || control.caption === caption} onClick={saveCaption}>Apply caption</button></footer>}
  </section>
}
