import {test,expect} from 'vitest'
import {watchScalar} from './managed-watch'
import {exportDriver} from './rdc-import'
const watch=(text:string)=>watchScalar(text,[{name:'balance',value:'9007199254740993'},{name:'final',value:'True'}])
test('calculates from managed locals without precision loss',()=>{
  expect(watch('balance-9007199254740992+2*3')).toBe('7')
  expect(watch('-(1+2)/2')).toBe('-1')
  expect(watch('balance>2 == final')).toBe('true')
  expect(watch('!final')).toBe('false')
})
test('rejects unsupported expressions, effects and errors',()=>{
  for(const text of ['balance++','Process.Start(1)','balance = 1','balance/0','balance * balance','true+1','(1','1+2)', '1+'.repeat(90)+'2'])
    expect(()=>watch(text)).toThrow()
})
test('validates XML before invoking the external converter',()=>{
  const xml='<rdc><header><driver id="4">D3D12</driver></header></rdc>'
  expect(exportDriver(xml)).toBe('D3D12')
  for(const invalid of ['<svg/>',xml+'<!ENTITY x>',xml+'\0',xml.replace('D3D12','Unknown')])
    expect(()=>exportDriver(invalid)).toThrow()
})

test('indexes only the captured elements and never executes an indexer',()=>{
  const sample=[{name:'fees[0]',value:'3'},{name:'fees.Length',value:'1'}]
  expect(watchScalar('fees[0] + fees.Length',sample)).toBe('4')
  for(const input of ['fees[1]','fees[0+0]','fees[call()]'])expect(()=>watchScalar(input,sample)).toThrow()
})

test('uses C# logical precedence and skips unavailable operands without executing code',()=>{
  expect(watch('final && (balance & 0xff) == 1')).toBe('true')
  expect(watch('1 < 2 || 5 / 0 == 1')).toBe('true')
  expect(watch('!final && missing[0] > 0 || final')).toBe('true')
  expect(watch('(4 | 2) ^ 3')).toBe('5')
  for(const text of ['true && missing', '1 && true', 'true || Run()', 'false && ()', 'true || (1 + )'])expect(()=>watch(text)).toThrow()
})
