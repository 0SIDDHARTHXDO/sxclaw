import { join } from 'node:path'
import { freemem, totalmem, uptime, platform, release, arch, availableParallelism } from 'node:os'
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

export async function desktopDiagnostics(topic: unknown, exec: ExecVector, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  if (topic === 'resources') return JSON.stringify({ platform: platform(), release: release(), arch: arch(), logicalProcessors: availableParallelism(), totalMemoryBytes: totalmem(), freeMemoryBytes: freemem(), uptimeSeconds: uptime() })
  if (typeof topic !== 'string' || !Object.hasOwn(probes, topic)) throw new Error('Choose resources, network, unresponsive, power, storage, display, drivers, services or crashes.')
  if (platform() !== 'win32') throw new Error('This diagnostic requires Windows.')
  const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const query = probes[topic as keyof typeof probes]
  const script = '$ErrorActionPreference="Stop";[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$rows=@(' + query + ');' +
    (topic === 'crashes' ? 'foreach($e in $logErrors){if($e.FullyQualifiedErrorId -notlike "NoMatchingEventsFound*"){throw $e}};' : '') +
    'ConvertTo-Json -InputObject $rows -Compress'
  const result = await exec(executable, ['-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 20000, signal })
  signal.throwIfAborted()
  if (result.code !== 0) throw new Error('Windows diagnostic failed: ' + result.stderr.trim().slice(0, 400))
  const rows: unknown = JSON.parse(result.stdout.trim())
  if (!Array.isArray(rows)) throw new Error('Windows returned an incomplete diagnostic response.')
  return JSON.stringify({ topic, count: rows.length, rows })
}

/** Keep comparisons within the active session. A change is evidence, not proof of repair. */
export function compareDiagnostics(report: string, baseline?: string): string {
  if (!baseline) return report + '\nBaseline recorded. Repeat this topic after a change and reproduce the symptom.'
  const current = JSON.parse(report)
  const prior = JSON.parse(baseline)
  if (prior.topic !== current.topic) throw Error('Diagnostic topics differ.')
  if (!current.topic) return report + '\nFree memory change in bytes: ' + (current.freeMemoryBytes - prior.freeMemoryBytes)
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
