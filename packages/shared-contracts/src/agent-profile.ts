import { z } from 'zod'
import type { ExecutionMode } from './sentinel/modes'

/** UI profiles do not grant permissions; the execution mode remains a hard ceiling. */
export const agentProfileSchema = z.enum(['chat', 'plan', 'code', 'debug', 'computer', 'web', 'mcp'])
export const codingProfileSchema = z.enum(['chat', 'plan', 'code', 'debug'])
export type AgentProfile = z.infer<typeof agentProfileSchema>
export type CodingProfile = z.infer<typeof codingProfileSchema>

export function executionModeForProfile(profile: AgentProfile): ExecutionMode {
  switch (profile) {
    case 'chat': return 'ask'
    case 'web':
    case 'plan': return 'plan'
    case 'code': return 'code'
    case 'debug': return 'debug'
    case 'mcp':
    case 'computer': return 'agent'
  }
}

export const chatReferenceSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u),
  kind: z.enum(['file', 'selection', 'diagnostics', 'text']),
  name: z.string().trim().min(1).max(500),
  content: z.string().max(200_000)
}).strict()
export type ChatReference = z.infer<typeof chatReferenceSchema>
