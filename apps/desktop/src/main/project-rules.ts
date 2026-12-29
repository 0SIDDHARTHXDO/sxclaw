/**
 * Small, explicit project-rule loader for the coding context.
 *
 * Rules are opt-in through `includeProject`, bounded, and read through the
 * workspace service so path confinement and secret checks remain in main.
 * Rule files can guide style and architecture. They cannot grant permissions
 * or override the IDE safety policy.
 */

export const PROJECT_RULE_PATHS = [
  'SXCLAW.md',
  'AGENTS.md',
  'CLAUDE.md',
  '.cursor/rules.md',
  '.github/copilot-instructions.md'
] as const

const MAX_RULE_FILE_CHARS = 16_000
const MAX_RULE_TOTAL_CHARS = 40_000

export interface ProjectRuleFile {
  readonly path: string
  readonly content: string
}

export interface ProjectRules {
  readonly files: readonly ProjectRuleFile[]
  readonly content: string
  readonly truncated: boolean
}

type ReadRule = (path: string) => Promise<{ content: string; secretGuarded?: boolean }>

/** Read only the known root rule files and combine them in stable order. */
export async function collectProjectRules(read: ReadRule): Promise<ProjectRules> {
  const files: ProjectRuleFile[] = []
  let remaining = MAX_RULE_TOTAL_CHARS
  let truncated = false

  for (const path of PROJECT_RULE_PATHS) {
    if (remaining <= 0) {
      truncated = true
      break
    }
    try {
      const result = await read(path)
      if (result.secretGuarded === true || result.content.trim().length === 0) continue
      const content = result.content.slice(0, Math.min(MAX_RULE_FILE_CHARS, remaining)).trim()
      if (content.length === 0) continue
      if (content.length < result.content.trim().length) truncated = true
      files.push({ path, content })
      remaining -= content.length
    } catch {
      // Missing or unreadable optional rule files are intentionally silent.
    }
  }

  return {
    files,
    content: files.map(file => `--- ${file.path} ---\n${file.content}\n--- end ${file.path} ---`).join('\n\n'),
    truncated
  }
}
