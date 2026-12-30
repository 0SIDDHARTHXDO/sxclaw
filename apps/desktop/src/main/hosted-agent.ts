import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { z } from 'zod'
import { hostedPaths, hostedInfoSchema, hostedRequestSchema, hostedSourcePath, type HostedInfo, type HostedResult } from '@openassist/shared-contracts'

export type HostedApi = (route:string, method?:'POST', body?:object) => Promise<Buffer>
type Controls = {
  workflow:string
  approve:(title:string, detail:string)=>Promise<boolean>
  exportWorkflow:(contents:string)=>Promise<boolean>
  open:(url:string)=>Promise<void>
}
const workflowPath = '.github/workflows/sxclaw-multi.yml'
const standard = (source:string) => source.replace(/\r\n/g,'\n').trimEnd()
const sha = z.string().regex(/^[0-9a-f]{40}$/)
const job = z.object({id:z.number().int().positive().safe(), head_sha:sha, status:z.string(),
  display_title:z.string(), path:z.string(), conclusion:z.string().nullable(), created_at:z.string(), event:z.string()})
const matches = (j:z.infer<typeof job>) => j.path === workflowPath && j.event === 'workflow_dispatch' &&
  /^SXCLAW • [a-f0-9]{32}$/.test(j.display_title)
class HostError extends Error {}
const active = new Set<string>()

// Credentials remain with the user's installed CLI. Never run through a shell,
// read workspace config, or send task text via arguments or a repository commit.
export const githubApi:HostedApi = async (route, method, body) => {
  const candidates = process.platform === 'win32'
    ? [join(process.env.ProgramFiles ?? 'C:\\Program Files','GitHub CLI','gh.exe'),
       join(process.env.LOCALAPPDATA ?? 'C:\\','Programs','GitHub CLI','gh.exe')]
    : ['/usr/local/bin/gh','/opt/homebrew/bin/gh','/usr/bin/gh']
  const gh = candidates.find(file => existsSync(file))
  if (!gh) throw new HostError('Install GitHub CLI, then run gh auth login for github.com.')
  const args = ['api','--hostname','github.com','-H','X-GitHub-Api-Version: 2026-03-10',route]
  if (method) args.push('--method',method)
  if (body) args.push('--input','-')
  const env:NodeJS.ProcessEnv = {GH_PROMPT_DISABLED:'1', GH_NO_UPDATE_NOTIFIER:'1', GH_PAGER:'cat'}
  for (const key of ['SystemRoot','LOCALAPPDATA','APPDATA','USERPROFILE','HOME','TMP','TEMP','XDG_CONFIG_HOME','PATH']) {
    if (process.env[key]) env[key]=process.env[key]
  }
  return new Promise((resolve,reject) => {
    const child=execFile(gh,args,{env, cwd:process.env.USERPROFILE ?? process.env.HOME, encoding:'buffer',
      maxBuffer:1024*1024, windowsHide:true, timeout:30000},(err,out,stderr) => {
      if (!err) return resolve(out)
      const reason=stderr.toString()
      reject(new HostError(/404/.test(reason) ? 'Repository, workflow or artifact unavailable. Verify GitHub access and the default branch.'
        : /403|401|login|scope/i.test(reason) ? 'Check gh auth status and repository Actions permissions.'
        : /422/.test(reason) ? 'GitHub refused this request. Refresh the branch and workflow, then check the selected files.'
        : 'GitHub did not confirm the request. Refresh run history before trying again.'))
    })
    child.stdin?.on('error',()=>undefined)
    child.stdin?.end(body ? JSON.stringify(body) : undefined)
  })
}

