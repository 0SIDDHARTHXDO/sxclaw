import { expect, it } from 'vitest'
import { checksFor, emptyTestRun, failureKey } from './verification-tasks'

it.each([
  ['pytest:test@backend','4 skipped in 1.2s','2 passed, 4 skipped in 1.2s'],
  ['flutter:test','00:00 +0: No tests ran.','00:01 +2: All tests passed!'],
  ['dart:test','All tests skipped.','00:01 +2: All tests passed!'],
  ['go:test','ok  demo 0.02s [no tests to run]','ok  demo 0.02s [no tests to run]\nok  real 0.2s'],
  ['cargo:test','test result: ok. 0 passed; 0 failed; 3 ignored','test result: ok. 1 passed; 0 failed;\ntest result: ok. 0 passed;'],
  ['dotnet:test','Passed: 0, Skipped: 5','Passed: 3, Skipped: 2'],
  ['npm:test','# tests 4\n# pass 0\n# skipped 4','Tests: 2 skipped, 1 passed'],
  ['npm:test','Tests  2 skipped (2)','Tests  1 passed (1)'],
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
it('groups equivalent failures across runs without losing diagnostic numbers', () => {
  const item = {label:'test',stage:'test',exitCode:1,output:'error E21 in 42ms'}
  const other = {...item,label:'check'}
  expect(failureKey([item,other])).toBe(failureKey([other,{...item,output:'\x1b[31merror E21 in 6.3s\x1b[0m'}]))
  expect(failureKey([item])).not.toBe(failureKey([{...item,output:'error E22 in 42ms'}]))
})
it('separates language analyzers from dependency installation', () => {
  const candidates = ['cargo:check@core','flutter:analyze','dart:analyze@web','composer:install','ruby:syntax:app.rb','php:syntax:index.php'].map(id=>({id,label:id}))
  expect(checksFor('typecheck',candidates)).toEqual(candidates.slice(0,3))
  expect(checksFor('lint',candidates)).toEqual(candidates.slice(4))
})
it('chooses real build tasks, ignores install and publish commands and disambiguates npm suffixes', () => {
  const ids = ['python:check','csc:build','msbuild:abc123:Debug','compile-file:build@web']
  const tasks = [...ids,'msbuild:abc123:Release','npm:build@watch','npm:deploy','cargo:fetch','dotnet:publish:demo']
    .map(id => ({id,label:id}))
  expect(checksFor('build',tasks).map(t=>t.id).sort()).toEqual(ids.sort())
  expect(checksFor('test', [{ id:'npm:test@ci',label:'test',argv:['npm','run','test@ci'],cwd:'other'}])).toEqual([])
})
