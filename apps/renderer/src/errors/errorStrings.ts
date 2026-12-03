// §31 error-anatomy localization. The transport (shared-contracts/errors.ts) keeps
// error ACTIONS as stable, locale-free ids (`view-output`, `switch-model`, …) so the
// contract carries no display text and renders no dead control. This module is the one
// place those ids become words, mapping each catalog id to a locale key and resolving a
// human label through the active locale. An unknown producer id still gets a real,
// readable label (humanized) rather than a blank button — never a dead-end.
import { SX_ERROR_CATALOG, type SxErrorCode } from '@openassist/shared-contracts'
import type { en } from '../locales/en'

type Loc = typeof en

/** Every catalog action id → its locale key. `retry` reuses the shared generic key;
 *  the rest have dedicated `errAct…` strings. Kept exhaustive by the self-consistency
 *  test (every id any catalog code offers must appear here). */
export const ERROR_ACTION_LABEL_KEYS = {
  'install-guide': 'errActInstallGuide',
  'locate-git': 'errActLocateGit',
  retry: 'retry',
  'select-interpreter': 'errActSelectInterpreter',
  'create-venv': 'errActCreateVenv',
  'open-os-privacy': 'errActOpenOsPrivacy',
  'choose-folder': 'errActChooseFolder',
  'change-mode': 'errActChangeMode',
  'proceed-differently': 'errActProceedDifferently',
  'show-process': 'errActShowProcess',
  'view-output': 'errActViewOutput',
  'ask-agent-fix': 'errActAskAgentFix',
  rerun: 'errActRerun',
  'switch-local-model': 'errActSwitchLocalModel',
  'open-models-settings': 'errActOpenModelsSettings',
  'switch-model': 'errActSwitchModel',
  'install-previous': 'errActInstallPrevious',
  disable: 'errActDisable',
  'show-log': 'errActShowLog',
  restart: 'errActRestart',
  'disable-for-workspace': 'errActDisableForWorkspace'
} as const satisfies Record<string, keyof Loc>

/** The locale keys the action labels draw on (precise union for a `Pick`). */
export type ErrorActionLocaleKey = (typeof ERROR_ACTION_LABEL_KEYS)[keyof typeof ERROR_ACTION_LABEL_KEYS]

/** Turn an unknown kebab id into a readable fallback label ("disable-for-workspace"
 *  → "Disable for workspace") so a producer-custom action is never a blank control. */
export function humanizeActionId(id: string): string {
  const words = id.split('-').filter((w) => w.length > 0)
  if (words.length === 0) return id
  return words.map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ')
}

const hasLabelKey = (id: string): id is keyof typeof ERROR_ACTION_LABEL_KEYS =>
  Object.prototype.hasOwnProperty.call(ERROR_ACTION_LABEL_KEYS, id)

/** A resolver (id → localized label) bound to the active locale. Used only by surfaces
 *  that actually render the Next actions, so the chat banner needn't carry these keys.
 *  Values are typed `string` (not en's literal `const` types) so any locale map — `hi`,
 *  or a ChatPane `text` subset whose values widened to string — satisfies it. */
export function buildActionLabel(loc: Record<ErrorActionLocaleKey, string>): (id: string) => string {
  return (id) => (hasLabelKey(id) ? loc[ERROR_ACTION_LABEL_KEYS[id]] : humanizeActionId(id))
}

/** The card chrome strings the §31 card always needs (headings + Details controls). */
export interface ErrorChrome {
  tried: string
  showDetails: string
  hideDetails: string
  copy: string
  copied: string
  dismiss: string
}
export type ErrorChromeKey = 'errorTried' | 'errorShowDetails' | 'errorHideDetails' | 'copy' | 'copied' | 'dismiss'

// Values typed `string` (not en's literal `const` types) so the full `en`/`hi` objects and
// a string-valued ChatPane `text` subset all satisfy the parameter.
export function buildErrorChrome(loc: Record<ErrorChromeKey, string>): ErrorChrome {
  return {
    tried: loc.errorTried,
    showDetails: loc.errorShowDetails,
    hideDetails: loc.errorHideDetails,
    copy: loc.copy,
    copied: loc.copied,
    dismiss: loc.dismiss
  }
}

/** Every action id the catalog can ever offer (for the coverage test). */
export const ALL_CATALOG_ACTION_IDS: readonly string[] = Array.from(
  new Set(
    (Object.keys(SX_ERROR_CATALOG) as SxErrorCode[]).flatMap((code) => [...SX_ERROR_CATALOG[code].actions])
  )
)
