import { useEffect, useRef, useState } from 'react'
import { Braces, Boxes, Smartphone, FolderTree, Bug, Package, Hammer, Terminal, FlaskConical, Cpu, Cable, Play, Check } from 'lucide-react'
import { useCodeStore } from './code-store'
import { focusedEditorPath } from './run-editor-file'
import type { CodeProjectKind } from '@openassist/shared-contracts'
import './workspace-tools.css'

export function workspaceFamily(kind?: CodeProjectKind | null) {
  if (kind === 'android' || kind === 'flutter') return 'mobile'
  if (kind === 'c' || kind === 'cpp' || kind === 'csharp') return 'desktop'
  return 'general'
}

export function WorkspaceStart() {
  const family = useCodeStore(s => workspaceFamily(s.profile?.primaryKind))
  const workspace = useCodeStore(s => s.workspace)
  const side = useCodeStore(s => s.setSidebarTab)
  const bottom = useCodeStore(s => s.setBottomTab)
  const tools = family === 'mobile'
    ? [[Smartphone, 'Devices & preview', () => side('android')], [Bug, 'Run and debug', () => side('debug')], [Hammer, 'Build output', () => bottom('build')]] as const
    : family === 'desktop'
    ? [[Cpu, 'Project toolchains', () => side('languages')], [Hammer, 'Build output', () => bottom('build')], [FlaskConical, 'Tests', () => bottom('tests')]] as const
    : [[FolderTree, 'Project files', () => side('explorer')], [Package, 'Extension tools', () => side('extensions')], [Terminal, 'Terminal', () => bottom('terminal')]] as const
  const Icon = family === 'mobile' ? Smartphone : family === 'desktop' ? Boxes : Braces
  return <section className="sx-workspace-start" aria-label="Project workspace">
    <div className="sx-workspace-identity"><span className="sx-workspace-mark"><Icon size={24}/></span>
      <div><small>{family === 'mobile' ? 'Mobile development' : family === 'desktop' ? 'Desktop development' : 'Code workspace'}</small><h2>{workspace?.name}</h2></div>
    </div>
    <div className="sx-workspace-actions">{tools.map(([Glyph, label, click]) => <button key={label} type="button" onClick={click}><Glyph size={17}/><span>{label}</span><span aria-hidden="true">↗</span></button>)}</div>
  </section>
}

type Action = Parameters<typeof window.desktopApi.extensions.tool>[0]['action']
type Row = Awaited<ReturnType<typeof window.desktopApi.extensions.tool>>[number]
const pythonId = 'ms-python.python'
const runnerId = 'formulahendry.code-runner'
export const runtimeTabName = (tab: string) => tab === 'runtime:' + pythonId ? 'Python' : tab === 'runtime:' + runnerId ? 'Code Runner' : null

export function RuntimeRail() {
  const workspace = useCodeStore(s => s.workspace?.path)
  const active = useCodeStore(s => s.sidebarCollapsed ? '' : s.sidebarTab)
  const setTab = useCodeStore(s => s.setSidebarTab)
  const toggle = useCodeStore(s => s.toggleSidebar)
  const [packages, setPackages] = useState<Row[]>([])
  useEffect(() => {
    let epoch = 0
    const refresh = () => {
      const ticket = ++epoch
      void window.desktopApi.extensions.tool({action:'list'}).then(rows => {
        if (ticket === epoch) setPackages(rows.filter(row => row.id === pythonId || row.id === runnerId))
      }).catch(() => {if (ticket === epoch) setPackages([])})
    }
    refresh()
    window.addEventListener('sxclaw:runtime-packages-changed', refresh)
    return () => {epoch++; window.removeEventListener('sxclaw:runtime-packages-changed', refresh)}
  }, [workspace])
  return <>{packages.map(pkg => {
    const tab = 'runtime:' + pkg.id
    return <button type="button" key={tab} className="code-activity-button" data-tool={tab} title={pkg.name} aria-label={pkg.name} aria-pressed={active === tab} data-active={active === tab} onClick={() => active === tab ? toggle() : setTab(tab)}>
      {pkg.icon ? <img className="sx-runtime-icon" alt="" src={pkg.icon}/> : <Package size={18}/>}
    </button>
  })}</>
}

export function RuntimeTools({packageName}: {packageName?: string}) {
  const path = useCodeStore(focusedEditorPath)
  const dirty = useCodeStore(s => !!(path && s.dirty[path]))
  const [open, setOpen] = useState(Boolean(packageName))
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [mode, setMode] = useState<'packages' | 'python'>('packages')
  const [note, setNote] = useState('')
  const [error, setError] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {mounted.current = true; return () => {mounted.current = false}}, [])
  const act = async (action: Action, value?: string) => {
    setBusy(true); setError(false); setNote('')
    try {
      const result = await window.desktopApi.extensions.tool(value === undefined ? {action} : {action, value})
      if (!mounted.current) return
      if (action === 'run') setNote('Run request sent to Code Runner.')
      else {setRows(result); setMode(action === 'python' || action === 'select' ? 'python' : 'packages')}
    } catch (e) {
      if (mounted.current) {setNote(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e)); setError(true)}
    } finally {if (mounted.current) setBusy(false)}
  }
  useEffect(() => {
    if (packageName) {
      if (packageName === 'Python') void act('python')
      return
    }
    const installed = () => {setOpen(true); void act('list')}
    window.addEventListener('sxclaw:runtime-packages-changed', installed)
    return () => window.removeEventListener('sxclaw:runtime-packages-changed', installed)
  }, [packageName])
  return <section className="sx-runtime-tools">
    {packageName ? <h2 className="sx-runtime-heading">{packageName}</h2> : <button className="sx-runtime-toggle" type="button" aria-expanded={open} onClick={() => {setOpen(!open); if (!open && !busy) void act('list')}}><Cable size={15}/> Extension tools</button>}
    {open && <div className="sx-runtime-content" aria-busy={busy}>
      <div className="sx-runtime-actions">
        {!packageName && <button disabled={busy} onClick={() => void act('list')}><Package size={13}/>Packages</button>}
        {packageName !== 'Code Runner' && <button disabled={busy} onClick={() => void act('python')}><Cpu size={13}/>Python interpreters</button>}
        {packageName !== 'Python' && <button disabled={busy || !path || dirty} title={dirty ? 'Save the file before running it' : path ?? 'Open a file'} onClick={() => void act('run', path ?? '')}><Play size={13}/>Run with Code Runner</button>}
      </div>
      {packageName === 'Code Runner' && <p>{dirty ? 'Save the active file to run it.' : path ?? 'Open a file to run it.'}</p>}
      {busy && <p role="status">Loading extension tools…</p>}
      {note && <p role={error ? 'alert' : 'status'}>{note}</p>}
      {!busy && !error && <ul aria-label={mode === 'python' ? 'Python interpreters' : 'Runtime packages'}>{rows.map(row => <li key={row.id}>{mode === 'python'
        ? <button title={row.name} onClick={() => void act('select', row.id)}>{row.version && <Check size={13}/>} {row.name}</button>
        : <>{row.icon && <img className="sx-runtime-icon" alt="" src={row.icon}/>}<strong>{row.name}</strong><small>{row.version}</small></>}</li>)}</ul>}
    </div>}
  </section>
}
