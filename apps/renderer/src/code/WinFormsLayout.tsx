import { NativeSelect } from '../primitives/Select'
import { sxTools, sxGauges, containers, formsTools, insertWinControl } from './layout-insert'
import { LayoutToolbox, toolMime, applyDesignChange } from './LayoutToolbox'
import { useEffect, useMemo, useState } from 'react'
import type { editor } from 'monaco-editor'

import { clientSize, dockSides, layoutRules, resizeLayout, type FormPolicy, type FormSize } from './form-resize'

type Coordinates = { start:number; end:number }
type Control = FormPolicy & {
  parent: string | null; left: number; top: number; depth: number
  accent?:Coordinates & {hex:string}
  series?:Coordinates & {values:number[]}
  checked?:Coordinates & {enabled:boolean}
  motion?:Coordinates & {enabled:boolean}
  gauge?: (Coordinates & { value:number }) | undefined; location?: Coordinates; dimensions?: Coordinates
  name: string; kind: string; x: number; y: number; width: number; height: number
  caption: string; literal?: { start: number; end: number; original: string }
}

const types = new Set([...formsTools,...sxTools])
const size = (value: string, maximum: number): number => Math.min(maximum, Math.max(0, Number(value)))

/** Read direct children and nested containers with literal designer properties. Never evaluate project code. */
export function readFormLayout(source: string): Control[] {
  if (source.length > 512_000) return []
  const children = new Map<string,string|null>()
  const order = new Map<string,number>()
  const policies = layoutRules(source)
  const ambiguous = new Set<string>()
  const addChild = (name: string, parent: string | undefined, index:number): void => {
    order.set(name,index)
    if (children.has(name)) ambiguous.add(name)
    children.set(name, parent === 'this' ? null : parent ?? null)
  }
  for (const hit of source.matchAll(/^[ \t]*(?:this\.)?(?:(\w+)\.)?Controls\.Add\(\s*(?:this\.)?(\w+)\s*\);/gmu)) {
    addChild(hit[2]!, hit[1], hit.index)
    if (children.size > 1000) return []
  }
  // Generated forms may add several existing controls in one array initializer.
  // Accept only named fields. A call or expression has no static control identity.
  const ranges = /^[ \t]*(?:this\.)?(?:(\w+)\.)?Controls\.AddRange\(\s*new\s*(?:(?:(?:global::)?System\.Windows\.Forms\.)?Control\s*)?\[\s*\]\s*\{([^{};]*)\}\s*\)\s*;/gmu
  for (const hit of source.matchAll(ranges)) {
    const fields = hit[2]!.trim().replace(/,$/u, '').split(',').map(field => field.trim())
    if (!fields.every(field => /^(?:this\.)?[A-Za-z_]\w*$/u.test(field))) continue
    fields.forEach((field,i)=>addChild(field.replace(/^this\./u, ''), hit[1], hit.index+i/fields.length))
    if (children.size > 1000) return []
  }
  const controls = new Map<string, Control>()
  for (const hit of source.matchAll(/^\s*(?:this\.)?(\w+)\s*=\s*new\s+(?:global::)?(?:\w+\.)*(\w+)\s*\(\s*\)\s*;/gmu)) {
    const name = hit[1]!, kind = hit[2]!
    if (controls.has(name)) ambiguous.add(name)
    if (children.has(name)) controls.set(name, { name, kind, order:order.get(name)!, ...policies.get(name), parent:children.get(name) ?? null, left:0,top:0,depth:0, x: 0, y: 0, width: 100, height: 24, caption: name })
  }
  for (const hit of source.matchAll(/^\s*(?:this\.)?(\w+)\.(Location|Size)\s*=\s*new\s+(?:(?:global::)?System\.Drawing\.)?(?:Point|Size)\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*;/gmu)) {
    const control = controls.get(hit[1]!)
    if (!control) continue
    const x = size(hit[3]!,4096), y = size(hit[4]!,4096)
    const start = hit.index + hit[0].lastIndexOf('(') + 1
    const coords = {start, end:hit.index + hit[0].lastIndexOf(')')}
    if (hit[2] === 'Location') { control.x = x; control.y = y; control.location = coords }
    else { control.width = x; control.height = y; control.dimensions = coords }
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
  const assigned=new Set<string>()
  for(const hit of source.matchAll(/^[ \t]*(?:this\.)?(\w+)\.Value\s*=\s*([^;\r\n]+);/gmu)){
    const item=controls.get(hit[1]!)
    if(!item || !sxGauges.includes(item.kind))continue
    const literal=hit[2]!.trim()
    const start=hit.index+hit[0].lastIndexOf(literal)
    item.gauge=!assigned.has(item.name)&&/^(?:100|[0-9]{1,2})$/u.test(literal)
      ?{value:Number(literal),start,end:start+literal.length}:undefined
    assigned.add(item.name)
  }
  const charts=new Set<string>()
  for(const hit of source.matchAll(/^[ \t]*(?:this\.)?(\w+)\.Samples\s*=\s*([^;\r\n]+);/gmu)){
    const item=controls.get(hit[1]!)
    if(!item||!['SxBars','SxTrend','SxDonut','SxHeatmap'].includes(item.kind))continue
    const raw=hit[2]!.trim()
    const array=/^new (int|double)\[\] \{([^{}]*)\}$/u.exec(raw)
    const values=array&&array[1]===(item.kind==='SxTrend'?'double':'int')?chartValues(array[2]!,item.kind):null
    const start=hit.index+hit[0].lastIndexOf(raw)
    if(charts.has(item.name)||!values)delete item.series
    else item.series={start,end:start+raw.length,values}
    charts.add(item.name)
  }
  const properties=new Set<string>()
  for(const hit of source.matchAll(/^[ \t]*(?:this\.)?(\w+)\.(BackColor|ForeColor|Checked|Motion)\s*=\s*([^;\r\n]+);/gmu)){
    const item=controls.get(hit[1]!)
    if(!item||!sxTools.includes(item.kind))continue
    const prop=hit[2]!
    const raw=hit[3]!.trim()
    const id=item.name+'.'+prop
    const duplicate=properties.has(id)
    properties.add(id)
    const start=hit.index+hit[0].lastIndexOf(raw)
    if(prop==='Checked'||prop==='Motion'){
      const key=prop==='Checked'?'checked':'motion'
      if(duplicate || !/^(true|false)$/u.test(raw))delete item[key]
      else item[key]={start,end:start+raw.length,enabled:raw==='true'}
    }else if(prop===(['SxButton','SxSwitch'].includes(item.kind)?'BackColor':'ForeColor')){
      const rgb=/^System\.Drawing\.Color\.FromArgb\((\d{1,3}), *(\d{1,3}), *(\d{1,3})\)$/u.exec(raw)
      if(duplicate||!rgb||rgb.slice(1).some(v=>Number(v)>255))delete item.accent
      else item.accent={start,end:start+raw.length,hex:'#'+rgb.slice(1).map(v=>Number(v).toString(16).padStart(2,'0')).join('')}
    }
  }
  const visible: Control[] = []
  for (const control of controls.values()) {
    const seen = new Set<string>()
    let current: Control | undefined = control
    let left=0, top=0
    while (current && !seen.has(current.name) && seen.size < 32 && !ambiguous.has(current.name)) {
      seen.add(current.name)
      left += current.x
      top += current.y
      if (current.parent === null) {
        visible.push({...control,left,top,depth:seen.size-1})
        break
      }
      current=controls.get(current.parent)
      if (current && !containers.includes(current.kind)) break
    }
  }
  return visible.sort((a,b)=>a.depth-b.depth)

}

type Geometry = Pick<Control,'x'|'y'|'width'|'height'>
type Drag = { item: Control; pointer: number; clientX:number; clientY:number; resize:boolean; next:Geometry; version:number }

function commitGeometry(model:editor.ITextModel,source:string,control:Control,values:Record<keyof Geometry,string|number>) {
    commitGroup(model,source,[{control,values}])
}

const arrangements = {
  left:'Align left', top:'Align top', right:'Align right', bottom:'Align bottom',
  width:'Match width', height:'Match height', horizontal:'Space across', vertical:'Space down'
} as const
type Arrangement = keyof typeof arrangements

// Coordinates are relative to the immediate parent. Never mix coordinate spaces.
export function arrangeControls(items:Control[],mode:Arrangement){
  const first=items[0]
  const resizing = mode==='width' || mode==='height'
  if(!first || items.length<2 || items.some(item=>item.parent!==first.parent ||
      !(resizing ? item.dimensions : item.location))) return []
  const spaced = mode==='horizontal' || mode==='vertical'
  const axis=mode==='horizontal'?'x':'y'
  const dimension=axis==='x'?'width':'height'
  const ordered=spaced ? [...items].sort((a,b)=>a[axis]-b[axis]) : items
  const last=ordered.at(-1)!
  let cursor=ordered[0]![axis]
  const gap=(last[axis]+last[dimension]-cursor-ordered.reduce((n,item)=>n+item[dimension],0))/(ordered.length-1)
  if(spaced && (ordered.length<3 || gap<0)) return []
  const edits = ordered.map(control=>{
    const values = {x:control.x,y:control.y,width:control.width,height:control.height}
    if(mode==='left') values.x=first.x
    else if(mode==='right') values.x=first.x+first.width-control.width
    else if(mode==='top') values.y=first.y
    else if(mode==='bottom') values.y=first.y+first.height-control.height
    else if(mode==='width'||mode==='height') values[mode]=first[mode]
    else { values[axis]=Math.round(cursor); cursor+=control[dimension]+gap }
    return {control,values}
  })
  return edits.some(({values:v})=>v.x<0 || v.y<0 || v.x>4096 || v.y>4096 || v.width<1 || v.height<1)
    ? [] : edits.filter(({control:c,values:v})=>c.x!==v.x || c.y!==v.y || c.width!==v.width || c.height!==v.height)
}

function commitGroup(model:editor.ITextModel,source:string,changes:{control:Control;values:Record<keyof Geometry,string|number>}[]){
    if (model.isDisposed() || model.getValue() !== source) return
    const edits = changes.flatMap(({control,values})=>(['location','dimensions'] as const).flatMap(key=>{
      const coords=control[key]
      const [x,y]=key==='location' ? ['x','y'] as const : ['width','height'] as const
      if (!coords || (Number(values[x])===control[x] && Number(values[y])===control[y])) return []
      const a=model.getPositionAt(coords.start),b=model.getPositionAt(coords.end)
      return [{range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},
        text:Number(values[x])+', '+Number(values[y])}]
    }))
    if (!edits.length) return
    model.pushStackElement()
    model.pushEditOperations([],edits,()=>null)
    model.pushStackElement()
}

