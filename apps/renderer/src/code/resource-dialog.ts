// A source-preserving subset of the Win32 dialog grammar. Coordinates are in
// dialog units, not screen pixels. Unknown directives and styles stay verbatim.
export type Box = {x:number;y:number;width:number;height:number}
type Span = {start:number;end:number}
export type Widget = Box & {id:string;kind:string;label:string;title?:Span;bounds:Span}
export type Dialog = {name:string;caption:string;width:number;height:number;widgets:Widget[];end:number;omitted:number}
export const resourceTools=['LTEXT','PUSHBUTTON','EDITTEXT','AUTOCHECKBOX','GROUPBOX','LISTBOX','COMBOBOX']
const blank=new Set(['EDITTEXT','LISTBOX','COMBOBOX','SCROLLBAR'])
const kinds=new Set([...resourceTools,'DEFPUSHBUTTON','RTEXT','CTEXT','CHECKBOX','RADIOBUTTON','AUTORADIOBUTTON','AUTO3STATE','STATE3','SCROLLBAR','CONTROL'])
const literal=/^"((?:[^"\\]|""|\\.)*)"$/u
const readText=(s:string)=>literal.exec(s)?.[1]?.replaceAll('""','"') ?? ''
export function validBox(box:Box) {
  return [box.x,box.y,box.width,box.height].every(n=>Number.isInteger(n)&&n>=0&&n<=4096) && box.width>0 && box.height>0
}
function parseWidget(line:string,offset:number):Widget|undefined{
  const match=/^(\s*)([A-Z0-9]+)\s+/iu.exec(line)
  if(!match)return
  const kind=match[2]!.toUpperCase()
  if(!kinds.has(kind))return
  const text=line.slice(match[0].length)
  const parts=[...text.matchAll(/(?:"(?:[^"\\]|""|\\.)*"|[^",\r\n])+/gu)]
  const hasText=!blank.has(kind)
  const first=kind==='CONTROL'?4:hasText?2:1
  if(parts.length<first+4 || parts.slice(0,first+4).map(p=>p[0]).join(',')!==text.slice(0,parts[first+3]!.index+parts[first+3]![0].length))return
  const id=parts[hasText?1:0]![0].trim()
  const title=parts[0]![0].trim()
  if(!/^(?:-?\d+|\w+)$/u.test(id) || (hasText&&!literal.test(title)))return
  const values=parts.slice(first,first+4).map(p=>p[0].trim())
  if(!values.every(v=>/^\d{1,4}$/u.test(v)))return
  const box={x:Number(values[0]),y:Number(values[1]),width:Number(values[2]),height:Number(values[3])}
  if(!validBox(box))return
  const base=offset+match[0].length
  const a=parts[first]!, b=parts[first+3]!
  const start=base+parts[0]![0].indexOf(title)
  return {...box,id,kind,label:hasText?readText(title):'',
    ...(hasText && !title.includes('\\') ? {title:{start,end:start+title.length}}:{}),
    bounds:{start:base+a.index+a[0].indexOf(values[0]!),end:base+b.index+b[0].trimEnd().length}}
}
export function dialogs(source:string){
  const result:Dialog[]=[]
  if(source.length>1_048_576 || source.includes('/*'))return result
  let dialog:Dialog|undefined, body=false
  for(const hit of source.matchAll(/[^\r\n]+/gu)){
    const line=hit[0]
    const header=/^\s*(\w+)\s+DIALOG(?:EX)?\s+(?:DISCARDABLE\s+)?-?\d+\s*,\s*-?\d+\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:\/\/.*)?$/iu.exec(line)
    if(header){
      body=false
      dialog={name:header[1]!,width:Number(header[2]),height:Number(header[3]),caption:'',widgets:[],end:0,omitted:0}
      if (!validBox({...dialog,x:0,y:0}))dialog=undefined
      continue
    }
    if(!dialog || /^\s*(?:\/\/.*)?$/u.test(line))continue
    if(!body) {
      if(/^\s*(?:BEGIN|\{)\s*$/iu.test(line))body=true
      if(/^\s*CAPTION\s+/iu.test(line))dialog.caption=readText(line.replace(/^\s*CAPTION\s+/iu,'').trim())
    }else if(/^\s*(?:END|\})\s*(?:\/\/.*)?$/iu.test(line)){
      dialog.end=hit.index
      result.push(dialog)
      if(result.length===128)break
      dialog=undefined
    }else{
      const widget=parseWidget(line,hit.index)
      if(widget && dialog.widgets.length<1000)dialog.widgets.push(widget)
      else dialog.omitted++
    }
  }
  return result
}
export function resourceLine(kind:string,id:string,box:Box,eol:string){
  if(!resourceTools.includes(kind)|| !/^[1-9]\d{0,4}$/u.test(id)||Number(id)>65534||!validBox(box))return
  const prefix=blank.has(kind)?'':'"'+(kind==='PUSHBUTTON'?'Button':'Text')+'", '
  return '    '+kind+' '+prefix+id+', '+[box.x,box.y,box.width,box.height].join(', ')+eol
}
