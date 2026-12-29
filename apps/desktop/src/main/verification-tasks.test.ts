import { expect, it } from 'vitest'
import { checksFor, emptyTestRun } from './verification-tasks'

it.each([
  ['cmake:test@native','No tests were found!!!','100% tests passed, 0 tests failed out of 1'],
  ['go:test','?   example [no test files]','?   example [no test files]\nok  example/tests'],
  ['cargo:test','running 0 tests','running 1 test\nrunning 0 tests'],
  ['dotnet:test','No test is available in x.dll','Passed: 2'],
  ['gradle:test@native#:lib','> Task :lib:testDebugUnitTest SKIPPED','> Task :lib:testDebugUnitTest FROM-CACHE'],
  ['npm:test','# tests 0','# tests 2'],
  ['npm:test','No test files found, exiting with code 0','Tests  2 passed'],
  ['npm:test','ℹ tests 0','ℹ tests 2'],
  ['maven:test','[INFO] No tests to run.','[INFO] No tests to run.\n[INFO] Tests run: 8, Failures: 0']
])('rejects missing evidence for %s', (id, empty, actual) => {
  expect(emptyTestRun(id, empty)).toBe(true)
  expect(emptyTestRun(id, actual)).toBe(false)
})
it('chooses real build tasks, ignores install and publish commands and disambiguates npm suffixes', () => {
  const ids = ['python:check','csc:build','msbuild:abc123:Debug','compile-file:build@web']
  const tasks = [...ids,'msbuild:abc123:Release','npm:build@watch','npm:deploy','cargo:fetch','dotnet:publish:demo']
    .map(id => ({id,label:id}))
  expect(checksFor('build',tasks).map(t=>t.id).sort()).toEqual(ids.sort())
  expect(checksFor('test', [{ id:'npm:test@ci',label:'test',argv:['npm','run','test@ci'],cwd:'other'}])).toEqual([])
})
