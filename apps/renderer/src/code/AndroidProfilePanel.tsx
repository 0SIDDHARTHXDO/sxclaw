import { useEffect, useRef, useState } from 'react'
import { AndroidTrendPanel } from './AndroidTrendPanel'
import { appendSample, type SampleWindow } from './android-trends'
import { batteryDelta } from './android-energy'
import { Activity, FlaskConical, RefreshCw } from 'lucide-react'
import type { AndroidPairReport, AndroidProfile } from '@openassist/shared-contracts'

const metrics = [
  ['cpu','CPU · 1 second','%'], ['pss','Memory PSS','MiB'], ['rss','Resident memory','MiB'],
  ['javaHeap','Java heap','MiB'], ['nativeHeap','Native heap','MiB'], ['graphics','Graphics','MiB'],
  ['frames','Frames',''], ['janky','Janky frames',''], ['p50','Median frame time','ms'],
  ['p95','Frame time p95','ms'], ['p99','Frame time p99','ms'], ['missedVsync','Missed vsync',''],
  ['slowUi','Slow UI thread',''], ['slowDraw','Slow draw commands','']
] as const
type Result = {serial:string; sample?:AndroidProfile; error?:string}
function value(raw:number|null|undefined, unit:string) {
  if (raw == null) return '—'
  if (unit === 'MiB') return (raw/1024).toFixed(1)+' MiB'
  return raw.toLocaleString() + (unit === 'ms' ? ' ms' : unit)
}

function energy(n:number) {
  return n>0 && n<0.000001 ? '<0.000001 mAh' : Number(n.toFixed(6))+' mAh'
}
function duration(ms:number|null) {
  if (ms===null) return '—'
  return ms<1000 ? ms+' ms' : ms<60000 ? (ms/1000).toFixed(1)+' s' : Math.floor(ms/60000)+' min '+Math.floor(ms%60000/1000)+' s'
}

function BatteryPanel({rows,busy}:{rows:Result[];busy:boolean}) {
  const [baseline,setBaseline] = useState<AndroidProfile[]>([])
  const available = rows.flatMap(({sample})=>{
    const b = sample?.battery
    return b && sample && b.uid!==null && b.usedMah!==null && b.epoch && b.dischargeMs!==null ? [sample] : []
  })
  if (!rows.some(row=>row.sample)) return null
  return <section className="sx-energy" aria-label="Battery usage">
    <header><strong>Battery usage</strong>
      {baseline.length>0 && <button type="button" className="code-text-button" disabled={busy} onClick={()=>setBaseline([])}>Clear baseline</button>}
      <button type="button" className="code-text-button" disabled={busy || !available.length}
        onClick={()=>setBaseline(available)}>{baseline.length?'Replace baseline':'Set baseline'}</button>
    </header>
    <div className="sx-energy-devices">{rows.map(({sample,serial})=>{
      if (!sample) return null
      const b = sample.battery
      const before = baseline.find(p=>p.serial===serial)
      const delta = before && batteryDelta(sample,before)
      const source = b.plugged===null ? 'Power unknown' : b.plugged ? 'Plugged in' : 'On battery'
      return <article key={serial}>
        <strong>{serial}</strong>
        <small>{serial.startsWith('emulator-')?'Simulated device':'Device'} · {source} · {value(b.level,'%')}</small>
        <dl>
          <dt>App estimate</dt><dd>{b.usedMah===null ? '—' : energy(b.usedMah)}</dd>
          <dt>Foreground</dt><dd>{duration(b.foregroundMs)}</dd>
          <dt>App CPU time</dt><dd>{duration(b.cpuMs)}</dd>
          <dt>Device on battery</dt><dd>{duration(b.dischargeMs)}</dd>
        </dl>
        {b.usedMah===null && <small>Android has no separate estimate for this app. Try again after using it on battery.</small>}
        {before && <p role="status">{!delta ? 'Counters changed or reset. Set a new baseline.' :
          'Since '+new Date(before.capturedAt).toLocaleTimeString()+' · '+(delta.ms ? energy(delta.mah)+' over '+duration(delta.ms)+' on battery' : 'Waiting for time on battery')}</p>}
      </article>
    })}</div>
    <p>Android estimates since the last charge cover the app UID across processes. Set a baseline, use the app on battery, then measure again. Closing this dialog keeps the baseline.</p>
  </section>
}

