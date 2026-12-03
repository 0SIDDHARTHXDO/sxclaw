/**
 * Content-based language detection (the "the app just KNOWS it's Python" feature).
 *
 * Used when a file's EXTENSION is unknown (extensionless files, uncommon suffixes,
 * scratch buffers): the editor sniffs the content and picks a Monaco language id.
 * Design rules:
 *  - a single unambiguous marker (shebang, `<?php`, `package main`, `using System;`)
 *    decides immediately;
 *  - otherwise patterns SCORE the first 200 lines and the winner needs a clear margin
 *    (≥2 hits, and strictly more than any runner-up) — a coin-flip guess returns null
 *    and the editor stays plaintext. Honest absence over a confident lie.
 */

export type DetectedLanguage =
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'shell'
  | 'powershell'
  | 'ruby'
  | 'php'
  | 'perl'
  | 'c'
  | 'cpp'
  | 'csharp'
  | 'java'
  | 'go'
  | 'rust'
  | 'html'
  | 'xml'
  | 'json'
  | 'sql'
  | 'yaml'
  | 'dockerfile'

const SAMPLE_LINE_CAP = 200
const SAMPLE_CHAR_CAP = 256 * 1024

/** A very strong marker decides without scoring. */
function shebangLanguage(firstLine: string): DetectedLanguage | null {
  if (!firstLine.startsWith('#!')) return null
  const line = firstLine.toLowerCase()
  if (line.includes('python')) return 'python'
  if (line.includes('node')) return 'javascript'
  if (line.includes('pwsh') || line.includes('powershell')) return 'powershell'
  if (line.includes('ruby')) return 'ruby'
  if (line.includes('php')) return 'php'
  if (line.includes('perl')) return 'perl'
  if (line.includes('bash') || line.includes('/sh') || line.includes(' zsh')) return 'shell'
  return null
}

interface Pattern {
  readonly language: DetectedLanguage
  /** One regex hit adds this weight. */
  readonly weight: number
  readonly patterns: readonly RegExp[]
}

