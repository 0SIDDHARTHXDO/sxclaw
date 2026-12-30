import { z } from 'zod'

const repo = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$/)
const target = z.string().trim().regex(/^[A-Za-z0-9_][A-Za-z0-9_./-]{0,175}\.(?:py|[cm]?[jt]s)$/)
  .refine(name => name.split('/').every(part => part && !part.startsWith('.')))
export const hostedSourcePath = target
export const hostedPaths = (input:string) => input.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
function fileList(max:number) {
  const list = z.array(target).min(1).max(max)
  // Keep the intermediate value a string even when a path fails validation.
  // Cross-field refinements can still run when an individual field is invalid.
  return z.string().max(max*190).refine(input=>{
    const files=hostedPaths(input)
    return files.length<=max && new Set(files).size===files.length && list.safeParse(files).success
  }).transform(input=>hostedPaths(input).join('\n'))
}
const run = z.number().int().positive().safe()
const revision = z.string().regex(/^[a-f0-9]{40}$/)
export const hostedRequestSchema = z.discriminatedUnion('action', [
  z.object({ action:z.literal('export') }).strict(),
  z.object({ action:z.literal('inspect'), repo }).strict(),
  z.object({ action:z.literal('start'), repo, revision, source:fileList(8), tests:fileList(16),
    task:z.string().trim().min(5).max(1200).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+$/u) }).strict(),
  z.object({ action:z.enum(['cancel','open','patch']), repo, run }).strict()
]).refine(input => {
  if(input.action!=='start')return true
  const tests=hostedPaths(input.tests)
  return hostedPaths(input.source).every(name=> !tests.includes(name) &&
    !/(^|\/)(__tests__|tests?|specs?)\/|(^|\/)test_|[._](test|spec)\./i.test(name) &&
    tests.some(t=>t.endsWith('.py')===name.endsWith('.py')))
}, 'Keep tests read-only and provide at least one suite for each runtime.')
export const hostedRunSchema = z.object({
  id:run, revision, state:z.string().max(40), created:z.string().max(40), title:z.string().max(120)
}).strict()
export const hostedInfoSchema = z.object({
  message:z.string().max(500),
  ready:z.boolean().optional(), revision:revision.optional(), branch:z.string().max(255).optional(),
  visibility:z.enum(['public','private']).optional(), jobs:z.array(hostedRunSchema).max(15).optional(),
  patch:z.string().max(262144).optional()
}).strict()
export type HostedRequest = z.infer<typeof hostedRequestSchema>
export type HostedInfo = z.infer<typeof hostedInfoSchema>
export const hostedResultSchema = z.discriminatedUnion('ok', [
  z.object({ok:z.literal(true), data:hostedInfoSchema}).strict(),
  z.object({ok:z.literal(false), error:z.object({code:z.string(),message:z.string().max(500)})}).strict()
])
export type HostedResult = z.infer<typeof hostedResultSchema>
