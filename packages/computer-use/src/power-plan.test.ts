import { expect,it } from 'vitest'
import { changePowerPlan, readPowerPlan, requestedPowerChange } from './power-plan'
import { defaultExecVector, type ExecVector } from './adapters-real'

const signal = new AbortController().signal
it('guards changes with fresh approval, rejects races and restores the exact initial plan',async()=>{
  const saved = new Map<string,string>()
  const previous='11111111-0000-0000-0000-111111111111'
  let active=previous
  let applied=0
  const exec:ExecVector=async (_,args)=>{
    if(args[0]==='/setactive') {applied++;active=args[1]!}
    return {stdout:active,stderr:'',code:0}
  }
  const attempt=(op:string,approve=async()=>true)=>changePowerPlan(op,saved,exec,signal,approve,()=>false)
  expect(requestedPowerChange('run a battery check, no changes')).toBe(false)
  expect(requestedPowerChange('switch my power plan to balanced')).toBe(true)
  await expect(attempt('custom')).rejects.toThrow('Choose')
  await expect(attempt('balanced',async()=>false)).rejects.toThrow('declined')
  await expect(attempt('balanced',async()=>{active='22222222-0000-0000-0000-111111111111';return true})).rejects.toThrow('changed')
  expect(applied).toBe(0)
  active=previous
  await attempt('balanced')
  expect(active).not.toBe(previous)
  await attempt('undo')
  expect(active).toBe(previous)
  await expect(attempt('undo')).rejects.toThrow('No change')
  expect(applied).toBe(2)
})
it.skipIf(process.platform!=='win32')('reads the real active power scheme without changing it',async()=>{
  expect(await readPowerPlan(defaultExecVector,signal)).toHaveLength(36)
})
