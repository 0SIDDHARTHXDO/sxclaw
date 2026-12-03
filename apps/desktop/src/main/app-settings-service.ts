import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, powerSaveBlocker, shell } from 'electron'
import { createSecretReference, type EncryptedFileSecretStore } from '@openassist/secure-storage'
import type { OpenAssistDatabase } from '@openassist/database'
import {
  appSettingsPatchSchema,
  appSettingsResultSchema,
  appSettingsSchema,
  defaultAppSettings,
  emptyOkResultSchema,
  logsExportApiResultSchema,
  resetAppSchema,
  type AppSettings,
  type AppSettingsResult,
  type EmptyOkResult,
  type LogsExportApiResult
} from '@openassist/shared-contracts'

const APP_SETTINGS_KEY = 'app.settings'

export class AppSettingsService {
  readonly #database: OpenAssistDatabase
  readonly #secretStore: EncryptedFileSecretStore
  readonly #userDataPath: string
  #sleepBlockerId: number | undefined
  #settings: AppSettings

  constructor(database: OpenAssistDatabase, secretStore: EncryptedFileSecretStore, userDataPath: string) {
    this.#database = database
    this.#secretStore = secretStore
    this.#userDataPath = userDataPath
    this.#settings = AppSettingsService.#loadSettings(database)
    this.applySystemEffects(this.#settings)
  }

  /**
   * Loads persisted settings, tolerating rows written by an older build. A direct
   * strict parse is tried first; if it fails (typically because a newer field is
   * missing) the stored values are merged UNDER the defaults and re-validated, so
   * an upgrade backfills new fields without discarding the user's other choices.
   * Reading the raw JSON (not via a Zod schema) avoids any partial-parse quirk
   * injecting `undefined` over a real stored value.
   */
  static #loadSettings(database: OpenAssistDatabase): AppSettings {
    let stored: unknown
    try {
      stored = database.settings.get(APP_SETTINGS_KEY, { parse: (value: unknown): unknown => value })
    } catch {
      return defaultAppSettings
    }
    if (stored === null || typeof stored !== 'object') return defaultAppSettings
    const direct = appSettingsSchema.safeParse(stored)
    if (direct.success) return direct.data
    const merged = appSettingsSchema.safeParse({ ...defaultAppSettings, ...(stored as Record<string, unknown>) })
    return merged.success ? merged.data : defaultAppSettings
  }

  get(): AppSettingsResult {
    try {
      return appSettingsResultSchema.parse({ ok: true, data: this.#settings })
    } catch {
      return {
        ok: false,
        error: { code: 'E-SETTINGS-READ', message: 'Application settings could not be loaded.' }
      }
    }
  }

  update(input: unknown): AppSettingsResult {
    const parsed = appSettingsPatchSchema.safeParse(input)
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'E-SETTINGS-INVALID', message: 'The settings update is invalid.' }
      }
    }
    try {
      const updated = appSettingsSchema.parse({ ...this.#settings, ...parsed.data })
      this.#database.settings.set(APP_SETTINGS_KEY, updated)
      this.#settings = updated
      this.applySystemEffects(updated)
      return appSettingsResultSchema.parse({ ok: true, data: updated })
    } catch {
      return {
        ok: false,
        error: { code: 'E-SETTINGS-SAVE', message: 'Application settings could not be saved.' }
      }
    }
  }

  openLogs(): EmptyOkResult {
    try {
      const logsPath = join(this.#userDataPath, 'logs')
      mkdirSync(logsPath, { recursive: true })
      void shell.openPath(logsPath)
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch {
      return {
        ok: false,
        error: { code: 'E-LOGS-OPEN', message: 'The logs folder could not be opened.' }
      }
    }
  }

  exportLogs(savePath: string | undefined): LogsExportApiResult {
    if (savePath === undefined) {
      return {
        ok: false,
        error: { code: 'E-LOGS-EXPORT-CANCELLED', message: 'Log export was cancelled.' }
      }
    }
    try {
      const source = join(this.#userDataPath, 'logs', 'startup.jsonl')
      copyFileSync(source, savePath)
      return logsExportApiResultSchema.parse({ ok: true, data: { path: savePath } })
    } catch {
      try {
        writeFileSync(savePath, '', { encoding: 'utf8' })
        return logsExportApiResultSchema.parse({ ok: true, data: { path: savePath } })
      } catch {
        return {
          ok: false,
          error: { code: 'E-LOGS-EXPORT', message: 'Logs could not be exported.' }
        }
      }
    }
  }

  reset(input: unknown): EmptyOkResult {
    const parsed = resetAppSchema.safeParse(input)
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'E-RESET-INVALID', message: 'Type RESET to confirm wiping local application data.' }
      }
    }
    try {
      this.releaseSleepBlocker()
      this.#database.settings.set(APP_SETTINGS_KEY, defaultAppSettings)
      this.#settings = defaultAppSettings
      for (const provider of this.#database.providers.list()) {
        if (provider.keyRef !== null) {
          void this.#secretStore.delete(createSecretReference(provider.keyRef)).catch(() => undefined)
        }
        this.#database.providers.delete(provider.id)
      }
      for (const session of this.#database.sessions.list()) this.#database.sessions.delete(session.id)
      for (const meeting of this.#database.meetings.list()) this.#database.meetings.delete(meeting.id)
      void this.#secretStore.delete(createSecretReference('telegram-bot')).catch(() => undefined)
      void this.#secretStore.delete(createSecretReference('auth-supabase-refresh-token')).catch(() => undefined)
      this.#database.settings.set('auth.user', null)
      this.#database.channelSecurity.setOwner('telegram-default', null)
      this.#database.channelSecurity.replaceAllowlist('telegram-default', [])
      this.#database.channelSecurity.upsertConfiguration({
        id: 'telegram-default',
        kind: 'telegram',
        label: 'Telegram',
        config: {},
        status: 'unconfigured',
        lastError: null
      })
      const attachmentsRoot = join(this.#userDataPath, 'attachments')
      rmSync(attachmentsRoot, { force: true, recursive: true })
      const meetingsRoot = join(this.#userDataPath, 'meetings')
      rmSync(meetingsRoot, { force: true, recursive: true })
      return emptyOkResultSchema.parse({ ok: true, data: {} })
    } catch {
      return {
        ok: false,
        error: { code: 'E-RESET-FAILED', message: 'Local application data could not be reset.' }
      }
    }
  }

  applySystemEffects(settings: AppSettings): void {
    if (settings.preventSleep) {
      if (this.#sleepBlockerId === undefined) {
        this.#sleepBlockerId = powerSaveBlocker.start('prevent-app-suspension')
      }
    } else {
      this.releaseSleepBlocker()
    }
    try {
      app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, enabled: settings.launchAtLogin })
    } catch {
      // Login-item APIs are unavailable in some development hosts.
    }
  }

  releaseSleepBlocker(): void {
    if (this.#sleepBlockerId === undefined) return
    if (powerSaveBlocker.isStarted(this.#sleepBlockerId)) powerSaveBlocker.stop(this.#sleepBlockerId)
    this.#sleepBlockerId = undefined
  }
}

export const listLogFiles = (logsDirectory: string): readonly string[] => {
  try {
    return readdirSync(logsDirectory)
  } catch {
    return []
  }
}
