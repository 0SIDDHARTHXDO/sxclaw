import { z } from 'zod'

export const androidBuildReadinessInputSchema = z.object({
  project: z.string().max(500), module: z.string().max(300), variant: z.string().max(80)
}).strict()
export type AndroidBuildReadinessInput = z.infer<typeof androidBuildReadinessInputSchema>
export const androidBuildReadinessSchema = z.object({
  ready: z.boolean(),
  missingSdkPackages: z.array(z.string().regex(/^(?:platforms;android-\d{1,2}|build-tools;\d+\.\d+\.\d+)$/u)).max(2).optional(),
  blockers: z.array(z.string().max(1600)).max(32),
  notes: z.array(z.string().max(1600)).max(32),
  gradleVersion: z.string().max(100).nullable(),
  agpVersion: z.string().max(100).nullable(),
  jdkMajor: z.number().int().nullable(),
  distributionState: z.string().max(80),
  taskPreview: z.string().max(2000).nullable()
}).strict()
const errorSchema = z.object({ code: z.string(), message: z.string() }).strict()
export const androidBuildReadinessResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: androidBuildReadinessSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export const androidBuildCancelResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ cancelled: z.boolean() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
