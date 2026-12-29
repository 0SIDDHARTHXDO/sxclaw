export const verificationOrder = ['typecheck', 'lint', 'test', 'build'] as const
export type VerifyStageName = typeof verificationOrder[number]
type Task = { id: string; label: string; cwd?: string | undefined; argv?: readonly string[] | undefined }

const scripts: Record<VerifyStageName, string[]> = {
  typecheck: ['typecheck', 'type-check', 'tsc', 'types', 'check-types', 'check:types'],
  lint: ['lint', 'eslint', 'lint:check', 'lint:all'],
  test: ['test', 'test:unit', 'tests', 'vitest', 'jest'],
  build: ['build', 'compile', 'build:prod']
}
const ids: Record<VerifyStageName, string[]> = {
  typecheck: [],
  lint: ['go:vet', 'make:lint'],
  test: ['pytest:test', 'cargo:test', 'go:test', 'dotnet:test', 'gradle:test', 'maven:test', 'cmake:test', 'flutter:test', 'dart:test', 'make:test'],
  build: ['compile-file:build', 'csc:build', 'python:check', 'cargo:build', 'go:build', 'dotnet:build', 'gradle:build', 'maven:package', 'cmake:build', 'flutter:build-apk', 'make:build']
}

// A folder can contain several toolchains and several Android modules. Prefer
// one equivalent npm script, then keep each distinct detected project task.
export function checksFor(stage: VerifyStageName, candidates: readonly Task[]) {
  const checks = new Map<string, Task>()
  for (const name of scripts[stage]) {
    const script = candidates.find(t => (t.id === 'npm:' + name || (t.cwd && t.id.startsWith('npm:' + name + '@'))) &&
      (!t.argv?.length || t.argv[0] !== 'npm' || t.argv[2] === name))
    if (script) {
      checks.set(script.id, script)
      break
    }
  }
  for (const id of ids[stage]) {
    for (const t of candidates) {
      if (t.id === id || t.id.startsWith(id + '@') || (id.startsWith('gradle:') && t.id.startsWith(id + '#:'))) {
        checks.set(t.id, t)
      }
    }
  }
  if (stage === 'build') {
    for (const t of candidates) if (/^msbuild:[a-f0-9]+:Debug$/.test(t.id)) checks.set(t.id, t)
  }
  return [...checks.values()]
}

// Successful process exit alone does not establish that a test ran.
export function emptyTestRun(id: string, output: string): boolean {
  const log = output.replace(/\x1b\[[0-9;]*m/g, '')
  if (/^cmake:test(?:@|$)/.test(id)) return /No tests were found!!!|0 tests failed out of 0\b/i.test(log)
  if (/^gradle:test(?:[@#]|$)/.test(id)) {
    const tests = log.split(/\r?\n/).filter(line => /^> Task (?:[\w:.-]*:)?test(?:[\w-]*UnitTest)?(?:\s|$)/.test(line))
    return tests.length > 0 && tests.every(line => /\b(?:NO-SOURCE|SKIPPED)\s*$/.test(line))
  }
  if (/^go:test(?:@|$)/.test(id)) return /\[no test files\]/.test(log) && !/^ok\s/m.test(log)
  if (/^cargo:test(?:@|$)/.test(id)) return /running 0 tests/.test(log) && !/^running [1-9]\d* tests?/m.test(log)
  if (/^dotnet:test(?:@|$)/.test(id)) return /No test is available in|No test matches the given testcase filter/i.test(log) && !/Passed:\s*[1-9]/.test(log)
  if (/^maven:test(?:@|$)/.test(id)) {
    return /No tests to run|Tests run:\s*0\b/i.test(log) && !/Tests run:\s*[1-9]/i.test(log)
  }
  if (id.startsWith('npm:')) {
    return /^\s*(?:# tests 0\s*$|ℹ tests 0\s*$|No tests? (?:files? )?found\b)/im.test(log) &&
      !/^\s*(?:[#ℹ] tests [1-9]|Tests\s*:?\s*[1-9]\d* passed)/im.test(log)
  }
  return false
}
