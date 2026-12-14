import { expect, it } from 'vitest'
import { sxTools, sxCards, formsTools, gunaTools, kryptonTools, insertWinControl, insertXamlControl } from './layout-insert'
import { readFormLayout, chartValues } from './WinFormsLayout'

const source = ['partial class Invoice {','  private void InitializeComponent() {',
  '    var label1 = "old";','    this.ResumeLayout(false);','  }','}'].join('\r\n')

it('adds a single named field with one matching initialization, preserving original lines',()=>{
  const edit=insertWinControl(source,'Label','this',23,46)!
  expect(edit.name).toBe('label2')
  const changed=edit.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),source)
  expect(changed).toContain('var label1 = "old";')
  expect(changed).not.toMatch(/(?<!\r)\n/u)
  expect(readFormLayout(changed)).toMatchObject([{name:'label2',x:23,y:46,caption:'Label'}])
})
it('declines ambiguous methods, unsafe names, comments and invalid coordinates',()=>{
  for (const text of [source+source,'/*'+source+'*/',source.replace('ResumeLayout','Other')]) {
    expect(insertWinControl(text,'Label','this',0,0)).toBeUndefined()
  }
  expect(insertWinControl(source,'Label','a.b',0,0)).toBeUndefined()
  expect(insertWinControl(source,'Button','this',0,4097)).toBeUndefined()
  expect(insertWinControl(source,'Invoke','this',0,1)).toBeUndefined()
})
it('inserts nested Guna controls into fresh forms without a ResumeLayout call',()=>{
  let form='partial class Stock {\n  private void InitializeComponent() {\n    Text = "Stock";\n  }\n}'
  for(const [kind,parent] of [['Guna2Panel','this'],['Guna2Button','guna2Panel1']] as const){
    const edit=insertWinControl(form,kind,parent,16,12)!
    form=edit.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),form)
  }
  expect(form).toContain('this.guna2Panel1.Controls.Add(this.guna2Button1);')
  expect(form).toContain('new Guna.UI2.WinForms.Guna2Button();')
  expect(insertWinControl(form.replace('Text = "Stock";','return;'),'Label','this',1,1)).toBeUndefined()
})
it('expands an empty grid without modifying existing properties',()=>{
  const xml='<Grid Margin="3"/>'
  const result=insertXamlControl(xml,'TextBox',{name:'Grid',tag:'Grid',index:xml.length-2,close:xml.length},3,2)!
  expect(result.edits[0]!.text).toContain('Grid.Row="3" Grid.Column="2"')
  expect(result.edits[0]!.text.endsWith('</Grid>')).toBe(true)
})

it('keeps WinForms method documentation and attributes together',()=>{
  const attrs='  /// Initialize controls\r\n  [System.Diagnostics.DebuggerStepThrough]\r\n'
  const program=source.replace('  private void',attrs+'  private void')
  const edit=insertWinControl(program,'Button','this',10,30)!
  const result=edit.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),program)
  expect(result).toContain(attrs+'  private void')
  expect(result.indexOf('private System.Windows.Forms.Button')).toBeLessThan(result.indexOf(attrs))
})

it('round-trips every toolbox entry through a nested panel and preserves relative coordinates',()=>{
  const insert=(text:string,name:string,parent:string)=>{
    const proposal=insertWinControl(text,name,parent,12,16)!
    return proposal.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),text)
  }
  const panel=insert(source,'Panel','this')
  const kinds=[...sxTools,...formsTools,...gunaTools,...kryptonTools]
  expect(new Set(kinds).size).toBe(kinds.length)
  for(const kind of kinds){
    const result=readFormLayout(insert(panel,kind,'panel1'))
    expect(result.find(c=>c.parent==='panel1')).toMatchObject({kind,left:24,top:32,x:12,y:16})
  }
})

it('allows only explicitly chosen simple qualified control names',()=>{
  for(const t of ['System.Form()','Other;Call.Class','Name','Acme..Control','A.B<>','a.b() //']){
    expect(insertWinControl(source,t,'this',0,0,[t])).toBeUndefined()
  }
  expect(insertWinControl(source,'Shop.Tile','this',0,0)).toBeUndefined()
  const change=insertWinControl(source,'Shop.Tile','this',0,0,['Shop.Tile'])!
  expect(change.edits[1]?.text).toContain('new global::Shop.Tile()')
})

it('generates free controls with qualified types and only edits literal designer settings',()=>{
  for(const name of sxTools){
    const next=insertWinControl(source,name,'this',12,22)!
    const text=next.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),source)
    expect(text).toContain('new global::SXCLAW.UI.'+name+'();')
    const item=readFormLayout(text)[0]!
    expect(item.kind).toBe(name)
    if(name==='SxSwitch')expect(item.checked?.enabled).toBe(false)
    if(name==='SxRing'){
      expect(item.gauge?.value).toBe(65)
      expect(item.motion?.enabled).toBe(true)
      expect(item.accent?.hex).toBe('#4257d9')
      expect(readFormLayout(text.replace('Value = 65','Value = Compute()'))[0]?.gauge).toBeUndefined()
      expect(readFormLayout(text.replace('Motion = true;', 'Motion = true;\n    this.sxRing1.Motion = false;'))[0]?.motion).toBeUndefined()
      expect(readFormLayout(text.replace('66, 87, 217','256, 87, 217'))[0]?.accent).toBeUndefined()
    }
  }
  expect(insertWinControl(source,'SxButton();Danger','this',0,0)).toBeUndefined()
})

it('edits literal chart values and leaves computed or repeated assignments alone',()=>{
  for(const name of ['SxBars','SxTrend','SxHeatmap','SxDonut']){
    const next=insertWinControl(source,name,'this',25,45)!
    const text=next.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),source)
    const literal=readFormLayout(text)[0]!.series!
    expect(literal.values).toEqual([])
    const array=text.slice(literal.start,literal.end).replace('{ }','{ 0, 5, 1 }')
    const updated=text.slice(0,literal.start)+array+text.slice(literal.end)
    expect(readFormLayout(updated)[0]?.series?.values).toEqual([0,5,1])
    expect(readFormLayout(updated.replace(array,'GetValues()'))[0]?.series).toBeUndefined()
    expect(readFormLayout(updated.replace(array,array+';\n    this.'+next.name+'.Samples = '+array))[0]?.series).toBeUndefined()
  }
})
it('rejects invalid or excessively large chart inputs',()=>{
  for(const bad of ['3,,-2','1,','0.1','2147483648','-1','2;Run()',Array(129).fill('2').join(',')])
    expect(chartValues(bad,'SxBars')).toBeNull()
  expect(chartValues(' -1.5, 3, 4 ','SxTrend')).toEqual([-1.5,3,4])
})

it('inserts and repeats each card with unique children in a single pair of edits',()=>{
  let text=source
  for(const name of [...sxCards,...sxCards]){
    const card=insertWinControl(text,name,'this',10,10)!
    expect(card.edits).toHaveLength(2)
    text=card.edits.reverse().reduce((s,e)=>s.slice(0,e.start)+e.text+s.slice(e.end),text)
    const children=readFormLayout(text).filter(c=>c.parent===card.name)
    expect(children.length).toBeGreaterThanOrEqual(2)
    if(name==='Activity card')expect(children.find(c=>c.kind==='SxBars')?.series?.values.length).toBe(12)
  }
  expect(readFormLayout(text).filter(c=>c.kind==='SxCard')).toHaveLength(8)
})