// The hosted workflow edits existing tracked source files. Reject unexpected
// archive contents before displaying a patch, even after a successful run.
export function patchSummary(patch:string) {
  const files = new Set<string>()
  let additions=0, deletions=0
  const invalid = () => new HostError('Expected text edits to at most eight distinct source files. Review the original run on GitHub.')
  const parts=patch.replace(/\r\n/g,'\n').split(/^diff --git /m)
  if (parts.shift() !== '' || !parts.length || parts.length>8) throw invalid()
  for (const part of parts) {
    const lines=part.split('\n')
    const file=/^a\/(\S+) b\/\1$/.exec(lines[0] ?? '')?.[1]
    if (!file || !hostedSourcePath.safeParse(file).success || files.has(file)) throw invalid()
    files.add(file)
    let index=1
    if (lines[index]?.startsWith('index ')) index++
    if (lines[index++] !== '--- a/'+file || lines[index++] !== '+++ b/'+file) throw invalid()
    let changes=0, old=0, next=0
    for (const line of lines.slice(index)) {
      if (!line || line === '\\ No newline at end of file') continue
      const hunk=/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line)
      if (hunk) {
        if (old || next) throw invalid()
        old=Number(hunk[1] ?? 1)
        next=Number(hunk[2] ?? 1)
      } else if (line.startsWith('+')) { additions++; changes++; next-- }
      else if (line.startsWith('-')) { deletions++; changes++; old-- }
      else if (line.startsWith(' ')) { old--; next-- }
      else throw invalid()
      if (old<0 || next<0) throw invalid()
    }
    if (!changes || old || next) throw invalid()
  }
  return {files:files.size,additions,deletions}
}

function reviewedArchive(bytes:Buffer) {
  if(bytes.length > 512 * 1024) throw new HostError('Patch archive exceeds the review limit.')
  let count=0
  const files=unzipSync(bytes,{filter:entry=>{
    if (++count!==1 || entry.name!=='changes.patch' || entry.originalSize>262144)
      throw new HostError('Unexpected patch archive. Review this run on GitHub.')
    return true
  }})
  const patch=new TextDecoder('utf-8',{fatal:true}).decode(files['changes.patch'])
  if(!patch.startsWith('diff --git ') || patch.includes('\0') || patch.length>262144)
    throw new HostError('The result is not a readable text patch.')
  return {patch,...patchSummary(patch)}
}

export const readPatch = (bytes:Buffer) => reviewedArchive(bytes).patch

