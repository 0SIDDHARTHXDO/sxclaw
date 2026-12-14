import { LayoutToolbox } from './LayoutToolbox'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { editor } from 'monaco-editor'

const presentation = 'http://schemas.microsoft.com/winfx/2006/xaml/presentation'
const panels = new Set(['Window', 'UserControl', 'Page', 'Border', 'Grid', 'StackPanel'])
const controls = new Set(['TextBlock', 'Button', 'TextBox', 'Label', 'CheckBox', 'RadioButton'])

const pixels = (value: string | null): number | undefined =>
  value !== null && /^\d+(?:\.\d+)?$/u.test(value) ? Math.min(Number(value), 4096) : undefined

function thickness(value: string | null): string | undefined {
  if (!value) return undefined
  const sides = value.trim().split(/[\s,]+/u).map(pixels)
  if (sides.includes(undefined)) return undefined
  const [left, top, right, bottom] = sides
  if (sides.length === 1) return left + 'px'
  if (sides.length === 2) return `${top}px ${left}px`
  if (sides.length === 4) return `${top}px ${right}px ${bottom}px ${left}px`
  return undefined
}

function brush(value: string | null): string | undefined {
  if (!value) return undefined
  const argb = /^#([\da-f]{2})([\da-f]{6})$/iu.exec(value)
  if (argb) return '#' + argb[2] + argb[1]
  return /^(?:#[\da-f]{3}|#[\da-f]{6}|[a-z]+)$/iu.test(value) && CSS.supports('color', value) ? value : undefined
}

function tracks(grid: Element, axis: 'Row' | 'Column'): string | undefined {
  const list = Array.from(grid.children).find(child => child.namespaceURI === presentation && child.localName === 'Grid.' + axis + 'Definitions')
  if (!list) return undefined
  return Array.from(list.children).filter(child => child.localName === axis + 'Definition' && child.namespaceURI === presentation)
    .slice(0, 128).map(child => {
      const value = child.getAttribute(axis === 'Row' ? 'Height' : 'Width')?.trim() ?? '*'
      if (value.endsWith('*')) {
        const factor = value === '*' ? 1 : pixels(value.slice(0, -1))
        if (factor !== undefined) return 'minmax(0,' + factor + 'fr)'
      }
      const length = pixels(value)
      return length === undefined ? 'auto' : length + 'px'
    }).join(' ') || undefined
}

function gridPosition(item: Element, axis: 'Row' | 'Column'): string {
  const read = (attribute: string, fallback: number) => {
    const value = item.getAttribute('Grid.' + attribute)
    return value && /^\d+$/u.test(value) ? Math.min(127, Number(value)) : fallback
  }
  return (read(axis, 0) + 1) + ' / span ' + Math.max(1, read(axis + 'Span', 1))
}

const typeName = (value: string | null) => value?.replace(/^\{x:Type\s+(\w+)\}$/u, '$1')
const staticKey = (value: string | null) => /^\{StaticResource\s+([^{}]+)\}$/u.exec(value ?? '')?.[1]?.trim()
// Preserve comments, whitespace, namespaces and attribute order. Pair XML start tags
// with the validated DOM in document order. Never serialize the DOM over user code.
interface Literal { key: string; start: number; end: number; value: string }
const editable = new Set(['Text', 'Content', 'Width', 'Height', 'Margin', 'Padding', 'Orientation', 'Grid.Row', 'Grid.Column'])
function sourceProperties(xml: Document, source: string) {
  const tags = source.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<([^!?/\s>]+)(?:[^"'<>]|"[^"]*"|'[^']*')*>/gu)
  const elements = xml.getElementsByTagName('*')
  const map = new Map<Element, Literal[]>()
  let i = 0
  for (const tag of tags) {
    if (!tag[1]) continue
    const node = elements[i++]
    if (!node || node.tagName !== tag[1] || i > 5000) return null
    const properties: Literal[] = []
    for (const match of tag[0].matchAll(/\s([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
      const key = match[1]!
      const value = node.getAttribute(key)
      if (!editable.has(key) || value === null || value.trimStart().startsWith('{') || value.length > 256) continue
      const end = tag.index! + match.index! + match[0].length - 1
      properties.push({ key, value, start: end - (match[2] ?? match[3]!).length, end })
    }
    if (properties.length) map.set(node, properties)
  }
  return i === elements.length ? map : null
}

function validValue(key: string, value: string) {
  if (key === 'Content' || key === 'Text') return !value.trimStart().startsWith('{') && !/[\u0000-\u001f]/u.test(value)
  if (key === 'Orientation') return ['Horizontal', 'Vertical'].includes(value)
  if (key === 'Margin' || key === 'Padding') return !!thickness(value)
  if (key.startsWith('Grid.')) return /^\d{1,3}$/u.test(value) && Number(value) <= 127
  return pixels(value) !== undefined && Number(value) <= 4096
}

interface Selection { id: number; kind: string; literals: Literal[] }
function Properties({ item, source, model }: {item: Selection; source: string; model: editor.ITextModel}) {
  const [values, setValues] = useState(() => item.literals.map(l => l.value))
  const changes = item.literals.flatMap((l,i) => values[i] === l.value ? [] : [{...l, value:values[i]!}])
  const valid = changes.every(l => validValue(l.key, l.value))
  return <form className="sx-form-properties" aria-label="XAML properties" onSubmit={event => {
    event.preventDefault()
    if (!valid || !changes.length || model.isDisposed() || model.getValue() !== source) return
    const edits = changes.map(({start,end,value}) => {
      const a = model.getPositionAt(start), b = model.getPositionAt(end)
      return {range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},
        text: value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;")}
    })
    model.pushStackElement()
    model.pushEditOperations([], edits, () => null)
    model.pushStackElement()
  }}>
    <strong>{item.kind}</strong>
    {item.literals.map(({key}, i) => <label key={key}>{key}
      <input aria-label={key} value={values[i]} maxLength={256} aria-invalid={changes.some(l=>l.key===key && !validValue(key,l.value))}
        onChange={e => setValues(values.map((v,j) => i===j ? e.target.value : v))}/>
    </label>)}
    <button className="code-text-button" disabled={!valid || !changes.length}>Apply to XAML</button>
    {!valid && <span role="status">Check the highlighted values. Only literal values can be edited here.</span>}
  </form>
}

function readLayout(source: string, sample: string, select: (item: Selection) => void, selected?: number): { content?: ReactNode; note?: string } {
  let data: unknown
  try { data = JSON.parse(sample || '{}') }
  catch { return { note: 'Enter valid JSON in Design data to refresh the preview.' } }
  if (source.length > 512_000) return { note: 'This XAML document exceeds the 512 KB layout preview limit.' }
  if (/<!DOCTYPE/iu.test(source)) return { note: 'Layout preview supports XAML without document type declarations.' }
  const xml = new DOMParser().parseFromString(source, 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) return { note: 'Complete the XML markup to refresh the layout.' }
  const root = xml.documentElement
  if (root.namespaceURI !== presentation || !panels.has(root.localName)) return { note: 'Open a WPF page, window or panel to preview its layout.' }
  let visited = 0
  const properties = sourceProperties(xml, source)
  let partial = false
  const resources = new Map<Element, Map<string, Element>>()
  function resource(item: Element, key: string): Element | undefined {
    for (let parent: Element | null = item; parent; parent = parent.parentElement) {
      const found = resources.get(parent)?.get(key)
      if (found) return found
    }
    return undefined
  }
  function render(item: Element, index: number, depth: number, inGrid: boolean,
    target?: (name: string) => string | null): ReactNode {
    if (++visited > 1500 || depth > 32) { partial = true; return null }
    const kind = item.localName
    const id = visited
    if (kind === 'Grid.RowDefinitions' || kind === 'Grid.ColumnDefinitions' || kind.endsWith('.Resources')) return null
    const custom=item.namespaceURI?.startsWith('clr-namespace:')===true
    if (!custom && (item.namespaceURI !== presentation || !(panels.has(kind) || controls.has(kind)))) { partial = true; return null }
    if(custom)partial=true
    const dictionary = Array.from(item.children).find(child => child.localName === kind + '.Resources')
    if (dictionary) {
      const entries = new Map<string, Element>()
      for (const entry of Array.from(dictionary.children)) {
        const key = entry.getAttributeNS('http://schemas.microsoft.com/winfx/2006/xaml', 'Key')
        const implicit = entry.localName === 'Style' && typeName(entry.getAttribute('TargetType'))
        if (key) entries.set(key, entry)
        else if (implicit) entries.set('implicit:' + implicit, entry)
        else partial = true
      }
      resources.set(item, entries)
    }
    const staticKey = (value: string | null) => /^\{StaticResource\s+([^{}]+)\}$/u.exec(value ?? '')?.[1]?.trim()
    const styleKey = item.hasAttribute('Style') ? staticKey(item.getAttribute('Style')) : 'implicit:' + kind
    const rule = styleKey && resource(item, styleKey)
    const setters = new Map<string, string>()
    const seen = new Set<Element>()
    function applyStyle(style: Element) {
      if (seen.has(style) || seen.size >= 32 || style.localName !== 'Style' ||
        ![kind, 'Control', 'FrameworkElement'].includes(typeName(style.getAttribute('TargetType')) ?? '')) {
        partial = true; return
      }
      seen.add(style)
      const baseKey = staticKey(style.getAttribute('BasedOn'))
      const base = baseKey && resource(item, baseKey)
      if (base) applyStyle(base)
      else if (style.hasAttribute('BasedOn')) partial = true
      for (const entry of Array.from(style.children)) {
        const property = entry.getAttribute('Property')
        const value = entry.getAttribute('Value')
        if (entry.localName === 'Setter' && property && value !== null) setters.set(property, value)
        else partial = true
      }
    }
    if (rule) applyStyle(rule)
    else if (item.hasAttribute('Style')) partial = true
    const property = (name: string): string | null => {
      const literal = item.getAttribute(name) ?? setters.get(name) ?? null
      const design = item.getAttributeNS('http://schemas.microsoft.com/expression/blend/2008', name)
      if (design !== null) return design
      const bind = /^\{Binding\s+(?:Path\s*=\s*)?([\w.]+)(?:,\s*FallbackValue\s*=\s*([^{}]+))?\}$/u.exec(literal ?? '')
      if (bind) {
        let value = data
        for (const part of bind[1]!.split('.')) {
          if (!value || typeof value !== 'object' || !Object.hasOwn(value, part)) {
            value = undefined; break
          }
          value = (value as Record<string, unknown>)[part]
        }
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
        if (bind[2]) return bind[2]
        partial = true
        return null
      }
      const template = /^\{TemplateBinding\s+(\w+)\}$/u.exec(literal ?? '')
      if (template && target) return target(template[1]!)
      const key = staticKey(literal)
      if (!key) return literal
      const entry = resource(item, key)
      if (entry?.localName === 'SolidColorBrush') return entry.getAttribute('Color')
      if (entry?.localName === 'String') return entry.textContent
      partial = true
      return null
    }
    const style: CSSProperties = {
      width: pixels(property('Width')), height: pixels(property('Height')),
      color: brush(property('Foreground')), backgroundColor: brush(property('Background')),
      fontSize: pixels(property('FontSize')), fontWeight: property('FontWeight') === 'Bold' ? 'bold' : undefined,
      margin: thickness(property('Margin')), padding: thickness(property('Padding')),
      ...(inGrid ? { gridRow: gridPosition(item, 'Row'), gridColumn: gridPosition(item, 'Column') } : {})
    }
    if (kind === 'Grid') {
      style.display = 'grid'
      style.gridTemplateRows = tracks(item, 'Row')
      style.gridTemplateColumns = tracks(item, 'Column')
    }
    if (kind === 'StackPanel') {
      style.display = 'flex'
      style.flexDirection = item.getAttribute('Orientation') === 'Horizontal' ? 'row' : 'column'
    }
    let content: ReactNode
    const templateKey = staticKey(item.getAttribute('Template') ?? setters.get('Template') ?? null)
    const template = templateKey && resource(item, templateKey)
    if(custom){
      style.outline='1px dashed currentColor'
      content=kind
    }else if (template && template.localName === 'ControlTemplate' && template.firstElementChild &&
        typeName(template.getAttribute('TargetType')) === kind) {
      if (template.childElementCount > 1) partial = true
      content = render(template.firstElementChild, 0, depth + 1, false, property)
    } else if (controls.has(kind)) {
      if (item.hasAttribute('Template') || setters.has('Template')) partial = true
      const value = property('Text') ?? property('Content') ?? item.textContent ?? ''
      if (value.startsWith('{') || item.childElementCount > 0) { partial = true; content = kind }
      else content = value
    } else {
      content = Array.from(item.children).slice(0, 1500).map((child, i) => render(child, i, depth + 1, kind === 'Grid', target))
      if (item.childElementCount > 1500) partial = true
    }
    const literals = !target && properties?.get(item)
    const choose = () => { if (literals) select({id, kind, literals}) }
    return <div key={index} data-wpf-kind={kind} style={style} {...(literals ? {
      role:'button', tabIndex:0, 'aria-pressed':id === selected, title:'Edit ' + kind + ' properties',
      onClick:(event: React.MouseEvent) => { event.stopPropagation(); choose() },
      onKeyDown:(event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); choose() }
      }
    } : {})}>{content}</div>
  }
  const content = render(root, 0, 0, false)
  return { content, ...(partial ? { note: 'Some elements only show their bounds. Build Debug and use Tasks → Render WPF controls for a compiled preview. That task runs project constructors.' } : {}) }
}

export function WpfLayout({ model }: { model: editor.ITextModel }): React.JSX.Element {
  const [source, setSource] = useState(() => model.getValue())
  const [selection, select] = useState<Selection>()
  useEffect(() => {
    setSource(model.getValue())
    const listener = model.onDidChangeContent(() => { select(undefined); setSource(model.getValue()) })
    return () => listener.dispose()
  }, [model])
  const [sample, setSample] = useState('')
  const result = useMemo(() => readLayout(source, sample, select, selection?.id), [source, sample, selection?.id])
  return <section className="ide-form-layout" aria-label="WPF layout">
    <header><strong>XAML layout</strong><span>Select a control to edit its literal properties</span></header>
    {result.content && <LayoutToolbox model={model} source={source}/>}
    <details className="sx-design-data"><summary>Design data</summary>
      <p>Preview simple bindings with sample JSON. Changes here stay in this preview.</p>
      <textarea aria-label="Sample JSON" rows={4} maxLength={16384} spellCheck={false}
        placeholder={'{"Order":{"Title":"New order"}}'} value={sample} onChange={event => setSample(event.target.value)} />
    </details>
    {result.content && <div className="wpf-layout-scroll"><div className="wpf-layout-page">{result.content}</div></div>}
    {result.content && selection && <Properties key={selection.id} item={selection} model={model} source={source}/>}
    {result.note && <p role="status">{result.note}</p>}
  </section>
}
