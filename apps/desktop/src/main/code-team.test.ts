import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { localGit, recentChanges } from './code-engineering-git'
import { parseJobs, runFileTeam, schedule, TeamCheckpoints } from './code-team'

let root: string
const jobs = [{ path: 'order.ts', task: 'Fix total' }, { path: 'price.ts', task: 'Fix tax' }]
const source = 'export const value = 10\n'
const good = JSON.stringify({ edits: [{ find: '10', replace: '15' }] })
const read = async (path: string) => {
  const content = await readFile(join(root, path), 'utf8')
  return { content, hash: content, secretGuarded: false }
}
const options = () => ({
  root, signal: new AbortController().signal, jobs: parseJobs({ jobs }), guard: async () => undefined,
  read, progress: () => undefined, generate: async () => good
})

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sxclaw-team-fixture-'))
  await localGit(root, ['init', '-q'])
  for (const job of jobs) await writeFile(join(root, job.path), source)
  await localGit(root, ['add', '.'])
  await localGit(root, ['-c', 'user.name=Test', '-c', 'user.email=dev@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'Initial'])
}, 20_000)

afterEach(async () => {
  try {
    const trees = await localGit(root, ['worktree', 'list', '--porcelain'])
    expect(trees.match(/^worktree /gm)).toHaveLength(1)
  } finally { await rm(root, { force: true, recursive: true, maxRetries: 4 }) }
})

it('starts a dependent from a checked edit while an unrelated worker still runs', async () => {
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  let slowFinished = false
  let overlapped = false
  const assignments = parseJobs({jobs:[...jobs,
    {path:'receipt.ts',task:'Use the order',create:true,dependsOn:['order.ts']}
  ]})
  const timeout = setTimeout(release, 5000)
  try {
    const result = await runFileTeam({...options(),jobs:assignments,generate: async (job,_,signal,inputs) => {
      if (job.path === 'price.ts') {
        signal.addEventListener('abort',release,{once:true})
        await blocked
        slowFinished = true
      }
      if (job.create) {
        overlapped = !slowFinished
        release()
        expect(inputs).toEqual([{path:'order.ts',content:source.replace('10','15')}])
        return JSON.stringify({content:'export { value } from "./order"'})
      }
      return good
    }})
    expect(overlapped).toBe(true)
    expect(result.ops.map(op => op.path)).toEqual(assignments.map(job => job.path))
    expect((await read('order.ts')).content).toBe(source)
  } finally { clearTimeout(timeout); release() }
})

it('rejects a broken import between two otherwise valid worker results', async () => {
  const assignments = parseJobs({jobs:[
    {path:'price.ts',role:'architect',task:'Provide the price contract'},
    {path:'order.ts',role:'debugger',task:'Use the price contract',dependsOn:['price.ts']}
  ]})
  await expect(runFileTeam({...options(),jobs:assignments, generate: async job =>
    JSON.stringify({edits:[{find:source.trim(),replace:job.path === 'price.ts'
      ? 'export const amount = 7' : "import {price} from './price'; export const value = price"}]})
  })).rejects.toThrow('New missing export')
  expect((await read('price.ts')).content).toBe(source)
}, 30_000)

it('returns only change identifiers and dates, rejects aliases, traversal and duplicate ownership', async () => {
  expect(await recentChanges(root, 'price.ts', options().signal)).toEqual([expect.stringMatching(/^[0-9a-f]+ \d{4}-\d\d-\d\d$/)])
  for (const path of ['ORDER.ts', '.git/config.json', '../other.ts', 'C:/other.ts', 'NUL.ts', 'dir\\test.ts', 'secrets.json']) {
    expect(() => parseJobs({ jobs: [jobs[0], { path, task: 'test' }] })).toThrow()
  }
})

