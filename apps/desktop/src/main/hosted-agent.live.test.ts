import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { hostedAgent } from './hosted-agent'

const repo = process.env.SXCLAW_CLOUD_DEMO
const controls = {
  workflow:readFileSync(new URL('./hosted-agent.yml', import.meta.url),'utf8'),
  async approve(){return process.env.SXCLAW_CLOUD_DISPATCH === 'yes'},
  async open(){throw new Error('No browser needed')},
  async exportWorkflow(){return false}
}
it.runIf(Boolean(repo))('reads approved demo history and a tested patch from the hosted runner', async () => {
  const r = await hostedAgent({action:'inspect',repo},controls)
  if (!r.ok) throw Error(r.error.message)
  expect(r.data.ready).toBe(true)
  const run = r.data.jobs?.find(row=>row.state==='success')
  expect(run).toBeDefined()
  const review = await hostedAgent({action:'patch',repo,run:run!.id},controls)
  if (!review.ok) throw Error(review.error.message)
  expect(review.data.patch).toMatch(/^diff --git a\//)
  console.log('Verified patch for',run!.id,review.data.patch?.length,'characters')
},120000)

it.runIf(Boolean(repo) && process.env.SXCLAW_CLOUD_DISPATCH==='yes')('submits the inventory demo and verifies the exact run result', async () => {
  const inspection=await hostedAgent({action:'inspect',repo},controls)
  if (!inspection.ok) throw Error(inspection.error.message)
  const revision=inspection.data.revision
  expect(inspection.data.ready).toBe(true)
  expect(inspection.data.visibility).toBe('public')
  const submitted=await hostedAgent({action:'start',repo,revision,source:'stock.py\ncheckout.cjs',tests:'test_stock.py\ncheckout.test.cjs',
    task:'stock.py must return a tuple of units filled limited by stock and units still required. For checkout.cjs use integer cents. Bound discount between 0 and 100 with Math.min and Math.max. Multiply cents by (100 minus bounded discount), divide by 100, and use Math.round on that final result. Keep the existing function signature and existing module.exports exactly.'},controls)
  if(!submitted.ok)throw Error(submitted.error.message)
  const id=Number(/accepted run #(\d+)/.exec(submitted.data.message)?.[1])
  expect(id).toBeGreaterThan(0)
  console.log('Submitted inventory job',id)
  for(let attempt=0;attempt<28;attempt++){
    await new Promise(resolve=>setTimeout(resolve,15000))
    const r=await hostedAgent({action:'inspect',repo},controls)
    if(!r.ok)throw Error(r.error.message)
    const row=r.data.jobs?.find(j=>j.id===id)
    if(!row || ['requested','waiting','pending','queued','in_progress'].includes(row.state))continue
    expect(row.revision).toBe(revision)
    expect(row.state).toBe('success')
    const patch=await hostedAgent({action:'patch',repo,run:id},controls)
    if(!patch.ok)throw Error(patch.error.message)
    expect(patch.data.patch).toContain('diff --git a/stock.py b/stock.py')
    expect(patch.data.patch).toContain('diff --git a/checkout.cjs b/checkout.cjs')
    return
  }
  throw Error('No completed job in hosted history for #'+id)
},570000)
