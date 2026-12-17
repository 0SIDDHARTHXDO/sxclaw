/**
 * Structured Android/Gradle build diagnostics (AND-014..020).
 *
 * Turns the real compiler/Gradle output into bounded, typed rows for the Android
 * panel. Only shapes that the tools actually emit are recognized; anything else
 * stays in the raw output instead of being guessed into a fake file/line.
 */

import { fileUriToPath } from '@openassist/computer-use'

export interface AndroidDiagnostic {
  readonly severity: 'error' | 'warning'
  readonly source: 'kotlin' | 'javac' | 'gradle' | 'resource'
  readonly file: string | null
  readonly line: number | null
  readonly column: number | null
  readonly message: string
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/gu
const MAX_MESSAGE = 2_000

const decodeUri = (value: string): string | null => {
  if (!value.startsWith('file://')) return null
  try {
    return fileUriToPath(value)
  } catch {
    return null
  }
}

const firstLine = (value: string): string => value.split(/\r?\n/u)[0]?.trim() ?? ''

/** Parse compiler and Gradle failure lines into structured diagnostics. */
export function parseAndroidDiagnostics(output: string, cap = 200): AndroidDiagnostic[] {
  const diagnostics: AndroidDiagnostic[] = []
  const seen = new Set<string>()
  const push = (entry: AndroidDiagnostic): void => {
    if (diagnostics.length >= cap) return
    const key = `${entry.severity}|${entry.source}|${entry.file ?? ''}|${entry.line ?? ''}|${entry.column ?? ''}|${entry.message}`
    if (seen.has(key)) return
    seen.add(key)
    diagnostics.push({
      ...entry,
      file: entry.file && entry.file.length > 1000 ? null : entry.file,
      message: entry.message.slice(0, MAX_MESSAGE)
    })
  }

  const lines = output.replace(ANSI, '').split(/\r?\n/u)
  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trim()
    if (line.length === 0) continue

    // Kotlin: `e: file:///C:/.../Main.kt: (12, 5): Unresolved reference: x`
    const kotlinUri = /^([ew]):\s+(file:\/\/\S+?):\s*\((\d+),\s*(\d+)\):\s*(.+)$/u.exec(line)
    if (kotlinUri !== null) {
      const severity = kotlinUri[1] === 'w' ? 'warning' : 'error'
      const uri = kotlinUri[2] as string
      push({
        severity,
        source: 'kotlin',
        file: decodeUri(uri) ?? uri,
        line: Number.parseInt(kotlinUri[3] as string, 10),
        column: Number.parseInt(kotlinUri[4] as string, 10),
        message: kotlinUri[5] as string
      })
      continue
    }
    // Kotlin 2.x also emits file URIs followed by line:column.
    const modernKotlin = /^([ew]):\s+(file:\/\/.+?):(\d{1,7}):(\d{1,7}):?\s+(.+)$/u.exec(line)
    if (modernKotlin) {
      const [, level, uri, row, column, message] = modernKotlin
      push({
        severity: level === 'w' ? 'warning' : 'error', source: 'kotlin',
        file: decodeUri(uri!) ?? uri!, line: Number(row), column: Number(column), message: message!
      })
      continue
    }
    // Kotlin plain path: `e: C:/w/Main.kt:12:5 Unresolved reference: x`
    const kotlinPlain = /^([ew]):\s+([A-Za-z]:[^:]+|(?:\/|\.\.?\/)[^:]+):(\d+):(\d+)\s+(.+)$/u.exec(line)
    if (kotlinPlain !== null) {
      push({
        severity: kotlinPlain[1] === 'w' ? 'warning' : 'error',
        source: 'kotlin',
        file: kotlinPlain[2] as string,
        line: Number.parseInt(kotlinPlain[3] as string, 10),
        column: Number.parseInt(kotlinPlain[4] as string, 10),
        message: kotlinPlain[5] as string
      })
      continue
    }
    // javac: `src/Main.java:12: error: cannot find symbol`
    const javac = /^(.+\.java):(\d+):\s*(error|warning):\s*(.+)$/u.exec(line)
    if (javac !== null) {
      push({
        severity: javac[3] === 'warning' ? 'warning' : 'error',
        source: 'javac',
        file: javac[1] as string,
        line: Number.parseInt(javac[2] as string, 10),
        column: null,
        message: javac[4] as string
      })
      continue
    }
    // Resources/manifest: `app/src/main/AndroidManifest.xml:12: error: ...`
    const resource = /^(.+\.(?:xml|json|gradle|kts|pro|properties)):(\d+):\s*(?:error|ERROR):\s*(.+)$/u.exec(line)
    if (resource !== null) {
      push({
        severity: 'error',
        source: 'resource',
        file: resource[1] as string,
        line: Number.parseInt(resource[2] as string, 10),
        column: null,
        message: resource[3] as string
      })
      continue
    }
    // AGP can report this only in a nested cause after the generic reason.
    const tools = /^(?:>\s*)?Failed to find Build Tools revision (\d{2}\.\d{1,2}\.\d{1,2})\.?$/u.exec(line)
    if (tools) {
      push({ severity:'error', source:'gradle', file:null, line:null, column:null,
        message:'Missing Android SDK package build-tools;' + tools[1] + '. Check sdk.dir and the selected SDK, then review the package in Android SDK Manager and rebuild.' })
      continue
    }
    // Gradle task failure
    const task = /^>\s*Task\s+(\S+)\s+FAILED$/u.exec(line)
    if (task !== null) {
      push({ severity: 'error', source: 'gradle', file: null, line: null, column: null, message: `Gradle task ${task[1]} failed.` })
      continue
    }
    // `* What went wrong:` is followed by the actionable reason on the next non-empty line.
    if (/^\*\s*What went wrong:\s*$/u.test(line)) {
      const reason = lines.slice(index + 1).map((entry) => entry.trim()).find((entry) => entry.length > 0 && !entry.startsWith('*'))
      push({ severity: 'error', source: 'gradle', file: null, line: null, column: null, message: reason === undefined ? 'The build failed; see the raw output.' : firstLine(reason) })
      continue
    }
    if (/^FAILURE:\s*Build failed with an exception\.$/u.test(line)) {
      push({ severity: 'error', source: 'gradle', file: null, line: null, column: null, message: 'Build failed.' })
      continue
    }
    // Generic Gradle/Kotlin severity lines without a location.
    const generic = /^(error|warning):\s+(.+)$/u.exec(line)
    if (generic !== null) {
      push({ severity: generic[1] === 'warning' ? 'warning' : 'error', source: 'gradle', file: null, line: null, column: null, message: generic[2] as string })
    }
  }
  return diagnostics
}
