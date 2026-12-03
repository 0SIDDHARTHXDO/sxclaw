/**
 * Built-in skills seeded into the user's skills directory on first launch.
 *
 * These are instruction-only skills: they declare no `command`, request no
 * shell/network/filesystem permission, and need no configuration, so they are
 * immediately usable (`configured: true`) and safe. They give the agent a
 * reusable procedure and a slash command; they never execute a process.
 *
 * Each entry's `markdown` is a complete SKILL.md (YAML front matter + Markdown
 * instructions). It is written to `<skillsRoot>/<name>/SKILL.md` by
 * `SkillManager.seedBuiltins`, which also records the matching `skills.state`
 * entry with `source: 'builtin'` so `list()` surfaces it.
 */
export interface BuiltinSkill {
  readonly name: string
  readonly markdown: string
}

export const BUILTIN_SKILLS: readonly BuiltinSkill[] = [
  {
    name: 'web-research',
    markdown: `---
name: web-research
version: 1.0.0
title: Web Research
description: Run a structured, source-backed research pass on a question and return a cited summary.
author: SXCLAW
license: MIT
slash: research
tags:
  - research
  - web
  - summary
---

# Web Research

Use this when the user wants a well-sourced answer to an open question rather than a single fact.

## Procedure
1. Restate the question in one sentence and list the sub-questions it breaks into.
2. Gather evidence from several independent sources. Prefer primary sources and recent material for anything time-sensitive.
3. Note where sources disagree instead of averaging them away.
4. Write the answer as a short brief:
   - **Answer** — two or three sentences up front.
   - **Key findings** — bullets, each with the source it came from.
   - **Open questions** — what is still uncertain or unverified.
5. End with a **Sources** list of the links actually used.

## Rules
- Never present an unverified claim as settled. Say what you could not confirm.
- Keep quotes short and attribute them.
`
  },
  {
    name: 'commit-message',
    markdown: `---
name: commit-message
version: 1.0.0
title: Commit Message
description: Turn a staged diff into a clean Conventional Commits message.
author: SXCLAW
license: MIT
slash: commit
tags:
  - git
  - commit
  - writing
---

# Commit Message

Write a commit message for the changes the user shares (a diff, a summary, or the staged files).

## Format
Follow Conventional Commits:

\`\`\`
<type>(<optional scope>): <subject>

<body>
\`\`\`

- **type**: feat, fix, docs, style, refactor, perf, test, build, ci, chore.
- **subject**: imperative mood, no trailing period, under ~70 characters.
- **body**: wrap at ~72 columns; explain the *why*, not a line-by-line recap. Omit it for trivial changes.

## Rules
- One logical change per commit. If the diff mixes concerns, say so and propose splitting it.
- Reference issues in the body (e.g. \`Refs #123\`) only when the user provides them.
- Do not invent changes that are not in the diff.
`
  },
  {
    name: 'explain-code',
    markdown: `---
name: explain-code
version: 1.0.0
title: Explain Code
description: Explain a snippet or file clearly, from purpose down to the tricky lines.
author: SXCLAW
license: MIT
slash: explain
tags:
  - code
  - explain
  - review
---

# Explain Code

Explain the code the user shares so someone new to it could maintain it.

## Structure
1. **Purpose** — one or two sentences on what this code is for.
2. **How it works** — walk the main flow in order: inputs, the key steps, outputs.
3. **Notable details** — edge cases, non-obvious lines, assumptions, and any side effects.
4. **Watch out for** — bugs, risky patterns, or missing error handling you notice (only if real).

## Rules
- Match the depth to the reader; ask only if the level is genuinely unclear.
- Quote specific lines when they matter; do not paraphrase the whole file.
- Separate what the code *does* from what it *should* do — do not silently assume intent.
`
  },
  {
    name: 'pr-description',
    markdown: `---
name: pr-description
version: 1.0.0
title: PR Description
description: Draft a reviewable pull-request description from a set of changes.
author: SXCLAW
license: MIT
slash: pr
tags:
  - git
  - review
  - writing
---

# PR Description

Draft a pull-request description from the branch's changes or the user's summary.

## Template
- **Title** — concise, under 70 characters, no trailing period.
- **Summary** — what changed and why, in two or three sentences.
- **Changes** — bulleted list of the meaningful changes (skip noise like formatting-only churn).
- **Testing** — what was run to verify it, and what was not covered.
- **Notes for reviewers** — anything blocked, deferred, or worth extra eyes.

## Rules
- Describe only what the diff actually does. Flag anything you could not verify.
- Call out breaking changes and migration steps prominently.
- Keep it skimmable: reviewers read the summary and the bullets first.
`
  }
]
