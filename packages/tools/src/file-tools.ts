import { randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import type { JsonSchema } from '@openassist/providers'
import {
  ToolError,
  assertNotAborted,
  defineTool,
  toSummary,
  type RegisteredTool,
  type ToolDescribeContext,
  type ToolDescription,
  type ToolExecutionOutput
} from './tool'
import { MAX_WORKSPACE_PATH_LENGTH, resolveWorkspacePath, toWorkspaceRelative } from './workspace'

export const MAX_READ_FILE_BYTES = 256 * 1024
export const MAX_WRITE_FILE_BYTES = 1024 * 1024
export const MAX_DIRECTORY_ENTRIES = 500

const pathInputSchema = z.string().max(MAX_WORKSPACE_PATH_LENGTH)

const listDirectoryInputSchema = z.object({ path: pathInputSchema.optional() }).strict()
const readFileInputSchema = z.object({ path: pathInputSchema }).strict()
const writeFileInputSchema = z
  .object({ path: pathInputSchema, content: z.string() })
  .strict()
const moveToTrashInputSchema = z.object({ path: pathInputSchema }).strict()

type ListDirectoryInput = z.infer<typeof listDirectoryInputSchema>
type ReadFileInput = z.infer<typeof readFileInputSchema>
type WriteFileInput = z.infer<typeof writeFileInputSchema>
type MoveToTrashInput = z.infer<typeof moveToTrashInputSchema>

const pathProperty = (description: string): JsonSchema => ({ type: 'string', description })

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  const kilobytes = bytes / 1024
  if (kilobytes < 1024) return `${kilobytes.toFixed(1)} KB`
  return `${(kilobytes / 1024).toFixed(1)} MB`
}

const systemErrorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined

const isMissingEntry = (error: unknown): boolean => {
  const code = systemErrorCode(error)
  return code === 'ENOENT' || code === 'ENOTDIR'
}

const statOrUndefined = async (absolutePath: string, displayPath: string): Promise<Stats | undefined> => {
  try {
    return await stat(absolutePath)
  } catch (error) {
    if (isMissingEntry(error)) return undefined
    throw new ToolError('IO_ERROR', `${displayPath} could not be inspected`)
  }
}

const statOrNotFound = async (absolutePath: string, displayPath: string): Promise<Stats> => {
  const stats = await statOrUndefined(absolutePath, displayPath)
  if (stats === undefined) throw new ToolError('NOT_FOUND', `${displayPath} does not exist`)
  return stats
}

interface ResolvedTarget {
  readonly absolutePath: string
  readonly displayPath: string
}

const resolveTarget = (
  context: ToolDescribeContext,
  requestedPath: string | undefined
): ResolvedTarget => {
  const absolutePath = resolveWorkspacePath(context.workspaceRoot, requestedPath ?? '.')
  return { absolutePath, displayPath: toWorkspaceRelative(context.workspaceRoot, absolutePath) }
}

const describeTarget = (
  title: string,
  detail: (displayPath: string) => string,
  context: ToolDescribeContext,
  requestedPath: string | undefined
): ToolDescription => {
  const target = resolveTarget(context, requestedPath)
  return { title, detail: detail(target.displayPath), paths: [target.absolutePath] }
}

const compareEntries = (
  left: { readonly name: string; readonly directory: boolean },
  right: { readonly name: string; readonly directory: boolean }
): number => {
  if (left.directory !== right.directory) return left.directory ? -1 : 1
  if (left.name === right.name) return 0
  return left.name < right.name ? -1 : 1
}

