// Node 24+. Make a blind, self-contained workspace for an editor comparison.
// Never export solutions or use a submitted package.json to launch a test.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { challengeFiles, challenges } from '../apps/desktop/src/main/code-agent-challenges.fixture.ts'
import { exerciseId, holdout } from './repair-holdout.mjs'

const [action, folder, other] = process.argv.slice(2)
if (!folder || !['create', 'grade-reviewed', 'compare'].includes(action) || (action === 'compare' && !other)) {
  console.error('Use create <new-folder>, grade-reviewed <reviewed-folder> or compare <left.json> <right.json>. Grading executes the submitted JS in a separate process.')
  process.exit(2)
}
const root = resolve(folder)
const cases = challenges.map((challenge, i) => ({
  id: String(i + 1).padStart(2, '0'), files: challengeFiles(challenge)
}))
const version = createHash('sha256').update(JSON.stringify(cases)).digest('hex')
if (exerciseId !== version || holdout.length !== cases.length) throw Error('Review holdout coverage after changing the exercises.')
const rubric = createHash('sha256').update(JSON.stringify([version, holdout])).digest('hex')
// Compare the exact same tasks, without executing submitted code again.
// Never turn a malformed project or a runner failure into a model loss.
function checkedScore(file) {
  const raw = readFileSync(file)
  const score = JSON.parse(raw.toString(raw[0] === 0xff && raw[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''))
  if (score.version !== version || score.rubric !== rubric) throw Error('Exercise or grading rubric mismatch. Regrade both folders with this version.')
  if (score.total !== cases.length || !Array.isArray(score.outcomes) || score.outcomes.length !== cases.length) {
    throw Error('Incomplete run. Include every exercise, including unanswered tasks.')
  }
  const outcomes = new Map(score.outcomes.map(row => [row.id, row.result]))
  const passed = new Set()
  for (const {id} of cases) {
    if (outcomes.get(id) === 'pass') passed.add(id)
    else if (outcomes.get(id) !== 'fail') throw Error('Missing, invalid or unscored exercise ' + id + '. Check the grader log and rerun.')
  }
  if (score.passed !== passed.size) throw Error('Reported total does not match task outcomes.')
  return passed
}
if (action === 'compare') {
  const left = checkedScore(root)
  const right = checkedScore(other)
  const matched = {both: [], leftOnly: [], rightOnly: [], neither: []}
  for (const {id} of cases) {
    const bucket = left.has(id) ? (right.has(id) ? 'both' : 'leftOnly') : (right.has(id) ? 'rightOnly' : 'neither')
    matched[bucket].push(id)
  }
  console.log(JSON.stringify({version, rubric, total: cases.length, left: left.size, right: right.size, matched}, null, 2))
} else if (action === 'create') {
  mkdirSync(root)
  for (const {id, files} of cases) {
    mkdirSync(join(root, id))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, id, file), text, {flag:'wx'})
  }
  writeFileSync(join(root,'README.md'), [
    '# Repair exercise', '',
    'Complete each TASK.md by editing only its solution.cjs. Each task is independent.',
    'Keep the public checks intact. Use Node with no new dependencies. Report unanswered tasks.',
    'Record model, elapsed time, cost and any human interventions separately.', '',
    'Exercise ID ' + version
  ].join('\n'), {flag:'wx'})
  console.log(JSON.stringify({root, version, tasks: cases.length}))
} else {
  if (!lstatSync(root).isDirectory()) throw new Error('Choose a regular folder.')
  const outcomes = []
  for (const {id, files} of cases) {
    const scratch = mkdtempSync(join(tmpdir(), 'sxclaw-score-'))
    try {
      const dir = join(root,id)
      if (!lstatSync(dir).isDirectory()) throw new Error('Unexpected directory')
      for (const [name, source] of Object.entries(files)) {
        const path = join(dir,name)
        const info = lstatSync(path)
        if (!info.isFile() || info.size > 64_000 || info.nlink !== 1) throw new Error('Unexpected file')
        const text = readFileSync(path,'utf8').replaceAll('\r\n','\n')
        if (name !== 'solution.cjs' && text !== source) throw new Error('Exercise modified')
        if (name === 'solution.cjs') writeFileSync(join(scratch,name), text, {flag:'wx'})
      }
      const index = Number(id) - 1
      const graded = challengeFiles([...challenges[index], holdout[index]])
      writeFileSync(join(scratch,'check.cjs'),graded['check.cjs'],{flag:'wx'})
      // Restrict accidental side effects. Only grade reviewed code. Node's
      // permission model is not a hostile-code sandbox.
      const result = spawnSync(process.execPath,['--permission','--allow-fs-read=.', 'check.cjs'], {
        cwd:scratch, env:{SystemRoot:process.env.SystemRoot}, windowsHide:true, timeout:4000,
        maxBuffer:65536, encoding:'utf8', stdio:['ignore','pipe','pipe']
      })
      const ok = result.status === 0 && result.stdout.trim() === 'Repair checks passed'
      outcomes.push({id, result:result.error ? 'runner-error' : ok ? 'pass' : 'fail'})
    } catch {
      outcomes.push({id, result:'invalid-input'})
    } finally {
      rmSync(scratch,{recursive:true,force:true,maxRetries:5})
    }
  }
  const passed = outcomes.filter(r => r.result === 'pass').length
  console.log(JSON.stringify({version, rubric, passed, total:cases.length, outcomes}, null, 2))
  if (passed !== cases.length) process.exitCode = 1
}
