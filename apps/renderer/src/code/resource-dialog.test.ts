import {describe,expect,it} from 'vitest'
import {dialogs,resourceLine,validBox} from './resource-dialog'

describe('Win32 dialog source offsets',()=>{
  const source=['IDD_QUOTE DIALOGEX 0, 0, 250, 120','CAPTION "Invoice"','BEGIN',
    '    LTEXT "Net, ""quoted""", IDC_STATIC,  5,12, 70, 14 ,WS_TABSTOP // keep',
    '    EDITTEXT 101,80, 12,100,12',
    '    CONTROL "Go", 102, "Button", WS_TABSTOP | BS_PUSHBUTTON, 12,20,40,11',
    '    CUSTOM_WIDGET ID, X, Y, W, H','END','200 DIALOG 0,0,11,10','{','}'].join('\r\n')
  it('separates multiple dialogs, quoted commas and styles',()=>{
    const result=dialogs(source)
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({caption:'Invoice',omitted:1})
    const [text,edit,custom]=result[0]!.widgets
    expect(text).toMatchObject({id:'IDC_STATIC',label:'Net, "quoted"',x:5})
    expect(source.slice(text!.title!.start,text!.title!.end)).toBe('"Net, ""quoted"""')
    expect(source.slice(text!.bounds.start,text!.bounds.end)).toBe('5,12, 70, 14')
    expect(edit!.title).toBeUndefined()
    expect(custom).toMatchObject({id:'102',label:'Go',x:12,width:40})
    expect(source.slice(result[0]!.end)).toMatch(/^END/u)
  })
  it('leaves incomplete blocks and unsupported expressions alone',()=>{
    expect(dialogs(source.split('END')[0]!)).toEqual([])
    expect(dialogs(source.replace('80, 12','WIDTH, 12'))[0]!.widgets).toHaveLength(2)
    expect(dialogs(source.replace('EDITTEXT 101','EDITTEXT 101,'))[0]!.widgets).toHaveLength(2)
  })
  it('generates valid numeric ids and cannot inject RC directives',()=>{
    const box={x:2,y:4,width:80,height:14}
    expect(validBox({...box,height:0})).toBe(false)
    expect(validBox({...box,x:1.3})).toBe(false)
    for(const id of ['0','65535','12\nEND','-2','IDC_FOO'])expect(resourceLine('LTEXT',id,box,'\n')).toBeUndefined()
    expect(resourceLine('EDITTEXT','103',box,'\r\n')).toBe('    EDITTEXT 103, 2, 4, 80, 14\r\n')
  })
})
