import { describe, expect, it } from 'vitest'
import {
  codeBuildContextInputSchema,
  codeBuildContextResultSchema,
  codeContextCandidateSchema,
  codeContextChipSchema,
  codeContextDroppedSchema,
  codeContextSourceKindSchema,
  codeMapGitSummarySchema,
  codeMapNodeSchema,
  codeMapSymbolSchema,
  codeRepoMapRefreshInputSchema,
  codeRepoMapResultSchema,
  codeRepoMapSchema
} from './code-context'

const node = { path: 'src', name: 'src', kind: 'directory' as const, elidedChildren: 0 }

const symbol = { file: 'src/index.ts', name: 'main', kind: '12', line: 1, fromServer: true }

const git = { isRepo: true, branch: 'main', ahead: 0, behind: 0, dirtyCount: 0 }

const repoMap = {
  rootPath: '/repo',
  name: 'repo',
  languages: ['ts'],
  frameworks: ['react'],
  entryPoints: ['src/index.ts'],
  scripts: ['build'],
  dependencies: ['zod'],
  skeleton: [node],
  symbols: [symbol],
  git,
  fileCount: 10,
  partial: false,
  builtAt: 1_700_000_000,
  durationMs: 42
}

const chip = { kind: 'file' as const, label: 'src/index.ts', content: 'export const x = 1', explicit: true, estimatedTokens: 5, redacted: false }

const candidate = { kind: 'file' as const, label: 'src/index.ts', content: 'export const x = 1', explicit: false, weight: 0, secretGuarded: false }

describe('codeMapNodeSchema / codeMapSymbolSchema', () => {
  it('defaults elidedChildren to 0 and bounds the skeleton node', () => {
    expect(codeMapNodeSchema.safeParse(node).success).toBe(true)
    const { elidedChildren: _dropped, ...noElided } = node
    expect(codeMapNodeSchema.parse(noElided).elidedChildren).toBe(0)
    expect(codeMapNodeSchema.safeParse({ ...node, kind: 'symlink' }).success).toBe(false)
    expect(codeMapNodeSchema.safeParse({ ...node, name: '' }).success).toBe(false)
    expect(codeMapNodeSchema.safeParse({ ...node, elidedChildren: -1 }).success).toBe(false)
    expect(codeMapNodeSchema.safeParse({ ...node, extra: 1 }).success).toBe(false)
  })

  it('marks a symbol as server-derived or regex-fallback and requires a positive line', () => {
    expect(codeMapSymbolSchema.safeParse(symbol).success).toBe(true)
    expect(codeMapSymbolSchema.safeParse({ ...symbol, fromServer: false, kind: 'function' }).success).toBe(true)
    expect(codeMapSymbolSchema.safeParse({ ...symbol, line: 0 }).success).toBe(false)
    expect(codeMapSymbolSchema.safeParse({ ...symbol, line: 1.5 }).success).toBe(false)
    expect(codeMapSymbolSchema.safeParse({ ...symbol, name: '' }).success).toBe(false)
    expect(codeMapSymbolSchema.safeParse({ ...symbol, extra: 1 }).success).toBe(false)
  })
})

describe('codeMapGitSummarySchema', () => {
  it('treats a non-repo as first-class and bounds the ahead/behind/dirty counts', () => {
    expect(codeMapGitSummarySchema.safeParse(git).success).toBe(true)
    expect(codeMapGitSummarySchema.safeParse({ ...git, branch: null }).success).toBe(true)
    expect(codeMapGitSummarySchema.safeParse({ isRepo: false, branch: null, ahead: 0, behind: 0, dirtyCount: 0 }).success).toBe(true)
    expect(codeMapGitSummarySchema.safeParse({ ...git, ahead: -1 }).success).toBe(false)
    expect(codeMapGitSummarySchema.safeParse({ ...git, dirtyCount: 1.5 }).success).toBe(false)
    expect(codeMapGitSummarySchema.safeParse({ ...git, extra: 1 }).success).toBe(false)
  })
})

describe('codeRepoMapSchema', () => {
  it('accepts a full skeleton map and caps the language list', () => {
    expect(codeRepoMapSchema.safeParse(repoMap).success).toBe(true)
    const languages20 = Array.from({ length: 20 }, (_unused, index) => `lang-${index}`)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, languages: languages20 }).success).toBe(true)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, languages: [...languages20, 'extra'] }).success).toBe(false)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, skeleton: [{ ...node, kind: 'symlink' }] }).success).toBe(false)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, rootPath: '' }).success).toBe(false)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, extra: 1 }).success).toBe(false)
  })

  it('is honest about being partial and bounds the non-negative counters', () => {
    expect(codeRepoMapSchema.safeParse({ ...repoMap, partial: true }).success).toBe(true)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, fileCount: -1 }).success).toBe(false)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, durationMs: 1.5 }).success).toBe(false)
    expect(codeRepoMapSchema.safeParse({ ...repoMap, git: { ...git, ahead: -1 } }).success).toBe(false)
  })
})

describe('codeRepoMapResultSchema / codeRepoMapRefreshInputSchema', () => {
  it('allows a null map with an empty summary default and defaults force to false', () => {
    expect(codeRepoMapResultSchema.safeParse({ map: repoMap, summary: 'repo · ts' }).success).toBe(true)
    expect(codeRepoMapResultSchema.parse({ map: null }).summary).toBe('')
    expect(codeRepoMapResultSchema.safeParse({ map: repoMap, extra: 1 }).success).toBe(false)
    expect(codeRepoMapRefreshInputSchema.parse({}).force).toBe(false)
    expect(codeRepoMapRefreshInputSchema.parse({ force: true }).force).toBe(true)
    expect(codeRepoMapRefreshInputSchema.safeParse({ extra: 1 }).success).toBe(false)
  })
})

