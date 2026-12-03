import { describe, expect, it } from 'vitest'
import {
  codeGitBranchNameInputSchema,
  codeGitBranchSchema,
  codeGitBranchesSchema,
  codeGitCheckoutInputSchema,
  codeGitCommitInputSchema,
  codeGitDiffInputSchema,
  codeGitDiffSchema,
  codeGitEventSchema,
  codeGitFileStatusSchema,
  codeGitLogEntrySchema,
  codeGitLogSchema,
  codeGitLogInputSchema,
  codeGitPathsInputSchema,
  codeGitStatusSchema
} from './code-git'

const fileStatus = {
  path: 'src/a.ts',
  origPath: null,
  indexStatus: 'M',
  worktreeStatus: null,
  staged: true,
  unstaged: false,
  untracked: false
}

const logEntry = {
  hash: 'a'.repeat(40),
  shortHash: 'abcdef0',
  author: 'Dev',
  email: 'dev@example.com',
  timestamp: 1_700_000_000,
  subject: 'Initial commit',
  refs: ['HEAD', 'main']
}

describe('codeGitFileStatusSchema', () => {
  it('accepts a porcelain file entry with null rename source and status chars', () => {
    expect(codeGitFileStatusSchema.safeParse(fileStatus).success).toBe(true)
    expect(codeGitFileStatusSchema.safeParse({ ...fileStatus, origPath: 'old/a.ts', worktreeStatus: 'D' }).success).toBe(true)
  })

  it('caps the status chars at one, requires a path, and is strict', () => {
    expect(codeGitFileStatusSchema.safeParse({ ...fileStatus, indexStatus: '' }).success).toBe(true)
    expect(codeGitFileStatusSchema.safeParse({ ...fileStatus, indexStatus: null }).success).toBe(true)
    expect(codeGitFileStatusSchema.safeParse({ ...fileStatus, indexStatus: 'MM' }).success).toBe(false)
    expect(codeGitFileStatusSchema.safeParse({ ...fileStatus, path: '' }).success).toBe(false)
    expect(codeGitFileStatusSchema.safeParse({ ...fileStatus, extra: 1 }).success).toBe(false)
  })
})

describe('codeGitStatusSchema', () => {
  const status = { isRepo: false, branch: null, upstream: null, detached: false, ahead: 0, behind: 0, files: [] }

  it('treats a non-repo tree as a first-class state', () => {
    expect(codeGitStatusSchema.safeParse(status).success).toBe(true)
    expect(codeGitStatusSchema.safeParse({ ...status, isRepo: true, branch: 'main', ahead: 2, behind: 1, files: [fileStatus] }).success).toBe(true)
  })

  it('keeps ahead/behind non-negative integers and rejects unknown keys', () => {
    expect(codeGitStatusSchema.safeParse({ ...status, ahead: -1 }).success).toBe(false)
    expect(codeGitStatusSchema.safeParse({ ...status, behind: 1.5 }).success).toBe(false)
    expect(codeGitStatusSchema.safeParse({ ...status, stray: true }).success).toBe(false)
  })
})

describe('codeGitDiffSchema', () => {
  const diff = { path: 'src/a.ts', original: 'x', modified: 'y', isBinary: false, untracked: false, deleted: false, additions: 3, deletions: 1 }

  it('accepts a text diff and keeps line counts non-negative', () => {
    expect(codeGitDiffSchema.safeParse(diff).success).toBe(true)
    expect(codeGitDiffSchema.safeParse({ ...diff, isBinary: true, original: '', modified: '' }).success).toBe(true)
    expect(codeGitDiffSchema.safeParse({ ...diff, additions: -1 }).success).toBe(false)
    expect(codeGitDiffSchema.safeParse({ ...diff, extra: 1 }).success).toBe(false)
  })
})

describe('codeGitLogEntrySchema / codeGitLogSchema', () => {
  it('bounds the hash, short hash, timestamp and ref list of a log entry', () => {
    expect(codeGitLogEntrySchema.safeParse(logEntry).success).toBe(true)
    expect(codeGitLogEntrySchema.safeParse({ ...logEntry, hash: 'a'.repeat(6) }).success).toBe(false)
    expect(codeGitLogEntrySchema.safeParse({ ...logEntry, hash: 'a'.repeat(7) }).success).toBe(true)
    expect(codeGitLogEntrySchema.safeParse({ ...logEntry, shortHash: 'abc' }).success).toBe(false)
    expect(codeGitLogEntrySchema.safeParse({ ...logEntry, timestamp: -1 }).success).toBe(false)
    expect(codeGitLogEntrySchema.safeParse({ ...logEntry, refs: Array(11).fill('r') }).success).toBe(false)
  })

  it('wraps entries with a truncated flag, caps the page, and is strict', () => {
    expect(codeGitLogSchema.safeParse({ entries: [logEntry], truncated: false }).success).toBe(true)
    expect(codeGitLogSchema.safeParse({ entries: [], truncated: true }).success).toBe(true)
    expect(codeGitLogSchema.safeParse({ entries: Array(201).fill(logEntry), truncated: false }).success).toBe(false)
    expect(codeGitLogSchema.safeParse({ entries: [logEntry], truncated: false, extra: 1 }).success).toBe(false)
  })
})

