import { test, expect } from 'vitest'
import { refactor, selectionActions, type Transform } from './ts-refactor'

const transform = (action:Transform,source:string,selection='',path='src/view.ts') => {
  const start=source.indexOf(selection)
  const edits=refactor({action,path,source,start,end:start+selection.length,tabSize:2,spaces:true})
  return edits.reverse().reduce((s,{span,newText}) => s.slice(0,span.start)+newText+s.slice(span.start+span.length),source)
}
test('extracts expressions using actual TypeScript services',()=>{
  const source='function price(n: number) {\r\n  return n * 2;\r\n}\r\n'
  expect(transform('constant',source,'n * 2')).toMatch(/const \w+\s*=\s*n \* 2/)
  expect(transform('function',source,'n * 2')).toMatch(/function \w+\(n: number\).*[\s\S]+function /)
  expect(transform('constant','let x = 2 + 3;','2 + 3','src/app.js')).toContain('const ')
  expect(()=>transform('function',source)).toThrow('Select code')
  expect(()=>transform('constant',source,'n','a.d.ts')).toThrow()
})
test('sort preserves unused imports and organize removes them',()=>{
  const source="import {z} from 'z';\nimport {a} from 'a';\nconsole.log(a)\n"
  expect(transform('sort',source)).toMatch(/from 'a'[\s\S]+from 'z'/)
  expect(transform('imports',source)).not.toContain("from 'z'")
})

test('offers compiler-selected scopes, including a type extraction and an interface conversion',()=>{
  const source='export function greet(person: {name: string; id: number}) { return person.name }'
  const start=source.indexOf('{')
  const actions=selectionActions({action:'function',source,path:'greet.ts',start,end:source.indexOf('}')+1,tabSize:2,spaces:true})
  expect(actions.map(item=>item.title).join(' ')).toMatch(/type alias/i)
  expect(actions.map(item=>item.title).join(' ')).toMatch(/interface/i)
  expect(actions.every(item=>item.edits.length>0)).toBe(true)
})
