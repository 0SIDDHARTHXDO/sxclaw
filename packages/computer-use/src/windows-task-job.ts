import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Shared by IDE tasks, terminal commands and Computer Use project checks.
 * Resolve relative to the application, never to an opened project or its PATH. */
export function windowsTaskJobPath(): string | null {
  if (process.platform !== 'win32') return null
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    ...(resources ? [join(resources, 'task-job.exe')] : []),
    join(here, '../../build/windows/task-job.exe'),
    join(here, '../../../build/windows/task-job.exe')
  ]
  return candidates.find(existsSync) ?? null
}
