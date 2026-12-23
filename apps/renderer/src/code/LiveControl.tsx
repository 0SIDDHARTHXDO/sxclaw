import { NativeSelect } from '../primitives/Select'
import {useEffect,useRef,useState} from 'react'
import {parseControls} from './CompiledControls'
const decode=(v:string)=>new TextDecoder().decode(Uint8Array.from(atob(v),c=>c.charCodeAt(0)))
type Property={name:string;value:string;choices:string[]}
type Edit={name:string;from:string;to:string}
// WinForms menu mnemonics use &Key. A literal ampersand is escaped as &&.
const commandLabel=(text:string)=>text.replace(/&&|&(?=[\p{L}\p{N}])/gu,token=>token==='&&'?'&':'')
const send=(command:string[])=>window.desktopApi.codetasks.controlPreview!(command)

export function LiveControl({task,type}:{task:string;type:string}){
  const id=useRef('')
  const frame=useRef<HTMLDialogElement>(null)
  const [expanded,expand]=useState(false)
  function focusDesigner(active:boolean){
    const pane=frame.current
    if(!pane)return
    pane.close()
    if(active)pane.showModal()
    else pane.show()
    expand(active)
  }
  const mounted=useRef(true)
  const baseline=useRef(new Map<string,string>())
  const [target,chooseTarget]=useState('')
  const [targets,setTargets]=useState<string[]>([])
  const [groups,setGroups]=useState<string[]>([])
  const [group,setGroup]=useState('')
  const [propertiesOnly,setPropertiesOnly]=useState(false)
  const [busy,wait]=useState(false)
  const [warning,warn]=useState('')
  const [properties,update]=useState<Property[]>([])
  const [query,filter]=useState('')
  const [png,show]=useState('')
  const [past,undo]=useState<Edit[]>([])
  const [future,redo]=useState<Edit[]>([])
  const [revision,bump]=useState(0)
  const [verbs,setVerbs]=useState<string[]|null|undefined>(undefined)
  const [key,setKey]=useState('Enter')
  const [format,selectFormat]=useState(task.includes(':WPF:')?'xaml':'cs')
  const [zoom,scale]=useState(100)
  useEffect(()=>{
    mounted.current=true
    return ()=>{
      mounted.current=false
      if(id.current)void send(['stop',id.current]).catch(()=>{})
    }
  },[])
  function stop(){
    if(expanded)focusDesigner(false)
    if(id.current)void send(['stop',id.current]).catch(()=>{})
    id.current='';show('');update([]);undo([]);redo([]);filter('')
  }
  async function run(action:string,args:string[]=[],onDone?:()=>void){
    if(busy)return
    wait(true);warn('')
    try{
      const [session,image,list,menu,children,groupNames]= (await send([action,action==='start'?task:id.current,...args])).split('|')
      if(!session || !image || list===undefined || !parseControls(JSON.stringify({controls:[['',image,'']]})))throw Error('Invalid preview image.')
      if(!mounted.current){await send(['stop',session]);return}
      id.current=session
      const rows=list?list.split(';').slice(0,120).map(field=>{
        const [name,value,choices]=field.split(':').map(decode)
        return {name:name!,value:value!,choices:choices?choices.split(','):[]}
      }):[]
      setGroups(groupNames?groupNames.split(':').slice(0,64).map(decode).filter(n=>/^[A-Za-z_]\w{0,62}$/u.test(n)):[])
      setPropertiesOnly(menu==='properties')
      if(action==='start'||action==='target'||action==='group'){
        setGroup(action==='group'?args[0]??'':'')
        baseline.current=new Map(rows.map(p=>[p.name,p.value]))
        setTargets(children?children.split(':').slice(0,128).map(decode):[])
        if(action!=='group')chooseTarget(action==='target'?args[0]??'':'')
        filter('');undo([]);redo([])
      }
      const options=menu?.startsWith('loaded:')?menu.split(':').slice(1,33).filter(Boolean).map(decode):undefined
      setVerbs(menu==='available'?null:options)
      update(rows);show(image);onDone?.()
    }catch(e){
      if(mounted.current)warn(e instanceof Error?e.message:'Preview failed.')
    }finally{if(mounted.current){wait(false);bump(i=>i+1)}}
  }
  function edit(p:Property,value:string){
    if(value===p.value)return
    void run('set',[p.name,value],()=>{undo([...past.slice(-49),{name:p.name,from:p.value,to:value}]);redo([])})
  }
  const prev=past.at(-1),next=future.at(-1)
  const changed=properties.filter(p=>baseline.current.has(p.name)&&baseline.current.get(p.name)!==p.value)
  const element=(target && /^[a-zA-Z_]\w*$/u.test(target)?'this.'+target:'control')+(group?'.'+group:'')
  const assignments=changed.filter(p=>!p.name.startsWith('Designer / ')).map(p=>{
    const quote=(s:string)=>JSON.stringify(s).replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
    return '    var property = System.ComponentModel.TypeDescriptor.GetProperties('+element+')['+quote(p.name)+']!;\n'+
      '    property.SetValue('+element+', property.Converter.ConvertFromInvariantString('+quote(p.value)+'));'
  }).map(body=>'{\n'+body+'\n}').join('\n')
  const patch=changed.filter(p=>/^[A-Za-z_][A-Za-z0-9_]*$/u.test(p.name)).map(p=>p.name+'="'+(p.value.startsWith('{')?'{}'+p.value:p.value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('\n','&#10;').replaceAll('\r','&#13;').replaceAll('\t','&#9;')+'"').join(' ')
  const design=JSON.stringify({type,...(target?{target}:{}),...(group?{group}:{}),properties:Object.fromEntries(changed.map(p=>[p.name,p.value]))},null,2)
  if(!window.desktopApi.codetasks.controlPreview)return null
  return <dialog open ref={frame} aria-label="Control designer" className="sx-live-frame"
    onCancel={e=>{e.preventDefault();focusDesigner(false)}}>
    <section className="sx-live-control" aria-label="Interactive designer">
    <header>
      {!png?<button type="button" disabled={busy} onClick={()=>void run('start',[type])}>Start live designer</button>:<>
        <button type="button" aria-pressed={expanded} onClick={()=>focusDesigner(!expanded)}>{expanded?'Exit focus':'Focus designer'}</button>
        <button disabled={busy} onClick={stop}>Stop designer</button>
        <button disabled={busy} onClick={()=>void run('refresh')}>Refresh control</button>
        <button disabled={busy||!prev} onClick={()=>prev&&void run('set',[prev.name,prev.from],()=>{undo(past.slice(0,-1));redo([...future,prev])})}>Undo property</button>
        <button disabled={busy||!next} onClick={()=>next&&void run('set',[next.name,next.to],()=>{redo(future.slice(0,-1));undo([...past,next])})}>Redo property</button>
        <NativeSelect aria-label="Control key" value={key} onChange={e=>setKey(e.target.value)}>
          {['Enter','Space','Escape','Up','Down','Left','Right','Tab','Home','End'].map(name=><option key={name}>{name}</option>)}
        </NativeSelect>
        <button disabled={busy} onClick={()=>void run('key',[key])}>Send key</button>
        <NativeSelect aria-label="Live scale" value={zoom} onChange={e=>scale(Number(e.target.value))}>
          {[50,75,100,150,200].map(n=><option key={n} value={n}>{n}%</option>)}
        </NativeSelect>
      </>}
      {busy&&<span role="status">Rendering…</span>}
    </header>
    {warning&&<p role="alert">{warning}</p>}
    {!png?<p>Runs this control's code on your PC. Only start for a project you trust.</p>:<>
      {verbs===null && <button disabled={busy} type="button" onClick={()=>void run('designer')}>Load project designer</button>}
      {propertiesOnly&&<p role="status">Using runtime properties. This control’s vendor designer is unavailable in this host.</p>}
      {verbs && verbs.length>0 && <section aria-label="Designer commands">
        <strong>Designer commands</strong>
        {verbs.map((label,index)=><button type="button" key={index} disabled={busy}
          onClick={()=>void run('verb',[String(index)],()=>{undo([]);redo([])})}>{commandLabel(label)}</button>)}
      </section>}
      {!!targets.length&&<label>Inspect control <NativeSelect aria-label="Inspect control" disabled={busy} value={target}
        onChange={e=>void run('target',[e.target.value])}>
        <option value="">Root · {type}</option>{targets.map(name=><option key={name} value={name}>{name}</option>)}
      </NativeSelect></label>}
      {(group||groups.length>0)&&<div className="sx-control-groups">
        {group&&<button type="button" disabled={busy} onClick={()=>void run('group',[group.split('.').slice(0,-1).join('.')])}>Back</button>}
        <label>Property group
          <NativeSelect aria-label="Property group" value="" disabled={busy||!groups.length||group.split('.').length>=5}
            onChange={e=>void run('group',[group?group+'.'+e.target.value:e.target.value])}>
            <option value="" disabled>{group||'Control properties'}</option>
            {groups.map(g=><option key={g} value={g}>{g}</option>)}
          </NativeSelect>
        </label>
        {group&&<button type="button" disabled={busy} onClick={()=>void run('group',[''])}>All properties</button>}
      </div>}
      <p>Click the live image to interact. Properties apply to this instance. Export changes before stopping or switching controls or groups.</p>
      <div className="sx-live-grid">
        <div><img alt={'Live '+type} src={'data:image/png;base64,'+png} style={{zoom:zoom/100}} onClick={e=>{
          const img=e.currentTarget,box=img.getBoundingClientRect()
          void run('click',[String(Math.floor((e.clientX-box.left)*img.naturalWidth/box.width)),String(Math.floor((e.clientY-box.top)*img.naturalHeight/box.height))])
        }}/></div>
        <div><input aria-label="Find property" placeholder="Filter properties…" value={query} onChange={e=>filter(e.target.value)}/>
          {properties.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())).map(p=><label key={p.name}>{p.name}
            {p.choices.length?<NativeSelect aria-label={p.name} value={p.value} disabled={busy} onChange={e=>edit(p,e.target.value)}>
              {p.choices.map(o=><option key={o}>{o}</option>)}</NativeSelect>:
              <input aria-label={p.name} key={revision} disabled={busy} defaultValue={p.value} maxLength={1024}
                onBlur={e=>edit(p,e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')e.currentTarget.value=p.value}}/>}
          </label>)}
        </div>
      </div>
      {!!changed.length&&<details><summary>Export edited properties</summary>
        <NativeSelect aria-label="Export format" value={format} onChange={e=>selectFormat(e.target.value)}>
          {task.includes(':WPF:')&&<option value="xaml">XAML attributes</option>}
          <option value="cs">C# assignments</option><option value="json">JSON</option>
        </NativeSelect>
        {format==='cs'&&<p>Check the field name before pasting inside a method. Designer-only properties are excluded.</p>}
        <textarea aria-label="Edited properties" readOnly value={format==='cs'?assignments:format==='xaml'?patch:design} rows={6}/>
      </details>}
    </>}
  </section>
  </dialog>
}
