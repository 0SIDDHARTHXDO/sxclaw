import { NativeSelect } from '../primitives/Select'
import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { editor } from 'monaco-editor'

export const isAndroidLayout=(path:string)=> /(?:^|[\\/])res[\\/]layout(?:-[\w-]+)?[\\/][\w.]+\.xml$/iu.test(path)
const ns='http://schemas.android.com/apk/res/android'
const attr=(node:Element,key:string)=>node.getAttributeNS(ns,key)??''
const dimension=(value:string)=>{
  if(value==='match_parent'||value==='fill_parent') return '100%'
  if(value==='wrap_content') return 'fit-content'
  return /^\d{1,4}(?:dp|sp|px)$/u.test(value) ? Math.min(2048,parseInt(value,10)) : undefined
}
const color=(value:string)=> /^#[\da-f]{6}$/iu.test(value) ? value : undefined
const screens=[
  {label:'Phone',width:360,height:640},
  {label:'Large phone',width:412,height:892},
  {label:'Tablet',width:800,height:1280}
]
const fields=['text','layout_width','layout_height','padding','orientation','background','textColor','textSize',
  'layout_margin','paddingStart','paddingEnd','layout_marginStart','layout_marginEnd','layout_weight','gravity','visibility','hint','contentDescription']
const patterns:Record<string,string>={
  orientation:'vertical|horizontal',visibility:'visible|gone|invisible',
  layout_width:'match_parent|wrap_content|fill_parent|[0-9]{1,4}(dp|px)',
  layout_height:'match_parent|wrap_content|fill_parent|[0-9]{1,4}(dp|px)',
  layout_weight:'[0-9]+([.][0-9]+)?'
}
const units=(s:string)=>/^[0-9]{1,4}(?:dp|px)$/u.test(s)?dimension(s):undefined
const xmlEscape=(value:string)=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll("'",'&apos;')

