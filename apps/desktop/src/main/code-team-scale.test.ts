import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { localGit } from './code-engineering-git'
import { ProjectLens } from './code-project-lens'
import { parseJobs, runFileTeam, TeamCheckpoints } from './code-team'

const exec = promisify(execFile)

// Use deterministic worker messages. The filesystem, isolated Git worktrees,
// TypeScript compiler and invoice checks are real. No model quality is inferred.
it.runIf(process.env.SXCLAW_TEAM_SCALE === '1')('resumes an eight-file change and verifies the compiled result across 1,200 customer modules',async () => {
  const root = await mkdtemp(join(tmpdir(),'sx-orders-'))
  try {
    const signal = new AbortController().signal
    const files:Record<string,string> = {
      'contract.ts':'export interface Order { units:number; price:number }',
      'store.ts':"import { Order } from './contract'; export function load(units:number):Order {return {units,price:150}}",
      'tax.ts':'export const tax = (cost:number) => cost',
      'coupon.ts':'export const coupon = (cost:number) => cost',
      'billing.ts':"import {Order} from './contract'; export const bill = (o:Order) => o.units*o.price",
      'api.ts':"import {load} from './store'; import {bill} from './billing'; export const api = (n:number) => bill(load(n))",
      'view.ts':'export const view = (cents:number) => String(cents)',
      'checkout.test.ts':"import {api} from './api'; if (api(1)!==150) throw Error('invalid baseline')"
    }
    const changes:[string,string,string[]][] = [
      ['contract.ts','export interface Order { count:number; cents:number }',[]],
      ['store.ts',"import {Order} from './contract'; export function load(count:number):Order {return {count,cents:150}}",['contract.ts']],
      ['tax.ts','export const tax = (cost:number) => Math.round(cost*1.1)',[]],
      ['coupon.ts','export const coupon = (cost:number) => Math.max(0,cost-50)',[]],
      ['billing.ts',"import {Order} from './contract'; import {tax} from './tax'; import {coupon} from './coupon'; export const bill = (o:Order) => tax(coupon(o.count*o.cents))",['contract.ts','tax.ts','coupon.ts']],
      ['api.ts',"import {bill} from './billing'; import {load} from './store'; export function api(n:number) { return bill(load(n)) }",['billing.ts','store.ts']],
      ['view.ts',"export const view = (cents:number) => (cents/100).toFixed(2)",[]],
      ['checkout.test.ts',"import {api} from './api'; import {view} from './view'; if(view(api(1))!=='1.10') throw Error('total')",['api.ts','view.ts']]
    ]
    const put = (path:string,content:string) => writeFile(join(root,path),content+'\n')
    for (const [path,content] of Object.entries(files)) await put(path,content)
    await put('tsconfig.json', JSON.stringify({compilerOptions:{strict:true, types:[],skipLibCheck:true,
      target:'ES2022',rootDir:'.',module:'Node16',outDir:'dist',noEmitOnError:true}}))
    const checks:string[] = []
    await mkdir(join(root,'clients'))
    for (let n=0; n<1200; n+=50) {
      await Promise.all(Array.from({length:50},(_,i)=>{
        const id = n+i+1
        checks.push("require('./clients/shop"+id+".js')")
        return put('clients/shop'+id+'.ts',"import {api} from '../api'; import {view} from '../view';\n"+
          "if (view(api("+id+")) !== '"+((id*165-55)/100).toFixed(2)+"') throw Error('shop "+id+"')")
      }))
    }
    const git = (...args:string[]) => localGit(root,args,signal)
    await git('init','-q')
    await git('add','.')
    await git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','--no-gpg-sign','-qm','Orders')
    const jobs = parseJobs({jobs:changes.map(([path,,dependsOn])=>({path,dependsOn,task:'Update the invoice workflow'}))})
    const read = async (path:string) => {
      const content = await readFile(join(root,path),'utf8')
      return {content,hash:content,secretGuarded:false}
    }
    const recovery = {store:new TeamCheckpoints(),scope:'sample'}
    const invoked:string[] = []
    let interrupt = true
    const run = () => runFileTeam({root,signal,read,jobs,recovery,progress:()=>{},guard:async()=>{},
      generate:async(job,source,_,inputs)=>{
        invoked.push(job.path)
        for (const dep of inputs) expect(dep.content).toBe(changes.find(([path])=>dep.path===path)![1]+'\n')
        if (interrupt && job.path==='checkout.test.ts') throw Error('sample interruption')
        return JSON.stringify({edits:[{find:source,replace:changes.find(([path])=>path===job.path)![1]+'\n'}]})
      }})
    await expect(run()).rejects.toThrow('sample interruption')
    expect(await git('status','--porcelain')).toBe('')
    interrupt = false
    invoked.length = 0
    const {ops} = await run()
    expect(invoked).toEqual(['checkout.test.ts'])
    expect(ops).toHaveLength(8)
    expect(await git('status','--porcelain')).toBe('')
    expect((await git('worktree','list','--porcelain')).match(/^worktree /gm)).toHaveLength(1)
    for (const op of ops) {
      if (op.op !== 'REPLACE_FILE') throw new Error('Unexpected operation')
      await writeFile(join(root,op.path),op.content)
    }
    const lens = new ProjectLens(root)
    expect((await lens.refresh(signal)).indexed).toBe(1208)
    expect(lens.query('','tax.ts').matches[0]?.tests).toContainEqual({path:'checkout.test.ts',depth:3})
    const node = (...args:string[]) => exec(process.execPath,args,{cwd:root,windowsHide:true,timeout:90_000})
    await node(join(process.cwd(),'node_modules/typescript/bin/tsc'),'-p','tsconfig.json')
    await node('dist/checkout.test.js')
    await put('dist/verify.cjs',checks.join('\n'))
    await node('dist/verify.cjs')
  } finally { await rm(root,{recursive:true,force:true,maxRetries:5}) }
},240_000)
