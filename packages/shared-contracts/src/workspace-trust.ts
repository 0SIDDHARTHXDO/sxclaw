import { z } from 'zod'

export const workspaceTrustSchema = z.enum(['untrusted', 'trusted'])
export const workspaceTrustResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ trust: workspaceTrustSchema, workspaceAvailable: z.boolean() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export const workspaceTrustSetInputSchema = z.object({ trust: workspaceTrustSchema }).strict()
export type WorkspaceTrust = z.infer<typeof workspaceTrustSchema>
export type WorkspaceTrustResult = z.infer<typeof workspaceTrustResultSchema>
export type WorkspaceTrustSetInput = z.infer<typeof workspaceTrustSetInputSchema>
