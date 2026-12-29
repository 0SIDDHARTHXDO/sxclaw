import { useEffect, useRef, useState } from 'react'
import { Cloud, Download, ExternalLink, GitBranch, LoaderCircle, Play, RefreshCw } from 'lucide-react'
import { hostedPaths, hostedRequestSchema, type HostedInfo, type HostedRequest } from '@openassist/shared-contracts'
import './hosted-agents.css'

function PatchReview({patch}:{patch:string}) {
  return <div className="sx-hosted-review" aria-label="Proposed patch">
    {patch.trimEnd().split(/(?=^diff --git )/m).map((diff,index)=>{
      const name = /^diff --git a\/(\S+) b\//.exec(diff)?.[1] ?? 'File '+(index+1)
      const changes = diff.split('\n').slice(4)
      return <details key={name+index} open={index===0}>
        <summary>{name} <span data-state="success">+{changes.filter(line=>line.startsWith('+')).length}</span>
          {' '}<span data-state="failure">−{changes.filter(line=>line.startsWith('-')).length}</span></summary>
        <pre tabIndex={0} aria-label={'Changes in '+name}>{diff}</pre>
      </details>
    })}
  </div>
}

export function HostedAgents() {
  const [repo,setRepo]=useState('')
  const [source,setSource]=useState('')
  const [tests,setTests]=useState('')
  const [task,setTask]=useState('')
  const [info,setInfo]=useState<HostedInfo>()
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [patch,setPatch]=useState('')
  const [error,setError]=useState('')
  const inFlight=useRef<'poll'|'action'|null>(null)
  const version=useRef(0)
  const running=info?.jobs?.some(row=>['waiting','queued','in_progress','requested','pending'].includes(row.state))
  const sources=hostedPaths(source)
  const suites=hostedPaths(tests)
  const validPaths=hostedRequestSchema.safeParse({action:'start',repo,source,tests,revision:info?.revision,task:'check'}).success

  async function request(input:HostedRequest,quiet=false) {
    if(inFlight.current==='action' || (quiet && inFlight.current))return
    const ticket=++version.current
    inFlight.current=quiet?'poll':'action'
    if(!quiet){setBusy(true);setError('');setMessage('');setPatch('')}
    try {
      const reply=await window.desktopApi.cloud.hostedAgent(input)
      if(version.current!==ticket)return
      if(!reply.ok){
        setError(reply.error.message)
        if(input.action==='inspect')setInfo(undefined)
        return
      }
      if(input.action==='inspect')setInfo(reply.data)
      if(!quiet)setMessage(reply.data.message)
      if(reply.data.patch)setPatch(reply.data.patch)
      if(input.action==='start' || input.action==='cancel'){
        const history=await window.desktopApi.cloud.hostedAgent({action:'inspect',repo:input.repo})
        if(ticket===version.current){
          if(history.ok)setInfo(history.data)
          else setError(history.error.message)
        }
      }
    } catch {
      if(ticket===version.current)setError('Check the repository name, file paths and task. Refresh before resubmitting.')
    } finally {
      if(ticket===version.current){inFlight.current=null;setBusy(false)}
    }
  }
  useEffect(()=>{
    if(!running || !repo || error)return
    const timer=setInterval(()=>{void request({action:'inspect',repo},true)},20000)
    return ()=>clearInterval(timer)
  },[running,repo,error])

  return <section className="cloud-card sx-hosted" aria-label="Hosted coding agents">
    <div className="sx-hosted-row">
      <h3><Cloud size={17}/> Hosted coding agents</h3>
      <button disabled={busy} onClick={()=>void request({action:'export'})}><Download size={14}/> Save worker</button>
    </div>
    <p>Fix related files together on GitHub Actions. The agent retries failed checks and verifies the combined patch twice before review.</p>
    <details><summary>Connect a repository</summary>
      <ol>
        <li>Sign in to GitHub CLI with <code>gh auth login</code>. Choose a repository you control.</li>
        <li>Save the worker and commit it as <code>.github/workflows/sxclaw-multi.yml</code> on the default branch. Enable GitHub Actions.</li>
        <li>Refresh below. The runner uses Qwen2.5 Coder 3B on its own CPU. No model key is required. Actions quotas apply.</li>
      </ol>
    </details>
    <label>GitHub repository
      <span className="sx-hosted-repo"><input value={repo} autoComplete="off" spellCheck={false} placeholder="owner/repository"
        disabled={busy}
        onChange={e=>{version.current++;inFlight.current=null;setRepo(e.target.value.trim());setInfo(undefined);setMessage('');setError('');setPatch('');setSource('');setTests('');setTask('')}}/>
        <button disabled={busy||!repo} onClick={()=>void request({action:'inspect',repo})}>
          {busy?<LoaderCircle className="sx-hosted-spin" size={14}/>:<RefreshCw size={14}/>} Refresh</button></span>
    </label>
    {info?.branch && <div className="sx-hosted-row"><span><GitBranch size={14}/> {info.branch} · {info.revision?.slice(0,8)}</span>
      <strong>{info.visibility}</strong></div>}
    {info?.ready && info.revision && <form onSubmit={e=>{
      e.preventDefault()
      if(info.revision)void request({action:'start',repo,source,tests,task,revision:info.revision})
    }}>
      <div className="sx-hosted-paths">
        <label>Editable files · {sources.length}/8<textarea required spellCheck={false} rows={3} placeholder={'stock.py\ncheckout.cjs'} value={source} onChange={e=>setSource(e.target.value)}/></label>
        <label>Read-only tests · {suites.length}/16<textarea required spellCheck={false} rows={3} placeholder={'test_stock.py\ncheckout.test.cjs'} value={tests} onChange={e=>setTests(e.target.value)}/></label>
      </div>
      <p>Enter one committed path per line. Use Python unittest or Node tests for JavaScript and erasable TypeScript. Tests run offline. Each source can be up to 64 KiB and each test up to 128 KiB.</p>
      {!validPaths && sources.length>0 && suites.length>0 && <p role="alert">Check path counts and duplicates. Keep tests separate and include a suite for each runtime.</p>}
      <label>Task<textarea required minLength={5} maxLength={1200} placeholder="Describe the bug and expected behavior" rows={3}
        value={task} onChange={e=>setTask(e.target.value)}/></label>
      <p>Keep secrets out of the task. {info.visibility==='public'?'This repository and its run logs are public.':'Repository readers may see inputs and logs.'}</p>
      <button className="sx-hosted-run" disabled={busy || !validPaths || task.trim().length<5}><Play size={14}/> Review and run</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {patch && <PatchReview patch={patch}/>}
    {info?.ready && <div className="sx-hosted-history"><h4>Recent runs</h4>
      {!info.jobs?.length && <p>Completed patches appear here for three days.</p>}
      {info.jobs?.map(row=><div key={row.id} className="sx-hosted-job">
        <div className="sx-hosted-row"><span data-state={row.state}>{row.state.replaceAll('_',' ')}</span>
          <time dateTime={row.created}>{new Date(row.created).toLocaleString()}</time></div>
        <div className="sx-hosted-row">
          <button disabled={busy} aria-label={'Open GitHub run '+row.id} onClick={()=>void request({action:'open',repo,run:row.id})}>#{row.id}<ExternalLink size={12}/></button>
          {row.state==='success' && <button disabled={busy} onClick={()=>void request({action:'patch',repo,run:row.id})}>View patch</button>}
          {['requested','pending','queued','in_progress','waiting'].includes(row.state) &&
            <button disabled={busy} onClick={()=>void request({action:'cancel',repo,run:row.id})}>Cancel run</button>}
        </div>
      </div>)}
    </div>}
  </section>
}