export function AndroidProfilePanel({serial, other, pkg, disabled}:{
  serial:string; other:string | undefined; pkg:string; disabled:boolean
}) {
  const tests = useRef<HTMLDialogElement>(null)
  const [testing, setTesting] = useState(false)
  const [testClass, setTestClass] = useState('')
  const [reports, setReports] = useState<AndroidPairReport[]>([])
  const [failure, setFailure] = useState('')
  const [rows,setRows] = useState<Result[]>([])
  const [busy,setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const token = useRef(0)
  const [history,setHistory]=useState<SampleWindow[]>([])
  const [remaining,setRemaining]=useState(0)
  const allowSeries=[serial,other].every(s=>!s || /^emulator-\d+$/u.test(s))
  const cancelSeries=useRef(false)
  const paired = other && other !== serial && other.startsWith('emulator-')
  const devices = paired && other ? [serial,other] : [serial]
  async function runTests() {
    if (!other || !paired || disabled || busy || testing) return
    setTesting(true)
    setFailure('')
    setReports([])
    const epoch = token.current
    try {
      const target = testClass.trim()
      const result = await window.desktopApi.codeandroid.testPair({
        serial, comparison:other, packageName:pkg, ...(target ? {testClass:target} : {})
      })
      if (token.current !== epoch) return
      if (!result.ok) setFailure(result.error.message)
      else setReports(result.data)
    } catch {
      if (token.current === epoch) setFailure('Check the test class or method and the emulator connection.')
    } finally { if (token.current === epoch) setTesting(false) }
  }
  const close = () => {
    token.current++
    setRemaining(0)
    dialog.current?.close()
    setBusy(false)
  }
  useEffect(()=>()=>{ token.current++ },[])
  async function measure(rounds=1) {
    if (busy || disabled || testing || (rounds>1 && !allowSeries)) return
    cancelSeries.current=false
    const current = ++token.current
    dialog.current?.showModal()
    setBusy(true)
    for(let i=0;i<rounds;i++){
      if(rounds>1)setRemaining(rounds-i)
      const results = await Promise.all(devices.map(async (device):Promise<Result> => {
        try {
          const result = await window.desktopApi.codeandroid.profile({serial:device,packageName:pkg})
          if (!result.ok) return {serial:device,error:result.error.message}
          if (result.data.packageName !== pkg || result.data.serial !== device)
            return {serial:device,error:'Device changed. Refresh and try again.'}
          return {serial:device,sample:result.data}
        } catch { return {serial:device,error:'Device unavailable. Check the emulator connection.'} }
      }))
      if (current !== token.current) return
      setRows(results)
      setHistory(previous=>results.flatMap(({serial,sample})=>sample
        ? [appendSample(previous.find(series=>series.points[0]?.serial===serial),sample)]
        : []))
      if(cancelSeries.current || results.every(row=>row.error))break
    }
    setRemaining(0)
    setBusy(false)
  }
  return <>
    <button type="button" className="code-text-button" disabled={disabled || busy || testing} onClick={()=>void measure()}>
      <Activity size={14}/>{paired ? 'Compare app performance' : 'Measure app performance'}
    </button>
    {paired && <>
      <button type="button" className="code-text-button" disabled={disabled || busy} onClick={()=>tests.current?.showModal()}>
        <FlaskConical size={15}/>Test on both emulators
      </button>
      <dialog className="sx-profile-dialog sx-pair-tests" ref={tests} aria-label="Test on both emulators">
      <header><strong>Test on both emulators</strong>
        <button type="button" className="code-text-button" onClick={()=>tests.current?.close()}>Close</button>
      </header>
      <code>{pkg}</code>
      <p>{serial} · {other}</p>
      <label>Test class or method (optional)
        <input disabled={testing} value={testClass} placeholder="com.example.CartTest#addItem" maxLength={255}
          onChange={e=>{setTestClass(e.target.value);setFailure('');setReports([])}}/>
      </label>
      <p>Install the matching debug and test APKs first. Leave blank for all tests.</p>
      <button type="button" className="code-text-button" disabled={disabled || busy || testing} onClick={()=>void runTests()}>
        {testing?'Checking emulators…':'Review and run tests'}
      </button>
      {failure && <p role="alert">{failure}</p>}
      {testing && <p role="status">Closing this view leaves the tests running.</p>}
      <div aria-live="polite">{reports.map(r=><details key={r.serial} data-pass={r.passed} open>
        <summary>{r.serial} · {r.passed?'Passed':'Check device'} · {(r.durationMs/1000).toFixed(1)} s</summary>
        <pre>{r.output}</pre>
      </details>)}</div>
      </dialog>
    </>}
    <dialog className="sx-profile-dialog" ref={dialog} aria-label="App performance" onCancel={e=>{e.preventDefault();close()}}>
      <header><strong>App performance</strong>
        <button type="button" className="code-text-button" disabled={busy} onClick={()=>void measure()}>
          <RefreshCw size={14} className={busy?'code-spin':undefined}/>Measure again
        </button>
        {remaining>0?<button type="button" className="code-text-button" onClick={()=>{cancelSeries.current=true;setRemaining(0)}}>Stop sampling</button>:
          allowSeries && <button type="button" className="code-text-button" disabled={disabled||busy} onClick={()=>void measure(6)}>Record 6 samples</button>}
        <button type="button" className="code-text-button" onClick={close}>Close</button>
      </header>
      <code>{pkg}</code>
      <p role="status">{remaining>0 ? 'Recording '+(7-remaining)+' of 6' : busy ? 'Reading Android process counters…' : 'Main process · '+rows.filter(r=>r.sample).length+' of '+devices.length+' measured'}</p>
      {rows.map(r => r.error && <p key={r.serial} role="alert">{r.serial} · {r.error}</p>)}
      {rows.length>0 && <table aria-busy={busy}>
        <thead><tr><th scope="col">Metric</th>{rows.map(r=><th scope="col" key={r.serial}>{r.serial}
          {r.sample && <small>PID {r.sample.pid} · {new Date(r.sample.capturedAt).toLocaleTimeString()}</small>}
        </th>)}</tr></thead>
        <tbody>{metrics.map(([key,label,unit])=><tr key={key}>
          <th scope="row">{label}</th>{rows.map(r=><td key={r.serial}>{value(r.sample?.[key],unit)}</td>)}
        </tr>)}</tbody>
      </table>}
      <AndroidTrendPanel history={history} reset={()=>setHistory([])} busy={busy}/>
      <BatteryPanel rows={rows} busy={busy}/>
      <p>Frame counts are cumulative. Heap and graphics values use proportional memory. Missing counters appear as —. Emulator timings depend on host load.</p>
    </dialog>
  </>
}