export async function hostedAgent(raw:unknown, ui:Controls, api:HostedApi=githubApi):Promise<HostedResult> {
  const parsed=hostedRequestSchema.safeParse(raw)
  if(!parsed.success) return {ok:false,error:{code:'E-HOSTED-INPUT',message:'Check owner/repo and task (5–1,200 characters). Enter one path per line, up to 8 source and 16 separate test files. Include tests for each runtime.'}}
  const req=parsed.data
  const success=(data:HostedInfo):HostedResult=>({ok:true,data:hostedInfoSchema.parse(data)})
  try {
    if (req.action==='export') {
      const saved=await ui.exportWorkflow(ui.workflow)
      return success({message:saved?'Commit the saved file as '+workflowPath+' on the default branch, then refresh.':'Export cancelled.'})
    }
    const root='/repos/'+req.repo
    const get = async (path:string):Promise<unknown> => JSON.parse((await api(root+path)).toString('utf8'))
    if (req.action==='inspect' || req.action==='start') {
      const repo=z.object({default_branch:z.string(),private:z.boolean()}).parse(await get(''))
      const branch=repo.default_branch
      // The full commit response can contain megabytes of file diffs.
      const revision=z.object({commit:z.object({sha})}).parse(await get('/branches/'+encodeURIComponent(branch))).commit.sha
      const info={revision,branch,visibility:repo.private?'private' as const:'public' as const}
      // Use the exact reviewed commit for all reads and require the worker
      // itself to check the dispatch ref again on the ephemeral runner.
      const workflows=z.object({workflows:z.array(z.object({path:z.string(),state:z.string()}))})
        .parse(await get('/actions/workflows?per_page=100'))
      if (!workflows.workflows.some(w=>w.path===workflowPath && w.state==='active')) {
        return success({...info,ready:false,message:'Save the worker and commit it as '+workflowPath+' on '+branch+'. Enable Actions and refresh.'})
      }
      const file=z.object({content:z.string(),encoding:z.literal('base64')}).parse(await get('/contents/'+workflowPath+'?ref='+revision))
      if (standard(Buffer.from(file.content,'base64').toString())!==standard(ui.workflow))
        throw new HostError('Worker differs from this app. Compare the exported workflow with the remote file before updating it.')
      if (req.action==='inspect') {
        const list=z.object({workflow_runs:z.array(job)}).parse(await get('/actions/workflows/sxclaw-multi.yml/runs?event=workflow_dispatch&per_page=15'))
        return success({...info,ready:true,message:'Worker verified',jobs:list.workflow_runs.filter(matches).map(j=>({
          id:j.id,revision:j.head_sha,state:j.conclusion??j.status,created:j.created_at,title:j.display_title
        }))})
      }
      if (revision!==req.revision) throw new HostError('The default branch changed. Refresh and review the new commit.')
      const key=req.repo.toLowerCase()
      if (active.has(key)) throw new HostError('A request for this repository is already being submitted.')
      active.add(key)
      try {
        const sources = hostedPaths(req.source)
        const suites = hostedPaths(req.tests)
        const paths = [...sources, ...suites]
        // Bound local CLI concurrency for large lists and verify every path on the approved commit.
        for (let offset = 0; offset < paths.length; offset += 4) {
          await Promise.all(paths.slice(offset, offset + 4).map(async path => {
            const file = z.object({type:z.literal('file'),size:z.number().int().nonnegative(),path:z.literal(path)})
              .safeParse(await get('/contents/'+path.split('/').map(encodeURIComponent).join('/')+'?ref='+revision))
            const limit = sources.includes(path) ? 64 : 128
            if (!file.success || file.data.size > limit*1024)
              throw new HostError('Choose a regular file up to '+limit+' KiB for '+path+'.')
          }))
        }
        if (!await ui.approve('Start a GitHub Actions agent?', [
          req.repo+' · '+info.visibility+' · '+branch+' · '+revision.slice(0,12),'Editable files\n'+req.source,'Read-only tests\n'+req.tests,req.task,
          'GitHub receives this task and checks out the committed project. Inputs and logs may be visible to repository readers. No local edits are uploaded. A standard Ubuntu runner can use up to 18 minutes. Public standard runs are free. Private runs can incur charges if enabled.'].join('\n\n'))) {
          return success({message:'Submission cancelled.'})
        }
        const confirmed = z.object({commit:z.object({sha})}).parse(await get('/branches/'+encodeURIComponent(branch)))
        if (confirmed.commit.sha !== revision) throw new HostError('The branch moved during approval. Refresh and review it again.')
        const ticket=randomUUID().replaceAll('-','')
        const response=await api(root+'/actions/workflows/sxclaw-multi.yml/dispatches','POST',{
          ref:branch, inputs:{ticket,commit:revision,source:req.source,tests:req.tests,task:req.task}
        })
        const result=z.object({workflow_run_id:z.number().int().positive().safe()}).parse(JSON.parse(response.toString()))
        return success({message:'GitHub accepted run #'+result.workflow_run_id+'. You can close SXCLAW and return later.'})
      } finally { active.delete(key) }
    }
    const path='/actions/runs/'+req.run
    const current=job.parse(await get(path))
    if(current.id!==req.run || !matches(current)) throw new HostError('This is not an SXCLAW job.')
    if(req.action==='open'){
      await ui.open('https://github.com/'+req.repo+path)
      return success({message:'Opened the GitHub run.'})
    }
    if(req.action==='cancel'){
      if(current.status==='completed') throw new HostError('This job already finished.')
      if (!await ui.approve('Cancel this cloud job?',req.repo+' · #'+req.run)) return success({message:'Job left running.'})
      await api(root+path+'/cancel','POST')
      return success({message:'Cancellation requested. Refresh to confirm.'})
    }
    if(current.status!=='completed' || current.conclusion!=='success') throw new HostError('Only completed, passing runs can supply patches.')
    const list=z.object({artifacts:z.array(z.object({name:z.string(),id:z.number().positive().int().safe(),expired:z.boolean(),size_in_bytes:z.number()}))})
      .parse(await get(path+'/artifacts'))
    const artifact=list.artifacts.find(item=>item.name==='sxclaw-patch' && !item.expired && item.size_in_bytes<=524288)
    if(!artifact) throw new HostError('No current patch is available. GitHub retains patches for three days.')
    const {patch,files,additions,deletions}=reviewedArchive(await api(root+'/actions/artifacts/'+artifact.id+'/zip'))
    return success({message:'Review only · #'+req.run+' · '+current.head_sha.slice(0,12)+' · '+files+' file(s) · +'+additions+' −'+deletions,patch})
  } catch (error) {
    return {ok:false,error:{code:'E-HOSTED',message:error instanceof HostError ? error.message :
      'Unexpected GitHub response. Check file paths, size limits and run history before retrying.'}}
  }
}
