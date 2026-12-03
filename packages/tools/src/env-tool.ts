import { z } from 'zod'
import { compareVersionToConstraint } from '@openassist/environment'
import { assertNotAborted, defineTool, toSummary, type RegisteredTool } from './tool'
import { MAX_WORKSPACE_PATH_LENGTH, resolveWorkspacePath, toWorkspaceRelative } from './workspace'

/** Read-only means no child processes, including PATH lookup helpers and version commands. */
export const ENV_CHECK_TIMEOUT_MS = 10_000
const envCheckInputSchema = z.object({
  tool: z.enum(['node', 'python', 'git', 'go', 'rustc', 'dotnet', 'java', 'cargo']),
  constraint: z.string().min(1).max(60).optional(),
  cwd: z.string().max(MAX_WORKSPACE_PATH_LENGTH).optional()
}).strict()
type EnvCheckInput = z.infer<typeof envCheckInputSchema>

export const envCheckTool: RegisteredTool = defineTool<EnvCheckInput>({
  name: 'env_check',
  title: 'Check environment tool',
  description: 'Read the workspace’s resolved runtime and recorded probe health. Does not execute PATH commands, run a new probe or install anything. Fresh verification requires approved Project setup.',
  category: 'read', risk: 'low', requiresWorkspace: true, requiresApproval: false,
  inputSchema: envCheckInputSchema,
  jsonSchema: {
    type: 'object', properties: {
      tool: { type: 'string', enum: ['node', 'python', 'git', 'go', 'rustc', 'dotnet', 'java', 'cargo'] },
      constraint: { type: 'string', description: 'Optional version constraint, e.g. >=20 or ^3.12.' },
      cwd: { type: 'string', description: 'Workspace-relative context; never used to execute a command.' }
    }, required: ['tool'], additionalProperties: false
  },
  describe(input, context) {
    const cwd = resolveWorkspacePath(context.workspaceRoot, input.cwd ?? '.')
    return { title: `Check ${input.tool}`, detail: `Read recorded ${input.tool} readiness · ${toWorkspaceRelative(context.workspaceRoot, cwd)}`, paths: [cwd] }
  },
  async execute(input, context) {
    assertNotAborted(context.signal)
    const cwd = resolveWorkspacePath(context.workspaceRoot, input.cwd ?? '.')
    const tool = input.tool === 'java' ? 'jdk' : input.tool === 'rustc' || input.tool === 'cargo' ? 'rust' : input.tool
    const record = context.environmentTools?.find(row => row.tool === tool)
    if (record === undefined) return {
      summary: toSummary(`${input.tool}: no resolved probe record`),
      content: [`Tool: ${input.tool}`, 'Result: NOT RESOLVED from the workspace’s recorded environment.',
        'Version/constraint: unknown. Absence of a record is not proof the tool is absent from the machine.',
        'Use Project setup to review an exact native probe or installation. No command was executed.'].join('\n')
    }
    const version = record.health === 'healthy' ? record.version : null
    const verdict = version === null ? 'unknown' : compareVersionToConstraint(version, input.constraint ?? null)
    return {
      summary: toSummary(`${input.tool} ${version ?? 'unverified'} (${verdict}) in ${toWorkspaceRelative(context.workspaceRoot, cwd)}`),
      content: [`Tool: ${input.tool}`, `Path: ${record.path}`, `Version: ${version ?? 'unknown'}`, `Recorded health: ${record.health}`,
        input.constraint === undefined ? 'Constraint: none requested.' : `Constraint ${input.constraint}: ${verdict}.`,
        'Recorded probe evidence only, not a fresh execution or functional project test.',
        'Read-only check — no install was performed and no command was executed.',
        'Review Project setup for fresh verification or missing tools.'].join('\n')
    }
  }
})
