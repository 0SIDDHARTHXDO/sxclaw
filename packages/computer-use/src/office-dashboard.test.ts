import { expect,it } from 'vitest'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeWorkbook,readWorkbook,collectFormulas } from './spreadsheet'
import { buildDeckFromWorkbook } from './documents'

it('builds a 5000-row workbook, reopens its generated formulas and verifies the deck', async()=>{
  const records=Array.from({length:5000},(_,n)=>['Region '+(n%5+1),100+n%300,25+n%80])
  const data={name:"Q1's sales",headerRow:true,rows:[['Region','Revenue','Costs'],...records]}
  const bytes=writeWorkbook([data],true)
  const parsed=readWorkbook(bytes)
  expect(parsed.problems).toEqual([])
  expect(parsed.sheets[1]?.rowCount).toBe(5001)
  const formulas=collectFormulas(parsed)
  expect(formulas).toHaveLength(10)
  expect(formulas.find(f=>f.address==='D2')?.formula).toContain("SUM('Q1''s sales'!B2:B5001)")
  const deck=buildDeckFromWorkbook(bytes,{title:'Quarterly sales • Sample',author:'SXCLAW',headlineColumns:['Revenue','Costs']},'sales.xlsx')
  expect(deck.digest.sheets).toHaveLength(1)
  expect(deck.digest.sheets[0]?.dataRowCount).toBe(5000)
  expect(deck.digest.columns.map(x=>x.name)).toEqual(['Revenue','Costs'])
  expect(deck.verification.passed,JSON.stringify(deck.verification.checks)).toBe(true)
  if(process.env.SXCLAW_OFFICE_SAMPLE){
    await writeFile(join(process.env.SXCLAW_OFFICE_SAMPLE,'sales.xlsx'),bytes)
    await writeFile(join(process.env.SXCLAW_OFFICE_SAMPLE,'sales.pptx'),deck.bytes)
  }
},30000)

it('isolates generated expressions from supplied text and rejects invalid source references',()=>{
  const data={name:'Dashboard',rows:[['=1+1',3]]}
  const result=readWorkbook(writeWorkbook([data],true))
  expect(result.sheetNames).toEqual(['Dashboard 2','Dashboard'])
  expect(collectFormulas(result)).toHaveLength(5)
  for(const name of ['[external]','dAsHbOard',"unclosed'"]) expect(()=>writeWorkbook([data,{...data,name}],true)).toThrow('worksheet names')
  expect(()=>writeWorkbook([{name:'Labels',rows:[['=1+2']]}],true)).toThrow('numeric')
})
