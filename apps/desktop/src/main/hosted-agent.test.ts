import { zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { hostedAgent, patchSummary, readPatch, type HostedApi } from './hosted-agent'

const repo = 'demo/checkout'
const revision = 'a'.repeat(40)
const start = { action:'start', repo, revision, task:'Repair checkout', source:'cart.js', tests:'checkout.test.js' }
const path = '.github/workflows/sxclaw-multi.yml'
const workflow = 'name: Test worker\n'
const job = { id:7, event:'workflow_dispatch', head_sha:revision, display_title:'SXCLAW • '+'a'.repeat(32),
  path, status:'completed', conclusion:'success', created_at:'2026-01-01T00:00:00Z' }
const patch = 'diff --git a/cart.js b/cart.js\nindex 6d4..de7 100644\n--- a/cart.js\n+++ b/cart.js\n@@ -1 +1,2 @@\n-old\n+new\n+more\n'
const archive = (entry:string, value:string) => Buffer.from(zipSync({[entry]:Buffer.from(value)}))
function fixture(overrides:Record<string,unknown> = {}) {
  const table: Record<string, unknown> = {
    '':{default_branch:'main', private:false},
    '/branches/main':{commit:{sha:revision}},
    '/actions/workflows?per_page=100':{workflows:[{path,state:'active'}]},
    ['/contents/'+path+'?ref='+revision]:{content:Buffer.from(workflow).toString('base64'), encoding:'base64'},
    '/actions/workflows/sxclaw-multi.yml/runs?event=workflow_dispatch&per_page=15':{workflow_runs:[job,{...job,id:8,event:'push'}]},
    '/actions/workflows/sxclaw-multi.yml/dispatches':{workflow_run_id:7},
    '/actions/runs/7':job,
    '/actions/runs/7/artifacts':{artifacts:[{id:19,name:'sxclaw-patch',expired:false,size_in_bytes:88}]},
    '/actions/artifacts/19/zip':archive('changes.patch',patch),
    '/actions/runs/7/cancel':{},
    ...overrides
  }
  const api = vi.fn<HostedApi>(async route=>{
    const key = route.slice(('/repos/'+repo).length)
    const data = table[key] ?? (key.startsWith('/contents/') ? {type:'file',path:key.slice(10).split('?')[0],size:200} : undefined)
    if(data===undefined)throw Error('Unexpected API request')
    return Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
  })
  const ui = {workflow,approve:vi.fn(async()=>false),open:vi.fn(async()=>{}),exportWorkflow:vi.fn(async()=>true)}
  return {api,ui, call:(input:unknown)=>hostedAgent(input,ui,api), writes:()=>api.mock.calls.filter(c=>c[1]==='POST')}
}

describe('Hosted coding agent',()=>{
  it.each([
    {source:'cart.js\n  cart.js'}, {tests:'checkout.test.js\ncheckout.test.js'},
    {source:'cart.js\n../evil.js'}, {source:'cart.js\nsrc/foo.test.ts'},
    {source:'cart.js\nstock.py'}, {source:'cart.js\ncheckout.test.js'},
    {source:Array.from({length:9},(_,i)=>i+'.ts').join('\n')},
    {tests:Array.from({length:17},(_,i)=>i+'.test.ts').join('\n')}
  ])('rejects invalid bundles before any API access %o',async change=>{
    const f=fixture()
    expect(await f.call({...start,...change})).toMatchObject({ok:false})
    expect(f.api).not.toHaveBeenCalled()
  })
  it('checks all members at the pinned revision and normalizes the approved lists',async()=>{
    const f=fixture()
    f.ui.approve.mockResolvedValue(true)
    const files={source:'cart.js\norders.ts\nstock.py', tests:'checkout.test.js\ntest_stock.py'}
    expect(await f.call({...start,...files,source:'cart.js\r\n orders.ts\n\nstock.py '})).toMatchObject({ok:true})
    for(const path of [...files.source.split('\n'), ...files.tests.split('\n')]){
      expect(f.api).toHaveBeenCalledWith('/repos/'+repo+'/contents/'+path+'?ref='+revision)
    }
    expect(f.writes()[0]?.[2]).toMatchObject({inputs:files})
  })
  it('refuses to dispatch when the approved ref changes while the dialog is open',async()=>{
    const branch = {commit:{sha:revision}}
    const f=fixture({'/branches/main':branch})
    f.ui.approve.mockImplementation(async()=>{branch.commit.sha='b'.repeat(40);return true})
    expect(await f.call(start)).toMatchObject({ok:false})
    expect(f.writes()).toHaveLength(0)
  })
  it.each([{source:'../cart.js'},{source:'cart.js?ref=other'},{repo:'demo/../other'},{tests:start.source},{tests:'suite.py'},{token:'no'}])('rejects invalid inputs %o before contacting GitHub',async change=>{
    const f=fixture()
    expect(await f.call({...start,...change})).toMatchObject({ok:false})
    expect(f.api).not.toHaveBeenCalled()
  })
  it('exports the bundled workflow locally',async()=>{
    const f=fixture()
    expect(await f.call({action:'export'})).toMatchObject({ok:true})
    expect(f.ui.exportWorkflow).toHaveBeenCalledWith(workflow)
    expect(f.api).not.toHaveBeenCalled()
  })
  it('filters unrelated events and opens only a constructed GitHub URL',async()=>{
    const f=fixture()
    expect(await f.call({action:'inspect',repo})).toMatchObject({ok:true,data:{ready:true,jobs:[{id:7}]}})
    await f.call({action:'open',repo,run:7})
    expect(f.ui.open).toHaveBeenCalledWith('https://github.com/demo/checkout/actions/runs/7')
  })
  it('refuses both a stale branch and a changed worker before confirmation',async()=>{
    for(const f of [fixture({'/branches/main':{commit:{sha:'b'.repeat(40)}}}),fixture({['/contents/'+path+'?ref='+revision]:{content:'YWJj',encoding:'base64'}})]){
      expect(await f.call(start)).toMatchObject({ok:false})
      expect(f.ui.approve).not.toHaveBeenCalled()
      expect(f.writes()).toHaveLength(0)
    }
  })
  it('submits only after native confirmation and binds the revision',async()=>{
    const f=fixture()
    expect(await f.call(start)).toMatchObject({ok:true,data:{message:'Submission cancelled.'}})
    expect(f.writes()).toHaveLength(0)
    f.ui.approve.mockResolvedValue(true)
    expect(await f.call(start)).toMatchObject({ok:true})
    expect(f.writes()).toEqual([['/repos/'+repo+'/actions/workflows/sxclaw-multi.yml/dispatches','POST',{
      ref:'main',inputs:{ticket:expect.stringMatching(/^[a-f0-9]{32}$/),commit:revision,task:start.task,source:start.source,tests:start.tests}
    }]])
  })
  it('cancels only active, matching runs with approval',async()=>{
    const request={action:'cancel',repo,run:7}
    for(const record of [job,{...job,path:'other.yml',status:'in_progress'}]){
      const f=fixture({'/actions/runs/7':record})
      expect(await f.call(request)).toMatchObject({ok:false})
      expect(f.ui.approve).not.toHaveBeenCalled()
    }
    const f=fixture({'/actions/runs/7':{...job,conclusion:null,status:'in_progress'}})
    await f.call(request)
    expect(f.writes()).toHaveLength(0)
    f.ui.approve.mockResolvedValue(true)
    await f.call(request)
    expect(f.writes()).toHaveLength(1)
  })
  it('only previews passing runs, never writing a patch',async()=>{
    const request={action:'patch',repo,run:7}
    const f=fixture()
    expect(await f.call(request)).toMatchObject({ok:true,data:{patch}})
    expect(f.writes()).toHaveLength(0)
    for(const bad of [fixture({'/actions/runs/7':{...job,conclusion:'failure'}}),fixture({'/actions/runs/7/artifacts':{artifacts:[]}})]){
      expect(await bad.call(request)).toMatchObject({ok:false})
    }
  })
  it('reconciles file and line counts and rejects traversal, duplicate files, renames and incomplete hunks',()=>{
    expect(patchSummary(patch+patch.replaceAll('cart.js','src/bill.py'))).toEqual({files:2,additions:4,deletions:2})
    for (const value of [patch+patch,patch.replaceAll('cart.js','../outside.js'),patch.replace('+++ b/cart','+++ b/other'),patch.replace('+more\n','')]) {
      expect(()=>readPatch(archive('changes.patch',value))).toThrow()
    }
  })
  it('rejects invalid, unexpected, binary and over-limit patch contents',()=>{
    for(const bad of [archive('elsewhere.patch',patch),archive('changes.patch','text'),archive('changes.patch',patch+'\0'),archive('changes.patch',patch+'x'.repeat(262145)),Buffer.alloc(524289)]){
      expect(()=>readPatch(bad)).toThrow()
    }
  })
})
