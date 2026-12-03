const {test}=require('node:test'); const assert=require('node:assert/strict'); const {allocate}=require('./allocate.cjs');
test('proportional shares',()=>assert.deepEqual(allocate(100,[1,2,1]),[25,50,25]));
test('largest remainder, stable index ties',()=>assert.deepEqual(allocate(10,[1,1,1]),[4,3,3]));
test('zero weights excluded',()=>assert.deepEqual(allocate(7,[0,3,0,4]),[0,3,0,4]));
test('zero total',()=>assert.deepEqual(allocate(0,[1,2]),[0,0]));
test('does not mutate input',()=>{const w=Object.freeze([2,1]);assert.deepEqual(allocate(5,w),[3,2])});
test('reject invalid totals',()=>{for(const t of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>allocate(t,[1]))});
test('reject invalid weights',()=>{for(const w of [[],[0,0],[-1,2],[NaN],[Infinity],['1'],null])assert.throws(()=>allocate(1,w))});
test('conservation across generated cases',()=>{for(let total=0;total<101;total++)for(const w of [[1,2,3],[9,1],[0,7,3,2]]){const result=allocate(total,w);assert.equal(result.length,w.length);assert.equal(result.reduce((a,b)=>a+b,0),total);assert.ok(result.every(x=>Number.isSafeInteger(x)&&x>=0))}});
