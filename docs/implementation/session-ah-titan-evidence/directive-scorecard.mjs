import fs from 'node:fs'
const root = 'docs/implementation/session-ah-titan-evidence/'
const directive = fs.readFileSync('docs/implementation/SESSION_AH_DIRECTIVE.md', 'utf8')
const report = JSON.parse(fs.readFileSync(root + 'full-source-01.json'))
const specs = []
function walk(suite) { for (const spec of suite.specs ?? []) specs.push(spec); for (const child of suite.suites ?? []) walk(child) }
report.suites.forEach(walk)
function sourceTest(pattern) {
  const hits = specs.filter(spec => pattern.test(spec.title))
  if (!hits.length || !hits.every(spec => spec.tests.every(t => t.status === 'expected' && t.results.at(-1)?.status === 'passed'))) throw new Error(`Missing passed evidence ${pattern}`)
  return hits.map(spec => ({ file: spec.file, title: spec.title, line: spec.line }))
}
const cases = [...directive.matchAll(/\*\*((?:AUT|VOICE|CROSS|EDIT|EXT|AUTH)-\d+):\*\*\s*([^\r\n]+)/g)].map(match => ({ id: match[1], family: match[1].split('-')[0], requirement: match[2], status: 'NOT TESTED', evidence: [], limitation: 'No complete AH acceptance for this exact requirement.' }))
function set(id, status, evidence, limitation) { const row = cases.find(row => row.id === id); if (!row) throw new Error(id); Object.assign(row, { status, evidence, limitation }) }
const src = pattern => ({ receipt: root + 'full-source-01.json', tests: sourceTest(pattern) })
for (const [id, pattern] of [
 ['EDIT-01',/inline preview: red\/green/],['EDIT-02',/inline preview: red\/green/],['EDIT-03',/inline preview: red\/green/],
 ['EDIT-04',/hunk-level review/],['EDIT-05',/multi-file proposal:/],['EDIT-06',/proposal that goes stale/],
 ['EDIT-07',/dirty buffers block approval/],['EDIT-08',/AI context and proposals stay/],
 ['EDIT-09',/P0: an AI proposal never hijacks/],['EDIT-10',/AI proposal → approval → real MSVC/]
]) set(id,'PASSED',[src(pattern)],'Controlled loopback AI fixtures; actual source, editor, filesystem and supported build services. Not a spoken request.')
for (const [id,pattern] of [
 ['EXT-02',/real Uri\/workspace.fs/],['EXT-03',/real Uri\/workspace.fs/],['EXT-04',/a contributed webview renders/],
 ['EXT-05',/real Uri\/workspace.fs/],['EXT-06',/real Uri\/workspace.fs/],['EXT-07',/a contributed webview renders/],
 ['EXT-08',/a contributed webview renders/],['EXT-09',/VSIX contributed views and settings/],
 ['EXT-11',/two windows keep independent extension output/],['EXT-12',/two windows keep independent extension output/],
 ['EXT-14',/two windows keep independent extension output/]
]) set(id,'PASSED',[src(pattern)],'Compatible local VSIX fixtures and bounded API subset, not universal extension support.')
set('EXT-01','PARTIAL',[src(/marketplace searches with pagination/)],'Controlled registry fixture, not newly authorized live public discovery.')
set('EXT-10','PARTIAL',[src(/real Uri\/workspace.fs/)],'Stop/reactivation cleanup covered; complete uninstall lifecycle requires its exact journey mapping.')
set('EXT-13','NOT TESTED',[],'Full AH packaged extension suite is running; do not predeclare outcome.')
set('AUT-04','PARTIAL',[root+'desktop-runtime-01/result.json'],'Real Windows UIA button invocation in an owned fixture. Does not exercise the complete model/permission/UI task path.')
set('AUT-05','PARTIAL',[root+'browser-runtime-01.json'],'Real Chromium BrowserWorker local form, injected local-origin guard; not full agent/browser task acceptance.')
set('AUT-08','PARTIAL',[root+'scheduler-cancel-before.json',root+'safety-unit-04.json'],'Scheduler failures are detected and persisted; arbitrary desktop failures not all accepted.')
set('AUT-09','PARTIAL',[root+'schedule-integration-01.json'],'Bounded scheduler retry logic tested; not all operator recovery loops.')
set('AUT-11','PARTIAL',[root+'safety-unit-04.json',root+'consent-unit-02.json'],'Active/backoff/pending-consent cancellation tested; full desktop execution cancellation still pending.')
set('AUT-12','PARTIAL',[src(/AH-SEC-04/)],'Real request and owner enforcement; denial fixture never performs consequential action.')
set('AUT-13','PASSED',[src(/AH-SEC-04/)],'Origin denial returns E-CU-DENIED and no captured view; scoped Computer Use consent path.')
set('AUT-17','PARTIAL',[src(/AH-SEC-04/)],'Native windows scoped for approval; user/account data isolation remains open.')
set('VOICE-01','PARTIAL',[src(/AH-SEC-03/)],'Real permission callbacks with a native-dialog test decision, not a human-operated physical-device session.')
for (const id of ['VOICE-02','VOICE-03','VOICE-12','VOICE-18']) set(id,'PARTIAL',[src(/AH-VOICE-04/),src(/AH-VOICE-02:/),src(/AH-VOICE-03:/)],'Synthetic device/injected lifecycle inputs; genuine MediaRecorder/IPC persistence. No physical microphone or STT acceptance.')
set('VOICE-13','PASSED',[src(/AH-SEC-03/)],'Explicit denied microphone request returns NotAllowedError; synthetic device prevents private audio capture.')
set('VOICE-14','PARTIAL',[root+'safety-unit-04.json'],'Injected track-ended unit test; physical unplug not performed.')
set('VOICE-20','PARTIAL',[src(/AH-VOICE-03:/),root+'safety-unit-04.json'],'Starting/listening state corrected/tested with synthetic callbacks; full live conversation state not accepted.')
for (const id of ['VOICE-04','VOICE-05','VOICE-06','VOICE-07','VOICE-08','VOICE-19']) set(id,'BLOCKED',[],'Requires explicit physical audio/service setup and genuine utterance/output acceptance; not fabricated.')
set('AUTH-03','PARTIAL',[root+'regression-03/unit.json'],'Auth unit/transport fixtures only; real hosted login not accepted.')
set('AUTH-04','PARTIAL',[src(/reset: sets a new password/)],'Controlled auth-site transport fixture, not real account mutation.')
set('AUTH-05','PARTIAL',[src(/callback: a Google code/)],'Controlled callback test plus PKCE units, not live OAuth sign-in.')
set('AUTH-09','FAILED',['docs/implementation/SESSION_AH_AUTHENTICATION_AND_DATA.md'],'Source architecture lacks core account partition; no multi-account privacy claim is safe. Not a live exploit attempt.')
set('AUTH-10','PARTIAL',[root+'package-01/supply-chain/package-scan.json'],'Bounded static package/redaction scans; cannot prove secrets never appear in every log.')
set('AUTH-11','PARTIAL',[src(/Meeting Notes is its own workspace/)],'Offline app entry works; full auth-server failure/session transition mapping pending.')
const families = [...new Set(cases.map(row=>row.family))].map(family => {
 const rows=cases.filter(row=>row.family===family)
 return {family,total:rows.length,passed:rows.filter(r=>r.status==='PASSED').length,failed:rows.filter(r=>r.status==='FAILED').length,blocked:rows.filter(r=>r.status==='BLOCKED').length,notTested:rows.filter(r=>r.status==='NOT TESTED').length,partial:rows.filter(r=>r.status==='PARTIAL').length,unsupported:rows.filter(r=>r.status==='UNSUPPORTED').length}
})
fs.writeFileSync(root+'directive-acceptance.json',JSON.stringify({recordedAt:new Date().toISOString(),scope:'Exact explicitly numbered AH directive cases; separate from feature discovery IDs. Partial is never counted passed.',families,cases},null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({cases:cases.length,families},null,2))
