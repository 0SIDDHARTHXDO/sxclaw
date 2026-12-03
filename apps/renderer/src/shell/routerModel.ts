// Shell router (PRD §4.5). A pure, DOM-free model of the in-memory router and the
// sxclaw:// deep-link scheme: every route maps one-to-one to a screen, its path
// params, and its query. The <Shell> owns history/current-path state; this file owns
// the parsing, path building, and the screen -> Rail-destination mapping, so all of
// it is node-testable without a DOM or a real history object.

export type ScreenId =
  | 'command'
  | 'tasks'
  | 'task'
  | 'run'
  | 'computer'
  | 'files'
  | 'context'
  | 'automations'
  | 'automation'
  | 'skills'
  | 'skill'
  | 'agents'
  | 'agent'
  | 'models'
  | 'model'
  | 'settings'
  | 'workspaces'

export type RailDestinationId =
  | 'command'
  | 'tasks'
  | 'computer'
  | 'files'
  | 'context'
  | 'automations'
  | 'skills'
  | 'agents'
  | 'models'
  | 'settings'

export interface ParsedRoute {
  screen: ScreenId
  params: Record<string, string>
  query: Record<string, string>
  /** Normalised path without the query string, always leading-slashed. */
  path: string
}

/** Valid `?view=` values on the Tasks screen (§4.5). */
export const TASK_VIEWS = ['active', 'needs-you', 'scheduled', 'done', 'all', 'archived'] as const
export type TaskView = (typeof TASK_VIEWS)[number]

export const DEFAULT_ROUTE = '/command'
interface RoutePattern {
  screen: ScreenId
  parts: string[]
}

// Ordered most-specific first so `/tasks/:taskId/runs/:runId` wins over `/tasks/:taskId`,
// and both win over `/tasks`. Static parts must match exactly; `:name` parts capture.
const PATTERNS: RoutePattern[] = [
  { screen: 'command', parts: ['command'] },
  { screen: 'run', parts: ['tasks', ':taskId', 'runs', ':runId'] },
  { screen: 'task', parts: ['tasks', ':taskId'] },
  { screen: 'tasks', parts: ['tasks'] },
  { screen: 'computer', parts: ['computer'] },
  { screen: 'files', parts: ['files'] },
  { screen: 'context', parts: ['context'] },
  { screen: 'automation', parts: ['automations', ':id'] },
  { screen: 'automations', parts: ['automations'] },
  { screen: 'skill', parts: ['skills', ':skillId'] },
  { screen: 'skills', parts: ['skills'] },
  { screen: 'agent', parts: ['agents', ':profileId'] },
  { screen: 'agents', parts: ['agents'] },
  { screen: 'model', parts: ['models', ':providerId', ':modelId'] },
  { screen: 'models', parts: ['models'] },
  { screen: 'settings', parts: ['settings', ':section'] },
  { screen: 'settings', parts: ['settings'] },
  { screen: 'workspaces', parts: ['workspaces'] },
]

const SCREEN_TO_DESTINATION: Record<ScreenId, RailDestinationId | null> = {
  command: 'command',
  tasks: 'tasks',
  task: 'tasks',
  run: 'tasks',
  computer: 'computer',
  files: 'files',
  context: 'context',
  automations: 'automations',
  automation: 'automations',
  skills: 'skills',
  skill: 'skills',
  agents: 'agents',
  agent: 'agents',
  models: 'models',
  model: 'models',
  settings: 'settings',
  workspaces: null,
}

function splitSegments(path: string): string[] {
  return path.split('/').filter((s) => s.length > 0)
}

function parseQuery(qs: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!qs) return out
  for (const pair of qs.split('&')) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const key = eq === -1 ? pair : pair.slice(0, eq)
    const val = eq === -1 ? '' : pair.slice(eq + 1)
    if (key) out[decodeURIComponent(key)] = decodeURIComponent(val)
  }
  return out
}

/** Strip the sxclaw:// scheme (if present) down to a leading-slashed path + query. */
function stripScheme(input: string): string {
  const trimmed = input.trim()
  const scheme = 'sxclaw://'
  const body = trimmed.toLowerCase().startsWith(scheme) ? trimmed.slice(scheme.length) : trimmed
  return body.startsWith('/') ? body : `/${body}`
}

/**
 * Parse a path (`/tasks/t1?view=all`) or a deep link (`sxclaw://tasks/t1?view=all`)
 * into its screen, path params, and query. Unknown paths fall back to the Command
 * Center, so the router never throws on a bad external link.
 */
export function parseRoute(input: string): ParsedRoute {
  const withoutScheme = stripScheme(input)
  const hashIndex = withoutScheme.indexOf('#')
  const noHash = hashIndex === -1 ? withoutScheme : withoutScheme.slice(0, hashIndex)
  const qIndex = noHash.indexOf('?')
  const rawPath = qIndex === -1 ? noHash : noHash.slice(0, qIndex)
  const query = parseQuery(qIndex === -1 ? '' : noHash.slice(qIndex + 1))
  const segments = splitSegments(rawPath)

  for (const pattern of PATTERNS) {
    if (pattern.parts.length !== segments.length) continue
    const params: Record<string, string> = {}
    let ok = true
    for (let i = 0; i < pattern.parts.length; i++) {
      const part = pattern.parts[i]!
      const seg = segments[i]!
      if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(seg)
      else if (part !== seg) {
        ok = false
        break
      }
    }
    if (ok) return { screen: pattern.screen, params, query, path: `/${segments.join('/')}` }
  }
  return { screen: 'command', params: {}, query: {}, path: DEFAULT_ROUTE }
}

/** Build a route path from a screen id and its params/query (inverse of parseRoute). */
export function buildPath(
  screen: ScreenId,
  params: Record<string, string> = {},
  query: Record<string, string> = {},
): string {
  const candidates = PATTERNS.filter((p) => p.screen === screen)
  if (candidates.length === 0) return DEFAULT_ROUTE
  // Prefer the most-specific pattern whose every `:param` is supplied (non-empty). When a screen also has a
  // param-free variant (settings), an empty params map selects it so buildPath('settings') → '/settings'
  // round-trips instead of emitting a dangling '/settings/' that parseRoute can't match. Falls back to the
  // first pattern otherwise, preserving the legacy empty-segment path for a detail screen built without its id.
  const pattern =
    candidates
      .filter((p) => p.parts.every((part) => !part.startsWith(':') || (params[part.slice(1)] ?? '') !== ''))
      .sort((a, b) => b.parts.length - a.parts.length)[0] ?? candidates[0]!
  const parts = pattern.parts.map((part) =>
    part.startsWith(':') ? encodeURIComponent(params[part.slice(1)] ?? '') : part,
  )
  const path = `/${parts.join('/')}`
  const qs = Object.entries(query)
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  return qs ? `${path}?${qs}` : path
}

/** Which Rail destination is highlighted for a screen (`workspaces` maps to none). */
export function activeDestination(screen: ScreenId): RailDestinationId | null {
  return SCREEN_TO_DESTINATION[screen]
}

/** Coerce a raw `?view=` value to a valid Tasks view, defaulting to `active`. */
export function normalizeTaskView(view: string | undefined): TaskView {
  return (TASK_VIEWS as readonly string[]).includes(view ?? '') ? (view as TaskView) : 'active'
}


