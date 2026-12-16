import { useEffect, useMemo, useRef, useState } from 'react'
import { Scan, TriangleAlert } from 'lucide-react'
import type { AndroidViewTree } from '@openassist/shared-contracts'

type Node = AndroidViewTree['nodes'][number]

export function auditView(node: Node, density: number | null): string[] {
  const issues: string[] = []
  if (!node.enabled || !node.clickable) return issues
  if (node.unlabelled) issues.push('Check the accessible label')
  if (density && Math.min(node.right - node.left, node.bottom - node.top) * 160 < 48 * density)
    issues.push('Visible target under 48 dp')
  return issues
}

function role(node: Node) { return node.role.split('.').at(-1) || 'View' }

export function AndroidInspector({tree, image, close}: {
  tree: AndroidViewTree
  image: string
  close: () => void
}) {
  const [selected, select] = useState(0)
  const [query, search] = useState('')
  const [issuesOnly, filter] = useState(false)
  const active = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const rows = useMemo(() => tree.nodes.map((node, index) => ({
    index, node, issues:auditView(node, tree.density),
    name: [node.role,node.id,node.label].join(' ').toLowerCase()
  })), [tree])
  const warnings = rows.filter(row => row.issues.length).length
  const term = query.trim().toLowerCase()
  const visible = rows.filter(row => (!issuesOnly || row.issues.length) && row.name.includes(term))
  const current = visible.find(row => row.index === selected) ?? visible[0]
  const node = current?.node
  const width = node ? node.right - node.left : 0
  const height = node ? node.bottom - node.top : 0
  useEffect(() => {
    const dialog = panel.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  useEffect(() => {
    const button = active.current
    const list = button?.parentElement
    if (button && list) list.scrollTop = button.offsetTop - list.clientHeight / 2
  }, [current?.index, issuesOnly, term])
  return <dialog className="sx-inspector" ref={panel} aria-label="Layout inspector"
    onCancel={event=>{event.preventDefault();close()}} onKeyDown={e=>{
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); close() }
    }}>
    <header><strong><Scan size={16}/>Layout inspector</strong>
      <span>{tree.packageName}</span>
      <button type="button" className="code-text-button" onClick={close}>Exit</button>
    </header>
    <p className="sx-inspector-help">Select a region to inspect it. Touch is off for this snapshot.</p>
    <svg viewBox={'0 0 '+tree.width+' '+tree.height} className="sx-inspector-map" role="img" aria-label="App layout snapshot"
      onClick={event => {
        const map = event.currentTarget
        const matrix = map.getScreenCTM()
        if (!matrix) return
        const point = new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse())
        const match = rows.slice().reverse().find(({node:n}) => point.x >= n.left && point.x < n.right && point.y >= n.top && point.y < n.bottom)
        if (match) { search(''); filter(false); select(match.index) }
      }}>
      <image href={'data:image/png;base64,'+image} width={tree.width} height={tree.height}/>
      {rows.filter(r => r.issues.length).map(({index,node:n}) =>
        <rect key={index} x={n.left} y={n.top} width={n.right-n.left} height={n.bottom-n.top}
          vectorEffect="non-scaling-stroke" fill="none" stroke="#e89130" strokeWidth="1.5"/>)}
      {node && <rect x={node.left} y={node.top} width={width} height={height} vectorEffect="non-scaling-stroke"
        stroke="#328cff" strokeWidth="2" fill="#328cff" fillOpacity=".15"/>}
    </svg>
    <div className="sx-inspector-side">
    <div className="sx-inspector-tools">
      <input autoFocus type="search" aria-label="Find a view" placeholder="Find text, class or ID" value={query} onChange={e=>search(e.target.value)}/>
      <button type="button" className="code-text-button" aria-label="Show layout warnings" aria-pressed={issuesOnly}
        onClick={()=>filter(!issuesOnly)}><TriangleAlert size={14}/>{warnings}</button>
    </div>
    <p role="status">{visible.length} of {rows.length} views · {tree.density ? tree.density+' dpi' : 'Density unavailable'}</p>
    <div className="sx-inspector-list" role="group" aria-label="Visible views">
      {visible.map(row => <button type="button" key={row.index} ref={row === current ? active : undefined}
        style={{paddingInlineStart:8+Math.min(row.node.depth,7)*9}} aria-pressed={row===current} onClick={()=>select(row.index)}>
        {row.issues.length>0 && <TriangleAlert size={13}/>}
        <span>{role(row.node)}</span><small>{row.node.label || row.node.id.split('/').at(-1)}</small>
      </button>)}
    </div>
    {node && current ? <article aria-label="View details">
      <strong>{node.role}</strong>
      {node.id && <code>{node.id}</code>}
      {node.label && <span>{node.label}</span>}
      <span>{width} × {height} px{tree.density ? ' · '+Math.round(width*160/tree.density)+' × '+Math.round(height*160/tree.density)+' dp' : ''}</span>
      <span>Left {node.left} · Top {node.top} · {node.enabled ? node.clickable ? 'Clickable' : 'Enabled' : 'Disabled'}</span>
      {current.issues.map(issue=><strong key={issue} className="sx-inspector-warning">{issue}</strong>)}
    </article> : <p>No matching views.</p>}
    </div>
    <p className="sx-inspector-foot">Android accessibility snapshot. Merged views and expanded touch areas may differ from visible bounds.</p>
  </dialog>
}