it('can create a new file alongside a tracked edit without writing to the project', async () => {
  const path = 'tests/price.test.ts'
  await mkdir(join(root, 'tests'))
  const mixed = parseJobs({jobs: [jobs[0], { path, task: 'Add coverage', create: true }]})
  const content = 'import { value } from "../order"\nif (value !== 15) throw Error()\n'
  const result = await runFileTeam({ ...options(), jobs: mixed,
    generate: async job => job.create ? JSON.stringify({content}) : good })
  expect(result.ops).toEqual([
    { op: 'REPLACE_FILE', path: 'order.ts', content: source.replace('10', '15') },
    { op: 'CREATE_FILE', path, content }
  ])
  expect((await read('order.ts')).content).toBe(source)
  await expect(read(path)).rejects.toMatchObject({code: 'ENOENT'})
}, 30_000)

it('refuses ignored paths, existing files and creation races', async () => {
  const jobsFor = (path: string) => parseJobs({jobs: [jobs[0], {path, task: 'Add tests', create: true}]})
  await writeFile(join(root, '.gitignore'), 'ignored.ts\n')
  await expect(runFileTeam({...options(), jobs: jobsFor('ignored.ts')})).rejects.toThrow(/ignored/)
  await expect(runFileTeam({...options(), jobs: jobsFor('price.ts')})).rejects.toThrow(/conflict/i)
  await expect(runFileTeam({...options(), jobs: jobsFor('new.ts'), generate: async job => {
    if (!job.create) return good
    await writeFile(join(root, job.path), 'local work')
    return JSON.stringify({content: source})
  }})).rejects.toThrow(/conflict/i)
  expect((await read('new.ts')).content).toBe('local work')
}, 30_000)

it('passes only declared candidates to dependent jobs and returns the patch in input order', async () => {
  const batch = parseJobs({jobs:[
    {...jobs[0],role:'frontend',dependsOn:['price.ts']}, {...jobs[1],role:'backend'},
    {path:'test.ts',task:'Test the result',create:true,role:'test',dependsOn:['order.ts']}
  ]})
  expect(schedule(batch)).toEqual([[1],[0],[2]])
  const seen: string[] = []
  const result = await runFileTeam({...options(),jobs:batch,generate: async (job,_source,_signal,refs) => {
    seen.push(job.path)
    expect(refs.map(ref => ref.path)).toEqual(job.dependsOn ?? [])
    for (const ref of refs) expect(ref.content).toContain('15')
    return job.create ? JSON.stringify({content:'export const ok = true'}) : good
  }})
  expect(seen).toEqual(['price.ts','order.ts','test.ts'])
  expect(result.ops.map(op => op.path)).toEqual(['order.ts','price.ts','test.ts'])
  expect((await read('order.ts')).content).toBe(source)
}, 30_000)

it('rejects invalid graphs and limits concurrency before accessing Git', () => {
  expect(() => parseJobs({jobs:[{...jobs[0],dependsOn:['other.ts']},jobs[1]]})).toThrow(/dependency/)
  expect(() => parseJobs({jobs:[{...jobs[0],dependsOn:['price.ts']},{...jobs[1],dependsOn:['order.ts']}]})).toThrow(/cycles/)
  expect(schedule(parseJobs({jobs:Array.from({length:8},(_,i)=>({path:i+'.ts',task:'Edit'}))}))).toEqual([[0,1,2,3],[4,5,6,7]])
})

