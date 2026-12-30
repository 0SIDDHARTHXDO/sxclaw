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
  typecheck: ['cargo:check','flutter:analyze','dart:analyze'],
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
  if (stage === 'lint') {
    for (const t of candidates) if (/^(?:php|ruby):syntax:[\w.-]+(?:@|$)/.test(t.id)) checks.set(t.id,t)
  }
  if (stage === 'build') {
    for (const t of candidates) if (/^msbuild:[a-f0-9]+:Debug$/.test(t.id)) checks.set(t.id, t)
  }
  return [...checks.values()]
}

// Successful process exit alone does not establish that a test ran.
export function emptyTestRun(id: string, output: string): boolean {
  const log = output.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g,'\n')
  if (/^pytest:test(?:@|$)/.test(id)) {
    return /(?:no tests ran|collected 0 items|\b\d+ (?:skipped|deselected)\b)/i.test(log) &&
      !/\b[1-9]\d* (?:passed|xfailed|xpassed|failed)\b/i.test(log)
  }
  if (/^(?:flutter|dart):test(?:@|$)/.test(id)) {
    return /No tests? (?:were |was )?(?:found|ran)|No tests match|All tests skipped|No tests to run/i.test(log) &&
      !/\+[1-9]\d*\s*(?:~\d+\s*)?:/.test(log)
  }
  if (/^cmake:test(?:@|$)/.test(id)) return /No tests were found!!!|0 tests failed out of 0\b/i.test(log)
  if (/^gradle:test(?:[@#]|$)/.test(id)) {
    const tests = log.split('\n').map(line => line.trim()).filter(line => /^> Task (?:[\w:.-]*:)?test(?:[\w-]*UnitTest)?(?:\s|$)/.test(line))
    return tests.length > 0 && tests.every(line => /\b(?:NO-SOURCE|SKIPPED)\s*$/.test(line))
  }
  if (/^go:test(?:@|$)/.test(id)) {
    const lines = log.split('\n').filter(line => /^\s*ok\s/.test(line))
    return (lines.length > 0 || /\[no test files\]/.test(log)) && lines.every(line => /\[no tests to run\]/i.test(line))
  }
  if (/^cargo:test(?:@|$)/.test(id)) {
    const totals = [...log.matchAll(/test result: ok\.\s+(\d+) passed;/g)]
    return totals.length ? totals.every(m => m[1] === '0') : /running 0 tests/.test(log) && !/^\s*running [1-9]\d* tests?/m.test(log)
  }
  if (/^dotnet:test(?:@|$)/.test(id)) return /No test is available in|No test matches the given testcase filter|Passed:\s*0\b/i.test(log) && !/Passed:\s*[1-9]/i.test(log)
  if (/^maven:test(?:@|$)/.test(id)) {
    return /No tests to run|Tests run:\s*0\b/i.test(log) && !/Tests run:\s*[1-9]/i.test(log)
  }
  if (id.startsWith('npm:')) {
    const passes = [...log.matchAll(/^\s*[#ℹ] pass (\d+)\s*$/gm)]
    if (passes.length && !passes.some(m => Number(m[1]) > 0) && !/\b[1-9]\d* passed\b/.test(log)) return true
    return /^\s*(?:[#ℹ] tests 0\s*$|No tests? (?:files? )?found\b|Tests\s*:?\s*\d+ (?:skipped|todo)\b)/im.test(log) &&
      !/^\s*(?:[#ℹ] tests [1-9]|Tests\s*:?.*?\b[1-9]\d* passed)/im.test(log)
  }
  return false
}

// Keep repair history private to one turn. Ignore volatile durations and ANSI
// decoration, but preserve filenames, diagnostic numbers and actual values.
export function failureKey(failures: readonly {label:string;stage:string;exitCode:number|null;output:string}[]) {
  return JSON.stringify(failures.map(f => JSON.stringify([f.stage,f.label,f.exitCode,
    f.output.slice(-4000).replace(/\x1b\[[0-9;]*m/g,'').replace(/\r\n/g,'\n')
      .replace(/\b\d+(?:\.\d+)?\s*(?:ms|s|seconds?)\b/g,'<time>').trim()
  ])).sort())
}
