import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { repairArgumentLists } from './code-example-repair'
import { checkExamples, parseExamples } from './code-examples'

// The benchmark artifacts are local. Do not load submitted code into Node.
// Holdout cases and the competing editor are opened only after repair is frozen.
const archive = process.env.SXCLAW_REPLAY_ARCHIVE
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
it.runIf(archive)('replays a saved proposal using only the original prompt in the repair loop', async () => {
  const hashes = JSON.parse(await readFile(join(archive!, 'hashes.json'), 'utf8'))
  const read = async (file: string) => {
    const data = await readFile(join(archive!, file), 'utf8')
    expect(digest(data)).toBe(hashes[file])
    return data
  }
  const prompt = await read('prompt.txt')
  expect(digest(prompt)).toBe('b300ef5be7a0f7b6f977650c3cf2682e664b2cfa6fa73bc3bf49e8a71a638398')
  const spec = parseExamples(prompt)!
  expect(spec.count).toBe(50)
  expect(spec.cases.length).toBe(108)
  const signal = new AbortController().signal
  const source = await read('draft-1.cjs')
  const before = await checkExamples({source, spec}, signal)
  const proposal = await repairArgumentLists(spec, source, new Set(before.failed.map(f => f.index)), signal)
  const frozen = proposal?.content ?? source
  const hash = digest(frozen)
  const suite = await read('cases.json')
  expect(digest(suite)).toBe('fb8062da69b343153dfa4f73c5c20e61ed3e3f990f2b7bd95933fd7f8ad98480')
  const cases: {id:string; unseen:[unknown[],unknown]; examples:[unknown[],unknown][]}[] = JSON.parse(suite)
  expect(cases).toHaveLength(spec.count)
  expect(new Set(cases.map(row => row.id)).size).toBe(spec.count)
  expect(cases.flatMap((row,index) => row.examples.map(([args, expected]) => ({index,args,expected}))))
    .toEqual(spec.cases.map(({index,args,expected}) => ({index,args,expected})))
  const holdout = {...spec, cases: cases.map(({unseen:[args,expected]},index) => ({index,ordinal:index+1,args,expected}))}
  const grade = async (source: string) => {
    const visible = await checkExamples({source,spec}, signal)
    const hidden = await checkExamples({source,spec:holdout}, signal)
    expect(visible.passed + visible.failed.length).toBe(spec.cases.length)
    expect(hidden.passed + hidden.failed.length).toBe(cases.length)
    const failed = [...new Set([...visible.failed, ...hidden.failed].map(item => cases[item.index]!.id))].sort()
    return {sha256:digest(source), passed:spec.count-failed.length, visible:visible.passed, hidden:hidden.passed, failed}
  }
  const replay = await grade(frozen)
  expect(replay.sha256).toBe(hash)
  const answers = process.env.SXCLAW_FRESH_SUBMISSION
  const report = {
    kind: answers ? 'New SXCLAW submission graded against the archived suite. Cursor result is archived.'
      : 'Offline regression replay using the saved first draft. No live editor score changes.',
    promptSHA256:digest(prompt), casesSHA256:digest(suite), initialVisible:before.passed, repaired:proposal?.count ?? 0,
    replay, archived:await grade(await read('sxclaw.cjs')), cursor:await grade(await read('cursor.cjs'))
  }
  if (answers) {
    const receipt = JSON.parse(await readFile(join(answers,'receipt.json'),'utf8'))
    const answer = await readFile(join(answers,'answers.cjs'),'utf8')
    expect(receipt.outcome).toBe('completed')
    expect(receipt.promptSHA256).toBe(digest(prompt))
    expect(receipt.responseSHA256).toBe(digest(answer))
    const fresh = await grade(answer)
    Object.assign(report, {newSubmission:{...fresh, model:receipt.model, elapsedMs:receipt.ms, startedAt:receipt.startedAt}})
  }
  console.log(JSON.stringify(report))
  if (process.env.SXCLAW_REPLAY_REPORT) await writeFile(process.env.SXCLAW_REPLAY_REPORT,JSON.stringify(report,null,2)+'\n')
  expect(replay).toMatchObject({visible:108,hidden:50,passed:50,failed:[]})
  expect(report.cursor).toMatchObject({visible:108,hidden:50,passed:50,failed:[]})
  expect(report.archived).toMatchObject({visible:104,hidden:48,passed:48,failed:['05','27']})
}, 45_000)