function adjust(item:Control,resize:boolean,dx:number,dy:number): Geometry {
  const bound = (n:number,min=0) => Math.max(min, Math.min(4096, Math.round(n)))
  return resize ? {x:item.x,y:item.y,width:bound(item.width+dx,8),height:bound(item.height+dy,8)}
    : {x:bound(item.x+dx),y:bound(item.y+dy),width:item.width,height:item.height}
}

export function WinFormsLayout({ model }: { model: editor.ITextModel }): React.JSX.Element {
  const [source, setSource] = useState(() => model.getValue())
  const [viewport,setViewport] = useState<FormSize|null>(null)
  const form=useMemo(()=>clientSize(source),[source])
  const preview=viewport && form ? viewport : null
  const [drag,setDrag] = useState<Drag | null>(null)
  const [custom,setCustom]=useState<string[]>([])
  const [dropError, setDropError]=useState("")
  const [selected, setSelected] = useState('')
  const [group,setGroup]=useState<string[]>([])
  const [caption, setCaption] = useState('')
  useEffect(() => {
    setSource(model.getValue())
    const listener = model.onDidChangeContent(() => { setDrag(null); setSource(model.getValue()) })
    return () => listener.dispose()
  }, [model])
  const controls = useMemo(() => readFormLayout(source), [source])
  useEffect(()=>{ setGroup([]); setSelected(''); setViewport(null) },[model])
  const selection=[selected,...group].flatMap(name=>controls.filter(c=>c.name===name))
  const display = useMemo(() => {
    if (preview && form) return resizeLayout(controls,form,preview)
    if (!drag) return controls
    const moving = new Set([drag.item.name])
    return controls.map(item => {
      if (item.parent && moving.has(item.parent)) moving.add(item.name)
      if (!moving.has(item.name)) return item
      return {...item, ...(item.name===drag.item.name ? drag.next : {}),
        left:item.left+drag.next.x-drag.item.x, top:item.top+drag.next.y-drag.item.y}
    })
  },[controls,drag,preview,form])
  function move(event:React.PointerEvent<HTMLButtonElement>, finish:boolean) {
    if (!drag || drag.pointer!==event.pointerId) return
    const step = event.shiftKey ? 8 : 1
    const delta = (n:number) => Math.round(n/step)*step
    const dx = delta(event.clientX-drag.clientX)
    const dy = delta(event.clientY-drag.clientY)
    const next = dx || dy ? adjust(drag.item,drag.resize,dx,dy) : drag.item
    if (!finish) { setDrag({...drag,next}); return }
    setDrag(null)
    if (model.getVersionId()===drag.version) commitGeometry(model,source,drag.item,next)
  }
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
  return <section className="ide-form-layout" data-preview={!!preview} aria-label="Windows Forms layout">
    {controls.some(c=>!types.has(c.kind)) && <p role="status">Custom controls show their bounds. Build Debug and use Tasks → Render WinForms controls for a compiled preview. That task runs project constructors.</p>}
    <header><strong>Form layout</strong>
      {form && controls.length>0 && <button type="button" className="sx-form-preview-toggle"
        aria-pressed={!!preview} onClick={()=>{setViewport(preview?null:form); setGroup([]); setDrag(null)}}>
        {preview?'Back to design':'Test resize'}
      </button>}
      {preview && form ? <div className="sx-form-viewport">
        {(['width','height'] as const).map(key=><label key={key}>{key==='width'?'W':'H'}
          <input type="number" aria-label={'Preview '+key} min={1} max={4096} value={preview[key]}
            onChange={e=>setViewport({...preview,[key]:Math.max(1,Math.min(4096,Math.round(Number(e.target.value))))})}/>
        </label>)}
        <button type="button" onClick={()=>setViewport(form)}>Reset size</button>
        <span>Preview only · {form.width} × {form.height} original</span>
      </div> :
      selection.length>1 ? <span className="sx-form-group">
        <strong>{selection.length} selected · {selected}</strong>
        {(Object.keys(arrangements) as Arrangement[]).map(mode=>{
          const changes=arrangeControls(selection,mode)
          return <button type="button" key={mode} disabled={!changes.length} onClick={()=>commitGroup(model,source,changes)}>{arrangements[mode]}</button>
        })}
        <button type="button" onClick={()=>setGroup([])}>Clear group</button>
      </span>:<span>Drag to move · Corner to resize · Shift for 8 px steps · Ctrl+click to align siblings</span>
    }</header>
    <div className="sx-form-stage">
    {!preview && <LayoutToolbox model={model} source={source}
      custom={custom} onCustom={type=>setCustom(prev=>prev.includes(type)?prev:[...prev,type])}
      parents={['this',...controls.filter(c=>containers.includes(c.kind)).map(c=>c.name)]}
      onAdded={name=>{setSelected(name);setGroup([]);setDropError("")}}/>}
    <div className="sx-form-workarea">
    {dropError && <span role="alert">{dropError}</span>}
    <div className="ide-form-scroll"><div className="ide-form-canvas"
      onDragOver={event=>{
        if(!preview && event.dataTransfer.types.includes(toolMime)){
          event.preventDefault()
          event.dataTransfer.dropEffect='copy'
        }
      }}
      onDrop={event=>{
        if(preview || !event.dataTransfer.types.includes(toolMime))return
        event.preventDefault()
        event.stopPropagation()
        const rect=event.currentTarget.getBoundingClientRect()
        const x=event.clientX-rect.left, y=event.clientY-rect.top
        const parent=display.filter(c=>containers.includes(c.kind) && x>=c.left && y>=c.top &&
          x<c.left+c.width && y<c.top+c.height).sort((a,b)=>b.depth-a.depth)[0]
        const snap=(n:number)=>event.shiftKey?Math.round(n/8)*8:Math.round(n)
        const change=insertWinControl(source,event.dataTransfer.getData(toolMime),parent?.name??'this',
          snap(x-(parent?.left??0)),snap(y-(parent?.top??0)),custom)
        if(!change || !applyDesignChange(model,source,change)){
          setDropError('Could not insert here. Check InitializeComponent and the form coordinates.')
          return
        }
        setDropError('')
        setSelected(change.name)
        setGroup([])
      }} style={{
      overflow:preview?"hidden":undefined, width:preview?.width ?? Math.max(form?.width??480,...display.map(item=>item.left + item.width + 12)), height:preview?.height ?? Math.max(form?.height??300,...display.map(item=>item.top + item.height + 12))}}>
      {!controls.length&&!preview&&<span className="sx-empty-form">Drop a control here</span>}
      {display.map(item => <button type="button" key={item.name} title={item.kind + ' · ' + item.name}
        aria-pressed={selected === item.name || group.includes(item.name)} data-kind={item.kind} onClick={event=>{
          if(preview){setSelected(item.name);return}
          if((event.ctrlKey || event.metaKey) && control && control.parent===item.parent && selected!==item.name){
            setGroup(names=>names.includes(item.name)?names.filter(name=>name!==item.name):[...names,item.name])
          }else{ setSelected(item.name); setGroup([]) }
        }}
        data-movable={!preview && !!item.location} aria-label={preview && item.kind==="Panel" ? item.name : undefined}
        onPointerDown={event=>{
          if (preview || event.button!==0 || !event.isPrimary || drag || event.ctrlKey || event.metaKey) return
          const resize = (event.target as HTMLElement).classList.contains('sx-resize-corner')
          if (resize ? !item.dimensions : !item.location) return
          event.currentTarget.setPointerCapture(event.pointerId)
          setDrag({item,pointer:event.pointerId,resize,next:item,clientX:event.clientX,clientY:event.clientY,version:model.getVersionId()})
        }}
        onPointerMove={event=>move(event,false)} onPointerUp={event=>move(event,true)}
        onPointerCancel={()=>setDrag(null)} onLostPointerCapture={()=>setDrag(null)}
        onKeyDown={event=>{
          if (event.key==='Escape') { setDrag(null); return }
          if (preview || drag || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return
          const resize=event.altKey
          if (resize ? !item.dimensions : !item.location) return
          event.preventDefault()
          event.stopPropagation()
          const step=event.shiftKey ? 8 : 1
          const dx=event.key==='ArrowLeft' ? -step : event.key==='ArrowRight' ? step : 0
          const dy=event.key==='ArrowUp' ? -step : event.key==='ArrowDown' ? step : 0
          commitGeometry(model,source,item,adjust(item,resize,dx,dy))
        }}
        style={{left:item.left, top:item.top, width:item.width, height:item.height,
          ...(item.accent?{'--kit-accent':item.accent.hex}:{})}}>{sxTools.includes(item.kind)?<ToolkitFace item={item}/>:preview && item.kind==="Panel" && item.caption===item.name ? null : item.caption}
          {!preview && selected===item.name && item.dimensions && <span aria-hidden="true" className="sx-resize-corner" title="Drag to resize or use Alt + arrow keys"/>}
        </button>)}
    </div></div>
    {preview && <footer role="status">{display.filter(item=>item.name===selected).map(item=>
      <strong key={item.name}>{item.name} · {item.left}, {item.top} · {item.width} × {item.height}</strong>)}
      <span>Estimated from literal Dock and Anchor settings. Run the form for dynamic layouts and DPI scaling.</span></footer>}
    {!preview && control && <LayoutProperties key={control.name + ':' + model.getVersionId()} control={control} model={model} source={source}/>}
    {!preview && <ToolkitTheme items={selection.length>1?selection:controls} group={selection.length>1} model={model} source={source}/>}
    {!preview && control && (control.series||control.gauge||control.accent||control.checked||control.motion) && <GaugeSettings key={'gauge:'+control.name+':'+model.getVersionId()} model={model} source={source} control={control}/>}
    {!preview && control && <AnchorProperties model={model} control={control} source={source}/>}
    {!preview && control && (!sxTools.includes(control.kind)||control.literal) && <footer><label>{control.name}{['SxSegments','SxTimeline'].includes(control.kind)?' · Separate labels with |':''}<input aria-label="Control caption" value={caption} disabled={!control.literal} maxLength={2048} onChange={e=>setCaption(e.target.value)} /></label>
      <button type="button" disabled={!control.literal || control.caption === caption} onClick={saveCaption}>Apply caption</button></footer>}
    </div>
    </div>
  </section>
}

const swatches=[['Indigo','#4257d9'],['Jade','#12755b'],['Orchid','#8544bb'],['Ocean','#076995'],['Ember','#b64421']] as const
function ToolkitTheme({items,group,model,source}:{items:Control[];group:boolean;model:editor.ITextModel;source:string}){
  const colors=items.flatMap(c=>c.accent?[c.accent]:[])
  const motions=items.flatMap(c=>c.motion?[c.motion]:[])
  if(!colors.length&&!motions.length)return null
  function update(edits:Array<Coordinates & {text:string}>){
    if(edits.length)applyDesignChange(model,source,{name:'Toolkit',edits})
  }
  return <div className="sx-form-properties sx-kit-theme">
    <strong>{group?'Selection':'Form'} · Toolkit</strong>
    {colors.length>0&&<span>Accent ({colors.length})</span>}
    {colors.length>0&&swatches.map(([name,hex])=><button type="button" key={name} title={name} aria-label={'Apply '+name+' accent'}
      style={{background:hex}} aria-pressed={colors.every(c=>c.hex===hex)} onClick={()=>{
        const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
        update(colors.filter(c=>c.hex!==hex).map(c=>({...c,text:'System.Drawing.Color.FromArgb('+rgb.join(', ')+')'})))
      }}/>)}
    {motions.length>0&&<button type="button" onClick={()=>{
      const next=!motions.some(m=>m.enabled)
      update(motions.filter(m=>m.enabled!==next).map(m=>({...m,text:String(next)})))
    }}>{motions.some(m=>m.enabled)?'Disable':'Enable'} motion ({motions.length})</button>}
  </div>
}

// Edit only small literal arrays created by the toolbox. Never evaluate user code.
export function chartValues(raw:string,kind:string){
  if(!raw.trim())return []
  const parts=raw.split(',').map(t=>t.trim())
  const trend=kind==='SxTrend'
  const pattern=trend?/^-?\d{1,9}(?:\.\d{1,6})?$/u:/^\d{1,9}$/u
  if(parts.length>128||parts.some(t=>!pattern.test(t)))return null
  return parts.map(Number)
}

function ChartFace({kind,values:v}:{kind:string;values:number[]}){
  const sum=v.reduce((a,b)=>a+b,0)
  const max=Math.max(1,...v)
  if(kind==='SxDonut'){
    let angle=0
    const stops=v.map((n,i)=>{
      const start=angle
      angle+=360*n/(sum||1)
      return 'color-mix(in srgb, var(--kit-accent) '+(100-i%5*17)+'%, white) '+start+'deg '+angle+'deg'
    })
    return <span className="sx-kit-ring" style={{background:sum?'conic-gradient('+stops.join(',')+')':'#dfe4ee'}}><span>{sum}</span></span>
  }
  const low=Math.min(...v)
  const range=Math.max(...v)-low
  const rows=Math.ceil(v.length/7)
  return <svg aria-label="Chart preview" width="100%" height="100%" viewBox="0 0 240 100" preserveAspectRatio="none" fill="var(--kit-accent)" style={{pointerEvents:'none'}}>
    {kind==='SxTrend'?<polyline fill="none" stroke="var(--kit-accent)" strokeWidth="3"
      points={v.map((n,i)=>(i*240/(v.length-1))+','+(range?94-(n-low)*88/range:50)).join(' ')}/>:
      v.map((n,i)=>kind==='SxHeatmap'?
        <rect key={i} x={i%7*34} y={Math.floor(i/7)*100/rows} width="31" height={96/rows} rx={3} opacity={.1+.9*n/max}/>:
        <rect key={i} x={(i+.1)*240/v.length} width={192/v.length} y={100-n*99/max} height={n*99/max} rx={3}/>)}
  </svg>
}

function ToolkitFace({item}:{item:Control}){
  const value=item.gauge?.value??0
  if(item.series&&item.series.values.length>=(item.kind==='SxTrend'?2:1))return <ChartFace kind={item.kind} values={item.series.values}/>
  switch(item.kind){
    case 'SxCard':return null
    case 'SxGradientPanel':return <span className="sx-gradient-face"/>
    case 'SxColorPicker':return <span className="sx-picker-face">#4257D9</span>
    case 'SxSheet':return <span className="sx-business-face"><b>ƒx</b><span>A</span><span>B</span><span>C</span><span>D</span></span>
    case 'SxPivot':return <span className="sx-business-face"><b>Sum</b><span>Swap axes</span><span>Group</span><span>Overall</span></span>
    case 'SxScheduler':return <span className="sx-business-face"><b>Calendar</b><span>New</span><span>Edit</span><span>Remove</span></span>
    case 'SxReportDesigner':return <span className="sx-business-face"><b>Report</b><span>Move up</span><span>Move down</span><span>Save HTML</span></span>
    case 'SxReportGrid':return <span className="sx-report-face">Filter rows<span>Report grid</span><strong>0 rows</strong></span>
    case 'SxPager':return '‹      1 / 1      ›'
    case 'SxMask':return 'dd / mm / yyyy'
    case 'SxCalendar':return 'Calendar'
    case 'SxInspector':return 'Property inspector'
    case 'SxChoice':return <span style={{color:'var(--kit-accent)',background:item.checked?.enabled?'#e4ebff':'white'}}>{item.caption}</span>
    case 'SxBanner':return <span className="sx-banner-face">{item.caption}</span>
    case 'SxRange':return <span className="sx-kit-track"><span style={{width:'60%',marginLeft:'20%'}}/></span>
    case 'SxTimeline':return <span className="sx-timeline-face">{item.caption.split('|').map((t,i,list)=>
      <span key={i} style={{color:i*100<=(list.length-1)*value?'var(--kit-accent)':'#48576b'}}>● {t}</span>)}</span>
    case 'SxSearch':return 'Search'
    case 'SxNumber':return '0  ↕'
    case 'SxSelect':return 'Choose  ▾'
    case 'SxDate':return '☑  dd MMM yyyy  ▾'
    case 'SxList':case 'SxChecklist':case 'SxTree':return item.kind.slice(2)
    case 'SxSegments':return <>{item.caption.split('|').map((s,i)=><span key={i}>{s}</span>)}</>
    case 'SxAvatar':{
      const parts=item.caption.trim().split(/ +/u)
      return <span>{[...new Set([0,parts.length-1])].map(i=>Array.from(parts[i]??'')[0]).join('').toUpperCase()||'?'}</span>
    }
    case 'SxPulse':return <><span data-animate={item.motion?.enabled}/>{item.caption}</>
    case 'SxMarquee':case 'SxSpinner':case 'SxSkeleton':return <span data-animate={item.motion?.enabled}/>
    case 'SxRating':return <span style={{backgroundImage:'linear-gradient(90deg,var(--kit-accent) '+value+'%,#dfe4ee 0)'}}>★★★★★</span>
    case 'SxArc':return <span style={{backgroundImage:'conic-gradient(from 270deg,var(--kit-accent) '+value/2+'%,#dfe4ee 0 50%,transparent 0)'}}><b>{value}%</b></span>
    case 'SxBars':case 'SxDonut':case 'SxHeatmap':return 'No data'
    case 'SxSwitch':return <><span className="sx-kit-switch" data-on={item.checked?.enabled}/>{item.caption}</>
    case 'SxMeter':
    case 'SxSlider':return <span className="sx-kit-track"><span style={{width:value+'%'}}/></span>
    case 'SxRing':return <span className="sx-kit-ring" style={{background:'conic-gradient(var(--kit-accent,#4257d9) '+value+'%, #dfe4ee 0)'}}><span>{value}%</span></span>
    case 'SxSteps':return <>{[0,25,50,75,100].map((n,i)=><span key={n} data-filled={n<=value}>{i+1}</span>)}</>
    case 'SxTrend':return 'Add data to Samples'
    case 'SxGrid':return 'Data grid'
    default:return item.caption
  }
}

function GaugeSettings({control,model,source}:{control:Control;model:editor.ITextModel;source:string}){
  const {gauge,accent,checked,motion,series}=control
  const [data,setData]=useState(series?.values.join(', ')??'')
  const numbers=chartValues(data,control.kind)
  const valid=numbers!==null && !(control.kind==='SxTrend'&&numbers.length===1)
  const [value,setValue]=useState(gauge?.value??0)
  const [color,setColor]=useState(accent?.hex??'#4257d9')
  const [on,setOn]=useState(checked?.enabled??false)
  const [animate,setAnimate]=useState(motion?.enabled??true)
  const edits:Array<Coordinates & {text:string}>=[]
  if(series&&valid&&numbers&&data!==series.values.join(', ')){
    const type=control.kind==='SxTrend'?'double':'int'
    edits.push({...series,text:'new '+type+'[] { '+numbers.join(', ')+' }'})
  }
  if(gauge&&value!==gauge.value)edits.push({...gauge,text:String(value)})
  if(accent&&color!==accent.hex&&/^#[0-9a-f]{6}$/iu.test(color)){
    const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16))
    edits.push({...accent,text:'System.Drawing.Color.FromArgb('+rgb.join(', ')+')'})
  }
  if(checked&&on!==checked.enabled)edits.push({...checked,text:String(on)})
  if(motion&&animate!==motion.enabled)edits.push({...motion,text:String(animate)})
  return <div className="sx-form-properties sx-kit-properties">
    {series&&<label>Samples<input aria-label="Chart samples" placeholder="12, 24, 18, 32" maxLength={2400} value={data}
      onChange={e=>setData(e.target.value)} aria-invalid={!valid}/></label>}
    {!valid&&<span role="alert">{control.kind==='SxTrend'?'Use 2–128 numbers':'Use up to 128 nonnegative integers'}, separated by commas.</span>}
    {accent&&<label>Accent<input aria-label="Toolkit accent" type="color" value={color} onChange={e=>setColor(e.target.value)}/></label>}
    {gauge&&<label>Value {value}% <input aria-label="Toolkit value" type="range" min="0" max="100" value={value}
      onChange={e=>setValue(e.target.valueAsNumber)}/></label>}
    {checked&&<label><input type="checkbox" checked={on} onChange={e=>setOn(e.target.checked)}/>Checked</label>}
    {motion&&<label><input type="checkbox" checked={animate} onChange={e=>setAnimate(e.target.checked)}/>Motion</label>}
    <button type="button" disabled={!valid||!edits.length} onClick={()=>applyDesignChange(model,source,{name:control.name,edits})}>Apply style</button>
  </div>
}