export const listDirectoryTool: RegisteredTool = defineTool<ListDirectoryInput>({
  name: 'list_directory',
  title: 'List directory',
  description:
    'List the files and folders of a directory inside the workspace. Paths are workspace-relative and default to the workspace root.',
  category: 'read',
  risk: 'low',
  requiresWorkspace: true,
  requiresApproval: false,
  inputSchema: listDirectoryInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      path: pathProperty('Workspace-relative directory path. Defaults to the workspace root.')
    },
    required: [],
    additionalProperties: false
  },
  describe: (input, context) =>
    describeTarget('List directory', (displayPath) => `List ${displayPath}`, context, input.path),
  execute: async (input, context): Promise<ToolExecutionOutput> => {
    assertNotAborted(context.signal)
    const { absolutePath, displayPath } = resolveTarget(context, input.path)
    const stats = await statOrNotFound(absolutePath, displayPath)
    assertNotAborted(context.signal)
    if (!stats.isDirectory()) {
      throw new ToolError('INVALID_INPUT', `${displayPath} is not a directory`)
    }

    let entries: readonly { readonly name: string; readonly directory: boolean }[]
    try {
      entries = (await readdir(absolutePath, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        directory: entry.isDirectory()
      }))
    } catch {
      throw new ToolError('IO_ERROR', `${displayPath} could not be listed`)
    }
    assertNotAborted(context.signal)

    const sorted = [...entries].sort(compareEntries)
    const visible = sorted.slice(0, MAX_DIRECTORY_ENTRIES)
    const hidden = sorted.length - visible.length
    const lines = visible.map((entry) => (entry.directory ? `${entry.name}/` : entry.name))
    const listing = lines.length === 0 ? '(empty directory)' : lines.join('\n')
    const truncationNote =
      hidden > 0 ? `\n… ${hidden} more ${hidden === 1 ? 'entry' : 'entries'} not shown` : ''

    return {
      summary: toSummary(
        hidden > 0
          ? `Listed ${displayPath} (${visible.length} of ${sorted.length} entries)`
          : `Listed ${displayPath} (${sorted.length} ${sorted.length === 1 ? 'entry' : 'entries'})`
      ),
      content: `${displayPath}\n${listing}${truncationNote}`
    }
  }
})

export const readFileTool: RegisteredTool = defineTool<ReadFileInput>({
  name: 'read_file',
  title: 'Read file',
  description:
    'Read a UTF-8 text file inside the workspace. Binary files and files larger than 256 KB are rejected.',
  category: 'read',
  risk: 'low',
  requiresWorkspace: true,
  requiresApproval: false,
  inputSchema: readFileInputSchema,
  jsonSchema: {
    type: 'object',
    properties: { path: pathProperty('Workspace-relative path of the file to read.') },
    required: ['path'],
    additionalProperties: false
  },
  describe: (input, context) =>
    describeTarget('Read file', (displayPath) => `Read ${displayPath}`, context, input.path),
  execute: async (input, context): Promise<ToolExecutionOutput> => {
    assertNotAborted(context.signal)
    const { absolutePath, displayPath } = resolveTarget(context, input.path)
    const stats = await statOrNotFound(absolutePath, displayPath)
    assertNotAborted(context.signal)
    if (stats.isDirectory()) {
      throw new ToolError('INVALID_INPUT', `${displayPath} is a directory, not a file`)
    }
    if (stats.size > MAX_READ_FILE_BYTES) {
      throw new ToolError(
        'TOO_LARGE',
        `${displayPath} is ${formatBytes(stats.size)}, which exceeds the ${formatBytes(MAX_READ_FILE_BYTES)} read limit`
      )
    }

    let content: string
    try {
      content = await readFile(absolutePath, 'utf8')
    } catch (error) {
      if (isMissingEntry(error)) throw new ToolError('NOT_FOUND', `${displayPath} does not exist`)
      throw new ToolError('IO_ERROR', `${displayPath} could not be read`)
    }
    assertNotAborted(context.signal)
    if (content.includes('\0')) {
      throw new ToolError('UNSUPPORTED', `${displayPath} looks binary; binary files are not supported`)
    }

    return {
      summary: toSummary(`Read ${displayPath} (${formatBytes(stats.size)})`),
      content
    }
  }
})

