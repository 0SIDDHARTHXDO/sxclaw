export type Insert = { start:number; end:number; text:string }
export type Container = {name:string; index:number; close?:number; tag?:string}
export const formsTools = ['Button','Label','TextBox','CheckBox','RadioButton','ComboBox','ListBox','Panel','GroupBox','ProgressBar','NumericUpDown',
  'DateTimePicker','MonthCalendar','CheckedListBox','PictureBox','MaskedTextBox','RichTextBox','LinkLabel','ListView','TreeView','TrackBar','DataGridView','FlowLayoutPanel','TableLayoutPanel','DomainUpDown','HScrollBar','VScrollBar','PropertyGrid']
export const kryptonTools=['KryptonButton','KryptonTextBox','KryptonLabel','KryptonCheckBox','KryptonRadioButton','KryptonComboBox','KryptonListBox','KryptonNumericUpDown','KryptonDateTimePicker','KryptonPanel','KryptonDataGridView','KryptonProgressBar','KryptonTrackBar','KryptonRichTextBox','KryptonMaskedTextBox']
export const sxControls:Record<string,[number,number,string]> = {
  SxButton:[144,40,'Continue'], SxSwitch:[156,34,'Notifications'], SxCard:[280,168,''],
  SxBadge:[104,28,'Active'], SxMeter:[210,12,''], SxRing:[96,96,''], SxSlider:[210,32,''],
  SxSteps:[224,28,''], SxTrend:[264,106,''], SxGrid:[320,160,''],
  SxSearch:[220,36,''], SxNumber:[136,24,''], SxDate:[190,24,''], SxSelect:[172,24,''],
  SxMemo:[260,108,'Notes'], SxChecklist:[200,116,''], SxList:[200,116,''], SxTree:[216,152,''],
  SxSegments:[240,36,'Day|Week|Month'], SxRating:[152,32,''], SxArc:[140,88,''],
  SxBars:[240,112,''], SxDonut:[132,132,''], SxHeatmap:[240,112,''],
  SxSpinner:[36,36,''], SxSkeleton:[208,14,''], SxPulse:[108,28,'Live'],
  SxAvatar:[44,44,'Alex Chen'], SxAlert:[264,42,'Your changes are saved'], SxDivider:[220,20,'Details'],
  SxPager:[190,34,''], SxReportGrid:[580,300,''], SxCalendar:[246,170,''], SxMask:[160,24,''],
  SxChoice:[126,34,'Option'], SxInspector:[300,310,''], SxBanner:[320,56,'Overview'],
  SxMarquee:[244,10,''], SxRange:[240,44,''], SxTimeline:[200,128,'Request|Review|Approve|Ship'],
  SxSheet:[560,280,''], SxPivot:[580,320,''], SxReportDesigner:[640,340,''], SxScheduler:[560,240,''],
  SxGradientPanel:[300,160,''], SxColorPicker:[130,36,'']
}
export const sxTools=Object.keys(sxControls)
export const sxGauges=['SxMeter','SxRing','SxSlider','SxSteps','SxRating','SxArc','SxTimeline']
const animated=[...sxGauges,'SxGradientPanel','SxButton','SxSwitch','SxSegments','SxBars','SxDonut','SxHeatmap','SxSpinner','SxSkeleton','SxPulse','SxRange','SxMarquee']
const accented=[...animated,'SxTrend','SxAvatar','SxAlert','SxDivider','SxChoice','SxBanner']
export const containers=['SxCard','SxGradientPanel','GroupBox','Panel','FlowLayoutPanel','TableLayoutPanel','Guna2Panel','Guna2GroupBox','KryptonPanel']
export const gunaTools=['Guna2Button','Guna2TextBox','Guna2HtmlLabel','Guna2Panel','Guna2GroupBox','Guna2CheckBox','Guna2RadioButton','Guna2ToggleSwitch','Guna2ComboBox','Guna2ProgressBar','Guna2NumericUpDown','Guna2DateTimePicker','Guna2DataGridView','Guna2PictureBox','Guna2TrackBar']
export const wpfTools = ['Button','TextBlock','TextBox','Label','CheckBox','RadioButton','StackPanel','Grid']

function identifier(source:string,kind:string) {
  const prefix = kind[0]!.toLowerCase()+kind.slice(1)
  const taken = new Set(source.match(/\b[A-Za-z_]\w*/gu))
  for (let n=1;n<10000;n++) if (!taken.has(prefix+n)) return prefix+n
  throw Error('Choose a smaller form.')
}

// Custom types are explicitly chosen in the current designer. Only allow
// dotted CLR names, never expressions, constructor arguments or aliases.
export function validControlType(name:string) {
  return name.length<=180 && /^(?:[A-Za-z_]\w*\.){1,14}[A-Za-z_]\w*$/u.test(name)
}

