import { useEffect, useRef, useState } from 'react'
import { Braces, Boxes, Smartphone, FolderTree, Bug, Package, Hammer, Terminal, FlaskConical, Cpu, Cable, Play, Check } from 'lucide-react'
import { useCodeStore } from './code-store'
import { focusedEditorPath } from './run-editor-file'
import { useExtensionsStore } from './extensions-store'
import type { CodeProjectKind } from '@openassist/shared-contracts'
import { choosePanel, useActivePanel } from './ExtensionDock'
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
export function hasRuntimeEntry(pkg: Row) {
  return !!(pkg.sidebarViews?.length || pkg.hasCommands || pkg.id === pythonId || pkg.id === runnerId)
}

export function openRuntimeEntry(pkg: Row) {
  const view = pkg.sidebarViews?.[0]
  if (view) void choosePanel({ ...view, pkg: pkg.id, icon: pkg.icon })
  else if (hasRuntimeEntry(pkg)) useCodeStore.getState().setSidebarTab('runtime:' + pkg.id)
}
export function useRuntimePackage(tab: string) {
  return useExtensionsStore(state => state.runtimePackages.find(item => 'runtime:' + item.id === tab))
}

export function RuntimeRail() {
  const workspace = useCodeStore(s => s.workspace?.path)
  const active = useCodeStore(s => s.sidebarCollapsed ? '' : s.sidebarTab)
  const toggle = useCodeStore(s => s.toggleSidebar)
  const panel = useActivePanel()
  const installed = useExtensionsStore(state => state.runtimePackages)
  const packages = installed.filter(hasRuntimeEntry)
  useEffect(() => {
    let epoch = 0
    const refresh = () => {
      const ticket = ++epoch
      void window.desktopApi.extensions.tool({action:'list'}).then(rows => {
        if (ticket === epoch) useExtensionsStore.setState({
          runtimePackages: rows
        })
      }).catch(() => {if (ticket === epoch) useExtensionsStore.setState({ runtimePackages: [] })})
    }
    refresh()
    window.addEventListener('sxclaw:runtime-packages-changed', refresh)
    return () => {
      epoch++
      window.removeEventListener('sxclaw:runtime-packages-changed', refresh)
      useExtensionsStore.setState({runtimePackages: []})
    }
  }, [workspace])
  if (packages.length === 0) return null
  return <div className="sx-runtime-rail">{packages.map(pkg => {
    const tab = 'runtime:' + pkg.id
    const view = pkg.sidebarViews?.[0]
    const selected = view ? panel === pkg.id : active === tab
    return <button type="button" key={tab} className="code-activity-button" data-tool={tab} title={pkg.name} aria-label={pkg.name} aria-pressed={selected} data-active={selected} onClick={() => {
      if (!view && active === tab) toggle()
      else openRuntimeEntry(pkg)
    }}>
      {pkg.icon ? <img className="sx-runtime-icon" alt="" src={pkg.icon}/> : <Package size={18}/>}
    </button>
  })}</div>
}

