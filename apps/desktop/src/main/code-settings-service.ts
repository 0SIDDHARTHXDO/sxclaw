/**
 * CodeSettingsService — persistence for the CODE section's editor/AI/terminal/
 * git preferences (PRDIDE §6.12, FR-CODE-066…070).
 *
 * This is NOT a parallel settings system: it uses the SAME SettingsRepository
 * as app settings, under a single `code.settings` key. An absent or partially
 * shaped row hydrates to `defaultCodeSettings` (the schema fills every field),
 * so old installs and forward-compatible reads never throw.
 *
 * Values apply LIVE in the renderer from `update`'s returned object — the store
 * holds the settings and every consuming surface (editor, terminal, agent)
 * reads from it. The agent service reads the persisted row directly at turn
 * start, so a lowered tool-step cap or a disabled verify stage takes effect on
 * the very next turn without a renderer round-trip.
 */

import type { OpenAssistDatabase } from '@openassist/database'
import {
  codeSettingsPatchSchema,
  codeSettingsResultSchema,
  codeSettingsSchema,
  defaultCodeSettings,
  type CodeSettings
} from '@openassist/shared-contracts'

const CODE_SETTINGS_KEY = 'code.settings'

type CodeSettingsResult = ReturnType<typeof codeSettingsResultSchema.parse>

export class CodeSettingsService {
  readonly #database: OpenAssistDatabase
  #settings: CodeSettings

  constructor(database: OpenAssistDatabase) {
    this.#database = database
    this.#settings = this.#load()
  }

  /** Tolerant load: a corrupt or absent row falls back to complete defaults rather than throwing. */
  #load(): CodeSettings {
    try {
      return this.#database.settings.get(CODE_SETTINGS_KEY, codeSettingsSchema) ?? defaultCodeSettings
    } catch {
      return defaultCodeSettings
    }
  }

  /** The live, in-memory copy (kept in sync with the row on every update). */
  current(): CodeSettings {
    return this.#settings
  }

  get(): CodeSettingsResult {
    try {
      return codeSettingsResultSchema.parse({ ok: true, data: this.#settings })
    } catch {
      return { ok: false, error: { code: 'E-CODE-SETTINGS-READ', message: 'Code settings could not be loaded.' } }
    }
  }

  update(input: unknown): CodeSettingsResult {
    const parsed = codeSettingsPatchSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: { code: 'E-CODE-SETTINGS-INVALID', message: 'The code settings update is invalid.' } }
    }
    try {
      // Shallow per-group overwrite: each present group is a complete, validated
      // object, so there is no deep-merge ambiguity to get wrong.
      const merged = codeSettingsSchema.parse({ ...this.#settings, ...parsed.data })
      this.#database.settings.set(CODE_SETTINGS_KEY, merged)
      this.#settings = merged
      return codeSettingsResultSchema.parse({ ok: true, data: merged })
    } catch {
      return { ok: false, error: { code: 'E-CODE-SETTINGS-SAVE', message: 'Code settings could not be saved.' } }
    }
  }
}
