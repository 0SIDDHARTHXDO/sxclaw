import { NativeSelect } from '../primitives/Select'
import {useEffect,useMemo,useState} from 'react'
import type {editor} from 'monaco-editor'
import {dialogs,resourceLine,resourceTools,validBox,type Widget,type Box} from './resource-dialog'

export function ResourceLayout({model}:{model:editor.ITextModel}){
  const [source,update]=useState(model.getValue())
  const [index,select]=useState(0)
  const [selected,pick]=useState(-1)
  const [kind,choose]=useState('PUSHBUTTON')
  const [drag,track]=useState<{pointer:number;index:number;startX:number;startY:number;resize:boolean;version:number;box:Box}>()
  const [id,identify]=useState('')
  useEffect(()=>{
    const sub=model.onDidChangeContent(()=>{update(model.getValue()); pick(-1); track(undefined)})
    return ()=>sub.dispose()
  },[model])
  const all=useMemo(()=>dialogs(source),[source])
  const dialog=all[index] ?? all[0]
  if (!dialog)return <p role="status">Open an RC file with a literal DIALOG or DIALOGEX definition to preview it.</p>
  function apply(edits:{start:number;end:number;text:string}[]){
    if(model.isDisposed()||model.getValue()!==source)return
    model.pushStackElement()
    model.pushEditOperations([],edits.map(e=>{
      const a=model.getPositionAt(e.start),b=model.getPositionAt(e.end)
      return {range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},text:e.text}
    }),()=>null)
    model.pushStackElement()
  }
  function setBounds(w:Widget,box:Box,index:number) {
    if(!validBox(box) || (w.x===box.x && w.y===box.y && w.width===box.width && w.height===box.height))return
    apply([{...w.bounds,text:[box.x,box.y,box.width,box.height].join(', ')}])
    pick(index)
  }
  function adjust(w:Widget,dx:number,dy:number,resize:boolean):Box {
    const clamp=(value:number,min:number)=>Math.max(min,Math.min(4096,value))
    return resize ? {...w,width:clamp(w.width+dx,1),height:clamp(w.height+dy,1)}
      : {...w,x:clamp(w.x+dx,0),y:clamp(w.y+dy,0)}
  }
  function move(event:React.PointerEvent<HTMLButtonElement>,finish:boolean) {
    if(!drag || event.pointerId!==drag.pointer || model.getVersionId()!==drag.version)return
    const widget=dialog?.widgets[drag.index]
    if(!widget)return
    const snap=event.shiftKey?4:1
    const delta=(distance:number)=>Math.round(distance/(2*snap))*snap
    const box=adjust(widget,delta(event.clientX-drag.startX),delta(event.clientY-drag.startY),drag.resize)
    if(!finish){track({...drag,box});return}
    track(undefined)
    setBounds(widget,box,drag.index)
  }
  const item=dialog.widgets[selected]
  const insert=resourceLine(kind,id,{x:dialog.width>=76?8:0,y:dialog.height>=23?8:0,width:Math.min(dialog.width,68),height:Math.min(dialog.height,15)},model.getEOL())
  const duplicate=dialog.widgets.some(row=>row.id===id)
  return <section className="ide-form-layout sx-resource" aria-label="Windows dialog layout">
    <header><strong>Dialog</strong>
      <NativeSelect aria-label="Dialog resource" value={all.indexOf(dialog)} onChange={e=>{select(Number(e.target.value));pick(-1)}}>
        {all.map((entry,i)=><option key={i} value={i}>{entry.name} · {entry.caption}</option>)}
      </NativeSelect>
      <span>{dialog.width} × {dialog.height} dialog units · Approximate scale</span>
    </header>
    <details className="sx-design-tools">
      <summary>Add control</summary>
      <form onSubmit={e=>{
        e.preventDefault()
        if(!insert || duplicate)return
        apply([{start:dialog.end,end:dialog.end,text:insert}])
        pick(dialog.widgets.length)
        identify('')
        e.currentTarget.closest('details')?.removeAttribute('open')
      }}>
        <label>Type<NativeSelect aria-label="Control type" value={kind} onChange={e=>choose(e.target.value)}>
          {resourceTools.map(option=><option key={option}>{option}</option>)}
        </NativeSelect></label>
        <label>Control ID<input type="number" min="1" max="65534" value={id} onChange={e=>identify(e.target.value)}/></label>
        <button type="submit" disabled={!insert||duplicate||dialog.widgets.length>=1000}>Insert control</button>
        {duplicate&&<span role="alert">This ID is already used.</span>}
      </form>
    </details>
    <span className="sx-rc-hint">Drag to move · Corner to resize · Arrow keys to nudge · Alt + arrows to resize</span>
    <div className="sx-rc-scroll">
      <div className="sx-rc-page" style={{width:dialog.width*2,height:dialog.height*2}}>
        {dialog.widgets.map((w,i)=>{
          const box=drag?.index===i?drag.box:w
          return <button key={i} type="button" data-kind={w.kind} aria-pressed={i===selected}
            title={w.kind+' · '+w.id} style={{left:box.x*2,top:box.y*2,width:box.width*2,height:box.height*2}}
            aria-label={w.kind+' '+w.id} onClick={()=>pick(i)}
            onPointerDown={e=>{
              if(e.button!==0 || drag)return
              e.currentTarget.setPointerCapture(e.pointerId)
              pick(i)
              track({pointer:e.pointerId,index:i,startX:e.clientX,startY:e.clientY,
                resize:e.target!==e.currentTarget,version:model.getVersionId(),box:w})
            }}
            onPointerMove={e=>move(e,false)} onPointerUp={e=>move(e,true)}
            onPointerCancel={()=>track(undefined)} onLostPointerCapture={()=>track(undefined)}
            onKeyDown={e=>{
              if(e.key==='Escape'){track(undefined);return}
              if(drag || !['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return
              e.preventDefault()
              e.stopPropagation()
              const dx=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0
              const dy=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0
              const step=e.shiftKey?4:1
              setBounds(w,adjust(w,dx*step,dy*step,e.altKey),i)
            }}>{w.label}{i===selected && <span className="sx-rc-corner" aria-hidden="true"/>}</button>
        })}
      </div>
    </div>
    <div className="sx-design-tools">
      <NativeSelect aria-label="Selected control" value={selected} onChange={e=>pick(Number(e.target.value))}>
        <option value={-1}>Select a control</option>
        {dialog.widgets.map((w,i)=><option key={i} value={i}>{w.id} · {w.kind}</option>)}
      </NativeSelect>
      {item && <WidgetEditor key={item.bounds.start+'-'+model.getVersionId()} item={item} apply={apply}/>}
      {dialog.omitted>0 && <p role="status">{dialog.omitted} lines use unsupported syntax. They remain in the source.</p>}
    </div>
  </section>
}

function WidgetEditor({item,apply}:{item:Widget;apply:(edits:{start:number;end:number;text:string}[])=>void}){
  const [box,change]=useState<Box>({x:item.x,y:item.y,width:item.width,height:item.height})
  const [caption,rename]=useState(item.label)
  const valid=validBox(box) && (!item.title || !/[\\\r\n]/u.test(caption))
  return <form onSubmit={event=>{
    event.preventDefault()
    if(!valid)return
    const edits=[{...item.bounds,text:[box.x,box.y,box.width,box.height].join(', ')}]
    if(item.title && item.label!==caption)edits.push({...item.title,text:'"'+caption.replaceAll('"','""')+'"'})
    apply(edits)
  }}>
    {item.title && <label>Caption<input value={caption} maxLength={240} onChange={e=>rename(e.target.value)}/></label>}
    {(['x','y','width','height'] as const).map(key=><label key={key}>{key}
      <input type="number" required value={box[key]} min={key==='width'||key==='height'?1:0} max={4096}
        onChange={e=>change({...box,[key]:Number(e.target.value)})}/>
    </label>)}
    <button type="submit" disabled={!valid}>Apply to RC</button>
  </form>
}
