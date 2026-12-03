import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { MAX_READ_FILE_BYTES, MAX_WRITE_FILE_BYTES } from './file-tools'
import {
  ToolError,
  assertNotAborted,
  defineTool,
  toSummary,
  type RegisteredTool
} from './tool'
import { MAX_WORKSPACE_PATH_LENGTH, resolveWorkspacePath, toWorkspaceRelative } from './workspace'

const editFileInputSchema = z.object({
  path: z.string().max(MAX_WORKSPACE_PATH_LENGTH),
  oldText: z.string().min(1).max(MAX_WRITE_FILE_BYTES),
  newText: z.string().max(MAX_WRITE_FILE_BYTES),
  expectedMatches: z.number().int().min(1).max(1_000).optional()
}).strict()

type EditFileInput = z.infer<typeof editFileInputSchema>

const countOccurrences = (haystack: string, needle: string): number => {
  let count = 0
  let index = haystack.indexOf(needle)
  while (index !== -1) {
    count += 1
    index = haystack.indexOf(needle, index + needle.length)
  }
  return count
}

const replaceAll = (haystack: string, needle: string, replacement: string): string =>
  haystack.split(needle).join(replacement)

/**
 * Exact-match editing only. Fuzzy matching would let a model silently change the wrong region, so
 * a mismatch in the occurrence count is a hard failure that reports what was actually found.
 */
export const editFileTool: RegisteredTool = defineTool<EditFileInput>({
  name: 'edit_file',
  title: 'Edit file',
  description:
    'Replace an exact snippet of text inside a workspace file. The snippet must match exactly and the number of matches must equal expectedMatches (default 1).',
  category: 'write',
  risk: 'medium',
  requiresWorkspace: true,
  requiresApproval: true,
  inputSchema: editFileInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Workspace-relative file path.' },
      oldText: { type: 'string', description: 'Exact text to replace. Must already exist in the file.' },
      newText: { type: 'string', description: 'Replacement text. May be empty to delete the snippet.' },
      expectedMatches: {
        type: 'integer',
        minimum: 1,
        description: 'How many occurrences are expected. Defaults to 1; the edit fails if the real count differs.'
      }
    },
    required: ['path', 'oldText', 'newText'],
    additionalProperties: false
  },
  describe(input, context) {
    const absolutePath = resolveWorkspacePath(context.workspaceRoot, input.path)
    const displayPath = toWorkspaceRelative(context.workspaceRoot, absolutePath)
    const expected = input.expectedMatches ?? 1
    return {
      title: 'Edit file',
      detail: `${displayPath} · ${expected} replacement${expected === 1 ? '' : 's'}`,
      paths: [absolutePath]
    }
  },
  async execute(input, context) {
    assertNotAborted(context.signal)

    const absolutePath = resolveWorkspacePath(context.workspaceRoot, input.path)
    const displayPath = toWorkspaceRelative(context.workspaceRoot, absolutePath)
    const expected = input.expectedMatches ?? 1

    let stats
    try {
      stats = await stat(absolutePath)
    } catch {
      throw new ToolError('NOT_FOUND', `${displayPath} does not exist`)
    }
    if (stats.isDirectory()) throw new ToolError('INVALID_INPUT', `${displayPath} is a directory`)
    if (stats.size > MAX_READ_FILE_BYTES) {
      throw new ToolError('TOO_LARGE', `${displayPath} is larger than the ${MAX_READ_FILE_BYTES} byte edit limit`)
    }

    let original: string
    try {
      original = await readFile(absolutePath, 'utf8')
    } catch {
      throw new ToolError('IO_ERROR', `${displayPath} could not be read`)
    }
    if (original.includes('\u0000')) {
      throw new ToolError('UNSUPPORTED', `${displayPath} looks binary and cannot be edited as text`)
    }

    const matches = countOccurrences(original, input.oldText)
    if (matches !== expected) {
      throw new ToolError(
        'INVALID_INPUT',
        `Expected ${expected} match${expected === 1 ? '' : 'es'} in ${displayPath} but found ${matches}. Read the file and retry with an exact snippet.`
      )
    }

    const updated = replaceAll(original, input.oldText, input.newText)
    const byteLength = Buffer.byteLength(updated, 'utf8')
    if (byteLength > MAX_WRITE_FILE_BYTES) {
      throw new ToolError('TOO_LARGE', `The edited file would exceed the ${MAX_WRITE_FILE_BYTES} byte write limit`)
    }

    assertNotAborted(context.signal)
    await context.checkpointBeforeWrite?.([displayPath])
    assertNotAborted(context.signal)
    const directory = dirname(absolutePath)
    const temporaryPath = join(directory, `.${randomUUID()}.tmp`)
    try {
      await writeFile(temporaryPath, updated, { encoding: 'utf8', flag: 'wx' })
      await rename(temporaryPath, absolutePath)
    } catch {
      await rm(temporaryPath, { force: true })
      throw new ToolError('IO_ERROR', `${displayPath} could not be written`)
    }

    return {
      summary: toSummary(`Edited ${displayPath} · ${matches} replacement${matches === 1 ? '' : 's'}`),
      content: `Applied ${matches} replacement${matches === 1 ? '' : 's'} in ${displayPath}. The file is now ${byteLength} bytes.`
    }
  }
})
