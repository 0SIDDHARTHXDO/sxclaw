import { NativeSelect } from '../primitives/Select'
import { useMemo, useState } from 'react'
import { Calendar, CaseSensitive, Columns3, Image, List, MousePointer2, PanelTop, Search, SlidersHorizontal, SquareCheck, Star, TextCursorInput } from 'lucide-react'
import type { editor } from 'monaco-editor'
import { validControlType, sxCards, sxTools, sxControls, containers, gunaTools, kryptonTools, formsTools, wpfTools, insertWinControl, insertXamlControl, panelTargets, type Container } from './layout-insert'

export const toolMime = 'application/x-sxclaw-control'

export function applyDesignChange(model:editor.ITextModel,source:string,change:ReturnType<typeof insertWinControl>) {
  if(!change || model.isDisposed() || model.getValue()!==source)return false
  model.pushStackElement()
  model.pushEditOperations([],change.edits.map(edit=>{
    const a=model.getPositionAt(edit.start), b=model.getPositionAt(edit.end)
    return {range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},text:edit.text}
  }),()=>null)
  model.pushStackElement()
  return true
}

const tables=['DataGridView','ListView','TreeView','PropertyGrid']
const groups:[string,string[]][]=[
  ['SXCLAW · Business',sxTools.filter(t=>/^Sx(Sheet|Pivot|ReportDesigner|Scheduler)$/u.test(t))],
  ['SXCLAW · Appearance',['SxGradientPanel','SxColorPicker']],
  ['SXCLAW · Essentials',sxTools.filter(t=>/^Sx(Button|Switch|Card|Badge|Avatar|Alert|Divider|Segments|Banner|Choice)$/u.test(t))],
  ['SXCLAW · Editors',sxTools.filter(t=>/^Sx(Search|Number|Date|Select|Memo|Checklist|List|Tree|Calendar|Mask|Inspector)$/u.test(t))],
  ['SXCLAW · Charts and data',sxTools.filter(t=>/^Sx(Grid|Trend|Bars|Donut|Heatmap|ReportGrid|Pager)$/u.test(t))],
  ['SXCLAW · Progress and motion',sxTools.filter(t=>/^Sx(Spinner|Skeleton|Pulse|Ring|Arc|Meter|Rating|Steps|Slider|Range|Marquee|Timeline)$/u.test(t))],
  ['SXCLAW · Ready-made cards',sxCards],
  ['Common controls',formsTools.filter(t=>!containers.includes(t)&&!tables.includes(t))],
  ['Containers',formsTools.filter(t=>containers.includes(t))],
  ['Data and lists',tables],['Guna UI2',gunaTools],['Krypton Toolkit',kryptonTools]
]
function controlIcon(t:string) {
  if(/^Sx(Bars|Trend|Heatmap|Donut|Grid)$/u.test(t))return Columns3
  if(t==='SxSlider'||t==='SxMeter')return SlidersHorizontal
  if(sxCards.includes(t)||containers.includes(t))return PanelTop
  if(/Box$|Switch$/u.test(t)&&/Check|Switch/u.test(t))return SquareCheck
  if(/Picture/u.test(t))return Image
  if(t==='SxSearch')return Search
  if(t==='SxRating')return Star
  if(/Calendar|Date/u.test(t))return Calendar
  if(/Text/u.test(t))return TextCursorInput
  if(/View|Grid/u.test(t))return Columns3
  if(/List|Combo/u.test(t))return List
  if(/UpDown|Bar/u.test(t))return SlidersHorizontal
  if(/Label/u.test(t))return CaseSensitive
  return MousePointer2
}

