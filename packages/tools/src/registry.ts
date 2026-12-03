import type { ToolDefinition } from '@openassist/providers'
import type { ToolDescriptor } from '@openassist/shared-contracts'
import { createBrowserTools } from './browser-tools'
import { computerUseTool } from './computer-use-tool'
import { depsInstallTool } from './deps-tool'
import { envCheckTool } from './env-tool'
import { editFileTool } from './edit-tool'
import { createFileTools } from './file-tools'
import { runShellTool } from './shell-tool'
import type { RegisteredTool } from './tool'
import { webFetchTool, webSearchTool } from './web-tools'

export class ToolRegistry {
  readonly #tools: Map<string, RegisteredTool>

  constructor(tools: readonly RegisteredTool[]) {
    const registered = new Map<string, RegisteredTool>()
    for (const tool of tools) {
      if (registered.has(tool.name)) throw new TypeError(`Duplicate tool name: ${tool.name}`)
      registered.set(tool.name, tool)
    }
    this.#tools = registered
  }

  get(name: string): RegisteredTool | undefined {
    return this.#tools.get(name)
  }

  /** Descriptors for the UI and IPC surface; matches `toolDescriptorSchema`. */
  list(): readonly ToolDescriptor[] {
    return [...this.#tools.values()].map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      category: tool.category,
      risk: tool.risk,
      requiresWorkspace: tool.requiresWorkspace,
      requiresApproval: tool.requiresApproval
    }))
  }

  /** Model-ready tool definitions for a provider request. */
  definitions(): readonly ToolDefinition[] {
    return [...this.#tools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.jsonSchema
    }))
  }
}

export function createDefaultToolRegistry(): ToolRegistry {
  return new ToolRegistry([
    ...createFileTools(),
    editFileTool,
    runShellTool,
    depsInstallTool,
    envCheckTool,
    webFetchTool,
    webSearchTool,
    ...createBrowserTools(),
    computerUseTool
  ])
}
