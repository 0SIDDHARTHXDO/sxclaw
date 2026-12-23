import { join } from 'node:path'
import type { ExecVector } from './adapters-real'

const balanced = '381b4222-f694-41f0-9685-ff5bb260df2e'
const guid = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i
const original = 'power-plan-original'

export function requestedPowerChange(task:string) {
  return /\b(power (?:plan|scheme)|battery drain)\b/i.test(task) &&
    /\b(switch|repair|fix|restore|balanced|change|set|theek|thik)\b/i.test(task) &&
    !/\b(read.only|diagnos(?:is|e) only|no changes|do not|don't|without changing)\b/i.test(task)
}

export async function readPowerPlan(exec:ExecVector,signal:AbortSignal) {
  const result = await exec(join(process.env.SystemRoot ?? 'C:\\Windows','System32','powercfg.exe'),
    ['/getactivescheme'],{signal,timeoutMs:6000})
  const id = result.stdout.match(guid)?.[0]?.toLowerCase()
  if(result.code!==0 || !id) throw Error('Could not identify the current Windows power plan.')
  return id
}

/** Only the Windows Balanced preset or this run's observed original is reachable.
 * No user-supplied identifiers or free-form commands cross this boundary. */
export async function changePowerPlan(operation:unknown, state:Map<string,string>, exec:ExecVector,
  signal:AbortSignal, confirm:(question:string)=>Promise<boolean>, paused:()=>boolean) {
  if(operation!=='balanced' && operation!=='undo') throw Error('Choose balanced or undo.')
  const current=await readPowerPlan(exec,signal)
  const before=state.get(original)
  const undo=operation==='undo'
  if(undo && (!before || current!==balanced)) throw Error('No change to undo, or the plan changed independently.')
  if(!undo && (before || current===balanced)) throw Error('Balanced was already selected or a previous change needs review.')
  const target=undo ? before! : balanced
  if(!await confirm('Change the Windows power plan for this PC?\nCurrent plan '+current+
    '\nNew plan '+(undo?'Original ':'Balanced ')+target+
    '\nThis affects energy use and performance. The setting persists after this task. You can restore the old plan in Control Panel → Power Options.'))
    throw Error('Power plan change declined.')
  if(await readPowerPlan(exec,signal)!==current || paused()) throw Error('Plan or task changed during approval. Recheck before continuing.')
  signal.throwIfAborted()
  const result=await exec(join(process.env.SystemRoot ?? 'C:\\Windows','System32','powercfg.exe'),
    ['/setactive',target],{signal,timeoutMs:6000})
  if(result.code!==0) throw Error('Windows could not select the plan. Check Power Options and organization policies.')
  if(!undo) state.set(original,current)
  if(await readPowerPlan(exec,signal)!==target) throw Error('Could not verify the active plan. Review Power Options. Previous plan '+current)
  if(undo) state.delete(original)
  return 'Verified Windows power plan '+target+'. Previous plan '+current+'. Recheck the initial symptom.'
}
