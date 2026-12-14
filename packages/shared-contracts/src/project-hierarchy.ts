import { z } from 'zod'

export const projectHierarchySchema = z.object({
  path: z.string().max(1024),
  name: z.string().max(200),
  format: z.enum(['sln', 'slnx']),
  projects: z.array(z.object({
    name: z.string().max(200), path: z.string().max(1024), kind: z.enum(['csharp', 'cpp', 'unknown']), exists: z.boolean(),
    /** Stable solution-scoped identity, not a display name. */
    id: z.string().max(2049).optional(),
    sourceFiles: z.array(z.string().max(1024)).max(8192), references: z.array(z.string().max(1024)).max(256),
    frameworks: z.array(z.string().max(120)).max(32), outputType: z.string().max(100).nullable(),
    projectSdk: z.string().max(200).nullable().default(null),
    testProject: z.boolean().default(false),
    packages: z.array(z.string().max(300)).max(256).default([]),
    frameworkReferences: z.array(z.string().max(200)).max(64).default([]),
    notes: z.array(z.string().max(600)).max(64)
  }).strict()).max(256),
  notes: z.array(z.string().max(600)).max(64)
}).strict()
export type ProjectHierarchy = z.infer<typeof projectHierarchySchema>
export const projectHierarchyResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(projectHierarchySchema).max(24) }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type ProjectHierarchyResult = z.infer<typeof projectHierarchyResultSchema>