describe('codeGitBranchSchema / codeGitBranchesSchema', () => {
  const branch = { name: 'main', current: true, upstream: null }

  it('shapes a branch and its listing with nullable upstream/current', () => {
    expect(codeGitBranchSchema.safeParse(branch).success).toBe(true)
    expect(codeGitBranchSchema.safeParse({ ...branch, upstream: 'origin/main' }).success).toBe(true)
    expect(codeGitBranchSchema.safeParse({ ...branch, name: '' }).success).toBe(false)
    expect(codeGitBranchesSchema.safeParse({ branches: [branch], current: 'main' }).success).toBe(true)
    expect(codeGitBranchesSchema.safeParse({ branches: [branch], current: null }).success).toBe(true)
    expect(codeGitBranchesSchema.safeParse({ branches: [branch], current: 'main', extra: 1 }).success).toBe(false)
  })
})

describe('codeGitBranchNameInputSchema — create-branch ref-injection guard', () => {
  it('accepts ordinary branch names and defaults checkout to true', () => {
    for (const name of ['main', 'feature/new-thing', 'release-1.2', 'dev_branch', 'a']) {
      expect(codeGitBranchNameInputSchema.safeParse({ name }).success).toBe(true)
    }
    expect(codeGitBranchNameInputSchema.parse({ name: 'main' }).checkout).toBe(true)
    expect(codeGitBranchNameInputSchema.parse({ name: 'wip', checkout: false }).checkout).toBe(false)
    expect(codeGitBranchNameInputSchema.safeParse({ name: 'wip', extra: 1 }).success).toBe(false)
    expect(codeGitBranchNameInputSchema.safeParse({ name: '' }).success).toBe(false)
  })

  it('rejects the structural forms git forbids (leading -/., .., /., .lock)', () => {
    for (const name of ['-foo', '.foo', 'foo..bar', 'foo/.bar', 'foo.lock']) {
      expect(codeGitBranchNameInputSchema.safeParse({ name }).success).toBe(false)
    }
  })

  it('rejects every reserved/whitespace character in the deny set', () => {
    for (const ch of [' ', '~', '^', ':', '?', '*', '[', '\\']) {
      expect(codeGitBranchNameInputSchema.safeParse({ name: `feat${ch}x` }).success).toBe(false)
    }
  })
})

describe('codeGitCheckoutInputSchema — no create-branch refine', () => {
  it('accepts a commit-ish the create guard would reject, and only bounds length', () => {
    // '~' is denied for a NEW branch name but valid for checking out an existing ref.
    expect(codeGitBranchNameInputSchema.safeParse({ name: 'HEAD~1' }).success).toBe(false)
    expect(codeGitCheckoutInputSchema.safeParse({ name: 'HEAD~1' }).success).toBe(true)
    expect(codeGitCheckoutInputSchema.safeParse({ name: 'feature/x' }).success).toBe(true)
    expect(codeGitCheckoutInputSchema.safeParse({ name: '' }).success).toBe(false)
    expect(codeGitCheckoutInputSchema.safeParse({ name: 'a'.repeat(301) }).success).toBe(false)
  })
})

describe('commit / diff input defaults and bounds', () => {
  it('defaults stageAll to false and bounds the commit message', () => {
    expect(codeGitCommitInputSchema.parse({ message: 'fix' }).stageAll).toBe(false)
    expect(codeGitCommitInputSchema.parse({ message: 'fix', stageAll: true }).stageAll).toBe(true)
    expect(codeGitCommitInputSchema.safeParse({ message: '' }).success).toBe(false)
    expect(codeGitCommitInputSchema.safeParse({ message: 'x'.repeat(4001) }).success).toBe(false)
    expect(codeGitCommitInputSchema.safeParse({ message: 'x', extra: 1 }).success).toBe(false)
  })

  it('defaults staged to false and requires a diff path', () => {
    expect(codeGitDiffInputSchema.parse({ path: 'a.ts' }).staged).toBe(false)
    expect(codeGitDiffInputSchema.parse({ path: 'a.ts', staged: true }).staged).toBe(true)
    expect(codeGitDiffInputSchema.safeParse({ path: '' }).success).toBe(false)
  })
})

describe('log / paths input defaults and bounds', () => {
  it('defaults the log limit to 50 and clamps it to 1..200', () => {
    expect(codeGitLogInputSchema.parse({}).limit).toBe(50)
    expect(codeGitLogInputSchema.parse({ limit: 200 }).limit).toBe(200)
    expect(codeGitLogInputSchema.safeParse({ limit: 0 }).success).toBe(false)
    expect(codeGitLogInputSchema.safeParse({ limit: 201 }).success).toBe(false)
  })

  it('requires at least one non-empty path and caps the batch at 500', () => {
    expect(codeGitPathsInputSchema.safeParse({ paths: ['a.ts'] }).success).toBe(true)
    expect(codeGitPathsInputSchema.safeParse({ paths: [] }).success).toBe(false)
    expect(codeGitPathsInputSchema.safeParse({ paths: [''] }).success).toBe(false)
    expect(codeGitPathsInputSchema.safeParse({ paths: Array(501).fill('a.ts') }).success).toBe(false)
  })
})

describe('codeGitEventSchema', () => {
  it('accepts the status event and rejects unknown discriminators, missing type, and extra keys', () => {
    expect(codeGitEventSchema.safeParse({ type: 'status' }).success).toBe(true)
    expect(codeGitEventSchema.safeParse({ type: 'push' }).success).toBe(false)
    expect(codeGitEventSchema.safeParse({}).success).toBe(false)
    expect(codeGitEventSchema.safeParse({ type: 'status', extra: 1 }).success).toBe(false)
  })
})
