import type { AndroidProfile, AndroidProfileInput } from '@openassist/shared-contracts'
import { AndroidToolError } from './android-process'

type Read = (args:string[], optional?: boolean) => Promise<string>

// Restrict each measurement to the same package and PID. Unsupported counters
// stay null, and the first top sample (which may cover all uptime) is discarded.
export async function sampleAndroidProcess(input: AndroidProfileInput, read: Read): Promise<AndroidProfile> {
  const pkg = input.packageName
  const info = await read(['dumpsys','package',pkg])
  if (!info.includes('Package ['+pkg+']') || !/\b(?:flags|pkgFlags)=\[[^\]]*\bDEBUGGABLE\b/u.test(info))
    throw new AndroidToolError('E-ANDROID-DEBUGGABLE','Install the debug build on this device first.')
  const processId = async () => {
    const value = (await read(['pidof','-s',pkg],true)).trim()
    if (!/^[1-9]\d{0,7}$/u.test(value))
      throw new AndroidToolError('E-ANDROID-STATS','Start the debug app on this device before measuring.')
    return value
  }
  const pid = await processId()
  const memory = await read(['dumpsys','meminfo',pid])
  const graphics = await read(['dumpsys','gfxinfo',pkg],true)
  const cpu = await read(['top','-b','-n','2','-d','1','-p',pid,'-o','PID,%CPU,ARGS'],true)
  const [state, packages, counters] = await Promise.all([
    read(['dumpsys','battery'],true),
    read(['pm','list','packages','-U','--user','current',pkg],true),
    read(['dumpsys','batterystats','--checkin','--charged',pkg],true)
  ])
  const battery = parseBattery(pkg, state, packages, /\bsharedUser(?:Id)?=/u.test(info) ? '' : counters)
  if (await processId() !== pid || !memory.includes('MEMINFO in pid '+pid+' ['+pkg+']'))
    throw new AndroidToolError('E-ANDROID-STATS','The app process changed. Take a new sample.')
  const value = (source:string,pattern:RegExp) => {
    const match = pattern.exec(source)
    return match ? Number(match[1]) : null
  }
  const frame = graphics.replace(/\r/g,'').split(/(?=^[ \t]*\*\* Graphics info for pid )/mu)
    .find(s => s.trimStart().startsWith('** Graphics info for pid '+pid+' ['+pkg+']')) ?? ''
  const frames = value(frame,/^\s*Total frames rendered:\s*(\d+)/mu)
  const readings = cpu.split('\n').map(line => line.trim().split(/\s+/u))
    .filter(row => row[0] === pid && row[2] === pkg && /^\d+(?:\.\d+)?$/u.test(row[1] ?? ''))
  const pss = value(memory,/TOTAL PSS:\s*(\d+)/u) ?? value(memory,/^\s*TOTAL\s+(\d+)/mu)
  const rss = value(memory,/TOTAL RSS:\s*(\d+)/u)
  if (pss === null && rss === null && frames === null && readings.length < 2)
    throw new AndroidToolError('E-ANDROID-STATS','No usable metrics were returned by this Android image.')
  return {
    ...input, battery, pid:Number(pid), capturedAt:Date.now(), cpu:readings.length===2 ? Number(readings[1]![1]) : null,
    pss, rss, javaHeap:value(memory,/^\s*Java Heap:\s*(\d+)/mu),
    nativeHeap:value(memory,/^\s*Native Heap:\s*(\d+)/mu), graphics:value(memory,/^\s*Graphics:\s*(\d+)/mu),
    frames, janky:frames ? value(frame,/^\s*Janky frames:\s*(\d+)/mu) : null,
    p50:frames ? value(frame,/^\s*50th percentile:\s*(\d+(?:\.\d+)?)ms/mu) : null,
    p99:frames ? value(frame,/^\s*99th percentile:\s*(\d+(?:\.\d+)?)ms/mu) : null,
    missedVsync:frames ? value(frame,/^\s*Number Missed Vsync:\s*(\d+)/mu) : null,
    slowUi:frames ? value(frame,/^\s*Number Slow UI thread:\s*(\d+)/mu) : null,
    slowDraw:frames ? value(frame,/^\s*Number Slow issue draw commands:\s*(\d+)/mu) : null,
    p95:frames ? value(frame,/^\s*95th percentile:\s*(\d+(?:\.\d+)?)ms/mu) : null
  }
}

// Android checkin v9. Use the exact current user's UID rather than the first
// fuzzy package match (the instrumentation APK often appears first).
export function parseBattery(pkg:string, state:string, packages:string, counters:string): AndroidProfile['battery'] {
  const bytes = counters.length
  state = state.replace(/\r\n/g,'\n')
  packages = packages.replace(/\r\n/g,'\n')
  counters = counters.replace(/\r\n/g,'\n')
  const number = (v?:string) => {
    if (!v || !/^\d+(?:\.\d+)?$/u.test(v)) return null
    const n = Number(v)
    return n <= Number.MAX_SAFE_INTEGER ? n : null
  }
  const raw = number(/^\s*level: (\d+)\s*$/mu.exec(state)?.[1])
  const scale = number(/^\s*scale: (\d+)\s*$/mu.exec(state)?.[1])
  const sources = [...state.matchAll(/^\s*(AC|USB|Wireless|Dock) powered: (true|false)\s*$/gmu)]
  const present = /^\s*present: true\s*$/mu.test(state)
  const result: AndroidProfile['battery'] = {
    level:present && scale && raw!==null && raw<=scale ? Math.round(100*raw/scale) : null,
    plugged:sources.some(m=>m[2]==='true') ? true : sources.length>=3 ? false : null,
    uid:null,epoch:null,dischargeMs:null,usedMah:null,foregroundMs:null,cpuMs:null
  }
  if (!present || bytes >= 512*1024 || !counters.endsWith('\n')) return result
  const matches = packages.trim().split('\n').filter(line=>line.startsWith('package:'+pkg+' uid:'))
  const id = matches[0]?.split(' uid:')[1]
  if (matches.length!==1 || !id || !/^\d+$/u.test(id) || Number(id)%100000 < 10000) return result
  const rows = counters.split('\n').filter(l=>l.startsWith('9,')).map(l=>l.split(','))
  const owners = rows.filter(r=>r[2]==='i' && r[3]==='uid' && r[4]===id)
  if (owners.length!==1 || owners[0]?.[5]!==pkg) return result
  const row = (kind:string, uid=id) => {
    const group = rows.filter(r=>r[1]===uid && r[2]==='l' && r[3]===kind)
    return group.length===1 ? group[0] : undefined
  }
  const bt = row('bt','0')
  const power = row('pwi')
  const cpu = row('cpu')
  const user = number(cpu?.[4]), kernel = number(cpu?.[5])
  return {
    ...result, uid:number(id), epoch:number(bt?.[9]), dischargeMs:number(bt?.[5]),
    usedMah:power?.[4]==='uid' ? number(power[5]) : null,
    foregroundMs:number(row('fg')?.[4]), cpuMs:user!==null && kernel!==null ? user+kernel : null
  }
}