describe('codeContextSourceKindSchema', () => {
  it('enumerates the 8 packed-source kinds in priority order', () => {
    expect(codeContextSourceKindSchema.options).toEqual([
      'repo-map', 'file', 'selection', 'diagnostics', 'git', 'symbol', 'search', 'open-tab'
    ])
    expect(codeContextSourceKindSchema.safeParse('terminal').success).toBe(false)
  })
})

describe('codeContextChipSchema / codeContextDroppedSchema', () => {
  it('bounds the chip label and token estimate and marks redaction', () => {
    expect(codeContextChipSchema.safeParse(chip).success).toBe(true)
    expect(codeContextChipSchema.safeParse({ ...chip, redacted: true }).success).toBe(true)
    expect(codeContextChipSchema.safeParse({ ...chip, label: '' }).success).toBe(false)
    expect(codeContextChipSchema.safeParse({ ...chip, label: 'a'.repeat(201) }).success).toBe(false)
    expect(codeContextChipSchema.safeParse({ ...chip, estimatedTokens: -1 }).success).toBe(false)
    expect(codeContextChipSchema.safeParse({ ...chip, estimatedTokens: 1.5 }).success).toBe(false)
    expect(codeContextChipSchema.safeParse({ ...chip, kind: 'terminal' }).success).toBe(false)
    expect(codeContextChipSchema.safeParse({ ...chip, extra: 1 }).success).toBe(false)
  })

  it('enumerates the drop reasons and stays strict', () => {
    const dropped = { kind: 'file' as const, label: 'src/index.ts', reason: 'budget' as const }
    expect(codeContextDroppedSchema.safeParse(dropped).success).toBe(true)
    expect(codeContextDroppedSchema.safeParse({ ...dropped, reason: 'secret-guarded' }).success).toBe(true)
    expect(codeContextDroppedSchema.safeParse({ ...dropped, reason: 'empty' }).success).toBe(true)
    expect(codeContextDroppedSchema.safeParse({ ...dropped, reason: 'too-big' }).success).toBe(false)
    expect(codeContextDroppedSchema.safeParse({ ...dropped, label: '' }).success).toBe(false)
    expect(codeContextDroppedSchema.safeParse({ ...dropped, extra: 1 }).success).toBe(false)
  })
})

describe('codeContextCandidateSchema', () => {
  it('defaults explicit/weight/secretGuarded and bounds the weight and label', () => {
    expect(codeContextCandidateSchema.safeParse(candidate).success).toBe(true)
    const { explicit: _e, weight: _w, secretGuarded: _s, ...bare } = candidate
    const parsed = codeContextCandidateSchema.parse(bare)
    expect(parsed.explicit).toBe(false)
    expect(parsed.weight).toBe(0)
    expect(parsed.secretGuarded).toBe(false)
    expect(codeContextCandidateSchema.safeParse({ ...candidate, secretGuarded: true }).success).toBe(true)
    expect(codeContextCandidateSchema.safeParse({ ...candidate, weight: 1.5 }).success).toBe(false)
    expect(codeContextCandidateSchema.safeParse({ ...candidate, label: '' }).success).toBe(false)
    expect(codeContextCandidateSchema.safeParse({ ...candidate, extra: 1 }).success).toBe(false)
  })
})

describe('codeBuildContextInputSchema / codeBuildContextResultSchema', () => {
  const input = { candidates: [candidate], budgetTokens: 1000, locality: 'local' as const }
  const dropped = { kind: 'file' as const, label: 'src/index.ts', reason: 'budget' as const }
  const result = { chips: [chip], dropped: [dropped], usedTokens: 5, budgetTokens: 1000, estimated: false }

  it('caps the candidate list and bounds the token budget and locality', () => {
    expect(codeBuildContextInputSchema.safeParse(input).success).toBe(true)
    const c64 = Array.from({ length: 64 }, () => candidate)
    expect(codeBuildContextInputSchema.safeParse({ ...input, candidates: c64 }).success).toBe(true)
    expect(codeBuildContextInputSchema.safeParse({ ...input, candidates: [...c64, candidate] }).success).toBe(false)
    expect(codeBuildContextInputSchema.safeParse({ ...input, budgetTokens: 255 }).success).toBe(false)
    expect(codeBuildContextInputSchema.safeParse({ ...input, budgetTokens: 1_000_001 }).success).toBe(false)
    expect(codeBuildContextInputSchema.safeParse({ ...input, locality: 'cloud' }).success).toBe(false)
    expect(codeBuildContextInputSchema.safeParse({ ...input, candidates: [{ ...candidate, kind: 'nope' }] }).success).toBe(false)
    expect(codeBuildContextInputSchema.safeParse({ ...input, extra: 1 }).success).toBe(false)
  })

  it('bounds the packed result chips, drops and token counters', () => {
    expect(codeBuildContextResultSchema.safeParse(result).success).toBe(true)
    const chips65 = Array.from({ length: 65 }, () => chip)
    expect(codeBuildContextResultSchema.safeParse({ ...result, chips: chips65 }).success).toBe(false)
    expect(codeBuildContextResultSchema.safeParse({ ...result, usedTokens: -1 }).success).toBe(false)
    expect(codeBuildContextResultSchema.safeParse({ ...result, budgetTokens: 1.5 }).success).toBe(false)
    expect(codeBuildContextResultSchema.safeParse({ ...result, extra: 1 }).success).toBe(false)
  })
})
