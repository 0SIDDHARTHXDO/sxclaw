import { NativeSelect } from '../primitives/Select'
import { useEffect, useRef, useState } from 'react'
import { useCodeStore } from './code-store'
import { useAIDockStore } from './ai-store'
import { useAgentStore } from './agent-store'
import { ScanLine, ArrowRight, Maximize2, Minimize2, RefreshCw, X } from 'lucide-react'

export function SitePreviewPane({ url, revision, reload, close }: { url: string; revision: number; reload: () => void; close: () => void }): React.JSX.Element {
  const initial = new URL(url)
  const [page, setPage] = useState(url)
  const [path, setPath] = useState(initial.pathname + initial.search + initial.hash)
  const [width, setWidth] = useState('fit')
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState('')
  const [dimensions, setDimensions] = useState('')
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setDimensions(Math.round(entry.contentRect.width) + ' × ' + Math.round(entry.contentRect.height))
    })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [revision])
  const checkLayout = () => {
    const target = new URL(page)
    target.search = ''
    target.hash = ''
    setExpanded(false)
    useCodeStore.getState().openAIDock()
    useAIDockStore.getState().setProfile('code')
    useAgentStore.getState().setPendingPrompt([
      'Review the responsive layout of the local project page ' + JSON.stringify(target.href) + ' using browser_verify with layout true.',
      'Check the expected page content. Report issues with their targets at 390, 768 and 1440 px. Inspect the source before proposing fixes and repeat the same checks after approval.'
    ].join(' '))
  }
  return <section className="sx-web-preview" data-expanded={expanded} aria-label="Web preview">
    <header><strong>Web preview</strong>
      <NativeSelect aria-label="Preview viewport" value={width} onChange={e => setWidth(e.target.value)}>
        <option value="fit">Fit panel</option><option value="390">Phone · 390 px</option><option value="768">Tablet · 768 px</option><option value="1280">Desktop · 1280 px</option><option value="1440">Wide · 1440 px</option>
      </NativeSelect>
      <output aria-label="Rendered size">{dimensions}</output>
      <button type="button" onClick={checkLayout} title="Draft a layout check in Code chat. Query strings and fragments are omitted."><ScanLine size={15}/> Check layout</button>
      <button type="button" aria-label="Reload" title="Reload" onClick={reload}><RefreshCw size={15}/></button>
      <button type="button" aria-pressed={expanded} aria-label="Expand preview" title="Expand preview" onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
      <button type="button" aria-label="Close preview" title="Close preview" onClick={close}><X size={16}/></button>
    </header>
    <form onSubmit={event => {
      event.preventDefault()
      try {
        const next = new URL(path, initial.origin)
        if (next.origin !== initial.origin || next.username || next.password) throw new Error()
        setError('')
        setPath(next.pathname + next.search + next.hash)
        if (next.href === page) reload()
        else setPage(next.href)
      } catch { setError('Enter a path on this project server, such as /docs/.') }
    }}>
      <code title={initial.origin}>{initial.host}</code>
      <input aria-label="Local preview path" value={path} spellCheck={false} onChange={e => setPath(e.target.value)}/>
      <button aria-label="Open local path" title="Open local path"><ArrowRight size={15}/></button>
    </form>
    {error && <small role="alert">{error}</small>}
    <div className="sx-preview-canvas">
      <iframe key={revision} ref={frame} style={{ width: width === 'fit' ? '100%' : Number(width) }} name="sxclaw-site-preview" title="Project website" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={page}/>
    </div>
  </section>
}
