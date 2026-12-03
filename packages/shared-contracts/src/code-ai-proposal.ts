/**
 * Session G — parse and validate an AI-proposed file set.
 *
 * The model's response is untrusted text. We extract ONE JSON object, validate it
 * with a strict schema, bound every field, and convert it to patch ops. No code
 * from the response runs, no path bypasses the patch engine's confinement, and a
 * malformed/ambiguous answer is refused rather than partially applied.
 */

import { z } from 'zod'
import type { CodePatchOp } from './ide-patch'
import type { CodeAIAction } from './code-ai'

const relPathSchema = z.string().min(1).max(4_096)
const fileSchema = z.object({
  path: relPathSchema,
  action: z.enum(['create', 'modify', 'delete']),
  content: z.string().max(400_000).optional()
}).strict()

export const aiProposalPayloadSchema = z.object({
  summary: z.string().max(4_000).optional(),
  files: z.array(fileSchema).min(1).max(64)
}).strict()

export type AiProposalPayload = z.infer<typeof aiProposalPayloadSchema>

export interface ParsedAiProposal {
  readonly summary: string
  readonly files: readonly {
    readonly path: string
    readonly change: 'create' | 'modify' | 'delete'
    readonly content: string | null
  }[]
  readonly ops: readonly CodePatchOp[]
}

export class AiProposalFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AiProposalFormatError'
  }
}

/** Pull the first fenced JSON block, else the widest {...} span. */
const extractJson = (text: string): string | null => {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(text)
  if (fenced !== null && fenced[1] !== undefined && fenced[1].trim().length > 0) return fenced[1].trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  return start >= 0 && end > start ? text.slice(start, end + 1) : null
}

export function parseAiProposal(text: string): ParsedAiProposal {
  const raw = extractJson(text)
  if (raw === null) {
    throw new AiProposalFormatError('The model did not return a structured file proposal. No files were changed.')
  }
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(raw)
  } catch {
    throw new AiProposalFormatError('The model returned malformed JSON. No files were changed.')
  }
  const parsed = aiProposalPayloadSchema.safeParse(parsedJson)
  if (!parsed.success) {
    throw new AiProposalFormatError(
      `The proposal is invalid: ${parsed.error.issues[0]?.message ?? 'unknown shape'}. No files were changed.`
    )
  }
  const seen = new Set<string>()
  const ops: CodePatchOp[] = []
  const files: Array<{ path: string; change: 'create' | 'modify' | 'delete'; content: string | null }> = []
  for (const file of parsed.data.files) {
    const normalized = file.path.replace(/\\/gu, '/').replace(/^\.\//u, '')
    if (normalized.length === 0 || normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized) || normalized.split('/').includes('..')) {
      throw new AiProposalFormatError(`The proposal contains a path outside the workspace: ${file.path}. No files were changed.`)
    }
    if (seen.has(normalized)) {
      throw new AiProposalFormatError(`The proposal contains the same path twice: ${normalized}. No files were changed.`)
    }
    seen.add(normalized)
    if (file.action === 'delete') {
      files.push({ path: normalized, change: 'delete', content: null })
      ops.push({ op: 'DELETE_FILE', path: normalized })
      continue
    }
    if (file.content === undefined) {
      throw new AiProposalFormatError(`The proposal has no content for ${normalized}. No files were changed.`)
    }
    files.push({ path: normalized, change: file.action, content: file.content })
    ops.push(file.action === 'create'
      ? { op: 'CREATE_FILE', path: normalized, content: file.content }
      : { op: 'REPLACE_FILE', path: normalized, content: file.content })
  }
  return {
    summary: parsed.data.summary?.trim().slice(0, 4_000) ?? '',
    files,
    ops
  }
}

/** The action-specific instruction appended to the shared proposal contract. */
export function proposalInstruction(action: CodeAIAction): string {
  switch (action) {
    case 'fix': return 'Find and fix the bug in the selected code. Preserve unrelated behaviour.'
    case 'refactor': return 'Refactor the selected code for clarity and structure without changing observable behaviour.'
    case 'tests': return 'Write focused tests for the selected code using the project\'s existing test framework and conventions. You may create a test file.'
    case 'optimize': return 'Optimize the selected code for performance without changing observable behaviour.'
    case 'document': return 'Add clear documentation comments to the selected code, matching the surrounding style.'
    case 'fix-build': return 'Diagnose the build/test failure described in the attached output and fix it. Do not weaken tests or error handling to make it pass.'
    default: return 'Make the requested change safely.'
  }
}

export const PROPOSAL_FORMAT_INSTRUCTION = [
  'Return ONLY a fenced ```json block with this exact shape:',
  '{"summary":"one short sentence","files":[{"path":"workspace/relative/path.ts","action":"create|modify|delete","content":"FULL new file text"}]}',
  'Rules: paths are workspace-relative and must not escape it; use action "create" only for new files; use "modify" with the complete replacement text; use "delete" without content; include every file you change; do not include prose outside the JSON block.',
  'Do not claim the files were changed. The user reviews and accepts each file; nothing is written from this response.'
].join('\n')
