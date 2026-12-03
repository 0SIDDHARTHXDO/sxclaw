import { developmentPreferencesSchema, type DevelopmentPreferences, type DevelopmentPreferencesInput } from '@openassist/shared-contracts'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import type { EnvironmentSettingsStore } from './environment-service'

export const DEVELOPMENT_PREFERENCES_KEY = 'development.project-preferences.v1'
const storedSchema = z.record(z.string().max(4096), z.record(z.string().max(1200), developmentPreferencesSchema))
export const defaultDevelopmentPreferences = (): DevelopmentPreferences => developmentPreferencesSchema.parse({})
function workspaceKey(root: string): string {
  let path: string
  try { path = realpathSync(root) } catch { path = resolve(root) }
  return process.platform === 'win32' ? path.toLowerCase() : path
}
export function readDevelopmentPreferences(settings: EnvironmentSettingsStore, root: string, kind: string, project: string): DevelopmentPreferences {
  const stored = settings.get(DEVELOPMENT_PREFERENCES_KEY, storedSchema) ?? {}
  return stored[workspaceKey(root)]?.[`${kind}:${project}`] ?? defaultDevelopmentPreferences()
}
export function saveDevelopmentPreferences(settings: EnvironmentSettingsStore, root: string, input: DevelopmentPreferencesInput): void {
  const stored = settings.get(DEVELOPMENT_PREFERENCES_KEY, storedSchema) ?? {}
  const key = workspaceKey(root)
  const entries = { ...(stored[key] ?? {}), [`${input.kind}:${input.project}`]: input.preferences }
  if (Object.keys(entries).length > 100) throw new Error('A workspace can retain at most 100 project configurations.')
  if (stored[key] === undefined && Object.keys(stored).length >= 200) throw new Error('The saved project-configuration workspace limit has been reached.')
  settings.set(DEVELOPMENT_PREFERENCES_KEY, { ...stored, [key]: entries })
}
