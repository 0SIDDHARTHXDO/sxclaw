import { it, expect } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { ProjectLens } from './code-project-lens'
import { emptyTestRun } from './verification-tasks'

const run = promisify(execFile)
const real = it.runIf(process.env.SXCLAW_LANGUAGE_SCALE === '1')
real('indexes the installed Go standard library and executes its real JSON, parser and HTTP helper suites offline', async () => {
  const options = {windowsHide:true, timeout:180_000, env:{...process.env, GOPROXY:'off',GOTOOLCHAIN:'local',GOWORK:'off'}}
  const root = join((await run('go',['env','GOROOT'],options)).stdout.trim(),'src')
  const lens = new ProjectLens(root)
  const signal = new AbortController().signal
  const start = performance.now()
  const cold = await lens.refresh(signal)
  const ready = performance.now()
  expect(cold.indexed).toBeGreaterThan(3000)
  const encoder = lens.query('','encoding/json/encode.go').matches[0]
  expect(encoder?.related.some(link => link.via.startsWith('package '))).toBe(true)
  const warm = await lens.refresh(signal)
  expect(warm.reused).toBe(cold.indexed)
  console.log(JSON.stringify({project:'Go std',cold,warm,coldMs:ready-start,warmMs:performance.now()-ready}))
  const packages = ['encoding/json','go/parser','net/http/httptest']
  const result = await run('go',['test','-count=1',...packages], {...options,cwd:root})
  expect(emptyTestRun('go:test',result.stdout)).toBe(false)
  expect(result.stdout.match(/^ok\s/gm)).toHaveLength(packages.length)
  console.log(result.stdout)
}, 300_000)

real('executes real CPython JSON tests and traces package consumers', async () => {
  const py = (...args:string[]) => run('python',['-I','-B',...args],{timeout:120_000,windowsHide:true})
  const root = (await py('-c','import sysconfig; print(sysconfig.get_path("stdlib"))')).stdout.trim()
  // Scope the index to stdlib tests, excluding private site-packages.
  const lens = new ProjectLens(join(root,'test'))
  const signal = new AbortController().signal
  const cold = await lens.refresh(signal)
  expect(cold.indexed).toBeGreaterThan(500)
  expect(lens.query('', 'test_json/__init__.py').matches).toHaveLength(1)
  const warm = await lens.refresh(signal)
  expect(warm.reused).toBe(cold.indexed)
  const results = await py('-m','unittest','discover','-s',join(root,'test','test_json'),'-t',root)
  expect(results.stderr).toMatch(/Ran [1-9]\d+ tests/)
  console.log(JSON.stringify({project:'CPython test library',cold,warm,tests:results.stderr.slice(-180)}))
}, 180_000)
