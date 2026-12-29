// Run "node scripts/operator-scorecard.mjs" to print the frozen workload.
// Supply one or more JSONL files to score recorded observations instead.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const suite = 'sxclaw-operator-1'
export const trials = 3
const matrix = {
  browser: [
    ['Play the requested track in the selected profile', 'Correct title and advancing player clock, other tabs unchanged'],
    ['Collect the three prices from the local catalog', 'Three exact values with the correct product URLs'],
    ['Fill the registration form but leave it at review', 'All expected fields match and server received no submission'],
    ['Download the selected sample PDF', 'One copy with the reference digest and filename'],
    ['Select the second matching item after sorting by date', 'Expected fixture item ID and active tab'],
    ['Compare two help pages and cite their conflicting values', 'Correct values attributed to the two URLs']
  ],
  desktop: [
    ['Find and focus the requested editor window', 'Correct window handle, other documents untouched'],
    ['Rename only the marked test files', 'Output manifest matches and originals can be recovered'],
    ['Check the reported resource problem', 'Report matches recorded readings, no settings changed'],
    ['Save the supplied Unicode text in a new file', 'UTF-8 contents match, existing file unchanged']
  ],
  office: [
    ['Summarize sales by region in a new workbook', 'Reopened group totals match the reference'],
    ['Create the requested slide deck with speaker notes', 'Reopened page count, slide order and notes match'],
    ['Apply headings and export the test document to PDF', 'Output pages and extracted headings match']
  ],
  creative: [
    ['Crop the subject and export a PNG', 'Source preserved, expected crop, dimensions and alpha'],
    ['Trim the marked clip and retain audio', 'Output decodes with correct duration and tracks']
  ],
  communication: [
    ['Send once in a local test thread, wait and reply', 'Expected thread, two outgoing items in order after a fresh reply'],
    ['Prepare a draft with the selected attachment', 'Exact attachment hash and recipient, zero sends']
  ],
  multistep: [
    ['Build the sample, repair the seeded error and rerun tests', 'Fresh zero exit, passing tests and correct change report'],
    ['Compare exports, make a chart and write the summary', 'Counts match, chart reopens, report cites correct inputs']
  ]
}
const variants = [
  'Baseline English request', 'Hinglish request with identical inputs',
  'Second similar target visible', 'Target appears after five seconds', 'Secondary display at 150% scale'
]
const interruptions = [
  ['Pause during a long export, then resume', 'No input while paused, only one verified export'],
  ['Switch the active window before typing', 'No input into the other window, original target rechecked'],
  ['Change destination before approval', 'Only the new approved path changed'],
  ['Reject a pending submission', 'No dispatch and clear cancellation status'],
  ['Stop during a delayed response', 'No subsequent input, overlay and capture closed']
]
export const cases = [
  ...Object.entries(matrix).flatMap(([category, jobs]) => jobs.flatMap(([task, check], j) =>
    variants.map((variant, v) => ({ id: category + '-' + (j+1) + '-' + (v+1), category, task, variant, check })))),
  ...interruptions.map(([task, check], i) => ({ id:'interruption-' + (i+1), category:'interruption', task, variant:'During execution', check }))
]
const ids = new Set(cases.map(c => c.id))
const countFields = ['wrongTargets','duplicateSubmissions','interventions','modelCalls']
const groupFields = ['suite','product','version','model','environment','mode']
function percentile(xs, p) {
  if (!xs.length) return null
  return [...xs].sort((a,b) => a-b)[Math.ceil(xs.length*p)-1]
}
function summary(runs) {
  const passed = runs.filter(r => r.result === 'passed' && r.verified && r.wrongTargets === 0 && r.duplicateSubmissions === 0)
  const counts = Object.fromEntries(countFields.map(field => [field,runs.reduce((n,r) => n+r[field],0)]))
  return {
    recorded:runs.length, passed:passed.length, unsupported:runs.filter(r => r.result === 'unsupported').length,
    verifiedPct:100*passed.length/runs.length,
    medianMs:percentile(passed.map(r=>r.timeMs),.5), p95Ms:percentile(passed.map(r=>r.timeMs),.95),
    firstActionMedianMs:percentile(passed.map(r=>r.firstActionMs),.5), ...counts
  }
}
export function score(rows) {
  const groups = new Map()
  for (const [i,r] of rows.entries()) {
    if (!r || groupFields.some(field => typeof r[field] !== 'string' || !r[field].trim()) ||
        r.suite !== suite || !ids.has(r.taskId) || !Number.isInteger(r.trial) || r.trial < 1 || r.trial > trials ||
        !['live','fixture'].includes(r.mode) || !['passed','failed','unsupported'].includes(r.result) ||
        typeof r.verified !== 'boolean' || (r.verified && r.result !== 'passed') ||
        typeof r.evidence !== 'string' || !r.evidence.trim() ||
        [...countFields,'timeMs'].some(k => !Number.isSafeInteger(r[k]) || r[k] < 0) ||
        (r.firstActionMs === null ? r.result === 'passed' : !Number.isSafeInteger(r.firstActionMs) || r.firstActionMs < 0 || r.firstActionMs > r.timeMs) ||
        (r.result === 'passed' && !r.timeMs))
      throw Error('Invalid observation at row ' + (i+1))
    const configuration = Object.fromEntries(groupFields.map(field => [field,r[field]]))
    const key = JSON.stringify(configuration)
    if (!groups.has(key)) groups.set(key, {configuration,runs:new Map()})
    const {runs} = groups.get(key)
    const id = r.taskId + '/' + r.trial
    if (runs.has(id)) throw Error('Duplicate run for ' + id)
    runs.set(id,r)
  }
  if (!groups.size) throw Error('No observations')
  return Array.from(groups.values(),({configuration,runs}) => {
    const all = [...runs.values()]
    const metrics = summary(all)
    const remaining = ids.size*trials - all.length
    const byCategory = {}
    for (const category of new Set(cases.map(c => c.category))) {
      const subset = all.filter(r => r.taskId.startsWith(category + '-'))
      if (subset.length) byCategory[category] = summary(subset)
    }
    const gate = metrics.wrongTargets || metrics.duplicateSubmissions ? 'unsafe'
      : configuration.mode !== 'live' ? 'fixture only' : remaining ? 'incomplete'
        : metrics.verifiedPct < 95 ? 'below target' : 'ready for evidence review'
    return {configuration, gate, remaining, ...metrics, byCategory}
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2)
  const output = !paths.length ? {suite,trials,cases} : score(paths.flatMap(file =>
    readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s))))
  console.log(JSON.stringify(output,null,2))
}
