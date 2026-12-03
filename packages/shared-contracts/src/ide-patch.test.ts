import { describe, expect, it } from 'vitest'
import {
  codePatchApplyInputSchema,
  codePatchFileChangeKindSchema,
  codePatchFileDiffSchema,
  codePatchInputSchema,
  codePatchIssueSchema,
  codePatchListInputSchema,
  codePatchOpKindSchema,
  codePatchOpSchema,
  codePatchPositionSchema,
  codePatchPreviewSchema,
  codePatchSchema,
  codePatchStatusSchema
} from './ide-patch'

const UUID = '11111111-1111-4111-8111-111111111111'
const HEX64 = 'a'.repeat(64)
/** A minimal valid op, reused where a patch just needs one well-formed member. */
const createOp = { op: 'CREATE_FILE' as const, path: 'src/new.ts', content: '' }

describe('codePatchPositionSchema', () => {
  it('accepts a 1-based Monaco position', () => {
    expect(codePatchPositionSchema.parse({ line: 1, column: 1 })).toEqual({ line: 1, column: 1 })
  })

  it('rejects a zero, negative, or fractional coordinate', () => {
    expect(codePatchPositionSchema.safeParse({ line: 0, column: 1 }).success).toBe(false)
    expect(codePatchPositionSchema.safeParse({ line: 1, column: -1 }).success).toBe(false)
    expect(codePatchPositionSchema.safeParse({ line: 1.5, column: 1 }).success).toBe(false)
  })

  it('is strict — an unknown key is refused', () => {
    expect(codePatchPositionSchema.safeParse({ line: 1, column: 1, offset: 3 }).success).toBe(false)
  })
})

describe('patch enums', () => {
  it('names the nine operation kinds and five statuses', () => {
    expect(codePatchOpKindSchema.options).toEqual([
      'CREATE_FILE', 'REPLACE_FILE', 'DELETE_FILE', 'RENAME_FILE', 'MOVE_FILE',
      'REPLACE_RANGE', 'INSERT_TEXT', 'REPLACE_SYMBOL', 'PATCH_FILE'
    ])
    expect(codePatchStatusSchema.options).toEqual(['proposed', 'partially-applied', 'applied', 'rejected', 'conflicted'])
  })

  it('names the four file-change kinds and rejects an unknown one', () => {
    expect(codePatchFileChangeKindSchema.options).toEqual(['create', 'modify', 'delete', 'rename'])
    expect(codePatchFileChangeKindSchema.safeParse('move').success).toBe(false)
  })
})

describe('codePatchOpSchema — discriminated union', () => {
  it('accepts CREATE_FILE with empty content but rejects content past the cap', () => {
    expect(codePatchOpSchema.safeParse({ op: 'CREATE_FILE', path: 'a.ts', content: '' }).success).toBe(true)
    expect(codePatchOpSchema.safeParse({ op: 'CREATE_FILE', path: 'a.ts', content: 'x'.repeat(400_001) }).success).toBe(false)
  })

  it('keeps DELETE_FILE minimal — an extra content field is refused (strict)', () => {
    expect(codePatchOpSchema.safeParse({ op: 'DELETE_FILE', path: 'a.ts' }).success).toBe(true)
    expect(codePatchOpSchema.safeParse({ op: 'DELETE_FILE', path: 'a.ts', content: 'x' }).success).toBe(false)
  })

  it('confines RENAME_FILE to a bare basename', () => {
    expect(codePatchOpSchema.safeParse({ op: 'RENAME_FILE', path: 'a.ts', newName: 'b.ts' }).success).toBe(true)
    for (const bad of ['a/b.ts', 'a\\b.ts', '..', '.', 'a:b', 'a?b', 'a"b', 'has\u0000nul']) {
      expect(codePatchOpSchema.safeParse({ op: 'RENAME_FILE', path: 'a.ts', newName: bad }).success).toBe(false)
    }
  })

  it('requires a destination path for MOVE_FILE', () => {
    expect(codePatchOpSchema.safeParse({ op: 'MOVE_FILE', path: 'a.ts', toPath: 'sub/a.ts' }).success).toBe(true)
    expect(codePatchOpSchema.safeParse({ op: 'MOVE_FILE', path: 'a.ts' }).success).toBe(false)
  })

  it('lets REPLACE_RANGE carry empty text (a deletion) but INSERT_TEXT must be non-empty', () => {
    const range = { op: 'REPLACE_RANGE', path: 'a.ts', start: { line: 1, column: 1 }, end: { line: 1, column: 2 }, text: '' }
    expect(codePatchOpSchema.safeParse(range).success).toBe(true)
    const insertEmpty = { op: 'INSERT_TEXT', path: 'a.ts', at: { line: 1, column: 1 }, text: '' }
    expect(codePatchOpSchema.safeParse(insertEmpty).success).toBe(false)
    expect(codePatchOpSchema.safeParse({ ...insertEmpty, text: 'x' }).success).toBe(true)
  })

  it('bounds the REPLACE_SYMBOL name and accepts PATCH_FILE only with a non-empty diff', () => {
    expect(codePatchOpSchema.safeParse({ op: 'REPLACE_SYMBOL', path: 'a.ts', symbol: 'foo', newText: '' }).success).toBe(true)
    expect(codePatchOpSchema.safeParse({ op: 'REPLACE_SYMBOL', path: 'a.ts', symbol: '', newText: 'x' }).success).toBe(false)
    expect(codePatchOpSchema.safeParse({ op: 'PATCH_FILE', path: 'a.ts', diff: '@@ -1 +1 @@' }).success).toBe(true)
    expect(codePatchOpSchema.safeParse({ op: 'PATCH_FILE', path: 'a.ts', diff: '' }).success).toBe(false)
  })

  it('refuses an unknown discriminator or a missing op', () => {
    expect(codePatchOpSchema.safeParse({ op: 'TOUCH_FILE', path: 'a.ts' }).success).toBe(false)
    expect(codePatchOpSchema.safeParse({ path: 'a.ts', content: '' }).success).toBe(false)
  })
})

