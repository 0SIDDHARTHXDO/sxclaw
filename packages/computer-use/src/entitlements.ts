import type { ProviderKind } from '@openassist/shared-contracts'

/**
 * Entitlements — what the agent is allowed to reach for.
 *
 * The product rule: **bringing your own model is what unlocks the heavy
 * toolset.** Without it the agent is a capable pair of hands on the GUI; with
 * it, it gains the script APIs, the office/document writers, the media
 * pipeline, the coding oracles, and the learned-skill library.
 *
 * Two design commitments worth stating plainly:
 *
 * 1. **This gates tools, not data.** Nothing the user already produced is
 *    hidden or held hostage. Only the agent's reach is scoped.
 * 2. **It is enforced structurally, not by a runtime check.** The filtered list
 *    is what gets handed to the model, so an unentitled tool is never
 *    advertised and therefore cannot be called. A gate that lives in an `if`
 *    inside the dispatch path can be reached by a model that already knows the
 *    tool's name; a gate at the tool list cannot.
 *
 * `local` and `ollama` providers are treated as BYOK. The user is running the
 * model themselves — on their own hardware or against a server they control —
 * which is at least as much "their own model" as an API key is, and treating it
 * otherwise would penalise exactly the privacy-minded setup this app is built
 * for.
 */

/** The BYOK provider kinds. `local` and `ollama` are self-hosted, not third-party SaaS. */
const BYOK_KINDS: ReadonlySet<string> = new Set<ProviderKind>(['openai', 'anthropic', 'google', 'openrouter', 'groq', 'mistral', 'deepseek', 'local', 'ollama', 'custom'])

export interface EntitlementInput {
  readonly providerKind: ProviderKind
  /** Whether a credential (or a base URL, for self-hosted) is actually configured. */
  readonly hasApiKey: boolean
  /** Whether this provider is the one currently selected. */
  readonly enabled?: boolean
}

export type EntitlementTier = 'basic' | 'byok'

export interface Entitlement {
  readonly tier: EntitlementTier
  readonly unlocked: boolean
  /** Human-readable, shown in Settings. Never a nag — just the fact. */
  readonly reason: string
}

/**
 * Tool-name prefixes that require the BYOK tier.
 *
 * Grouped by prefix rather than enumerated so a new tool in an existing family
 * inherits the right gate by naming convention. `checkEntitlement` is the only
 * thing that should read this set.
 */
export const PREMIUM_TOOL_PREFIXES: readonly string[] = [
  'sheet_',      // spreadsheet read/write/chart
  'deck_',       // presentation build/inspect
  'doc_',        // document generation
  'adobe_',      // Photoshop / Premiere / Illustrator / InDesign scripting
  'after_',      // After Effects edit and headless render
  'media_',      // ffmpeg probe / edit / convert
  'gimp_',       // GIMP script-fu
  'blender_',    // Blender bpy
  'vscode_',     // editor integration
  'lsp_',        // language-server symbol/diagnostic queries
  'dap_',        // debugger control
  'debug_',      // regression bisect / delta-debug
  'e2e_',        // test generation
  'skill_',      // learned-skill library
  'download_'    // network fetch to disk
]

/**
 * Tools that are always available, whatever the tier.
 *
 * These are the observe/act primitives — screenshots, clicks, typing, the UIA
 * tree, filesystem reads for verification. They are the whole of what a
 * non-BYOK user gets, and they are genuinely useful on their own: "open this
 * app and click through this dialog" needs no model of the user's choosing.
 */
const BASIC_TOOLS: ReadonlySet<string> = new Set([
  'screenshot', 'left_click', 'right_click', 'middle_click', 'move', 'drag',
  'type', 'key', 'scroll', 'open_application', 'focus_window', 'list_windows',
  'wait', 'clipboard_write', 'clipboard_read', 'read_text', 'find_element',
  'research_capture',
  'goal_results',
  'research_review',
  'desktop_diagnostics',
  'team_work',
  'remember_preference',
  'compare_exports',
  'audit_batch',
  'workspace_batch',
  'research_find',
  'calculate',
  'workspace_survey',
  'project_tasks','project_run',
  'fill_field', 'element_click', 'file_exists', 'read_file_head', 'list_processes', 'web_search', 'http_get',
  'code_index', 'code_read', 'code_patch', 'code_run',
  'need_user', 'task_complete', 'task_failed',
  'capability_report'
])

export function checkEntitlement(input: EntitlementInput): Entitlement {
  if (input.enabled === false) {
    return {
      tier: 'basic',
      unlocked: false,
      reason: 'This model provider is disabled. Enable it in Settings to unlock the full toolset.'
    }
  }
  if (!BYOK_KINDS.has(input.providerKind)) {
    return {
      tier: 'basic',
      unlocked: false,
      reason: `Provider "${input.providerKind}" is not recognised as a bring-your-own-model provider.`
    }
  }
  if (!input.hasApiKey) {
    return {
      tier: 'basic',
      unlocked: false,
      reason: 'Add your own model (an API key, or a local server address) to unlock the full toolset.'
    }
  }
  return {
    tier: 'byok',
    unlocked: true,
    reason: 'Your own model is configured. The full toolset is unlocked.'
  }
}

/**
 * Does this specific tool need the BYOK tier?
 *
 * The three cases are ordered so the answer fails CLOSED:
 *
 * 1. explicitly basic → free
 * 2. a known premium family → premium
 * 3. **anything else → premium**
 *
 * Case 3 is the important one. The tempting version of this function returns
 * `false` for an unrecognised name, on the reasoning that only listed tools
 * should be restricted. That inverts the failure mode: a tool added later and
 * forgotten in both lists would be handed to every tier, and nothing would
 * report it. Defaulting to premium means the same oversight costs a BYOK user
 * nothing they cannot fix by asking, while a free-tier user simply does not
 * gain a capability nobody classified.
 */
export function toolRequiresByok(toolName: string): boolean {
  if (BASIC_TOOLS.has(toolName)) return false
  if (PREMIUM_TOOL_PREFIXES.some((prefix) => toolName.startsWith(prefix))) return true
  return true
}

/**
 * Filter a tool list down to what this entitlement may reach.
 *
 * Returns the tools in their original order. Unknown tools are dropped rather
 * than passed through: if a tool is neither explicitly basic nor matched by a
 * known premium prefix, the safe reading is that nobody classified it, and
 * silently granting an unclassified capability is how a gate springs a leak.
 */
export function filterToolsForEntitlement<T extends { readonly name: string }>(
  tools: readonly T[],
  entitlement: Entitlement
): T[] {
  if (entitlement.unlocked) return [...tools]
  return tools.filter((tool) => !toolRequiresByok(tool.name))
}

/** Names hidden at the current tier, for the Settings screen to list honestly. */
export function lockedToolNames(
  tools: readonly { readonly name: string }[],
  entitlement: Entitlement
): readonly string[] {
  if (entitlement.unlocked) return []
  return tools.filter((tool) => toolRequiresByok(tool.name)).map((tool) => tool.name)
}
