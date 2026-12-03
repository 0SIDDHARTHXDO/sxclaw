import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Packaged resources first; the source location is used by unit/dev builds. */
export function windowsTaskJobPath(): string | null {
  if (process.platform !== 'win32') return null
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    ...(resources ? [join(resources, 'task-job.exe')] : []),
    join(dirname(fileURLToPath(import.meta.url)), '../../build/windows/task-job.exe'),
    join(dirname(fileURLToPath(import.meta.url)), '../../../../build/windows/task-job.exe')
  ]
  return candidates.find(existsSync) ?? null
}
