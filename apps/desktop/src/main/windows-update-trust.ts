import { execFile } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

export type InstallerTrust = 'same-publisher' | 'first-publisher' | 'unsigned'
interface Signature {
  status: string
  type: string
  thumbprint: string | null
  timestamp: boolean
}

function classify(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) throw new Error('Signature information missing')
  const record = value as Partial<Signature>
  if (record.status === 'NotSigned' && record.type === 'None' && record.thumbprint === null && record.timestamp === false) return null
  if (record.status !== 'Valid' || record.type !== 'Authenticode' || record.timestamp !== true ||
      typeof record.thumbprint !== 'string' || !/^[0-9A-F]{40}$/i.test(record.thumbprint)) {
    throw new Error('Windows could not validate the publisher and timestamp')
  }
  return record.thumbprint.toUpperCase()
}

export function comparePublishers(current: unknown, candidate: unknown): InstallerTrust {
  const installed = classify(current)
  const next = classify(candidate)
  if (installed === null) return next === null ? 'unsigned' : 'first-publisher'
  if (installed !== next) throw new Error('Windows publisher changed')
  return 'same-publisher'
}

// No executable paths are interpolated into PowerShell source. Read the two
// Authenticode results from Windows, independently of the update service.
const inspect = [
  "$ErrorActionPreference='Stop'",
  'function Read-Signer([string]$target) {',
  '  $sig = Microsoft.PowerShell.Security\\Get-AuthenticodeSignature -LiteralPath $target',
  '  [pscustomobject]@{status=[string]$sig.Status;type=[string]$sig.SignatureType;thumbprint=$sig.SignerCertificate.Thumbprint;timestamp=($null -ne $sig.TimeStamperCertificate)}',
  '}',
  '$result = @{installed=(Read-Signer $env:SX_APP_FILE);candidate=(Read-Signer $env:SX_UPDATE_FILE)}',
  '$result | Microsoft.PowerShell.Utility\\ConvertTo-Json -Compress'
].join('\n')

export async function checkWindowsPublisher(current: string, candidate: string): Promise<InstallerTrust> {
  const root = process.env.SystemRoot
  if (process.platform !== 'win32' || !root || !isAbsolute(root) || !isAbsolute(current) || !isAbsolute(candidate)) {
    throw new Error('Windows publisher verification unavailable')
  }
  const directory = join(root, 'System32', 'WindowsPowerShell', 'v1.0')
  const { stdout } = await promisify(execFile)(join(directory, 'powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', inspect], {
      windowsHide: true, timeout: 45_000, maxBuffer: 16_384, cwd: directory,
      env: {
        SystemRoot: root, WINDIR: root, PSModulePath: join(directory, 'Modules'),
        TEMP: process.env.TEMP, TMP: process.env.TMP, SX_APP_FILE: current, SX_UPDATE_FILE: candidate
      }
    })
  const result = JSON.parse(stdout.trim()) as { installed: unknown; candidate: unknown }
  return comparePublishers(result.installed, result.candidate)
}
