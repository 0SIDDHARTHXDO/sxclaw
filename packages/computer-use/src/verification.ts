import type {
  DesktopHost,
  EvidenceTier,
  ExpectedState,
  Observation,
  StatePredicate,
  VerificationResult
} from './types'

const TIER_RANK: Record<EvidenceTier, number> = { A: 4, B: 3, C: 2, D: 1 }

const OBSERVE_ACTIONS = new Set([
  'screenshot',
  'wait',
  'list_windows',
  'find_element',
  'read_text',
  'clipboard_read',
  'file_exists',
  'read_file_head',
  'list_processes',
  'research_capture',
  'research_review',
  'desktop_diagnostics',
  'research_find',
  'calculate',
  'workspace_survey',
  'project_tasks',
  'web_search',
  'http_get',
  'code_index',
  'code_read'
])

export class VerificationEngine {
  readonly #host: DesktopHost
  readonly #httpGet: ((url: string, signal: AbortSignal) => Promise<{ status: number; body: string }>) | undefined
  // The loop never revisits old revisions. Retaining an Observation per
  // predicate kept every captured PNG alive throughout long sessions.
  #revision = -1
  readonly #evalCache = new Map<string, { passed: boolean; tier: EvidenceTier | null; note: string }>()

  constructor(
    host: DesktopHost,
    httpGet?: (url: string, signal: AbortSignal) => Promise<{ status: number; body: string }>
  ) {
    this.#host = host
    this.#httpGet = httpGet
  }

  async verify(
    expected: ExpectedState,
    observation: Observation,
    signal: AbortSignal,
    actionName?: string
  ): Promise<VerificationResult> {
    const notes: string[] = []
    const failed: string[] = []
    let best: EvidenceTier | null = null

    for (const predicate of expected.predicates) {
      const result = await this.#evaluate(predicate, observation, signal)
      notes.push(result.note)
      if (!result.passed) failed.push(result.note)
      if (result.passed && result.tier !== null) {
        if (best === null || TIER_RANK[result.tier] > TIER_RANK[best]) best = result.tier
      }
    }

    if (expected.predicates.length === 0) {
      if (actionName !== undefined && OBSERVE_ACTIONS.has(actionName)) {
        notes.push('observe action — no postcondition required')
        return { passed: true, tier: null, notes, failedPredicates: [] }
      }
      const changed = (observation.diff?.changedPercent ?? 0) > 0
      notes.push(changed ? 'screen changed after the action (C)' : 'no screen change observed')
      if (!changed) failed.push('no observable change')
      else best = 'C'
    }

    return {
      passed: failed.length === 0,
      tier: failed.length === 0 ? best : null,
      notes,
      failedPredicates: failed
    }
  }

  taskHasStrongEvidence(tiers: readonly (EvidenceTier | null)[]): boolean {
    return tiers.some((tier) => tier === 'A' || tier === 'B')
  }

