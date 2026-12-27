import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { extname } from 'node:path'

// Only fixed application event names may leave the raw log. Legacy records can
// contain free-form error text, so redacting a few known strings is insufficient.
const events = new Set([
  'app_ready', 'auth_loopback_unavailable', 'auth_protocol_owned_elsewhere',
  'auth_protocol_registered', 'auth_restore_started', 'auth_restored',
  'bundled_runtime_hydration_failed', 'bundled_runtime_hydration_started', 'bundled_runtime_install_failed',
  'bundled_runtimes_hydrated', 'database_opened', 'gateway_health',
  'gateway_start_requested', 'ipc_registered', 'memory_initialized',
  'renderer_auto_reload', 'renderer_crash_loop', 'renderer_load_failed',
  'renderer_loaded', 'renderer_navigation_failed', 'renderer_navigation_retry',
  'renderer_process_gone', 'renderer_recovery_failed', 'renderer_recovery_loaded',
  'renderer_timeline', 'second_instance_received', 'secure_storage_initialized',
  'shutdown_cancelled_by_unsaved_changes', 'shutdown_completed', 'shutdown_failed',
  'shutdown_requested', 'shutdown_started', 'skills_initialized',
  'skills_seed_failed', 'skills_seeded', 'startup_failed',
  'supabase_not_configured', 'telegram_restored', 'window_close_request_failed',
  'window_creating', 'window_ready_to_show', 'window_recreation_failed',
  'window_resource_dispose_failed', 'window_responsive', 'window_restore_missing_workspace',
  'window_unresponsive',
])

export function exportDiagnosticLog(source: string, destination: string): void {
  const info = lstatSync(source)
  if (!info.isFile() || info.size > 8 * 1024 * 1024 || extname(destination).toLowerCase() !== '.jsonl') {
    throw new Error('Invalid diagnostic file')
  }
  const records: string[] = []
  for (const line of readFileSync(source, 'utf8').split(/\r?\n/)) {
    try {
      const { timestamp, level, event } = JSON.parse(line) as Record<string, unknown>
      if (typeof timestamp !== 'string' || new Date(timestamp).toISOString() !== timestamp) continue
      if (level !== 'info' && level !== 'warn' && level !== 'error') continue
      if (typeof event !== 'string' || !events.has(event)) continue
      records.push(JSON.stringify({ timestamp, level, event }))
    } catch {
      // Ignore partial records, including a trailing line still being written.
    }
  }
  if (!records.length) throw new Error('No diagnostic events to export')
  writeFileSync(destination, records.join('\n') + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
}
