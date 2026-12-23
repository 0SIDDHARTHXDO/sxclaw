import { join } from 'node:path'
import { freemem, totalmem, uptime, platform, release, arch, availableParallelism, cpus } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import type { ExecVector } from './adapters-real'

// Only fixed, read-only projections reach PowerShell. No user or model text is interpolated.
const probes = {
  network: 'Get-NetAdapter -Physical | Select-Object -First 32 Status,LinkSpeed,MediaConnectionState,DriverVersion',
  unresponsive: 'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and !$_.Responding } | Select-Object -First 32 ProcessName,Responding,WorkingSet64',
  power: 'Get-CimInstance Win32_Battery | Select-Object BatteryStatus,EstimatedChargeRemaining,EstimatedRunTime',
  storage: 'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,Size,FreeSpace',
  display: 'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate',
  drivers: 'Get-CimInstance Win32_PnPEntity -Filter "ConfigManagerErrorCode <> 0" | Select-Object -First 50 Name,PNPClass,ConfigManagerErrorCode',
  services: 'Get-CimInstance Win32_Service -Filter "StartMode=\'Auto\' AND State<>\'Running\'" | Select-Object -First 80 Name,State,StartMode,ExitCode',
  crashes: 'Get-WinEvent -FilterHashtable @{LogName="Application";Level=2;StartTime=(Get-Date).AddDays(-2)} -MaxEvents 30 -ErrorAction SilentlyContinue -ErrorVariable logErrors | Select-Object ProviderName,Id,@{n="Time";e={$_.TimeCreated.ToString("o")}}'
} as const

type WindowsTopic = keyof typeof probes
const windowsTopics = Object.keys(probes) as WindowsTopic[]
export type DiagnosticTopic = 'health' | 'resources' | WindowsTopic
export const desktopDiagnosticTopics: readonly DiagnosticTopic[] = ['health', 'resources', ...windowsTopics]

export function isDiagnosticTopic(topic: unknown): topic is DiagnosticTopic {
  return typeof topic === 'string' && (topic === 'health' || topic === 'resources' || Object.hasOwn(probes, topic))
}

function cpuTimes() {
  let idle = 0, total = 0
  for (const { times } of cpus()) {
    idle += times.idle
    total += times.user + times.nice + times.sys + times.irq + times.idle
  }
  return { idle, total }
}

async function resources(signal: AbortSignal) {
  // Sample before starting PowerShell so the diagnostic itself doesn't dominate CPU usage.
  const before = cpuTimes()
  await delay(400, undefined, { signal })
  const after = cpuTimes()
  const ticks = after.total - before.total
  const idle = after.idle - before.idle
  return {
    platform: platform(), release: release(), arch: arch(), logicalProcessors: availableParallelism(),
    totalMemoryBytes: totalmem(), freeMemoryBytes: freemem(), uptimeSeconds: Math.floor(uptime()),
    cpuBusyPercent: ticks > 0 && idle >= 0 && idle <= ticks ? Math.round(100 * (1 - idle / ticks)) : null
  }
}

type Row = Record<string, unknown>

async function probe(topic: WindowsTopic, exec: ExecVector, signal: AbortSignal, timeoutMs: number): Promise<Row[]> {
  signal.throwIfAborted()
  const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const query = probes[topic]
  const script = '$ErrorActionPreference="Stop";[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$rows=@(' + query + ');' +
    (topic === 'crashes' ? 'foreach($e in $logErrors){if($e.FullyQualifiedErrorId -notlike "NoMatchingEventsFound*"){throw $e}};' : '') +
    'ConvertTo-Json -InputObject $rows -Compress'
  // The exec adapter binds an abort listener for each child. Isolate those from the session signal.
  let result
  try {
    result = await exec(executable, ['-NoProfile', '-NonInteractive', '-Command', script], {
      timeoutMs, signal: AbortSignal.any([signal])
    })
  } catch {
    signal.throwIfAborted()
    throw Error('Windows diagnostic could not run.')
  }
  signal.throwIfAborted()
  // Child errors and JSON parser messages can contain private file paths or arbitrary text.
  if (result.code !== 0) throw new Error('Windows diagnostic failed. This check is unavailable.')
  let rows: unknown
  try { rows = JSON.parse(result.stdout.trim()) } catch { throw Error('Invalid Windows diagnostic response.') }
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
    throw new Error('Windows returned an incomplete diagnostic response.')
  return rows
}

