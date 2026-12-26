import { expect, it } from 'vitest'
import type { ModelChoice } from './chat-options'
import { routeOperator } from './operator-routing'

const now = 20_000_000
function candidate(id: string, ms: number, capabilities = ['tools', 'vision']): ModelChoice {
  return {id, providerId:id, label:id, model:id, verification:{
    modelId:id, latencyMs:ms, verifiedAt:now, capabilities, checks:{tools:'ok',vision:'tested'}
  }}
}
const manual = candidate('manual', 1200)
const quick = candidate('quick', 210)
const review: ModelChoice = {...candidate('review', 600), reasoningCapabilities:{
  protocol:'openai',modes:['effort'],efforts:['low','medium','high']
}}

it('uses the lowest measured latency for routine work and prefers review capability for troubleshooting', () => {
  const models = [manual, quick, review]
  expect(routeOperator(models,'manual','Open Paint',false,now)).toBe('quick')
  expect(routeOperator(models,'manual','Mera PC theek karo',false,now)).toBe('review')
  expect(routeOperator(models,'manual','Diagnose a failed build',false,now)).toBe('review')
  expect(routeOperator(models,'manual','',false,now)).toBe('manual')
  expect(routeOperator(models,'missing','Open Paint',false,now)).toBe('missing')
  expect(routeOperator([quick, candidate('manual',210)],'manual','Open Paint',false,now)).toBe('manual')
})

it('filters by task requirements and ignores stale, unrelated or untested claims', () => {
  const text = candidate('text', 10, ['tools'])
  const models = [manual, text, candidate('vision', 2, ['vision']),
    {...quick, model:'unrelated'}, {...quick,verification:{...quick.verification!, verifiedAt:now+1}},
    {...quick,verification:{...quick.verification!, verifiedAt:now-4*3600_000}},
    {...quick,verification:{...quick.verification!, checks:undefined}}]
  expect(routeOperator(models,'manual','Open Paint',false,now)).toBe('manual')
  expect(routeOperator(models,'manual','Collect three sources',true,now)).toBe('text')
})