function parse(source:string) {
  if(source.length>400000||/<!DOCTYPE|<!ENTITY|<!\[CDATA/iu.test(source)) return null
  const doc=new DOMParser().parseFromString(source,'application/xml')
  if(doc.querySelector('parsererror')) return null
  const nodes=Array.from(doc.querySelectorAll('*'))
  if(!nodes.length||nodes.length>180) return null
  // Match the original opening tags, including multiline quoted attributes.
  const tags=Array.from(source.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<([\w.$:-]+)(?:[^<>"']|"[^"]*"|'[^']*')*>/gu)).filter(hit=>hit[1])
  if(nodes.length!==tags.length || nodes.some((n,i)=>n.tagName!==tags[i]?.[1])) return null
  return {nodes,tags}
}

export function AndroidLayout({model,path}:{model:editor.ITextModel;path:string}):React.JSX.Element {
  const [source,setSource]=useState(()=>model.getValue())
  const [selected,select]=useState(0)
  const [wide,setWide]=useState(false)
  const [screen,chooseScreen]=useState('0')
  const [rtl,setRtl]=useState(false)
  const [typeScale,setTypeScale]=useState(100)
  const [canvasZoom,setCanvasZoom]=useState(100)
  const [night,setNight]=useState(false)
  const [native,setNative]=useState(false)
  const [mode, setMode] = useState('current')
  const project = mode!=='current'
  const useBuffer = mode==='overlay'
  const [styleName, setStyleName] = useState('')
  const layoutName = path.split(/[\\/]/u).at(-1)!.replace(/\.xml$/iu,'')
  const [zoom, setZoom] = useState('fit')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [snapshot, setSnapshot] = useState<{ image: string, name: string } | null>(null)
  useEffect(() => { setSnapshot(null); setNotice('') }, [source, wide, night, model, mode, styleName,native])
  async function renderOnAndroid() {
    if (busy) return
    setBusy(true)
    setNotice('')
    const version = model.getVersionId()
    try {
      const status = await window.desktopApi.codeandroid.virtualStatus()
      if (!status.ok) throw new Error(status.error.message)
      const phones = status.data.emulators.filter(e => e.embedded && e.phase === 'running' && e.serial)
      const phone = phones[0]
      if (!phone?.serial || phones.length !== 1) throw new Error('Open one running phone in Android → Open in IDE, then try again.')
      if (model.isDisposed() || model.getVersionId() !== version) return
      const result = await window.desktopApi.codeandroid.interact({
        ...(project ? {compiled:{layout:layoutName,theme:styleName.trim(),useBuffer,native}} : {}),
        action: 'layout', xml: project && !useBuffer ? '<View/>' : source, wide, night, serial: phone.serial, avd: phone.avd
      })
      if (!result.ok) throw new Error(result.error.message)
      if (model.isDisposed() || model.getVersionId() !== version) return
      setZoom('fit')
      setSnapshot({ image: 'data:image/png;base64,' + result.data.base64, name: phone.avd + (useBuffer ? ' · Editor XML + Debug APK' : project ? ' · Debug APK' : '') })
    } catch (error) {
      if (!model.isDisposed() && model.getVersionId() === version) {
        setNotice(error instanceof Error ? error.message : 'Android preview failed.')
      }
    } finally { setBusy(false) }
  }
  useEffect(()=>{
    setSource(model.getValue());select(0)
    const sub=model.onDidChangeContent(()=>setSource(model.getValue()))
    return ()=>sub.dispose()
  },[model])
  const parsed=useMemo(()=>parse(source),[source])
  if(!parsed) return <div className="sx-layout-error">Use well-formed layout XML with at most 180 views. DTDs and CDATA require the source editor.</div>
  const {nodes,tags}=parsed
  const index=nodes[selected]?selected:0
  const active=nodes[index]!
  const tag=tags[index]!
  function update(key:string,value:string) {
    if(model.isDisposed() || model.getValue()!==source || !fields.includes(key)) return
    const original=tag[0]
    // Inspect each complete quoted attribute, never text inside another value.
    const hit=Array.from(original.matchAll(/([\w.:-]+)\s*=\s*("[^"]*"|'[^']*')/gu)).find(m=>m[1]==='android:'+key)
    const quoteStart=hit ? hit.index+hit[0].length-hit[2]!.length : 0
    const start=tag.index+(hit ? quoteStart+1 : original.length-(original.endsWith('/>')?2:1))
    const end=hit ? start+hit[2]!.length-2 : start
    const a=model.getPositionAt(start),b=model.getPositionAt(end)
    const text=hit ? xmlEscape(value) : ' android:'+key+'="'+xmlEscape(value)+'"'
    model.pushStackElement()
    model.pushEditOperations([], [{range:{startLineNumber:a.lineNumber,startColumn:a.column,endLineNumber:b.lineNumber,endColumn:b.column},text}],()=>null)
    model.pushStackElement()
  }
  function render(node:Element):React.JSX.Element {
    const id=nodes.indexOf(node)
    const read=(key:string)=>attr(node,key)
    const horizontal=node.tagName==='HorizontalScrollView'||(node.tagName==='LinearLayout' && read('orientation')!=='vertical')
    const gravity=read('gravity').split('|')
    const weight=Number(read('layout_weight'))
    const font=dimension(read('textSize'))
    const style:CSSProperties={
      width:dimension(read('layout_width')),height:dimension(read('layout_height')),
      flexDirection:horizontal?'row':'column',flexGrow:Number.isFinite(weight)&&weight>0?Math.min(weight,100):0,
      alignItems:gravity.includes('center')||gravity.includes(horizontal?'center_vertical':'center_horizontal')?'center':'flex-start',
      justifyContent:gravity.includes('center')||gravity.includes(horizontal?'center_horizontal':'center_vertical')?'center':'flex-start',
      padding:units(read('padding')),margin:units(read('layout_margin')),
      paddingInlineStart:units(read('paddingStart'))??units(read('padding')),
      paddingInlineEnd:units(read('paddingEnd'))??units(read('padding')),
      marginInlineStart:units(read('layout_marginStart'))??units(read('layout_margin')),
      marginInlineEnd:units(read('layout_marginEnd'))??units(read('layout_margin')),
      fontSize:typeof font==='number'?font*(read('textSize').endsWith('sp')?typeScale/100:1):14*typeScale/100,
      backgroundColor:color(read('background')),color:color(read('textColor')),
      display:read('visibility')==='gone'?'none':'flex',opacity:read('visibility')==='invisible' ? 0.25 : 1
    }
    const caption=read('text')||read('hint')||read('contentDescription')||(!node.children.length?node.tagName:'')
    return <div key={id} data-kind={node.tagName} title={read('id')||node.tagName} data-selected={id===index}
      className="sx-layout-widget" style={style} onClick={e=>{e.stopPropagation();select(id)}}>
      {caption}{Array.from(node.children).map(render)}
    </div>
  }
  return <section aria-label="Android layout editor" className="sx-layout">
    <header><strong>XML layout</strong>
      <button type="button" disabled={busy} aria-pressed={wide} onClick={()=>setWide(!wide)}>{wide?'Landscape':'Portrait'}</button>
      <button type="button" disabled={busy} aria-pressed={night} onClick={()=>setNight(!night)}>{night?'Night':'Day'}</button>
      {!snapshot && <NativeSelect aria-label="Layout source" disabled={busy} value={mode}
        onChange={event=>{setMode(event.target.value); setNative(false)}}>
        <option value="current">Current XML</option>
        <option value="overlay">Editor XML + Debug APK</option>
        <option value="compiled">Debug APK</option>
      </NativeSelect>}
      {project && !snapshot && <label title="Include trusted JNI libraries for the emulator CPU">
        <input type="checkbox" checked={native} disabled={busy} onChange={e=>setNative(e.target.checked)}/> Native libraries
      </label>}
      {project && !snapshot && <input disabled={busy} aria-label="Project theme" placeholder="Theme (optional)" maxLength={128}
        value={styleName} onChange={event=>setStyleName(event.target.value)} />}
      <button type="button" disabled={busy} onClick={() => snapshot ? setSnapshot(null) : void renderOnAndroid()}>
        {snapshot ? 'Back to design' : busy ? 'Rendering…' : 'Render on emulator'}
      </button>
      {snapshot && <NativeSelect aria-label="Preview zoom" value={zoom} onChange={e => setZoom(e.target.value)}>
        <option value="fit">Fit</option>
        <option value="50">50%</option>
        <option value="100">100%</option>
      </NativeSelect>}
      <span role="status">{snapshot ? 'Android · ' + snapshot.name : useBuffer ? 'Preview unsaved XML with existing IDs and resources. Rebuild for new IDs or code.' : project ? 'Choose a trusted build for @layout/' + layoutName + '. Rebuild to preview edits.' : 'Design estimate · Device size, text scale and RTL affect this canvas only.'}</span>
    </header>
    {notice && <div role="alert" className="sx-layout-notice">{notice}</div>}
    {snapshot ? <div className="sx-layout-result" data-scale={zoom} tabIndex={0}>
      <img src={snapshot.image} alt={'Android layout rendered by ' + snapshot.name} />
    </div> :
    <div className="sx-layout-body">
      <div className="sx-device-design">
        <div role="group" aria-label="Design estimates" className="sx-android-devices">
          <NativeSelect aria-label="Design device" value={screen} onChange={e=>chooseScreen(e.target.value)}>
            {screens.map((s,i)=><option key={s.label} value={i}>{s.label}</option>)}
            <option value="all">Compare sizes</option>
          </NativeSelect>
          <NativeSelect aria-label="Design zoom" value={canvasZoom} onChange={e=>setCanvasZoom(Number(e.target.value))}>
            {[25,50,75,100,150].map(n=><option key={n} value={n}>{n}%</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Font scale" value={typeScale} onChange={e=>setTypeScale(Number(e.target.value))}>
            {[85,100,130,150,200].map(n=><option key={n} value={n}>Text {n}%</option>)}
          </NativeSelect>
          <button type="button" aria-pressed={rtl} onClick={()=>setRtl(!rtl)}>RTL</button>
        </div>
        <div className="sx-layout-canvas" tabIndex={0}>
          {screens.map(({label,width,height},i)=>{
            if(screen!=='all'&&Number(screen)!==i)return null
            const w=wide?height:width,h=wide?width:height
            return <figure key={label}>
              <figcaption>{label} · {w} × {h} dp</figcaption>
              <div className="sx-android-screen" data-night={night} dir={rtl?'rtl':'ltr'}
                style={{width:w,height:h,zoom:canvasZoom/100}}>{render(nodes[0]!)}</div>
            </figure>
          })}
        </div>
      </div>
      <div className="sx-layout-fields">
        <label>Selected view<NativeSelect aria-label="Selected view" value={index} onChange={e=>select(Number(e.target.value))}>
          {nodes.map((n,i)=><option key={i} value={i}>{i+1}. {n.tagName} {attr(n,'id').split('/').at(-1)}</option>)}
        </NativeSelect></label>
        {active.lookupNamespaceURI('android')!==ns ? <p>Declare the Android namespace before editing properties.</p> :
          fields.filter(key=>key!=='orientation'||active.tagName==='LinearLayout').map(key=>
          <form key={key+index+source.length+attr(active,key)} onSubmit={e=>{
            e.preventDefault()
            update(key,String(new FormData(e.currentTarget).get('value')??''))
          }}>
            <label>{key.replaceAll('_',' ')}<input aria-label={'Android '+key} name="value" defaultValue={attr(active,key)} maxLength={256}
              required={key!=='text'} pattern={patterns[key]}/></label>
            <button type="submit" aria-label={'Apply '+key}>Apply</button>
          </form>)}
      </div>
    </div>}
  </section>
}
