#!/usr/bin/env node
// Scope the verdict to the measured suite. Never infer missing measurements.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function fields(line) {
  const result = []
  let value = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"' && quoted && line[i+1] === '"') { value += '"'; i++ }
    else if (line[i] === '"') quoted = !quoted
    else if (line[i] === ',' && !quoted) { result.push(value.trim()); value = '' }
    else value += line[i]
  }
  if (quoted) throw Error('Unclosed CSV quote')
  return [...result,value.trim()]
}

function rowsFromCsv(text) {
  const lines = text.trim().split(/\r?\n/).filter(line => line.trim())
  if (lines.length < 2) throw Error('No benchmark tasks')
  const headers = fields(lines.shift()).map(value => value.toLowerCase())
  if (headers.includes('') || new Set(headers).size !== headers.length) throw Error('Invalid or duplicate CSV headers')
  const ids = new Set()
  return lines.map(line => {
    const cells = fields(line)
    if (cells.length !== headers.length) throw Error('Inconsistent number of CSV fields')
    const row = Object.fromEntries(headers.map((name,i) => [name,cells[i]]))
    const id = row.id ?? row.task
    if (!id || ids.has(id)) throw Error('Missing or repeated task ID')
    ids.add(id)
    return {...row,id}
  }).sort((a,b) => a.id.localeCompare(b.id))
}

const status = val => /^(pass|passed|true|1|yes)$/i.test(val) ? 1 : /^(fail|failed|false|0|no)$/i.test(val) ? 0 : null
const numeric = val => /^\d+(\.\d+)?$/.test(val) && Number.isFinite(+val) ? +val : null
function correctness(row,tool) {
  const result = row[tool] ?? row[tool+' result'] ?? row[tool+' status']
  if (result !== undefined) return status(result)
  // The archived rematch recorded per-task visible and hidden check counts.
  const count = numeric(row['visible count'])
  const passed = numeric(row[tool+' visible passed'])
  const hidden = status(row[tool+' hidden passed'])
  return count > 0 && Number.isInteger(count) && Number.isInteger(passed) && passed <= count && hidden !== null
    ? Number(passed === count && hidden === 1) : null
}
const total = values => values.includes(null) ? null : values.reduce((sum,v)=>sum+v,0)
const rate = values => total(values) === null ? null : total(values)/values.length
function metrics(rows,tool) {
  const values = rows.map(row => correctness(row,tool))
  const times = rows.map(row => numeric(row[tool+' ms'] ?? row[tool+' latency ms'] ?? row[tool+' duration ms']))
  const metric = name => rate(rows.map(row => status(row[tool+' '+name] ?? row[tool+' '+name+' pass'])))
  const p95 = times.includes(null) ? null : times.sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1]
  return {values, passed:total(values), p95, rates:{correctness:rate(values), build:metric('build'), tests:metric('tests'), recovery:metric('recovery')}}
}

// Wilson 95% interval for SXCLAW's share of discordant pairs. Ties contribute
// no evidence for either tool. Repeated runs are evaluated separately.
function paired(a,b) {
  let wins=0, losses=0
  for (let i=0;i<a.length;i++) {
    if (a[i]===null || b[i]===null) return null
    if (a[i]>b[i]) wins++
    if (a[i]<b[i]) losses++
  }
  const n = wins + losses
  if (!n) return {wins,losses,interval95:null}
  const z=1.96, p=wins/n, denominator=1+z*z/n
  const center=(p+z*z/(2*n))/denominator
  const radius=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/denominator
  return {wins,losses,interval95:[Math.max(0,center-radius),Math.min(1,center+radius)]}
}

function evaluate(rows) {
  const a=metrics(rows,'sxclaw'), b=metrics(rows,'cursor')
  const pairs=paired(a.values,b.values)
  const atLeast = key => a.rates[key] !== null && b.rates[key] !== null && a.rates[key] >= b.rates[key]
  const conditions = {
    completeResults: pairs !== null,
    suiteSize: rows.length >= 200,
    correctness: pairs !== null && a.passed > b.passed,
    pairedConfidence: pairs?.interval95?.[0] > .5,
    p95Latency: a.p95 !== null && b.p95 !== null && a.p95 <= b.p95,
    buildPassRate:atLeast('build'), testPassRate:atLeast('tests'), recoveryPassRate:atLeast('recovery')
  }
  return {tasks:rows.length, scores:{sxclaw:a.passed,cursor:b.passed}, pairs, rates:{sxclaw:a.rates,cursor:b.rates},
    p95Ms:{sxclaw:a.p95,cursor:b.p95},conditions,passed:Object.values(conditions).every(Boolean)}
}

export function compare(csv,repeat) {
  const first=rowsFromCsv(csv), second=repeat ? rowsFromCsv(repeat) : []
  const run=evaluate(first), other=second.length ? evaluate(second) : null
  const fingerprints = first.map(row => row['task sha256']?.toLowerCase())
  const sameTasks=first.length===second.length && new Set(fingerprints).size===first.length &&
    first.every((row,i)=>row.id===second[i].id && fingerprints[i]===second[i]['task sha256']?.toLowerCase() &&
      /^[a-f0-9]{64}$/.test(fingerprints[i] ?? ''))
  const runId = rows => rows[0]?.['run id'] && rows.every(r=>r['run id']===rows[0]['run id']) ? rows[0]['run id'] : null
  const distinctRuns=!!runId(first) && !!runId(second) && runId(first)!==runId(second)
  return {...run, repeat:other, sameTasks, distinctRuns, superior:run.passed && !!other?.passed && sameTasks && distinctRuns}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [file='docs/SXCLAW-rematch-trial-f.csv', repeatFile]=process.argv.slice(2)
  const result=compare(await readFile(file,'utf8'), repeatFile && await readFile(repeatFile,'utf8'))
  console.log(JSON.stringify({file,repeatFile,...result},null,2))
  if (!result.superior) process.exitCode=2
}
