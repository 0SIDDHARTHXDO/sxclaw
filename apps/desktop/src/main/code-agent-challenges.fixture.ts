// Isolated Node repair tasks. The adapter supplies a reference patch only in
// regression tests. External editors get the prompt and examples, never the patch.
type Challenge = readonly [title: string, solution: string, ...cases: readonly [unknown[], unknown][]]
export const challenges: readonly Challenge[] = [
  ['Cap registrations at the remaining capacity', '(requested,remaining)=>Math.min(requested,Math.max(0,remaining))', [[8,3],3], [[3,-1],0], [[1,5],1]],
  ['Count waiting teams beyond available seats', '(n,seats)=>Math.max(0,n-seats)', [[42,40],2], [[8,10],0]],
  ['Split students into groups, rounding up', '(n,size)=>Math.ceil(n/size)', [[13,4],4], [[12,4],3]],
  ['Return distinct school IDs in first-seen order', 'ids=>[...new Set(ids)]', [[[3,2,3]], [3,2]], [[[]],[]]],
  ['Give the next waitlist ID or null when empty', 'ids=>ids[0]??null', [[[0,2]],0], [[[]],null]],
  ['Sum line items in cents by price and quantity', 'rows=>rows.reduce((sum,[p,n])=>sum+p*n,0)', [[[[100,3],[25,2]]],350], [[[]],0]],
  ['Round the discounted cents to the nearest integer', '(c,p)=>Math.round(c*(100-p)/100)', [[105,10],95], [[125,100],0]],
  ['Count stock below its reorder threshold', '(items,min)=>items.filter(n=>n<min).length', [[[1,2,0],2],2], [[[3],3],0]],
  ['Convert cents to a signed string with two decimal places', 'n=>(n/100).toFixed(2)', [[5],'0.05'], [[-125],'-1.25']],
  ['Charge shipping only below the free shipping threshold', '(amount,min,fee)=>amount>=min?0:fee', [[500,500,20],0], [[50,100,10],10]],
  ['Normalize display names to single spaces', 's=>s.trim().replace(/\\s+/g," ")', [['  Ada   Ray '],'Ada Ray'], [['  '],'']],
  ['Normalize email case and whitespace', 's=>s.trim().toLowerCase()', [[' User@EXAMPLE.ORG '],'user@example.org'], [['a@b.io'],'a@b.io']],
  ['Return a case-insensitive file extension without the dot', 's=>s.lastIndexOf(".")>0?s.split(".").pop().toLowerCase():""', [['x.test.TS'],'ts'], [['.env'],''], [['README'],'']],
  ['Count Unicode code points', 's=>Array.from(s).length', [['a😀'],2], [[''],0]],
  ['Double interior quotes and enclose the CSV field in quotes', "s=>'\"'+s.replaceAll('\"','\"\"')+'\"'", [['a"b'],'"a""b"'], [['a,b'],'"a,b"']],
  ['Convert seconds to total minutes and two-digit seconds', 'n=>Math.floor(n/60)+":"+String(n%60).padStart(2,"0")', [[125],'2:05'], [[3600],'60:00']],
  ['Find whole days between two UTC dates', '(a,b)=>(Date.parse(b)-Date.parse(a))/86400000', [['2024-02-28','2024-03-01'],2], [['2025-02-28','2025-03-01'],1]],
  ['Check Gregorian leap years', 'y=>y%4===0&&(y%100!==0||y%400===0)', [[1900],false], [[2000],true], [[2024],true]],
  ['Use a half-open interval for a time slot', '(t,a,b)=>t>=a&&t<b', [[9,9,11],true], [[11,9,11],false]],
  ['Find overlap duration of two intervals', '(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c))', [[1,6,4,8],2], [[0,2,3,4],0]],
  ['Return median of numeric samples or null', 'xs=>{const a=[...xs].sort((x,y)=>x-y),n=a.length;return n?(a[(n-1)>>1]+a[n>>1])/2:null}', [[[10,2,3]],3], [[[3,2]],2.5], [[[]],null]],
  ['Return numeric max or null', 'xs=>xs.length?Math.max(...xs):null', [[[-2,-9]],-2], [[[]],null]],
  ['Calculate percentage rounded to integer with zero denominator fallback', '(n,d)=>d?Math.round(n*100/d):0', [[2,3],67], [[1,0],0]],
  ['Compute the cumulative sum series', 'xs=>{let n=0;return xs.map(x=>n+=x)}', [[[3,-1,2]],[3,2,4]], [[[]],[]]],
  ['Find the first index of a negative reading', 'xs=>xs.findIndex(n=>n<0)', [[[0,-1]],1], [[[2]],-1]],
  ['Slice one-based pages', '(xs,p,n)=>xs.slice((p-1)*n,p*n)', [[[1,2,3],2,2],[3]], [[[1],3,1],[]]],
  ['Return the next page or null at the end', '(p,n,total)=>p*n<total?p+1:null', [[2,10,21],3], [[2,10,20],null]],
  ['Encode a single URL path segment', 's=>encodeURIComponent(s)', [['a/b c'],'a%2Fb%20c'], [['#'],'%23']],
  ['Read repeated q parameters preserving order', 's=>new URLSearchParams(s).getAll("q")', [['?q=a+b&q=c'],['a b','c']], [['?page=4'],[]]],
  ['Identify retryable server errors and rate limits', 'n=>n===429||(n>=500&&n<600)', [[429],true], [[400],false], [[503],true], [[600],false]],
  ['Convert file bytes to ceiling KiB', 'n=>Math.ceil(n/1024)', [[1025],2], [[0],0]],
  ['Normalize Windows slashes in relative module names', 's=>s.replaceAll("\\\\","/")', [['src\\x.ts'],'src/x.ts'], [['a/b'],'a/b']],
  ['Deduplicate tags ignoring case and return sorted lowercase names', 'xs=>[...new Set(xs.map(x=>x.toLowerCase()))].sort()', [[['Z','a','z']],['a','z']], [[[]],[]]],
  ['Return a filename after the last slash', 's=>s.split("/").at(-1)', [['src/a.js'],'a.js'], [['a'],'a']],
  ['Sort numbers in descending order', 'xs=>[...xs].sort((a,b)=>b-a)', [[[2,10,1]],[10,2,1]], [[[-4,0]],[0,-4]]],
  ['Return active record IDs preserving order', 'xs=>xs.filter(x=>x.active).map(x=>x.id)', [[[{id:1,active:false},{id:2,active:true}]],[2]], [[[]],[]]],
  ['Find a record by strict ID or null', '(xs,id)=>xs.find(x=>x.id===id)??null', [[[{id:0}],0],{id:0}], [[[{id:2}],"2"],null]],
  ['Sum scores per team ID', 'rows=>rows.reduce((a,[k,v])=>({...a,[k]:(a[k]??0)+v}),{})', [[[["x",1],["x",4],["b",3]]],{x:5,b:3}], [[[]],{}]],
  ['Drop only null values while preserving zero, false and empty text', 'xs=>xs.filter(x=>x!==null)', [[[false,0,null,""]],[false,0,""]], [[[null]],[]]],
  ['Merge settings with defined overrides including false', '(a,b)=>({...a,...b})', [[{a:1,b:true},{b:false}],{a:1,b:false}], [[{x:1},{}],{x:1}]],
  ['Clamp a level to the inclusive range', '(n,a,b)=>Math.min(b,Math.max(a,n))', [[-3,0,5],0], [[11,2,10],10], [[5,1,8],5]],
  ['Count complete rows before a partial row', '(n,size)=>Math.floor(n/size)', [[13,4],3], [[2,4],0]],
  ['Return Manhattan distance between grid points', '([x,y],[a,b])=>Math.abs(x-a)+Math.abs(y-b)', [[[1,2],[4,-1]],6], [[[0,0],[0,0]],0]],
  ['Wrap negative and positive indexes into a list', '(i,n)=>(i%n+n)%n', [[-1,4],3], [[9,4],1]],
  ['Return the bounding range of readings, zero for empty', 'xs=>xs.length?Math.max(...xs)-Math.min(...xs):0', [[[-2,7,1]],9], [[[]],0]],
  ['Check whether every required ID is present', '(have,need)=>need.every(x=>have.includes(x))', [[[1,2],[2]],true], [[[2],[1,2]],false]],
  ['Keep only IDs that have not been processed', '(ids,done)=>ids.filter(id=>!done.includes(id))', [[[1,2,3],[2]],[1,3]], [[[1],[1]],[]]],
  ['Drop a prefix of completed jobs', 'xs=>xs.slice(xs.findIndex(x=>!x.done)<0?xs.length:xs.findIndex(x=>!x.done))', [[[{done:true},{done:false}]],[{done:false}]], [[[{done:true}]],[]]],
  ['Cap exponential backoff in milliseconds', '(attempt,base,cap)=>Math.min(cap,base*2**attempt)', [[3,100,500],500], [[0,50,500],50]],
  ['Require all build checks to pass and reject an empty run', 'xs=>xs.length>0&&xs.every(x=>x==="passed")', [[[]],false], [[["passed"]],true], [[["passed","skipped"]],false]]
]

export function challengeFiles([title,,...examples]: Challenge) {
  return {
    'package.json': JSON.stringify({name:'sxclaw-repair', private:true, scripts:{test:'node check.cjs'}}),
    'TASK.md': title + '. Implement the exported function in solution.cjs. Run npm test. Keep the checks unchanged.\n',
    'solution.cjs': 'module.exports = () => undefined\n',
    'check.cjs': [
      'const assert = require("node:assert/strict")',
      'const solve = require("./solution.cjs")',
      'for (const [args, expected] of ' + JSON.stringify(examples) + ') {',
      '  assert.deepStrictEqual(solve(...args), expected, "repair check failed")',
      '}',
      'console.log("Repair checks passed")'
    ].join('\n')
  }
}