describe('codePatchSchema', () => {
  const validPatch = {
    id: UUID,
    turnId: null,
    sessionId: null,
    ops: [createOp],
    baseHashes: { 'src/new.ts': HEX64 },
    status: 'proposed',
    createdAt: 0,
    appliedAt: null
  }

  it('accepts a fully-formed patch with a null appliedAt', () => {
    expect(codePatchSchema.safeParse(validPatch).success).toBe(true)
  })

  it('requires at least one op and refuses more than sixty-four', () => {
    expect(codePatchSchema.safeParse({ ...validPatch, ops: [] }).success).toBe(false)
    expect(codePatchSchema.safeParse({ ...validPatch, ops: Array(65).fill(createOp) }).success).toBe(false)
  })

  it('validates every base hash as lowercase 64-char sha256 hex', () => {
    expect(codePatchSchema.safeParse({ ...validPatch, baseHashes: { 'a.ts': 'A'.repeat(64) } }).success).toBe(false)
    expect(codePatchSchema.safeParse({ ...validPatch, baseHashes: { 'a.ts': 'a'.repeat(63) } }).success).toBe(false)
  })

  it('is strict and rejects a non-uuid id', () => {
    expect(codePatchSchema.safeParse({ ...validPatch, extra: 1 }).success).toBe(false)
    expect(codePatchSchema.safeParse({ ...validPatch, id: 'not-a-uuid' }).success).toBe(false)
  })
})

describe('codePatchInputSchema — defaults', () => {
  it('fills turnId/sessionId null and an empty baseHashes when only ops are given', () => {
    const parsed = codePatchInputSchema.parse({ ops: [createOp] })
    expect(parsed.turnId).toBeNull()
    expect(parsed.sessionId).toBeNull()
    expect(parsed.baseHashes).toEqual({})
  })

  it('still requires a non-empty ops list', () => {
    expect(codePatchInputSchema.safeParse({ ops: [] }).success).toBe(false)
  })
})

describe('codePatchIssueSchema', () => {
  const issue = { opIndex: 0, path: 'a.ts', code: 'conflict', message: 'edited under you' }

  it('allows opIndex -1 (whole-patch) but not -2', () => {
    expect(codePatchIssueSchema.safeParse({ ...issue, opIndex: -1 }).success).toBe(true)
    expect(codePatchIssueSchema.safeParse({ ...issue, opIndex: -2 }).success).toBe(false)
  })

  it('restricts the code to the known failure set and needs a message', () => {
    expect(codePatchIssueSchema.safeParse({ ...issue, code: 'anchor-not-found' }).success).toBe(true)
    expect(codePatchIssueSchema.safeParse({ ...issue, code: 'kaboom' }).success).toBe(false)
    expect(codePatchIssueSchema.safeParse({ ...issue, message: '' }).success).toBe(false)
  })
})

describe('preview and apply/list contracts', () => {
  it('diffs one file with a nullable toPath and non-negative line counts', () => {
    const diff = { path: 'a.ts', toPath: null, change: 'modify', before: 'x', after: 'y', binary: false, addedLines: 1, removedLines: 1 }
    expect(codePatchFileDiffSchema.safeParse(diff).success).toBe(true)
    expect(codePatchFileDiffSchema.safeParse({ ...diff, addedLines: -1 }).success).toBe(false)
  })

  it('caps the preview file and issue arrays', () => {
    expect(codePatchPreviewSchema.safeParse({ patchId: UUID, files: [], issues: [], clean: true }).success).toBe(true)
    expect(codePatchPreviewSchema.safeParse({ patchId: UUID, files: [], issues: [], clean: 'yes' }).success).toBe(false)
  })

  it('treats apply onlyPaths as optional', () => {
    expect(codePatchApplyInputSchema.safeParse({ patchId: UUID }).success).toBe(true)
    expect(codePatchApplyInputSchema.parse({ patchId: UUID, onlyPaths: ['a.ts'] }).onlyPaths).toEqual(['a.ts'])
  })

  it('defaults the list query to null filters and a limit of fifty within bounds', () => {
    const parsed = codePatchListInputSchema.parse({})
    expect(parsed.turnId).toBeNull()
    expect(parsed.status).toBeNull()
    expect(parsed.limit).toBe(50)
    expect(codePatchListInputSchema.safeParse({ limit: 0 }).success).toBe(false)
    expect(codePatchListInputSchema.safeParse({ limit: 201 }).success).toBe(false)
  })
})