interface HealthReport {
  topic: 'health'
  resources: Awaited<ReturnType<typeof resources>>
  checks: Partial<Record<WindowsTopic, Record<string, number>>>
  unavailable: WindowsTopic[]
  findings: Partial<Record<DiagnosticTopic, string>>
}

function measurement(value: unknown, limit = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > limit)
    throw Error('Incomplete measurement.')
  return value
}

/** Only counts, measurements and fixed advice enter a broad health report. */
function summarize(topic: WindowsTopic, rows: Row[], findings: HealthReport['findings']) {
  const metrics: Record<string, number> = { count: rows.length }
  switch (topic) {
    case 'storage': {
      if (!rows.length) throw Error('No local volumes available.')
      const free = rows.map(row => {
        const size = measurement(row.Size)
        if (!size) throw Error('Volume size unavailable.')
        return measurement(row.FreeSpace, size) / size
      })
      metrics.lowestFreePercent = Math.round(Math.min(...free) * 1000) / 10
      if (free.some(fraction => fraction < 0.1))
        findings.storage = 'Under 10% free on a local drive. Check storage for the affected drive and exact free space before proposing cleanup.'
      break
    }
    case 'network':
      if (rows.some(row => typeof row.Status !== 'string')) throw Error('Adapter status unavailable.')
      metrics.up = rows.filter(row => row.Status === 'Up').length
      if (!metrics.up) findings.network = 'No active physical adapter observed. Check the intended connection and test the affected site separately.'
      break
    case 'power':
      if (rows.length) {
        metrics.lowestChargePercent = Math.min(...rows.map(row => measurement(row.EstimatedChargeRemaining, 100)))
        if (metrics.lowestChargePercent < 15) findings.power = 'Battery below 15%. Check charging status and protect unsaved work.'
      }
      break
    case 'drivers':
      if (rows.length) findings.drivers = 'Devices reported nonzero status. Check drivers for the affected device and code, including intentionally disabled devices.'
      break
    case 'services':
      if (rows.length) findings.services = 'Some automatic services are not running. Check dependencies of the affected app before assuming a fault.'
      break
    case 'crashes':
      if (rows.length) findings.crashes = 'Application errors occurred in the last 48 hours. Match their times and providers to the symptom.'
      break
    case 'unresponsive':
      if (rows.length) findings.unresponsive = 'Repeat unresponsive after a short wait to distinguish a busy window from a persistent hang.'
      break
    case 'display':
      if (!rows.length) findings.display = 'No video controller reported. Check display settings if a monitor is missing.'
      break
  }
  return metrics
}

async function health(exec: ExecVector, signal: AbortSignal): Promise<HealthReport> {
  const snapshot = await resources(signal)
  const report: HealthReport = { topic: 'health', resources: snapshot, checks: {}, unavailable: [], findings: {} }
  if (snapshot.freeMemoryBytes < snapshot.totalMemoryBytes * 0.1 || (snapshot.cpuBusyPercent ?? 0) >= 90)
    report.findings.resources = 'Low free memory or high CPU in one sample. Repeat resources during the slowdown and check Task Manager before attributing a cause.'
  // Bound process concurrency on already-busy machines. A failed probe must never appear as zero faults.
  if (snapshot.platform === 'win32') {
    for (let i = 0; i < windowsTopics.length; i += 2) {
      signal.throwIfAborted()
      await Promise.all(windowsTopics.slice(i, i + 2).map(async topic => {
        try {
          const rows = await probe(topic, exec, signal, 6000)
          report.checks[topic] = summarize(topic, rows, report.findings)
        } catch {
          signal.throwIfAborted()
        }
      }))
    }
  }
  signal.throwIfAborted()
  report.unavailable = windowsTopics.filter(topic => !report.checks[topic])
  return report
}