export function RuntimeTools({pkg}: {pkg?: Row}) {
  const path = useCodeStore(focusedEditorPath)
  const dirty = useCodeStore(s => !!(path && s.dirty[path]))
  const drafts = useCodeStore(s=>Object.values(s.dirty).some(Boolean))
  const [open, setOpen] = useState(Boolean(pkg))
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [mode, setMode] = useState<'packages' | 'python' | 'commands'>('packages')
  const [commandPackage, setCommandPackage] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {mounted.current = true; return () => {mounted.current = false}}, [])
  const act = async (action: Action, value?: string, commandId?: string) => {
    setBusy(true); setError(false); setNote('')
    try {
      const result = await window.desktopApi.extensions.tool({
        action, ...(value === undefined ? {} : {value}),
        ...(commandId === undefined ? {} : {commandId}),
        ...((action === 'invoke' || action === 'format') && path ? {editorFile: path} : {})
      })
      if (action === 'uninstall') {
        useExtensionsStore.setState({ installedLocalPackage: null })
        window.dispatchEvent(new CustomEvent('sxclaw:runtime-packages-changed', { detail: 'removed' }))
      }
      if (action === 'install') window.dispatchEvent(new CustomEvent('sxclaw:runtime-packages-changed'))
      if (!mounted.current) return
      if (action === 'workspace') setNote('Refresh any files you changed in the extension workspace before editing here.')
      else if (action === 'format') setNote(result[0]?.name ?? 'No formatting changes.')
      else if (action === 'run') setNote('Run request sent to Code Runner.')
      else if (action === 'commands') {
        setRows(result)
        setMode('commands')
        setCommandPackage(value ?? '')
        if (result.length === 0) setNote('This package declares no commands.')
      }
      else if (action === 'invoke') setNote(`Completed ${commandId}`)
      else {setRows(result); setMode(action === 'python' || action === 'select' ? 'python' : 'packages')}
    } catch (e) {
      if (mounted.current) {setNote(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e)); setError(true)}
    } finally {if (mounted.current) setBusy(false)}
  }
  useEffect(() => {
    if (pkg) {
      if (pkg.id === pythonId) void act('python')
      else if (pkg.id !== runnerId) void act('commands', pkg.id)
      return
    }
    const installed = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === 'removed') return
      setOpen(true)
      void act('list')
    }
    window.addEventListener('sxclaw:runtime-packages-changed', installed)
    return () => window.removeEventListener('sxclaw:runtime-packages-changed', installed)
  }, [pkg?.id])
  return <section className="sx-runtime-tools">
    {pkg ? <h2 className="sx-runtime-heading">{pkg.name}</h2> : <button className="sx-runtime-toggle" type="button" aria-expanded={open} onClick={() => {setOpen(!open); if (!open && !busy) void act('list')}}><Cable size={15}/> Extension tools</button>}
    {open && <div className="sx-runtime-content" aria-busy={busy}>
      <div className="sx-runtime-actions">
        {!pkg && <button type="button" disabled={busy} title="Use the full extension host for a trusted local package, including complex themes and language packs" onClick={()=>void act('install')}><Package size={13}/>Install VSIX in host</button>}
        {!pkg && <button type="button" disabled={busy||drafts} title={drafts?'Save open files first':'Use the extension host with its native views and commands'} onClick={()=>void act('workspace')}><Boxes size={13}/>Extension workspace</button>}
        {!pkg && <button type="button" disabled={busy || dirty || !path} title="Format the selection or saved file using the workspace formatter" onClick={()=>void act('format')}><Braces size={13}/>Format with extensions</button>}
        {!pkg && <button disabled={busy} onClick={() => void act('list')}><Package size={13}/>Packages</button>}
        {(!pkg || pkg.id === pythonId) && <button disabled={busy} onClick={() => void act('python')}><Cpu size={13}/>Python interpreters</button>}
        {(!pkg || pkg.id === runnerId) && <button disabled={busy || !path || dirty} title={dirty ? 'Save the file before running it' : path ?? 'Open a file'} onClick={() => void act('run', path ?? '')}><Play size={13}/>Run with Code Runner</button>}
        {pkg && error && pkg.id !== pythonId && pkg.id !== runnerId && <button disabled={busy} onClick={() => void act('commands', pkg.id)}>Reload commands</button>}
      </div>
      {pkg?.id === runnerId && <p>{dirty ? 'Save the active file to run it.' : path ?? 'Open a file to run it.'}</p>}
      {dirty && mode === 'commands' && <p>Save your active file to run a command.</p>}
      {busy && <p role="status">Loading extension tools…</p>}
      {note && <p role={error ? 'alert' : 'status'}>{note}</p>}
      {!busy && <ul aria-label={mode === 'commands' ? 'Extension commands' : mode === 'python' ? 'Python interpreters' : 'Runtime packages'}>{rows.map(row => <li key={row.id}>{mode === 'commands'
        ? <button type="button" disabled={dirty} title={dirty ? 'Save your file before running a command' : row.id} onClick={() => void act('invoke', commandPackage, row.id)}>{row.name}</button>
        : mode === 'python'
        ? <button title={row.name} onClick={() => void act('select', row.id)}>{row.version && <Check size={13}/>} {row.name}</button>
        : <>{row.icon && <img className="sx-runtime-icon" alt="" src={row.icon}/>}<strong>{row.name}</strong><small>{row.version}</small>
          {row.hasCommands && <button type="button" aria-label={`Commands for ${row.name}`} onClick={() => void act('commands', row.id)}>Commands</button>}
          <button type="button" disabled={busy} aria-label={`Uninstall ${row.name}`} onClick={() => void act('uninstall', row.id)}>Uninstall</button></>}</li>)}</ul>}
    </div>}
  </section>
}
