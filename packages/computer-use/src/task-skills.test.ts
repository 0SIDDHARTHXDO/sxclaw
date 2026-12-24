import { it, expect } from 'vitest'
import { TaskSkills } from './task-skills'
import { batchKind } from './batch-intent'
import { milestones } from './mission'
import { OPERATOR_TOOLS } from './operator-tools'

it('selects only relevant skills and moves from preparation to verification without collecting stale instructions', () => {
  const skills = new TaskSkills(new Set(OPERATOR_TOOLS.map(t => t.name)))
  const first = skills.guide('Research available flights',new Set(),'',1,3,40)
  expect(first).toContain('Source tracking')
  expect(first).not.toContain('Calendar checks')
  expect(skills.guide('Research available flights',new Set(['research_capture']),'',1,3,39)).toContain('conflicting sources')
  const next = skills.guide('Schedule a meeting',new Set(),'',2,3,36)
  expect(next).toContain('Calendar checks')
  expect(next).not.toContain('Source tracking')
  const history = [{role:'system' as const,content:'Existing rules'}]
  expect(skills.attach(history, first)[0]!.content).toContain(first)
  expect(skills.attach(history, next)[0]!.content).not.toContain(first)
  expect(history[0]!.content).toBe('Existing rules')
  const correction = skills.guide('Check the work',new Set(),'Export an image PRIVATE_VALUE',3,3,5)
  expect(correction).toContain('Export review')
  expect(correction).not.toContain('PRIVATE_VALUE')
})

it('filters unsupported tool advice and ignores words inside URLs and quoted literals', () => {
  const skills = new TaskSkills(new Set(['calculate','need_user']))
  expect(skills.guide('Audit CSV files',new Set(),'',1,1,40)).not.toMatch(/audit_batch|workspace_batch|read_text/)
  expect(batchKind('Type "audit the csv" here')).toBeUndefined()
  expect(batchKind('Check https://example.test/logs')).toBeUndefined()
  expect(batchKind('Mere CSV files ka summary do')).toBe('tables')
  expect(batchKind('Check server logs')).toBe('logs')
  expect(batchKind('Review notes')).toBeUndefined()
})

it('splits mixed language steps outside quoted instructions only', () => {
  expect(milestones('Type “save then close” uske bad file kholo iske baad check फिर save'))
    .toEqual(['Type “save then close”', 'file kholo', 'check', 'save'])
})

it.each([
  ['Process all files in parallel', 'Batch delivery'],
  ['Research solar panel efficiency', 'Source tracking'],
  ['WhatsApp pe reply bhejo', 'Message delivery'],
  ['Registration form bharo', 'Form review'],
  ['Schedule appointment', 'Calendar checks'],
  ['Verify the Excel workbook', 'Workbook validation'],
  ['Review my slides', 'Presentation review'],
  ['Run project tests', 'Build triage'],
  ['Organise this folder', 'File integrity'],
  ['Resize an image', 'Export review'],
  ['WiFi theek karo', 'Reversible repair'],
  ['Wait for the download', 'Event monitoring']
])('routes %s using available tools', (goal, expected) => {
  const skills = new TaskSkills(new Set(OPERATOR_TOOLS.map(t => t.name)))
  expect(skills.guide(goal,new Set(),'',1,1,40)).toContain(expected)
})

it('keeps retry and failure guidance local to one goal', () => {
  const skills = new TaskSkills(new Set(['read_text']))
  const guide = () => skills.guide('Inspect a form', new Set(), '', 1, 1, 30)
  skills.outcome('read_text', false)
  expect(guide()).toContain('Last action failed')
  expect(skills.refuse()).toBe(false)
  expect(guide()).toContain('Completion was refused')
  skills.outcome('goal_results', true)
  expect(skills.refuse()).toBe(false)
  expect(skills.refuse()).toBe(true)
  skills.reset()
  expect(guide()).not.toMatch(/Completion was refused|Last action failed/)
})