it('supports four simultaneous assignments and checks only their isolated snapshots', async () => {
  const more = [{ path: 'client/a.ts', task: 'Adjust the client' }, { path: 'client/b.ts', task: 'Adjust the test' }]
  await mkdir(join(root, 'client'))
  for (const job of more) await writeFile(join(root, job.path), source)
  await localGit(root, ['add', 'client'])
  await localGit(root, ['-c', 'user.name=Test', '-c', 'user.email=dev@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'Client'])
  const all = parseJobs({ jobs: [...jobs, ...more] })
  const started: string[] = []
  let release!: () => void
  const ready = new Promise<void>(done => { release = done })
  const result = await runFileTeam({
    ...options(), jobs: all,
    generate: async job => {
      started.push(job.path)
      if (started.length === 4) release()
      await ready
      return good
    }
  })
  expect(result.ops.map(op => op.path)).toEqual(all.map(job => job.path))
  for (const job of all) expect((await read(job.path)).content).toEqual(source)
  expect(schedule(parseJobs({ jobs: [...all, { path: 'fifth.ts', task: 'Extra' }] }))).toEqual([[0,1,2,3],[4]])
  expect(() => parseJobs({jobs:Array.from({length:9},(_,i)=>({path:i+'.ts',task:'Edit'}))})).toThrow()
}, 30_000)

it('rejects stale work when the repository moves to a different commit', async () => {
  await expect(runFileTeam({
    ...options(), generate: async job => {
      if (job.path === 'order.ts') {
        await localGit(root, ['-c', 'user.name=Test', '-c', 'user.email=dev@example.invalid', 'commit', '--no-gpg-sign', '--allow-empty', '-qm', 'Moved HEAD'])
      }
      return good
    }
  })).rejects.toThrow(/HEAD changed/)
}, 20_000)

it('drops the entire batch on a concurrent user edit and retains the user version', async () => {
  await expect(runFileTeam({ ...options(), generate: async job => {
    if (job.path === 'order.ts') await writeFile(join(root, job.path), 'export const userEdit = 1')
    return good
  } })).rejects.toThrow(/changed during/)
  expect((await read('order.ts')).content).toContain('userEdit')
  expect((await read('price.ts')).content).toBe(source)
}, 20_000)

it.each([
  ['broken syntax', JSON.stringify({ edits: [{ find: '10', replace: '(' }] }), /syntax/],
  ['overlapping spans', JSON.stringify({ edits: [{ find: '10', replace: '15' }, { find: '= 10', replace: '= 18' }] }), /Overlapping/],
  ['tool requests', JSON.stringify({ command: 'arbitrary' }), /invalid edit/],
  ['missing span', JSON.stringify({ edits: [{ find: '99', replace: '0' }] }), /exactly one/]
] as const)('fails closed on %s with no changes to the original files', async (_, reply, failure) => {
  await expect(runFileTeam({ ...options(), generate: async job => job.path === 'order.ts' ? reply : good })).rejects.toThrow(failure)
  expect((await read('order.ts')).content).toBe(source)
  expect((await read('price.ts')).content).toBe(source)
}, 20_000)

it('cancels both workers while they are running and cleans both worktrees', async () => {
  const controller = new AbortController()
  let running = 0
  await expect(runFileTeam({ ...options(), signal: controller.signal, generate: async (_job, _text, signal) => {
    if (++running === 2) controller.abort()
    signal.throwIfAborted()
    return new Promise<string>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  } })).rejects.toThrow()
  expect(running).toBe(2)
}, 20_000)

it('never calls a worker when a selected file contains a detected credential', async () => {
  await writeFile(join(root, 'price.ts'), 'const key = "sk-' + 't'.repeat(46) + '"')
  let calls = 0
  await expect(runFileTeam({ ...options(), generate: async () => { calls++; return good } })).rejects.toThrow(/sensitive/)
  expect(calls).toBe(0)
}, 20_000)

it('reuses only checked work after interruption, then clears the successful batch', async () => {
  const store = new TeamCheckpoints()
  const batch = {...options(), recovery: {store, scope:'owner/session/model'},
    jobs:parseJobs({jobs:[jobs[0],{...jobs[1],dependsOn:['order.ts']}]})}
  await expect(runFileTeam({...batch,generate:async job=>{
    if (job.path === 'price.ts') throw new Error('provider unavailable')
    return good
  }})).rejects.toThrow('provider unavailable')
  const calls: string[] = []
  const again = () => runFileTeam({...batch,generate:async job=>{calls.push(job.path);return good}})
  const result = await again()
  expect(result.ops).toHaveLength(2)
  expect(calls).toEqual(['price.ts'])
  await again()
  expect(calls).toEqual(['price.ts','order.ts','price.ts'])
  expect((await read('price.ts')).content).toBe(source)
}, 30000)

it('expires worker entries, isolates keys and honours explicit clearing', () => {
  let now = 100
  const store = new TeamCheckpoints(() => now)
  store.remember('scope1', good)
  expect(store.read('scope2')).toBeUndefined()
  now += 600000
  expect(store.read('scope1')).toBeUndefined()
  store.remember('new',good)
  store.clear()
  expect(store.read('new')).toBeUndefined()
})