function ToolList({kind,select,insert,custom}:{kind:string;custom:string[];select:(name:string)=>void;insert:(name:string)=>void}) {
  const [search,filter]=useState('')
  const favoriteKey='sxclaw.winforms.favorites'
  const builtins=groups.flatMap(([,items])=>items)
  const [pins,setPins]=useState<string[]>(()=>{
    try {
      const saved:unknown=JSON.parse(localStorage.getItem(favoriteKey)??'[]')
      return Array.isArray(saved)?builtins.filter(t=>saved.includes(t)):[]
    }catch{return []}
  })
  function pin(next:string[]){
    setPins(next)
    try{localStorage.setItem(favoriteKey,JSON.stringify(next.filter(t=>builtins.includes(t))))}catch{ /* session only */ }
  }
  const match=search.toLowerCase().replaceAll(' ','')
  const sections:[string,string[]][] = [...groups]
  if(custom.length)sections.unshift(['Project controls',custom])
  if(pins.length){
    for(const [index,[title,items]] of sections.entries())sections[index]=[title,items.filter(t=>!pins.includes(t))]
    sections.unshift(['Favorites',pins])
  }
  const results=sections.map(([title,items])=>({title,items:items.filter(name=>
    (title+name).toLowerCase().replaceAll(' ','').includes(match))})).filter(g=>g.items.length)
  return <>
    <div className="sx-tool-search"><Search size={15}/><input aria-label="Search toolbox" placeholder="Search toolbox" type="search" value={search} onChange={e=>filter(e.target.value)}/></div>
    <p>Drag onto the form or double-click to insert.</p>
    <div className="sx-tool-list" key={match?'filtered':'browse'}>
      {!results.length&&<p>No controls match your search.</p>}
      {results.map(({title,items})=><details key={title} open={!!match||title==='Favorites'||items.includes(kind)}>
        <summary>{title} <small>{items.length}</small></summary>
        {items.map(name=>{
          const Icon=controlIcon(name)
          const favorite=pins.includes(name)
          return <div className="sx-tool-item" key={name} data-selected={name===kind}>
            <button type="button" aria-label={name+' tool'} aria-pressed={name===kind} draggable
              onClick={()=>select(name)} onDoubleClick={()=>insert(name)}
              onDragStart={e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData(toolMime,name);select(name)}}>
              <Icon size={15}/>{name}
            </button>
            <button type="button" aria-label={(favorite?'Unpin ':'Pin ')+name} aria-pressed={favorite}
              onClick={()=>pin(favorite?pins.filter(p=>p!==name):[...pins,name])}>
              <Star size={14} fill={favorite?'currentColor':'none'}/>
            </button>
          </div>
        })}
      </details>)}
    </div>
  </>
}

function ToolkitSetup(){
  const [busy,setBusy]=useState(false)
  const [status,report]=useState('')
  async function install(){
    const api=window.desktopApi.codetasks.desktopLibraries
    if(!api||busy)return
    setBusy(true)
    try{
      const result=await api({action:'addSxToolkit'})
      report(result.error??result.message??'Check the selected project.')
    }catch{report('Could not add SXCLAW.UI.cs. Check write access and try again.')}
    finally{setBusy(false)}
  }
  return <div className="sx-kit-setup">
    <strong>SXCLAW UI Toolkit</strong><span>1.2 · MIT</span>
    <button type="button" onClick={()=>void install()} disabled={busy}>{busy?'Adding…':'Add toolkit to project…'}</button>
    {status&&<small role="status">{status}</small>}
  </div>
}