// Presets are ordinary, independently editable controls. The two insertions
// (fields and initialization) share an undo boundary with the entire card.
type CardChild = [string,number,number,number[]?]
const cards = new Map<string,CardChild[]>([
  ['Activity card',[['SxPulse',16,10],['SxBars',20,44,[8,15,10,20,17,26,22,31,25,38,28,41]]]],
  ['Progress card',[['SxRing',18,16],['SxBadge',142,24],['SxPulse',142,66],['SxMeter',20,134]]],
  ['Filter card',[['SxSegments',20,16],['SxSearch',20,66],['SxSwitch',20,114]]],
  ['Schedule card',[['SxDivider',20,16],['SxDate',20,48],['SxButton',20,100]]]
])
export const sxCards=Array.from(cards.keys())

// Limit insertion to a single, conventional designer routine. Do not reprint
// the file or disturb resource references, event handlers and generated regions.
export function insertWinControl(source:string, kind:string, parent:string, x:number, y:number, custom:readonly string[] = []):{name:string;edits:Insert[]}|undefined {
  const children=cards.get(kind)
  if(children){
    const card=insertWinControl(source,'SxCard',parent,x,y)
    if(!card)return
    // Plan each child against the expanded form so numbering remains unique.
    for(const [child,left,top,samples] of children){
      const [field,init]=card.edits
      if(!field||!init)return
      const expanded=source.slice(0,field.start)+field.text+source.slice(field.start,init.start)+init.text+source.slice(init.start)
      const change=insertWinControl(expanded,child,card.name,left,top)
      const [declaration,setup]=change?.edits??[]
      if(!declaration||!setup)return
      field.text+=declaration.text
      init.text+=samples?setup.text.replace('new int[] { }','new int[] { '+samples.join(', ')+' }'):setup.text
    }
    return card
  }
  const external=custom.includes(kind)&&validControlType(kind)
  const sx=sxTools.includes(kind)?sxControls[kind]:undefined
  const guna=gunaTools.includes(kind)
  const krypton=kryptonTools.includes(kind)
  if ((!external && !sx && !guna && !krypton && !formsTools.includes(kind)) || !/^(?:this|[A-Za-z_]\w*)$/u.test(parent) || source.length>512000) return
  if (![x,y].every(v=>Number.isInteger(v) && v>=0 && v<=4096)) return
  const routines=[...source.matchAll(/^([ \t]*)(?:private\s+)?void\s+InitializeComponent\s*\(\s*\)\s*\{/gmu)]
  const ends=[...source.matchAll(/^([ \t]*)(?:this\.)?ResumeLayout\s*\(\s*(?:true|false)?\s*\)\s*;/gmu)]
  if (routines.length!==1 || ends.length>1) return
  const start=routines[0]!
  const body=start.index+start[0].length
  const close=/^([ \t]*)\}[ \t]*\r?$/mu.exec(source.slice(body))
  if(!close)return
  const finish=body+close.index
  if(!ends.length){
    // Fresh templates may contain simple property assignments and generated
    // control additions. Never append after arbitrary calls or control flow.
    for(const raw of source.slice(body,finish).split(/\r?\n/u)){
      const line=raw.trim()
      if(!line || line.startsWith('//'))continue
      if(/^(?:this\.)?\w+\.Samples\s*=\s*new (?:int|double)\[\] \{[ \d.,-]*\};$/u.test(line))continue
      if(/[{}]|\bResumeLayout\b/u.test(line))return
      if(/^(?:this\.)?(?:\w+\.)*\w+\s*=\s*[^;]+;$/u.test(line))continue
      if(/^(?:this\.)?(?:\w+\.)?Controls\.Add\((?:this\.)?\w+\);$/u.test(line))continue
      if(!/^(?:this\.)?SuspendLayout\(\);$/u.test(line))return
    }
  }
  const end=ends[0]??{index:finish,1:start[1]+'    '}
  if(start.index>=end.index||end.index>finish)return
  // Do not insert into commented, quoted or conditional code.
  if (/\/\*|@"|"""|^\s*#(?:if|else|elif|endif)\b/mu.test(source) || /\n\s*\}\s*\n\s*(?:public|private|protected|internal|void)\b/u.test(source.slice(start.index,end.index))) return
  // Preserve the method's documentation and attribute target. Reject complex
  // multi-line attribute lists rather than attaching them to a different member.
  let fieldAt=start.index
  const before=source.slice(0,start.index).split('\n')
  for(let i=before.length-2;i>=0;i--){
    const line=before[i]!.trim()
    if(line.endsWith(']') && !line.startsWith('['))return
    if(line && !line.startsWith('//') && !(line.startsWith('[')&&line.endsWith(']')))break
    fieldAt-=before[i]!.length+1
  }
  const name=identifier(source,external?'custom'+kind.split('.').at(-1)!:kind)
  const type=external?'global::'+kind:(sx?'global::SXCLAW.UI.':guna?'Guna.UI2.WinForms.':krypton?'Krypton.Toolkit.':'System.Windows.Forms.')+kind
  const target=parent==='this' ? 'this' : 'this.'+parent
  const block=/(?:Panel|GroupBox|ListBox|DataGridView|PictureBox|ListView|TreeView|PropertyGrid|MonthCalendar|RichTextBox)$/u.test(kind)
  const lines = [
    'this.'+name+' = new '+type+'();',
    'this.'+name+'.Name = "'+name+'";',
    'this.'+name+'.Location = new System.Drawing.Point('+x+', '+y+');',
    'this.'+name+'.Size = new System.Drawing.Size('+(sx?sx[0]+', '+sx[1]:block?'200, 110':guna||krypton?'152, 34':'112, 28')+');'
  ]
  if(sx){
    if(sx[2])lines.push('this.'+name+'.Text = "'+sx[2]+'";')
    if(['SxBars','SxDonut','SxHeatmap','SxTrend'].includes(kind)){
      const element=kind==='SxTrend'?'double':'int'
      lines.push('this.'+name+'.Samples = new '+element+'[] { };')
    }
    if(sxGauges.includes(kind))lines.push('this.'+name+'.Value = 65;')
    if(kind==='SxSwitch'||kind==='SxChoice')lines.push('this.'+name+'.Checked = false;')
    if(accented.includes(kind)){
      const accent=kind==='SxButton'||kind==='SxSwitch'?'BackColor':'ForeColor'
      lines.push('this.'+name+'.'+accent+' = System.Drawing.Color.FromArgb(66, 87, 217);')
      if(animated.includes(kind))lines.push('this.'+name+'.Motion = true;')
    }
    if(!sx[2])lines.push('this.'+name+'.AccessibleName = "'+kind.slice(2)+'";')
  }else if (!external && /(?:Button|Label|CheckBox|GroupBox)$/u.test(kind)) lines.push('this.'+name+'.Text = "'+kind+'";')
  if(guna && ['Guna2Button','Guna2TextBox','Guna2Panel'].includes(kind))lines.push('this.'+name+'.BorderRadius = 6;')
  lines.push(target+'.Controls.Add(this.'+name+');')
  const eol=source.includes('\r\n')?'\r\n':'\n'
  return {name, edits:[
    {start:fieldAt,end:fieldAt,text:start[1]+'private '+type+' '+name+';'+eol},
    {start:end.index,end:end.index,text:lines.map(line=>end[1]+line+eol).join('')}
  ]}
}

// Align XML tokens with the parser's elements. Omit templates and resource
// dictionaries, which have their own namescopes and visual trees.
export function panelTargets(source:string):Container[] {
  if(source.length>512000 || /<!DOCTYPE/iu.test(source))return []
  const doc=new DOMParser().parseFromString(source,'application/xml')
  if(doc.querySelector('parsererror'))return []
  const elements=doc.getElementsByTagName('*')
  const panels:Container[]=[]
  const stack:{tag:string;active:boolean;panel?:Container}[]=[]
  let i=0
  for (const hit of source.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([^!?/\s>]+)(?:[^"'<>]|"[^"]*"|'[^']*')*>/gu)){
    const tag=hit[2]
    if(!tag)continue
    if(hit[1]){
      const entry=stack.pop()
      if(!entry || entry.tag!==tag)return []
      if(entry.panel)entry.panel.index=hit.index
      continue
    }
    const el=elements[i++]
    if(!el || i>5000 || tag!==el.tagName)return []
    const active=(stack.at(-1)?.active ?? true) && el.namespaceURI==='http://schemas.microsoft.com/winfx/2006/xaml/presentation' &&
      ['Window','Page','UserControl','Border','StackPanel','Grid'].includes(tag)
    const empty=hit[0].endsWith('/>')
    let panel:Container|undefined
    if(active && (tag==='StackPanel' || tag==='Grid')){
      const label=el.getAttribute('x:Name') || el.getAttribute('Name')
      panel={name:tag+' · '+(label || String(panels.length+1)),index:hit.index,tag}
      if(empty) {panel.index=hit.index+hit[0].length-2;panel.close=panel.index+2}
      panels.push(panel)
    }
    if(!empty)stack.push({tag,active,...(panel?{panel}:{})})
  }
  return stack.length || i!==elements.length ? [] : panels
}

export function insertXamlControl(source:string,kind:string,panel:Container,row:number,column:number){
  if(!wpfTools.includes(kind) || !panel.tag || ![row,column].every(v=>Number.isInteger(v)&&v>=0&&v<=127)) return
  const name=identifier(source,kind)
  const grid=panel.tag==='Grid'?' Grid.Row="'+row+'" Grid.Column="'+column+'"':''
  const caption=kind==='TextBlock' || kind==='TextBox'?' Text="'+kind+'"': ['Grid','StackPanel'].includes(kind)?'':' Content="'+kind+'"'
  const child='<'+kind+' Name="'+name+'"'+grid+' Margin="4"'+caption+' />'
  const indent=source.slice(source.lastIndexOf('\n',panel.index)+1,panel.index).match(/^[ \t]*/u)![0]
  const eol=source.includes('\r\n')?'\r\n':'\n'
  const text=panel.close!==undefined
    ? '>'+eol+indent+'  '+child+eol+indent+'</'+panel.tag+'>'
    : '  '+child+eol+indent
  return {name,edits:[{start:panel.index,end:panel.close??panel.index,text}]}
}
