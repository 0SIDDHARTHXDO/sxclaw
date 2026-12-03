// Breadcrumb trail projection (PRD §4.5). Pure, node-tested, DOM-free. The Top Chrome breadcrumb should
// show where a route sits: a detail screen (a single task, model, skill, agent, automation) hangs under
// its parent list as [Tasks › "Audit auth flow"], while a top-level destination is a single crumb. Shell
// used to hard-code a one-hop crumb for every screen; this derives the real trail from the parsed route.
import type { ScreenId } from './routerModel'
import type { Crumb } from './chromeModel'

// Each detail screen hangs under a parent list screen (the breadcrumb's first hop). Screens absent from
// this map are top-level destinations that render as a single crumb.
const PARENT_SCREEN: Partial<Record<ScreenId, ScreenId>> = {
  task: 'tasks',
  run: 'tasks',
  model: 'models',
  skill: 'skills',
  agent: 'agents',
  automation: 'automations',
}

/** The §4.5 breadcrumb trail for a route: [parent list, entity] for a detail screen, else a single crumb.
 *  Each crumb `id` is the ScreenId it points at; the entity crumb falls back to the screen's own label
 *  when no entity name is supplied (or it is blank). */
export function breadcrumbTrail(
  screen: ScreenId,
  labels: Record<ScreenId, string>,
  entityLabel?: string,
): Crumb[] {
  const name = entityLabel !== undefined && entityLabel.trim().length > 0 ? entityLabel : labels[screen]
  const leaf: Crumb = { id: screen, label: name }
  const parent = PARENT_SCREEN[screen]
  return parent !== undefined ? [{ id: parent, label: labels[parent] }, leaf] : [leaf]
}

/** True when a crumb can be navigated to with no path params — i.e. a top-level parent hop, not the
 *  current leaf and not a detail screen (whose route needs an id). Callers use it to guard buildPath. */
export function isNavigableCrumb(currentScreen: ScreenId, crumbId: string): boolean {
  return crumbId !== currentScreen && PARENT_SCREEN[crumbId as ScreenId] === undefined
}
