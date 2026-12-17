/**
 * Structured Android/Gradle diagnostics parsing. Real tool output shapes,
 * bounded and deduped; no invented locations.
 */

import { describe, expect, it } from 'vitest'
import { parseAndroidDiagnostics } from './android-diagnostics'

const OUTPUT = [
  '> Task :app:compileDebugKotlin FAILED',
  'e: file:///C:/work/app/src/main/java/com/example/Main.kt: (12, 5): Unresolved reference: label',
  'w: file:///C:/work/app/src/main/java/com/example/Main.kt: (20, 1): Parameter \'unused\' is never used',
  'e: C:/work/app/src/main/java/com/example/Legacy.kt:7:9 Expecting an element',
  'C:/work/app/src/main/java/com/example/Legacy.java:9: error: cannot find symbol',
  'app/src/main/AndroidManifest.xml:4: error: attribute android:exported not found',
  'FAILURE: Build failed with an exception.',
  '',
  '* What went wrong:',
  "Execution failed for task ':app:compileDebugKotlin'.",
  ''
].join('\n')

describe('parseAndroidDiagnostics', () => {
  it('preserves the file, line and column from current Kotlin Gradle output', () => {
    const rows = parseAndroidDiagnostics("e: file:///D:/My%20Project/app/MainActivity.kt:10:27 Unresolved reference 'missingComparisonSymbol'.")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      severity: 'error', source: 'kotlin', line: 10, column: 27,
      message: "Unresolved reference 'missingComparisonSymbol'."
    })
    expect(rows[0]?.file?.replace(/\\/gu, '/')).toContain('My Project/app/MainActivity.kt')
  })
  it('parses Kotlin (URI and plain), javac, resources, task failures and the Gradle summary', () => {
    const diagnostics = parseAndroidDiagnostics(OUTPUT)
    const byMessage = (needle: string) => diagnostics.find((entry) => entry.message.includes(needle))
    const kotlin = byMessage('Unresolved reference: label')
    expect(kotlin).toMatchObject({ severity: 'error', source: 'kotlin', line: 12, column: 5 })
    expect(kotlin?.file?.replace(/\\/gu, '/').endsWith('Main.kt')).toBe(true)
    expect(byMessage('Parameter')).toMatchObject({ severity: 'warning', source: 'kotlin', line: 20, column: 1 })
    expect(byMessage('Expecting an element')).toMatchObject({ severity: 'error', source: 'kotlin', line: 7, column: 9 })
    expect(byMessage('cannot find symbol')).toMatchObject({ severity: 'error', source: 'javac', line: 9 })
    expect(byMessage('android:exported')).toMatchObject({ severity: 'error', source: 'resource', line: 4, file: 'app/src/main/AndroidManifest.xml' })
    expect(byMessage('compileDebugKotlin')).toMatchObject({ severity: 'error', source: 'gradle' })
    expect(byMessage('Build failed')).toBeDefined()
    expect(diagnostics.some((entry) => entry.message === "Execution failed for task ':app:compileDebugKotlin'.")).toBe(true)
  })

  it('strips ANSI colour codes', () => {
    const diagnostics = parseAndroidDiagnostics('\u001b[31m> Task :app:mergeDebugResources FAILED\u001b[0m')
    expect(diagnostics).toEqual([{ severity: 'error', source: 'gradle', file: null, line: null, column: null, message: 'Gradle task :app:mergeDebugResources failed.' }])
  })

  it('dedupes and caps the list without inventing rows', () => {
    const repeated = Array.from({ length: 300 }, () => 'e: file:///C:/w/Main.kt: (1, 1): Same error').join('\n')
    expect(parseAndroidDiagnostics(repeated)).toHaveLength(1)
    const many = Array.from({ length: 300 }, (_value, index) => `e: file:///C:/w/Main.kt: (${index + 1}, 1): Error ${index}`).join('\n')
    expect(parseAndroidDiagnostics(many)).toHaveLength(200)
    expect(parseAndroidDiagnostics('just some log output')).toEqual([])
  })
})

it('surfaces an exact missing tool revision inside the Gradle dependency failure',()=>{
  const rows=parseAndroidDiagnostics("* What went wrong:\nCould not determine the dependencies of task ':app:compileDebugJavaWithJavac'.\n> Failed to find Build Tools revision 34.0.0")
  expect(rows.at(-1)).toMatchObject({source:'gradle',severity:'error',message:expect.stringContaining('build-tools;34.0.0')})
  expect(parseAndroidDiagnostics('> Failed to find Build Tools revision 34.0.0;other')).toHaveLength(0)
})
