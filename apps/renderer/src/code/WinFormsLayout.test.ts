import { expect, test } from 'vitest'
import {arrangeControls,readFormLayout} from './WinFormsLayout'
import {readEvaluation} from './ProjectEvaluation'
const source = [
  'this.P = new System.Windows.Forms.Panel();',
  'this.P.Location = new System.Drawing.Point(50, 40);',
  'this.B = new Button();',
  'this.B.Location = new Point(3, 12);',
  'this.B.Size = new Size(123, 42);',
  'this.P.Controls.Add(this.B);',
  'this.Controls.Add(this.P);'
].join('\r\n')
test('resolves nested coordinates and exact editable literals',()=>{
  const items=readFormLayout(source)
  expect(items[1]).toMatchObject({left:53,top:52,width:123,height:42,parent:'P',x:3,y:12})
  const loc=items[1]!.location!
  expect(source.slice(loc.start,loc.end)).toBe('3, 12')
  expect(readFormLayout(source.replace('this.Controls.Add(this.P)','this.P.Controls.Add(this.P)'))).toEqual([])
  expect(readFormLayout(source+'\nControls.Add(B);').map(c=>c.name)).toEqual(['P'])
})
test('evaluated references report package and imported property values',()=>{
  expect(readEvaluation('banner\n{"Properties":{"MSBuildProjectName":"Forms"},"Items":{"PackageReference":[{"Identity":"UI","Version":"3"}]}}')?.references).toEqual([{name:'UI',version:'3',kind:'Package'}])
  expect(readEvaluation('output truncated')).toBeNull()
})

test('resolves multiline AddRange fields and rejects dynamic or duplicate ownership', () => {
  const range = 'this.P.Controls.AddRange(new global::System.Windows.Forms.Control[] {\n this.B,\n });'
  const grouped = source.replace('this.P.Controls.Add(this.B);', range)
  expect(readFormLayout(grouped).find(item => item.name === 'B')).toMatchObject({parent:'P', left:53, top:52})
  expect(readFormLayout(grouped.replace(' this.B,', ' Make(this.B),')).map(item => item.name)).toEqual(['P'])
  expect(readFormLayout(grouped + '\nControls.AddRange(new[] { B });').map(item => item.name)).toEqual(['P'])
})

test('group layout uses the first sibling as reference and distributes without moving endpoints',()=>{
  const [parent,child]=readFormLayout(source)
  const a=child!,b={...a,name:'second',x:175,y:40,width:80},c={...a,name:'third',x:361}
  expect(arrangeControls([a,b],'left')[0]?.values.x).toBe(3)
  expect(arrangeControls([a,b],'width')[0]?.values.width).toBe(123)
  expect(arrangeControls([a,b],'bottom')[0]?.values.y).toBe(12)
  const spaced=arrangeControls([c,a,b],'horizontal')
  expect(spaced).toHaveLength(1)
  expect(spaced[0]?.values.x).toBe(204)
  expect(arrangeControls([a,parent!],'left')).toEqual([])
  expect(arrangeControls([b,a],'right')[0]?.values.x).toBe(132)
  expect(arrangeControls([a,{...b,x:15},{...c,x:20}],'horizontal')).toEqual([])
})

import { clientSize, resizeLayout } from './form-resize'
const docked = [
  'this.ClientSize = new System.Drawing.Size(320, 200);',
  'body = new Panel();','body.Dock = DockStyle.Fill;','body.Size = new Size(320, 170);',
  'bar = new Panel();','bar.Size = new Size(320, 30);','bar.Dock = System.Windows.Forms.DockStyle.Top;',
  'ok = new Button();','ok.Location = new Point(220, 120);','ok.Size = new Size(70, 30);',
  'ok.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;',
  'body.Controls.Add(ok);', 'Controls.Add(body);', 'Controls.Add(bar);'
].join('\n')

test('Form resize uses reverse sibling order and nested parent dimensions without changing source bounds',()=>{
  const items=readFormLayout(docked)
  const size=clientSize(docked)!
  expect(size).toEqual({width:320,height:200})
  const resized=resizeLayout(items,size,{width:450,height:240})
  expect(resized.find(c=>c.name==='bar')).toMatchObject({top:0,width:450,height:30})
  expect(resized.find(c=>c.name==='body')).toMatchObject({top:30,width:450,height:210})
  expect(resized.find(c=>c.name==='ok')).toMatchObject({left:350,top:190,width:70})
  expect(items.find(c=>c.name==='ok')).toMatchObject({left:220,top:120,width:70})
})
test('combines AddRange and Add ordering, four anchors, and an empty selection of edges',()=>{
  const text=docked.replace('Controls.Add(body);','Controls.AddRange(new[] { body });')
  const base=clientSize(text)!
  const resized=(anchor:string)=>resizeLayout(readFormLayout(text.replace('AnchorStyles.Bottom | AnchorStyles.Right;',anchor+';')),
    base,{width:350,height:240}).find(c=>c.name==='ok')
  expect(resized('AnchorStyles.None')).toMatchObject({left:235,top:170})
  expect(resized('AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Right | AnchorStyles.Left')).toMatchObject({width:100,height:70})
  expect(clientSize(text+'\nClientSize = new Size(80, 60);')).toBeNull()
  expect(clientSize('ClientSize = GetSize();')).toBeNull()
})
