import {expect,it} from 'vitest'
import {parseControls} from './CompiledControls'
import {readFormLayout} from './WinFormsLayout'
import {counterSession} from './runtime-counters'

it('retains namespace-qualified WinForms controls without evaluating project code',()=>{
  const source=['this.meter = new global::Company.Examples.Meter();',
    'this.meter.Location = new System.Drawing.Point(10, 23);',
    'this.meter.Size = new System.Drawing.Size(111, 33);',
    'this.Controls.Add(this.meter);'].join('\n')
  expect(readFormLayout(source)).toMatchObject([{name:'meter',kind:'Meter',x:10,y:23,width:111,height:33}])
})
it('retains a control capture error and rejects foreign or invalid images',()=>{
  const row=[btoa('Company.Meter'),'',btoa('No constructor')]
  const read=(controls:string[][])=>parseControls(JSON.stringify({controls}))
  expect(read([row])?.controls[0]).toEqual({name:'Company.Meter',png:'',error:'No constructor'})
  expect(read([['','data:image/png;base64,fake','']])).toBeNull()
  expect(read([['','iVBORw0KGgo=','']])).toBeNull()
  expect(read([['','https://example.invalid','']])).toBeNull()
  expect(read(Array(33).fill(row))).toBeNull()
})
it('keeps heap snapshots taken in the same millisecond in acquisition order',()=>{
  const Events=[0,4096,0].map(value=>({value,name:'Heap live bytes',provider:'Native Windows',timestamp:'2026-12-13T00:00:00Z'}))
  const result=counterSession(JSON.stringify({Events,Limited:true}))
  expect(result.limited).toBe(true)
  expect(result.series[0]!.points.map(p=>p.value)).toEqual([0,4096,0])
})
