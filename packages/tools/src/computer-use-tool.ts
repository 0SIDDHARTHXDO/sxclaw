import { MAX_DESKTOP_SESSION_MINUTES } from '@openassist/shared-contracts'
import { z } from 'zod'
import type { JsonSchema } from '@openassist/providers'
import { ToolError, assertNotAborted, defineTool, toSummary, type RegisteredTool } from './tool'

const computerUseInputSchema = z.object({
  task: z.string().trim().min(1).max(4_000),
  sessionMinutes: z.number().int().min(1).max(MAX_DESKTOP_SESSION_MINUTES).optional()
}).strict()

type ComputerUseInput = z.infer<typeof computerUseInputSchema>

export const computerUseTool: RegisteredTool = defineTool<ComputerUseInput>({
  name: 'computer_use',
  title: 'Computer Use',
  description:
    'Use the Windows desktop when the user asks you to work in their apps or signed-in browser. Pass the task, app, intended recipient or file, and stop condition to the screen operator. Examples include creating slides in PowerPoint, messaging an identified WhatsApp contact and waiting for a visible result. Requires enabled Computer Use and task approval. F4 stops the session.',
  category: 'computer_input',
  risk: 'high',
  requiresWorkspace: false,
  requiresApproval: true,
  inputSchema: computerUseInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      sessionMinutes: { type: 'integer', minimum: 1, maximum: MAX_DESKTOP_SESSION_MINUTES, description: 'Optional time budget for a requested long task. For a one-hour wait, allow extra time to finish afterward.' },
      task: {
        type: 'string',
        description: 'A precise, self-contained brief: target app, exact goal, data to enter, and stop conditions.'
      }
    },
    required: ['task'],
    additionalProperties: false
  } satisfies JsonSchema,
  describe: (input) => ({
    title: 'Computer Use',
    detail: [input.task, input.sessionMinutes ? `Session limit: ${input.sessionMinutes} minutes` : ''].filter(Boolean).join(' · '),
    paths: []
  }),
  execute: async (input, context) => {
    assertNotAborted(context.signal)
    const runner = context.computerUse
    if (runner === undefined) {
      throw new ToolError('UNSUPPORTED', 'Computer Use is not available in this runtime.')
    }
    const summary = await runner(input.task, context.signal, input.sessionMinutes)
    return {
      summary: toSummary(summary),
      content: summary
    }
  }
})