const PATTERNS: readonly Pattern[] = [
  {
    language: 'php',
    weight: 10,
    patterns: [/^<\?php\b/u]
  },
  {
    language: 'dockerfile',
    weight: 4,
    patterns: [/^RUN\s+/u, /^CMD\s+/u, /^ENTRYPOINT\s+/u, /^COPY\s+\S+\s+\S+/u]
  },
  {
    language: 'csharp',
    weight: 2,
    patterns: [/^using\s+[A-Z][\w.]*;/u, /^namespace\s+[\w.]+/u, /\bpublic\s+static\s+(void|int)\s+Main\s*\(/u, /\bConsole\.Write(?:Line)?\s*\(/u, /\bpublic\s+(?:sealed\s+|abstract\s+|partial\s+)?class\s+\w+/u]
  },
  {
    language: 'java',
    weight: 2,
    patterns: [/\bpublic\s+(?:final\s+|abstract\s+)?class\s+\w+/u, /\bpublic\s+static\s+void\s+main\s*\(\s*String(?:\[\]|\.\.\.)/u, /\bSystem\.out\.print/u, /^import\s+java(?:x)?\./u]
  },
  {
    language: 'go',
    weight: 3,
    patterns: [/^package\s+\w+/u, /\bfunc\s+main\s*\(\s*\)/u, /\bfmt\.Print/u, /\bfunc\s+\w+\s*\(/u]
  },
  {
    language: 'rust',
    weight: 2,
    patterns: [/\bfn\s+main\s*\(\s*\)/u, /\blet\s+mut\s+/u, /\bprintln!\s*\(/u, /\buse\s+std::/u, /\bimpl\s+\w+\s+for\s+/u]
  },
  {
    language: 'cpp',
    weight: 2,
    patterns: [/^#include\s*<(?:iostream|vector|string|map|memory|algorithm)>/u, /\bstd::\w+/u, /\btemplate\s*</u, /\bnamespace\s+\w+\s*\{/u]
  },
  {
    language: 'c',
    weight: 2,
    patterns: [/^#include\s*<(?:stdio\.h|stdlib\.h|string\.h|unistd\.h|math\.h)>/u, /\bprintf\s*\(/u, /\bmalloc\s*\(/u, /\bstruct\s+\w+\s*\{/u]
  },
  {
    language: 'python',
    weight: 1,
    patterns: [/^def\s+\w+\s*\(.*\)\s*:/u, /^class\s+\w+.*:\s*$/u, /^import\s+\w+/u, /^from\s+\w+(?:\.\w+)*\s+import\s+/u, /\bprint\s*\(/u, /\bif\s+__name__\s*==\s*['"]__main__['"]\s*:/u]
  },
  {
    language: 'ruby',
    weight: 2,
    patterns: [/\bputs\s+/u, /^require(?:_relative)?\s+['"]/u, /^def\s+\w+.*$/u, /\bend\b/u]
  },
  {
    language: 'typescript',
    weight: 2,
    patterns: [/^import\s+type\s+/u, /\binterface\s+\w+\s*\{/u, /:\s*(?:string|number|boolean|void)\b/u, /\bas\s+const\b/u, /\bexport\s+(?:type|interface)\s+/u]
  },
  {
    language: 'javascript',
    weight: 1,
    patterns: [/^import\s+.+\s+from\s+['"]/u, /^const\s+.*require\s*\(/u, /\bmodule\.exports\b/u, /\basync\s+function\b/u, /=>\s*\{/u]
  },
  {
    language: 'sql',
    weight: 3,
    patterns: [/^INSERT\s+INTO\b/isu, /^UPDATE\s+\w+\s+SET\b/isu]
  },
  {
    language: 'html',
    weight: 4,
    patterns: [/^<!DOCTYPE\s+html\b/iu, /<html[\s>]/iu, /<body[\s>]/iu, /<div[\s>]/iu]
  },
  {
    language: 'xml',
    weight: 3,
    patterns: [/^<\?xml\s/iu]
  },
  {
    language: 'yaml',
    weight: 1,
    patterns: [/^[\w-]+:\s*$/u, /^[\w-]+:\s+\S+/u, /^-\s+\w/u]
  }
]

/** Detect the language of a source buffer; null means "not confident". */
export function detectLanguageFromContent(content: string): DetectedLanguage | null {
  if (content.length === 0) return null
  const sample = content.length > SAMPLE_CHAR_CAP ? content.slice(0, SAMPLE_CHAR_CAP) : content
  const lines = sample.split('\n', SAMPLE_LINE_CAP + 1).slice(0, SAMPLE_LINE_CAP)

  const shebang = shebangLanguage(lines[0] ?? '')
  if (shebang !== null) return shebang

  const firstNonBlank = lines.find((line) => line.trim().length > 0)?.trim() ?? ''
  // A Dockerfile opens with FROM; SQL merely has FROM on continuation lines.
  if (/^FROM\s+\S+/u.test(firstNonBlank)) return 'dockerfile'
  if (firstNonBlank.startsWith('{') || firstNonBlank.startsWith('[')) {
    try {
      JSON.parse(sample)
      return 'json'
    } catch {
      // Not valid JSON — fall through to scoring (could be a JS object literal).
    }
  }
  // Patterns that span lines (SQL statements do) score against the whole sample.
  const SAMPLE_PATTERNS: ReadonlyArray<readonly [RegExp, DetectedLanguage, number]> = [
    [/^SELECT\b[\s\S]{0,400}?\bFROM\b/u, 'sql', 3],
    [/^CREATE\s+(?:TABLE|VIEW|INDEX)\b/imu, 'sql', 3]
  ]

  const scores = new Map<DetectedLanguage, number>()
  for (const line of lines) {
    for (const pattern of PATTERNS) {
      for (const regex of pattern.patterns) {
        if (regex.test(line)) {
          scores.set(pattern.language, (scores.get(pattern.language) ?? 0) + pattern.weight)
        }
      }
    }
  }
  for (const [regex, language, weight] of SAMPLE_PATTERNS) {
    if (regex.test(sample)) {
      scores.set(language, (scores.get(language) ?? 0) + weight)
    }
  }

  let best: { language: DetectedLanguage; score: number } | null = null
  let runnerUp = 0
  for (const [language, score] of scores) {
    if (best === null || score > best.score) {
      if (best !== null) runnerUp = Math.max(runnerUp, best.score)
      best = { language, score }
    } else {
      runnerUp = Math.max(runnerUp, score)
    }
  }
  // A winner needs real evidence AND a clear margin over the runner-up.
  if (best === null || best.score < 2 || best.score <= runnerUp) return null
  return best.language
}