function LayoutProperties({model,source,control}: { model:editor.ITextModel; source:string; control:Control }) {
  const [values,setValues] = useState({x:String(control.x),y:String(control.y),width:String(control.width),height:String(control.height)})
  const keys = ['x','y','width','height'] as const
  const valid=keys.every(k=>/^\d{1,4}$/u.test(values[k]) && Number(values[k])<=4096)
  const changed=keys.some(k=>Number(values[k])!==control[k])
  const apply=()=> {
    if (!valid || !changed || model.isDisposed() || source!==model.getValue()) return
    commitGeometry(model, source, control, values)
  }
  return <div className="sx-form-properties">
    {keys.map(k=><label key={k}>{k}<input aria-label={'Control '+k} type="number" min={0} max={4096}
      disabled={!(k==='x' || k==='y' ? control.location : control.dimensions)}
      value={values[k]} onChange={e=>setValues({...values,[k]:e.target.value})}/></label>)}
    <button type="button" disabled={!valid || !changed} onClick={apply}>Apply layout</button>
  </div>
}

const edges = ['Top','Bottom','Left','Right']
export function anchorEdit(source:string,name:string) {
  if (!/^\w+$/u.test(name) || source.length>512000) return null
  const assignments = [...source.matchAll(new RegExp('\\b'+name+'\\s*\\.\\s*(Anchor|Dock)\\s*=', 'gu'))]
  if (assignments.length>1 || assignments[0]?.[1]==='Dock') return null
  if (!assignments.length) {
    // Insert only next to a designer-generated, standalone Size statement.
    const locations = [...source.matchAll(new RegExp('^([ \\t]*)((?:this\\.)?'+name+')\\.Size\\s*=\\s*new (?:System\\.Drawing\\.)?Size\\(\\d+,\\s*\\d+\\);[ \\t]*$', 'gmu'))]
    if (locations.length!==1) return null
    const location=locations[0]!
    return {start:location.index,end:location.index,prefix:location[1]+location[2]!+'.Anchor = ',
      suffix:';'+(source.includes('\r\n')?'\r\n':'\n'),selected:['Top','Left']}
  }
  const hit=assignments[0]!
  const start=hit.index+hit[0].length
  const end=source.indexOf(';',start)
  if(end<0 || end-start>600) return null
  const parts=source.slice(start,end).split('|').map(value=>value.trim())
  if(!parts.every(part=>/^(?:System\.Windows\.Forms\.)?AnchorStyles\.(?:Top|Bottom|Left|Right|None)$/u.test(part))) return null
  return {start,end,prefix:' ',suffix:'',selected:parts.map(part=>part.split('.').at(-1)!)}
}

