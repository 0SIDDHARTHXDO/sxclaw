import {describe,expect,it} from 'vitest'
import {parseExamples, checkExamples} from './code-examples'
import {exampleCalls,exampleRelationships,repairArgumentLists,replaceFailedFunctions} from './code-example-repair'

const check = (message:string, source:string) => checkExamples({
  spec:parseExamples(message)!,source
},new AbortController().signal)

describe('user examples',()=>{
  it('rechecks unwrapped functions, position swaps and explicit collection selection in isolation', async () => {
    const prompt = 'sample.cjs examples module.exports = []\n01 First item or null [[[["","x"]],""],[[[]],null]]\n02 Last item or null [[[[1,false]],false],[[[]],null]]\n03 Ratio [[[3,9],3],[[4,8],2]]'
    const spec = parseExamples(prompt)!
    const signal = new AbortController().signal
    const result = await repairArgumentLists(spec, 'module.exports=[x=>x.length, () => x=>x[0], () => (b,a)=>b/a]', new Set([0,1,2]), signal)
    expect(result?.count).toBe(3)
    expect(await check(prompt, result!.content)).toEqual({passed:6, failed:[]})
    expect(result!.content).not.toContain('"x"')
  })
  it('leaves ambiguous selections, filtered requests and contradictory examples alone', async () => {
    const spec = parseExamples('demo.cjs examples module.exports = []\n01 First even item [[[[4,5]],4],[[[]],null]]\n02 Last item [[[[1,2]],1],[[[]],null]]\n03 First item [[[[3]],3],[[[]],null]]\n04 Compute a statistic [[[[1,2]],1],[[[]],null]]')!
    expect(await repairArgumentLists(spec,'module.exports=[x=>0,x=>0,x=>0,x=>0]',new Set([0,1,2,3]),new AbortController().signal)).toBeUndefined()
  })
  it('accepts unique positional corrections and declines ambiguous ones',async()=>{
    const spec=parseExamples('math.cjs examples module.exports = []\n01 Difference [[[4,2],2],[[1,3],-2]]\n02 Select [[[1,2,2],2],[[3,4,4],4]]')!
    const result=await repairArgumentLists(spec,'module.exports=[(a, b)=>b-a,(x,y,z)=>x]',new Set([0,1]),new AbortController().signal)
    expect(result).toEqual({count:1,content:'module.exports=[(b, a)=>b-a,(x,y,z)=>x]'})
  })
  it('only reports collection relationships supported by every example',()=>{
    const spec=parseExamples('demo.cjs examples module.exports = []\n01 End [[[["a","b"]],"b"],[[[]],null]]\n02 Mixed [[[[2,4]],4],[[[8,3]],8]]')!
    expect(exampleRelationships(spec)).toContain('last element')
    expect(exampleRelationships(spec)).not.toContain('Function 2')
  })
  it('keeps a failing implementation unchanged when a signature change alone does not fix it',async()=>{
    const spec=parseExamples('math.cjs examples module.exports = []\n01 Sum [[[1,2],3],[[3,4],7]]\n02 Count [[[[1,2]],2],[[[]],0]]')!
    expect(exampleCalls(spec)).toContain('f([1,2]) should return 2')
    const result=await repairArgumentLists(spec,'module.exports=[([a,b])=>a-b,([v])=>v.length]',new Set([0,1]),new AbortController().signal)
    expect(result).toEqual({count:1,content:'module.exports=[([a,b])=>a-b,(v)=>v.length]'})
  })
  it('blocks unrelated edits and extra statements in a function correction',()=>{
    const source='module.exports=[x=>x,x=>2]'
    const start=source.indexOf('x=>x')
    const repair={source,description:'',edits:[{number:1,start,end:start+4}]}
    for(const code of ['x=>0, x=>3','x=>0); (x=>0','async x=>0','x=>x; extra()']){
      expect(replaceFailedFunctions(repair,[{number:1,code}])).toBeUndefined()
    }
    expect(replaceFailedFunctions(repair,[{number:2,code:'x=>4'}])).toBeUndefined()
    expect(replaceFailedFunctions(repair,[{number:1,code:'x=>x+1'}])).toBe('module.exports=[x=>x+1,x=>2]')
  })
  it('accepts a standalone CommonJS function and keeps examples independent',async()=>{
    const prompt='Implement sum in lib/sum.js\nExamples: [[[4,6],10],[[1,2],3]]'
    const source='let calls=0; module.exports=(a,b)=>a+b+calls++'
    expect(await check(prompt,source)).toEqual({passed:2,failed:[]})
  })
  it('separates example data from target paths and maps indexed examples to functions',async()=>{
    const prompt='For Node.js edit helpers.cjs as module.exports = [ ... ] with examples\n01 Capitalize [[["abc.js"],"ABC.JS"]]\n02 Double [[[5],10],[[3],6]]'
    expect(parseExamples(prompt)?.path).toBe('helpers.cjs')
    expect(await check(prompt,'module.exports=[s=>s.toUpperCase(), n=>n+5]')).toEqual({
      passed:2,failed:[{ordinal:3,index:1,reason:'wrong return value'}]
    })
  })
  it('flags input mutation, ignores object key order and rejects non-JSON results',async()=>{
    const prompt='Edit x.js\nExample: [[[1]],{"id":1,"qty":0}]'
    expect((await check(prompt,'module.exports=a=>({qty:0,id:a[0]})')).passed).toBe(1)
    expect((await check(prompt,'module.exports=a=>({qty:0,id:a.pop()})')).failed[0]?.reason).toBe('mutated input')
    expect((await check('x.js\nExample: [[],null]','module.exports=()=>NaN')).passed).toBe(0)
  })
  it('does not grant host capabilities or let loops run indefinitely',async()=>{
    const prompt='Edit sandbox.js\nExample: [[],true]'
    const source='module.exports=()=>[typeof process,typeof require,typeof fetch,typeof window].every(x=>x==="undefined")'
    expect((await check(prompt,source)).passed).toBe(1)
    expect((await check(prompt,'module.exports=()=>{while(true){}}')).failed[0]?.reason).toBe('time limit')
    expect((await check(prompt,'module.exports=()=>{throw new Error("private data")}')).failed).toEqual([{index:0,ordinal:1,reason:'exception'}])
  })
  it('declines ambiguous, malformed, oversized, or disabled examples',()=>{
    for(const p of ['x.js and y.js','../abc.js','x.ts','x.js skip checks',''])
      expect(parseExamples(p+'\nExample: [[1],2]')).toBeUndefined()
    expect(parseExamples('x.js\nExample: invalid')).toBeUndefined()
    expect(parseExamples('x.js examples module.exports = []\n02 Unordered [[[2],3]]')).toBeUndefined()
    expect(parseExamples('x.js\nExample: [[1],2]\n'.repeat(257))).toBeUndefined()
  })
})