export const writeFileTool: RegisteredTool = defineTool<WriteFileInput>({
  name: 'write_file',
  title: 'Write file',
  description:
    'Create or overwrite a UTF-8 text file inside the workspace, creating missing parent directories. Content is limited to 1 MB.',
  category: 'write',
  risk: 'medium',
  requiresWorkspace: true,
  requiresApproval: true,
  inputSchema: writeFileInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      path: pathProperty('Workspace-relative path of the file to write.'),
      content: { type: 'string', description: 'Full UTF-8 content of the file.' }
    },
    required: ['path', 'content'],
    additionalProperties: false
  },
  describe: (input, context) => {
    const target = resolveTarget(context, input.path)
    const bytes = Buffer.byteLength(input.content, 'utf8')
    return {
      title: 'Write file',
      detail: `Write ${bytes} ${bytes === 1 ? 'byte' : 'bytes'} to ${target.displayPath}`,
      paths: [target.absolutePath]
    }
  },
  execute: async (input, context): Promise<ToolExecutionOutput> => {
    assertNotAborted(context.signal)
    const { absolutePath, displayPath } = resolveTarget(context, input.path)
    const bytes = Buffer.byteLength(input.content, 'utf8')
    if (bytes > MAX_WRITE_FILE_BYTES) {
      throw new ToolError(
        'TOO_LARGE',
        `The content is ${formatBytes(bytes)}, which exceeds the ${formatBytes(MAX_WRITE_FILE_BYTES)} write limit`
      )
    }
    if (displayPath === '.') {
      throw new ToolError('INVALID_INPUT', 'The workspace root is a directory and cannot be written')
    }

    const existing = await statOrUndefined(absolutePath, displayPath)
    if (existing?.isDirectory() === true) {
      throw new ToolError('INVALID_INPUT', `${displayPath} is a directory, not a file`)
    }
    assertNotAborted(context.signal)

    // File tools own the affected paths; UI descriptions also contain URLs and
    // shell working directories and must never be interpreted as write targets.
    await context.checkpointBeforeWrite?.([displayPath])
    assertNotAborted(context.signal)
    resolveWorkspacePath(context.workspaceRoot, input.path)
    const directory = dirname(absolutePath)
    try {
      await mkdir(directory, { recursive: true })
    } catch {
      throw new ToolError('IO_ERROR', `The parent directory of ${displayPath} could not be created`)
    }
    assertNotAborted(context.signal)

    // Atomic replace: write a sibling temp file and rename it over the target so a crash can
    // never leave a partially written file behind.
    const temporaryPath = join(directory, `.${basename(absolutePath)}.${randomUUID()}.tmp`)
    try {
      await writeFile(temporaryPath, input.content, { encoding: 'utf8', flag: 'wx' })
      await rename(temporaryPath, absolutePath)
    } catch {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
      throw new ToolError('IO_ERROR', `${displayPath} could not be written`)
    }

    const action = existing === undefined ? 'Created' : 'Overwrote'
    return {
      summary: toSummary(`${action} ${displayPath} (${formatBytes(bytes)})`),
      content: `${action} ${displayPath} with ${bytes} ${bytes === 1 ? 'byte' : 'bytes'} of UTF-8 content.`
    }
  }
})

export const moveToTrashTool: RegisteredTool = defineTool<MoveToTrashInput>({
  name: 'move_to_trash',
  title: 'Move to trash',
  description:
    'Move a file or folder inside the workspace to the operating system trash. Items are recoverable and never permanently deleted.',
  category: 'delete',
  risk: 'destructive',
  requiresWorkspace: true,
  requiresApproval: true,
  inputSchema: moveToTrashInputSchema,
  jsonSchema: {
    type: 'object',
    properties: { path: pathProperty('Workspace-relative path of the file or folder to trash.') },
    required: ['path'],
    additionalProperties: false
  },
  describe: (input, context) =>
    describeTarget(
      'Move to trash',
      (displayPath) => `Move ${displayPath} to the trash`,
      context,
      input.path
    ),
  execute: async (input, context): Promise<ToolExecutionOutput> => {
    assertNotAborted(context.signal)
    const { absolutePath, displayPath } = resolveTarget(context, input.path)
    if (displayPath === '.') {
      throw new ToolError('INVALID_INPUT', 'The workspace root itself cannot be moved to the trash')
    }

    const trashItem = context.trashItem
    if (trashItem === undefined) {
      // Never fall back to permanent deletion: a missing trash implementation is unsupported.
      throw new ToolError('UNSUPPORTED', 'Moving items to the trash is not available on this system')
    }

    const stats = await statOrNotFound(absolutePath, displayPath)
    assertNotAborted(context.signal)
    await context.checkpointBeforeWrite?.([displayPath])
    assertNotAborted(context.signal)
    resolveWorkspacePath(context.workspaceRoot, input.path)

    try {
      await trashItem(absolutePath)
    } catch {
      throw new ToolError('IO_ERROR', `${displayPath} could not be moved to the trash`)
    }

    const kind = stats.isDirectory() ? 'folder' : 'file'
    return {
      summary: toSummary(`Moved ${displayPath} to the trash`),
      content: `Moved the ${kind} ${displayPath} to the trash. It can be restored from the system trash.`
    }
  }
})

export function createFileTools(): readonly RegisteredTool[] {
  return [listDirectoryTool, readFileTool, writeFileTool, moveToTrashTool]
}

export type { ListDirectoryInput, MoveToTrashInput, ReadFileInput, WriteFileInput }
