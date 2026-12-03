/**
 * Grounded labels for real coding-agent tool calls.
 *
 * The agent loop hands us the model's requested tool name and JSON arguments.
 * This module extracts only the small, reviewable facts needed for the activity
 * row (a path, a query, a task id, a proposed-change count). It never reads or
 * echoes file contents, prompts, credentials or arbitrary argument values.
 */

export type AgentActivityKind = 'thinking' | 'tool' | 'file' | 'search' | 'test' | 'patch' | 'verify' | 'approval' | 'error' | 'done'

export interface AgentToolActivity {
  readonly kind: AgentActivityKind
  readonly label: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseArguments = (raw: string): Record<string, unknown> | null => {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 50_000) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

const text = (value: unknown, max = 160): string | null =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim().slice(0, max) : null

export const describeAgentToolCall = (call: {
  readonly name: string
  readonly arguments: string
}): AgentToolActivity => {
  const args = parseArguments(call.arguments)
  switch (call.name) {
    case 'read_file': {
      const path = text(args?.['path'] ?? '')
      return { kind: 'file', label: path === null ? 'Reading a workspace file' : `Reading ${path}` }
    }
    case 'list_dir': {
      const dir = typeof args?.['dir'] === 'string' ? args['dir'].trim().slice(0, 160) : ''
      return { kind: 'tool', label: dir.length === 0 ? 'Listing the workspace root' : `Listing ${dir}` }
    }
    case 'search_code': {
      const query = text(args?.['query'] ?? '')
      return { kind: 'search', label: query === null ? 'Searching the workspace' : `Searching for "${query}"` }
    }
    case 'propose_patch': {
      const ops = Array.isArray(args?.['ops']) ? args['ops'] : []
      const first = ops.find((entry): entry is Record<string, unknown> => isRecord(entry))
      const path = text(first?.['path'] ?? '')
      const count = ops.length
      return {
        kind: 'patch',
        label: path === null
          ? `Preparing ${count === 0 ? 'a' : String(count)} proposed change${count === 1 ? '' : 's'}`
          : `Preparing ${count === 0 ? 'a' : String(count)} proposed change${count === 1 ? '' : 's'} · ${path}`
      }
    }
    case 'run_task': {
      const taskId = text(args?.['taskId'] ?? '', 120)
      const isTest = taskId !== null && /test|pytest|vitest|jest|spec/iu.test(taskId)
      return {
        kind: isTest ? 'test' : 'tool',
        label: taskId === null ? 'Running a project task' : `Running task ${taskId}`
      }
    }
    case 'verify': {
      const stages = Array.isArray(args?.['stages'])
        ? args['stages'].filter((entry): entry is string => typeof entry === 'string').slice(0, 8)
        : []
      return {
        kind: 'verify',
        label: stages.length === 0 ? 'Verifying the project' : `Verifying: ${stages.join(', ')}`
      }
    }
    case 'browser_verify': {
      const url = text(args?.['url'] ?? '', 120) ?? text(args?.['taskId'] ?? '', 120)
      return { kind: 'verify', label: url === null ? 'Verifying the running app' : `Verifying ${url}` }
    }
    case 'update_plan':
      return { kind: 'thinking', label: 'Updating the plan' }
    case 'env.inspect':
      return { kind: 'tool', label: 'Inspecting the resolved environment' }
    default:
      return { kind: 'tool', label: call.name.slice(0, 160) }
  }
}