function AnchorProperties({model,source,control}:{model:editor.ITextModel;source:string;control:Control}) {
  const edit=useMemo(()=>anchorEdit(source,control.name),[source,control.name])
  if(control.dock && !control.managed){
    return <div className="sx-form-properties"><label>Dock
      <NativeSelect aria-label="Dock side" value={control.dock} onChange={e=>{
        const value=e.target.value
        if(!control.dock || !dockSides.some(side=>side===value) || model.isDisposed() || model.getValue()!==source) return
        const matches=[...source.matchAll(/^[ \t]*(?:this\.)?(\w+)\.Dock\s*=\s*(?:(?:global::)?System\.Windows\.Forms\.)?DockStyle\.(\w+)(?=\s*;)/gmu)]
          .filter(match=>match[1]===control.name)
        const hit=matches[0]
        if(matches.length!==1 || !hit || hit[2]!==control.dock)return
        const end=hit.index+hit[0].length
        const a=model.getPositionAt(end-control.dock.length), b=model.getPositionAt(end)
        model.pushStackElement()
        model.pushEditOperations([], [{range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},text:value}],()=>null)
        model.pushStackElement()
      }}>{dockSides.map(side=><option key={side}>{side}</option>)}</NativeSelect>
    </label><span>Test resize to see docking in the parent.</span></div>
  }
  if(!edit) return <small>Anchors are managed in source for this control.</small>
  function toggle(edge:string) {
    if(!edit || model.isDisposed() || model.getValue()!==source) return
    const selected=edges.filter(side=>edit.selected.includes(side)!==(side===edge))
    const value=(selected.length ? selected : ['None']).map(side=>'System.Windows.Forms.AnchorStyles.'+side).join(' | ')
    const a=model.getPositionAt(edit.start), b=model.getPositionAt(edit.end)
    model.pushStackElement()
    model.pushEditOperations([], [{range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},
      text:edit.prefix+value+edit.suffix}],()=>null)
    model.pushStackElement()
  }
  return <div className="sx-form-properties" role="group" aria-label="Anchor to container">
    {edit.start===edit.end && <label>Dock
      <NativeSelect aria-label="Dock side" value="None" onChange={e=>{
        const side=e.target.value
        if(side==='None' || !dockSides.some(value=>value===side) || model.isDisposed() || model.getValue()!==source)return
        const at=model.getPositionAt(edit.start)
        const range={startLineNumber:at.lineNumber,startColumn:at.column,endLineNumber:at.lineNumber,endColumn:at.column}
        const text=edit.prefix.replace('.Anchor = ','.Dock = ')+'System.Windows.Forms.DockStyle.'+side+edit.suffix
        model.pushStackElement()
        model.pushEditOperations([], [{range,text}],()=>null)
        model.pushStackElement()
      }}>{dockSides.map(side=><option key={side}>{side}</option>)}</NativeSelect>
    </label>}
    <strong>Anchor</strong>
    {edges.map(edge=><label key={edge}><input type="checkbox" aria-label={'Anchor '+edge} checked={edit.selected.includes(edge)}
      onChange={()=>toggle(edge)}/>{edge}</label>)}
  </div>
}
