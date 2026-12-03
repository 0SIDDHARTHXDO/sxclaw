import { toolDescriptorSchema } from '@openassist/shared-contracts'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ToolRegistry, createDefaultToolRegistry, listDirectoryTool, readFileTool } from './index'

describe('ToolRegistry', () => {
  it('lists descriptors that satisfy the shared tool descriptor contract', () => {
    const descriptors = createDefaultToolRegistry().list()

    expect(z.array(toolDescriptorSchema).safeParse(descriptors).success).toBe(true)
    expect(descriptors.map((descriptor) => descriptor.name)).toEqual([
      'list_directory',
      'read_file',
      'write_file',
      'move_to_trash',
      'edit_file',
      'run_shell',
      'deps_install',
      'env_check',
      'web_fetch',
      'web_search',
      'browser_open',
      'browser_act',
      'browser_read',
      'computer_use'
    ])
  })

  it('exposes model-ready definitions', () => {
    const definitions = createDefaultToolRegistry().definitions()

    expect(definitions).toHaveLength(14)
    expect(definitions[0]).toEqual({
      name: listDirectoryTool.name,
      description: listDirectoryTool.description,
      inputSchema: listDirectoryTool.jsonSchema
    })
    for (const definition of definitions) {
      expect(definition.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
    }
  })

  it('resolves registered tools by name and returns undefined otherwise', () => {
    const registry = createDefaultToolRegistry()

    expect(registry.get('read_file')).toBe(readFileTool)
    expect(registry.get('rm_rf')).toBeUndefined()
    expect(registry.get('')).toBeUndefined()
  })

  it('rejects duplicate tool names', () => {
    expect(() => new ToolRegistry([readFileTool, readFileTool])).toThrow(TypeError)
  })

  it('supports registries with a custom tool subset', () => {
    const registry = new ToolRegistry([readFileTool])

    expect(registry.list()).toHaveLength(1)
    expect(registry.get('write_file')).toBeUndefined()
  })
})
