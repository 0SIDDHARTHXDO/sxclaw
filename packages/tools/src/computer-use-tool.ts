import { z } from 'zod'
import type { JsonSchema } from '@openassist/providers'
import { ToolError, assertNotAborted, defineTool, toSummary, type RegisteredTool } from './tool'

const computerUseInputSchema = z.object({
  task: z.string().trim().min(1).max(4_000)
}).strict()

type ComputerUseInput = z.infer<typeof computerUseInputSchema>

export const computerUseTool: RegisteredTool = defineTool<ComputerUseInput>({
  name: 'computer_use',
  title: 'Computer Use',
  description:
    'Last-resort native GUI control. Use only when no API, skill, shell, or built-in browser path exists. Requires the user to enable Computer Use and approve the task. The user can press Esc at any time to stop.',
  category: 'computer_input',
  risk: 'high',
  requiresWorkspace: false,
  requiresApproval: true,
  inputSchema: computerUseInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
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
    detail: input.task.slice(0, 180),
    paths: []
  }),
  execute: async (input, context) => {
    assertNotAborted(context.signal)
    const runner = context.computerUse
    if (runner === undefined) {
      throw new ToolError('UNSUPPORTED', 'Computer Use is not available in this runtime.')
    }
    const summary = await runner(input.task, context.signal)
    return {
      summary: toSummary(summary),
      content: summary
    }
  }
})