  async #evaluate(
    predicate: StatePredicate,
    observation: Observation,
    signal: AbortSignal
  ): Promise<{ passed: boolean; tier: EvidenceTier | null; note: string }> {
    if (this.#revision !== observation.worldRevision) {
      this.#revision = observation.worldRevision
      this.#evalCache.clear()
    }
    // Do not merge a loose and a strict threshold, or a path containing
    // a colon with a different path and file-contents check.
    const cacheKey = JSON.stringify([predicate.kind, predicate.target, predicate.value, predicate.minChangePercent])
    const cached = this.#evalCache.get(cacheKey)
    if (cached !== undefined) return cached
    const target = predicate.target ?? ''
    if (!['screen_changed', 'no_uac', 'custom'].includes(predicate.kind) && target.trim().length === 0) {
      return { passed: false, tier: null, note: 'Verification target is missing.' }
    }
    const result = await this.#evaluateFresh(predicate, observation, signal, target)
    if (this.#revision === observation.worldRevision) this.#evalCache.set(cacheKey, result)
    return result
  }

  async #evaluateFresh(
    predicate: StatePredicate,
    observation: Observation,
    signal: AbortSignal,
    target: string
  ): Promise<{ passed: boolean; tier: EvidenceTier | null; note: string }> {
    switch (predicate.kind) {
      case 'window_title': {
        const hit = observation.windows.some((window) => window.visible && !window.cloaked && window.tier !== 'blocked' && window.title.toLowerCase().includes(target.toLowerCase()))
        return { passed: hit, tier: hit ? 'B' : null, note: hit ? `window title contains "${target}" (B)` : `window title missing "${target}"` }
      }
      case 'window_exists': {
        const hit = observation.windows.some((window) => window.visible && !window.cloaked && window.tier !== 'blocked' && window.exe.toLowerCase() === target.toLowerCase())
        return { passed: hit, tier: hit ? 'B' : null, note: hit ? `window ${target} exists (B)` : `window ${target} not found` }
      }
      case 'process_running': {
        const processes = await this.#host.listProcesses()
        const hit = processes.some((process) => process.name.toLowerCase() === target.toLowerCase() || process.exe.toLowerCase().endsWith(target.toLowerCase()))
        return { passed: hit, tier: hit ? 'A' : null, note: hit ? `process ${target} running (A)` : `process ${target} not running` }
      }
      case 'file_exists': {
        const hit = await this.#host.fileExists(target)
        return { passed: hit, tier: hit ? 'A' : null, note: hit ? `file exists ${target} (A)` : `file missing ${target}` }
      }
      case 'file_contains': {
        const exists = await this.#host.fileExists(target)
        if (!exists) return { passed: false, tier: null, note: `file missing ${target}` }
        const head = await this.#host.readFileHead(target, 64_000)
        const needle = predicate.value ?? ''
        const hit = needle.length > 0 && head.includes(needle)
        return { passed: hit, tier: hit ? 'A' : null, note: hit ? `file ${target} contains expected text (A)` : `file ${target} missing expected text` }
      }
      case 'element_exists': {
        if (observation.focused?.tier === 'blocked') return { passed: false, tier: null, note: 'Control is in a blocked window.' }
        const elements = await this.#host.findElements(target, observation.focused?.hwnd)
        const hit = elements.some((element) => !element.offscreen)
        return { passed: hit, tier: hit ? 'B' : null, note: hit ? `element "${target}" exists (B)` : `element "${target}" not found` }
      }
      case 'element_enabled': {
        if (observation.focused?.tier === 'blocked') return { passed: false, tier: null, note: 'Control is in a blocked window.' }
        const elements = await this.#host.findElements(target, observation.focused?.hwnd)
        const hit = elements.some((element) => element.enabled && !element.offscreen)
        return { passed: hit, tier: hit ? 'B' : null, note: hit ? `element "${target}" enabled (B)` : `element "${target}" not enabled` }
      }
      case 'focus_is': {
        const focused = observation.focused
        const hit = focused !== null && focused.visible && !focused.cloaked && focused.tier !== 'blocked' &&
          (focused.exe.toLowerCase().includes(target.toLowerCase()) || focused.title.toLowerCase().includes(target.toLowerCase()))
        return { passed: hit, tier: hit ? 'B' : null, note: hit ? `focus is ${target} (B)` : `focus is not ${target}` }
      }
      case 'clipboard_contains': {
        const text = await this.#host.clipboardRead()
        const hit = text.includes(target)
        return { passed: hit, tier: hit ? 'A' : null, note: hit ? 'clipboard matches (A)' : 'clipboard does not match' }
      }
      case 'http_ok': {
        if (this.#httpGet === undefined) return { passed: false, tier: null, note: 'HTTP verifier is not configured' }
        try {
          const response = await this.#httpGet(target, signal)
          const hit = response.status >= 200 && response.status < 400
          return { passed: hit, tier: hit ? 'A' : null, note: hit ? `HTTP ${response.status} for ${target} (A)` : `HTTP ${response.status} for ${target}` }
        } catch {
          return { passed: false, tier: null, note: `HTTP request failed for ${target}` }
        }
      }
      case 'screen_changed': {
        const min = predicate.minChangePercent ?? 1
        const changed = observation.diff?.changedPercent
        const hit = changed !== undefined && Number.isFinite(changed) && changed > 0 && Number.isFinite(min) && min >= 0 && changed >= min
        return { passed: hit, tier: hit ? 'C' : null, note: hit ? `screen changed ${observation.diff?.changedPercent ?? 0}% (C)` : 'screen did not change enough' }
      }
      case 'no_uac': {
        const hit = !observation.windows.some((window) => /user account control/iu.test(window.title))
        return { passed: hit, tier: hit ? 'B' : null, note: hit ? 'no UAC dialog (B)' : 'UAC dialog present' }
      }
      case 'custom':
        return { passed: false, tier: null, note: 'Custom claim has no configured verifier; completion is unverified.' }
    }
  }
}

export function defaultExpectedState(actionName: string): ExpectedState {
  if (OBSERVE_ACTIONS.has(actionName)) {
    return { summary: 'Observe the current desktop.', predicates: [] }
  }
  if (actionName === 'open_application') {
    return { summary: 'The requested application window appears.', predicates: [{ kind: 'screen_changed', minChangePercent: 1 }] }
  }
  if (actionName === 'code_patch' || actionName === 'code_run') {
    return { summary: 'The coding oracle or patched file must verify the change.', predicates: [{ kind: 'custom' }] }
  }
  return {
    summary: 'The UI should change in the way described before the action.',
    predicates: []
  }
}
