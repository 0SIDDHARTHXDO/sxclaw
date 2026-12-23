// Derive statistics only from complete, validated measurements. Missing rows
// are recorded explicitly. They must never become a zero-latency observation.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [root, dest] = process.argv.slice(2)
if (!root || !dest) throw Error('Use <measurement folder> <report file>')
const load = async file => JSON.parse(await readFile(join(root,file),'utf8'))
const { rounds, runs } = await load('runs.json')
const failures = []
const lines = [
  'Matched Windows workflows',
  '-------------------------',
  'All timings in milliseconds unless labelled MiB. Smaller is better.',
  'Fresh means new app profile and project copy. OS caches were not flushed.',
  'Warm means the second operation in the same app process and workspace.',
  'Numbers are median / nearest-rank p95. With fewer than 20 observations',
  'the p95 is the maximum. These small samples are descriptive only.',
  'Navigation and rename use the product language APIs on the same source tree.',
  'Rename measures the validated edit plan. Neither driver writes the rename.',
  'Startup measures launch through first visible file including SXCLAW setup,',
  'offline entry and trust. VS Code uses a test extension and pretrusted folder.',
  'Debug measures launch to verified local value via SXCLAW UI and VS Code DAP.',
  'Memory sums Windows process-tree working sets after two sessions. Shared',
  'pages can be counted more than once. It is not private memory or peak use.',
  'Pipeline runs tests, builds and audits 131072 warehouse input rows.',
  'Recovery runs the failing build, offline package repair and verified build.',
  'Neither task total includes discovery. Recovery excludes fault injection.',
  '', 'Workflow'.padEnd(31) + 'Pass'.padEnd(9) + 'SXCLAW'.padEnd(23) + 'VS Code'
]
function stats(samples) {
  const data = samples.toSorted((a,b)=>a-b)
  const mid = Math.floor(data.length/2)
  const median = data.length%2 ? data[mid] : (data[mid-1]+data[mid])/2
  return [median,data[Math.ceil(.95*data.length)-1]].map(x=>String(Number(x.toFixed(2)))).join(' / ')
}
function add(name, pairs, field) {
  const valid = pairs.filter(pair=>pair.length===2 && pair.every(r=>Number.isFinite(r?.[field]) && r[field]>=0))
  if (valid.length !== rounds) failures.push(name+' lost '+(rounds-valid.length)+' pairs')
  const columns = [0,1].map(i=>valid.length ? stats(valid.map(pair=>pair[i][field])) : 'no verified pairs')
  lines.push(name.padEnd(31)+(valid.length+'/'+rounds).padEnd(9)+columns[0].padEnd(23)+columns[1])
}
const products = ['SXCLAW','VS Code']
const indices = Array.from({length:rounds},(_,i)=>i+1)
async function taskRows(prefix) {
  const rows = await load(prefix+'-'+rounds+'.json').catch(()=>[])
  return indices.map(round=>products.map(product=>rows.find(r=>r.round===round && r.product===product)))
}
const debug = await taskRows('debug')
const language = await Promise.all(indices.map(round=>Promise.all(['sx','code'].map(async prefix=>{
  const raw = await load(prefix+'-'+round+'.json').catch(()=>null)
  return raw?.rows?.every(r=>r.refs===643 && r.edits===643 && r.renamedFiles===322 &&
    r.refFiles===322 && r.files===320 && r.definition && r.completion && r.diagnostic && r.local) ? raw : null
}))))
const byMode = (pairs,mode)=>pairs.map(pair=>pair.map(r=>r?.rows?.find(row=>row.mode===mode)))
const pipeline = await taskRows('pipeline')
const repair = await taskRows('repair')
add('First file, fresh profile',debug,'startupMs')
add('Post-debug working set MiB',debug,'workingSetMiB')
add('Task discovery',pipeline,'discover')
for (const mode of ['cold','warm']) {
  lines.push('')
  const prefix = mode==='warm' ? 'warm_' : ''
  const rows = byMode(language,mode)
  for (const field of ['definition','local','references','completion','files','rename'])
    add(mode+' '+field,rows,field+'Ms')
  add(mode+' breakpoint + value',byMode(debug,mode),'debugMs')
  add(mode+' build',pipeline,prefix+'build')
  add(mode+' test/build/audit',pipeline,prefix+'steps')
  add(mode+' recovery',repair,prefix+'steps')
}
for (const key of ['debug','language-sx','language-code','pipeline','repair']) {
  const run = runs.find(r=>r.name===key)
  if (run?.exit!==0) failures.push(key+' exit '+(run?.exit ?? 'missing'))
}
lines.push('', 'Failed or incomplete observations',...(failures.length ? failures : ['None in this batch.']))
await writeFile(dest,lines.join('\n')+'\n')
if (failures.length) process.exitCode=1
