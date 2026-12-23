import { CalendarClock, History, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ComputerUseEngineReport } from '@openassist/shared-contracts'

export function WorkflowLibrary() {
  const [skills,setSkills]=useState<ComputerUseEngineReport['skills']>([])
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [remove,setRemove]=useState('')
  const load=async (skillId?:string) => {
    if(busy) return
    setBusy(true); setMessage('')
    try {
      const api=window.desktopApi.computerUse
      const result = skillId ? await api.forgetSkill({skillId}) : await api.getEngineReport()
      if(result.ok){setSkills(result.data.skills);setRemove('')}
      else setMessage(result.error.message)
    } catch { setMessage('Could not load learned workflows.') } finally { setBusy(false) }
  }
  return <details className="op-library" onToggle={event=>{ if(event.currentTarget.open) void load() }}>
    <summary><History size={15}/>Workflow memory</summary>
    <p>Verified tool sequences for this workspace. A retired sequence stays out of suggestions.</p>
    <button disabled={busy} type="button" onClick={()=>void load()}><RefreshCw size={14}/>{busy?'Loading…':'Refresh'}</button>
    {message && <p role="alert">{message}</p>}
    {!skills.length && !busy && !message && <p>No saved procedures yet.</p>}
    {skills.map(skill=><article key={skill.id}>
      <strong>{skill.name}</strong>
      <small>{skill.status === 'quarantined'?'Retired':skill.status} · {skill.stepCount} steps · {skill.successCount}/{skill.trialCount} verified</small>
      {remove===skill.id ? <div className="computer-task-actions">
        <button disabled={busy} onClick={()=>void load(skill.id)}>Confirm removal</button>
        <button onClick={()=>setRemove('')}>Keep</button>
      </div> : <button type="button" onClick={()=>setRemove(skill.id)}><Trash2 size={13}/>Forget</button>}
    </article>)}
  </details>
}

export function ScheduleDraftPanel({task, model,label}:{task:string;model:string;label:string}) {
  const [when,setWhen]=useState('')
  const [daily,setDaily]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [created,setCreated]=useState('')
  const submit = async () => {
    const run = daily ? new Date() : new Date(when)
    if(daily) {
      if (!/^\d\d:\d\d$/.test(when)) {setNotice('Select a time first.');return}
      run.setHours(Number(when.slice(0,2)),Number(when.slice(3)),0,0)
      if(run.getTime()<=Date.now()) run.setDate(run.getDate()+1)
    }
    if (busy || !task.trim() || !model) return
    if (!Number.isFinite(run.getTime()) || run.getTime() <= Date.now()) {setNotice('Choose a future local time.');return}
    setBusy(true)
    try {
      const result=await window.desktopApi.schedules.create({
        name:'Computer Use · scheduled brief',kind:daily?'cron':'once',prompt:task.trim(),model,
        timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
        runAt:daily?null:run.getTime(),cronExpression:daily?'0 '+run.getMinutes()+' '+run.getHours()+' * * *':null,
        intervalMs:null,deliveryKind:'app',deliveryTarget:null,timeoutMs:600000,
        enabled:true,overlapPolicy:'skip',missedRunPolicy:'skip',retryCount:0
      })
      if(result.ok) {setCreated(result.data.id);setNotice('Saved. Manage this brief in Schedules.')}
      else setNotice(result.error.message)
    } catch {setNotice('Could not schedule this brief.')} finally {setBusy(false)}
  }
  return <details className="op-schedule">
    <summary><CalendarClock size={15}/>Schedule a brief</summary>
    <p>Send the current draft to the selected model on a timer. Text only. No desktop, files or account access. Keep SXCLAW running.</p>
    <label><input type="checkbox" checked={daily} disabled={busy || !!created} onChange={e=>{setDaily(e.target.checked);setWhen('')}}/>Repeat daily</label>
    <label>{daily?'Local time':'Local date and time'}<input type={daily?'time':'datetime-local'} disabled={busy || !!created} value={when} onChange={e=>setWhen(e.target.value)}/></label>
    <small>{label}</small>
    {created ? <button type="button" onClick={()=>{setCreated('');setNotice('');setWhen('')}}>Schedule another brief</button> :
      <button type="button" disabled={busy || !model || !task.trim() || !when} onClick={()=>void submit()}>Schedule text task</button>}
    {notice && <p role="status">{notice}</p>}
  </details>
}
