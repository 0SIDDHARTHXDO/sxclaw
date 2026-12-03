import { describe, expect, it } from 'vitest'
import { describeAgentToolCall } from './agent-tool-activity'

describe('describeAgentToolCall', () => {
  it('reports the real path, query and task id from tool arguments', () => {
    expect(describeAgentToolCall({ name: 'read_file', arguments: '{"path":"src/app.ts"}' }))
      .toEqual({ kind: 'file', label: 'Reading src/app.ts' })
    expect(describeAgentToolCall({ name: 'search_code', arguments: '{"query":"createServer"}' }))
      .toEqual({ kind: 'search', label: 'Searching for "createServer"' })
    expect(describeAgentToolCall({ name: 'list_dir', arguments: '{"dir":"src"}' }))
      .toEqual({ kind: 'tool', label: 'Listing src' })
    expect(describeAgentToolCall({ name: 'run_task', arguments: '{"taskId":"npm:test"}' }))
      .toEqual({ kind: 'test', label: 'Running task npm:test' })
    expect(describeAgentToolCall({ name: 'verify', arguments: '{"stages":["typecheck","test"]}' }))
      .toEqual({ kind: 'verify', label: 'Verifying: typecheck, test' })
  })

  it('counts proposed changes without echoing their content', () => {
    const activity = describeAgentToolCall({
      name: 'propose_patch',
      arguments: JSON.stringify({ ops: [
        { op: 'CREATE_FILE', path: 'src/a.ts', content: 'SECRET_CONTENT' },
        { op: 'DELETE_FILE', path: 'src/b.ts' }
      ] })
    })
    expect(activity).toEqual({ kind: 'patch', label: 'Preparing 2 proposed changes · src/a.ts' })
    expect(activity.label).not.toContain('SECRET_CONTENT')
  })

  it('does not invent details for malformed arguments', () => {
    expect(describeAgentToolCall({ name: 'read_file', arguments: '{not json' }))
      .toEqual({ kind: 'file', label: 'Reading a workspace file' })
    expect(describeAgentToolCall({ name: 'custom_tool', arguments: '{}' }))
      .toEqual({ kind: 'tool', label: 'custom_tool' })
  })
})