export async function desktopDiagnostics(topic: unknown, exec: ExecVector, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  if (!isDiagnosticTopic(topic))
    throw new Error('Choose one diagnostic topic from ' + desktopDiagnosticTopics.join(', ') + '.')
  if (topic === 'resources') return JSON.stringify(await resources(signal))
  if (topic === 'health') return JSON.stringify(await health(exec, signal))
  if (platform() !== 'win32') throw new Error('This diagnostic requires Windows.')
  const rows = await probe(topic, exec, signal, 20000)
  return JSON.stringify({ topic, count: rows.length, rows })
}

/** A local receipt, independent of the model's interpretation. Only called on health() output. */
export function healthReceipt(snapshot: string): string {
  const report: HealthReport = JSON.parse(snapshot)
  const { cpuBusyPercent, freeMemoryBytes, totalMemoryBytes } = report.resources
  const storage = report.checks.storage?.lowestFreePercent
  const lines = [
    Object.keys(report.checks).length + '/' + windowsTopics.length + ' Windows checks available',
    'CPU sample · ' + (cpuBusyPercent === null ? 'unavailable' : cpuBusyPercent + '% busy'),
    'Free memory · ' + Math.round(100 * freeMemoryBytes / totalMemoryBytes) + '%',
    ...(storage === undefined ? [] : ['Lowest disk space · ' + storage + '% free']),
    ...(report.unavailable.length ? ['Unavailable · ' + report.unavailable.join(', ')] : []),
    ...desktopDiagnosticTopics.filter(topic => report.findings[topic]).map(topic => '• ' + report.findings[topic])
  ]
  return lines.join('\n')
}

/** Keep comparisons within the active session. A change is evidence, not proof of repair. */
export function compareDiagnostics(report: string, baseline?: string): string {
  if (!baseline) return report + '\nBaseline recorded. Repeat this topic after a change and reproduce the symptom.'
  const current = JSON.parse(report)
  const prior = JSON.parse(baseline)
  if (prior.topic !== current.topic) throw Error('Diagnostic topics differ.')
  if (!current.topic) return report + '\nFree memory change in bytes: ' + (current.freeMemoryBytes - prior.freeMemoryBytes)
  if (current.topic === 'health') {
    const before: HealthReport = prior
    const after: HealthReport = current
    const comparable = windowsTopics.filter(topic => before.checks[topic] && after.checks[topic])
    const changed = comparable.filter(topic => JSON.stringify(before.checks[topic]) !== JSON.stringify(after.checks[topic]))
    return JSON.stringify({
      current: after,
      previousMetrics: Object.fromEntries(changed.map(topic => [topic, before.checks[topic]])),
      freeMemoryChangeBytes: after.resources.freeMemoryBytes - before.resources.freeMemoryBytes,
      previousCpuBusyPercent: before.resources.cpuBusyPercent,
      notComparable: windowsTopics.filter(topic => !comparable.includes(topic)),
      verification: 'Only comparable samples can show changes. Reproduce the original symptom before reporting a repair.'
    })
  }
  const rows = (items: unknown[]): string[] => items.map(item => JSON.stringify(item))
  const removed = rows(prior.rows)
  const added = rows(current.rows).filter(row => {
    const index = removed.indexOf(row)
    if (index < 0) return true
    removed.splice(index, 1)
    return false
  })
  return JSON.stringify({ current, newOrChanged: added.map(v => JSON.parse(v)), goneOrChanged: removed.map(v => JSON.parse(v)) })
}