export function LayoutToolbox({model,source,parents,onAdded,custom=[],onCustom}:{
  custom?:string[];onCustom?:(type:string)=>void
  model:editor.ITextModel;source:string;parents?:string[];onAdded?:(name:string)=>void
}) {
  const [customName,setName]=useState('')
  const [discoveries,setDiscoveries]=useState<string[]>([])
  const [filter,setFilter]=useState('')
  const search=filter.trim().toLowerCase()
  const matches=search?discoveries.filter(name=>name.toLowerCase().includes(search)):discoveries
  const [scanning,setScanning]=useState(false)
  const [notice,setNotice]=useState('')
  async function browse(){
    const api=window.desktopApi.codetasks.desktopLibraries
    if(!api||scanning)return
    setScanning(true)
    setNotice('')
    setDiscoveries([])
    setFilter('')
    setName('')
    try{
      const result=await api({action:'inspectControls'})
      const found=result.controlTypes?.filter(validControlType)??[]
      setDiscoveries(found)
      setName(found[0]??'')
      setNotice(result.error??result.message??'')
    }catch{setNotice('Unable to inspect this assembly. Check your project and try again.')}
    finally{setScanning(false)}
  }
  const [kind,choose]=useState('Button')
  const [parent,into]=useState(0)
  const [x,setX]=useState(parents?12:0)
  const [y,setY]=useState(parents?12:0)
  const xaml=useMemo(()=>parents?[]:panelTargets(source),[source,!!parents])
  const options:Container[]=parents?parents.map((name,index)=>({name,index})):xaml
  const target=options[parent] ?? options[0]
  const fields=parents ? ['X','Y'] : target?.tag==='Grid' ? ['Column','Row'] : []
  const plan=(name:string)=>!target?undefined:parents ? insertWinControl(source,name,target.name,x,y,custom)
    : insertXamlControl(source,name,target,y,x)
  const change=plan(kind)
  const insert=(name:string)=>{
    const next=name===kind?change:plan(name)
    if(!next || !applyDesignChange(model,source,next))return
    if(parents)setY(n=>Math.min(4096,n+(sxCards.includes(name)?176:sxTools.includes(name)?sxControls[name]![1]+8:36)))
    onAdded?.(next.name)
  }
  return <details className="sx-design-tools">
    <summary>Add control</summary>
    {parents&&<ToolkitSetup/>}
    {parents&&onCustom&&<details className="sx-tool-custom">
      <summary>Choose items…</summary>
      <p>Select one DLL or VSIX, or select related NuGet packages together to discover inherited controls. Reference the packages in your project and build to verify.</p>
      <button type="button" disabled={scanning} onClick={()=>void browse()}>{scanning?'Reading metadata…':'Browse DLL, VSIX or NuGet…'}</button>
      {notice&&<p role="status">{notice}</p>}
      {discoveries.length>8&&<input type="search" aria-label="Filter discovered controls"
        placeholder="Filter by name or namespace" value={filter} onChange={e=>{
          const query=e.target.value
          setFilter(query)
          const next=discoveries.find(name=>name.toLowerCase().includes(query.trim().toLowerCase()))
          setName(next??'')
        }}/>}
      {!!matches.length&&<NativeSelect aria-label="Discovered controls" title={customName}
        value={customName} onChange={e=>setName(e.target.value)}>
        {matches.map(name=>{
          const dot=name.lastIndexOf('.')
          const label=dot<0?name:name.slice(dot+1)+' \u00b7 '+name.slice(0,dot)
          return <option key={name} value={name} label={label}>{name}</option>
        })}
      </NativeSelect>}
      {!!discoveries.length&&!matches.length&&<p>No matching controls. Try a shorter name.</p>}
      <form onSubmit={e=>{
        e.preventDefault()
        const type=customName.trim()
        if(!validControlType(type))return
        onCustom(type)
        choose(type)
        setName('')
        e.currentTarget.closest('details')!.open=false
      }}>
        <input aria-label="Qualified control type" placeholder="Acme.Chart" maxLength={180} value={customName} onChange={e=>setName(e.target.value)}/>
        <button type="submit" disabled={scanning||!validControlType(customName.trim())}>Add to toolbox</button>
      </form>
    </details>}
    {parents&&<ToolList custom={custom} kind={kind} select={choose} insert={insert}/>}
    <form onSubmit={event=>{event.preventDefault();insert(kind)}}>
      <label>Control<NativeSelect aria-label="Control" value={kind} onChange={e=>choose(e.target.value)}>
        {(parents?formsTools:wpfTools).map(t=><option key={t}>{t}</option>)}
        {parents && <optgroup label="Ready-made cards">{sxCards.map(t=><option key={t}>{t}</option>)}</optgroup>}
        {parents && <optgroup label="SXCLAW UI Toolkit">{sxTools.map(t=><option key={t}>{t}</option>)}</optgroup>}
        {parents && <optgroup label="Guna UI2">{gunaTools.map(t=><option key={t}>{t}</option>)}</optgroup>}
        {!!custom.length&&<optgroup label="Project controls">{custom.map(t=><option key={t}>{t}</option>)}</optgroup>}
        {parents && <optgroup label="Krypton Toolkit">{kryptonTools.map(t=><option key={t}>{t}</option>)}</optgroup>}
      </NativeSelect></label>
      <label>Container<NativeSelect aria-label="Container" value={target?options.indexOf(target):0} onChange={e=>into(Number(e.target.value))}>
        {options.map((item,i)=><option key={i} value={i}>{item.name==='this'?'Form':item.name}</option>)}
      </NativeSelect></label>
      {fields.map((label,i)=><label key={label}>{label}<input type="number" required min={0} max={parents?4096:127}
        value={i?y:x} onChange={e=>(i?setY:setX)(Number(e.target.value))}/></label>)}
      <button type="submit" disabled={!change}>Insert {kind}</button>
      {parents && (sxTools.includes(kind)||sxCards.includes(kind))&&<span>Add SXCLAW.UI.cs once per C# project.</span>}
      {parents && (gunaTools.includes(kind)||kryptonTools.includes(kind)) && <span>Requires {gunaTools.includes(kind)?"Guna.UI2.WinForms":"Krypton.Toolkit"} via Tasks → Control libraries.</span>}
      {!change && <span role="status">{!target?'Choose a layout with a Grid or StackPanel.':parents?'Check coordinates and use a standard InitializeComponent with one ResumeLayout.':'Check the destination and grid coordinates.'}</span>}
    </form>
  </details>
}
