// Action Row presentation model (PRD §10.3 "Action Row anatomy"). Pure + DOM-free (node
// vitest env): turns a projected ActionState into the slots the row renders — Mark, Kind
// glyph, Description (verb + bold target + location), Residency, Duration. Glyphs are lucide
// icon *names* (strings); the component maps name → LucideIcon, mirroring modeModel/
// sectionsModel. No Date.now / DOM. The Mark itself comes from runsStore.actionMark.
import type { ActionKind, Residency, Target } from './events'
import type { ActionState } from './runsStore'
import type { Residency as GlyphResidency } from '../aperture/ResidencyGlyph'

/** Kind glyph (§10.3 slot 2). Lucide icon names, resolved to components in ActionRow.tsx. */
export const ACTION_KIND_GLYPH: Record<ActionKind, string> = {
  click: 'MousePointerClick',
  type: 'Keyboard',
  read: 'FileText',
  write: 'FilePen',
  navigate: 'Compass',
  command: 'SquareTerminal',
  screenshot: 'Camera',
  wait: 'Hourglass',
  ask: 'MessageCircleQuestion',
  request: 'Send',
}

/** Present-tense verb for a single Action Row: "**Click** Submit expense". */
const ACTION_VERB: Record<ActionKind, string> = {
  click: 'Click', type: 'Type', read: 'Read', write: 'Write', navigate: 'Open',
  command: 'Run', screenshot: 'Capture', wait: 'Wait', ask: 'Ask', request: 'Request',
}
/** Past-tense verb for an aggregated row: "**Read** 36 files in /Reports". */
const ACTION_VERB_AGG: Record<ActionKind, string> = {
  click: 'Clicked', type: 'Typed', read: 'Read', write: 'Wrote', navigate: 'Visited',
  command: 'Ran', screenshot: 'Captured', wait: 'Waited', ask: 'Asked', request: 'Requested',
}

export const actionVerb = (kind: ActionKind): string => ACTION_VERB[kind]
export const aggregateVerb = (kind: ActionKind): string => ACTION_VERB_AGG[kind]

/** Hostname out of a URL without throwing on malformed input (no `new URL`). */
export function hostOf(url: string): string | undefined {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url)
  return m ? m[1] : undefined
}

/** Location suffix (§10.3 Description): "Chrome · expenses.acme.com" / "Chrome" / a path. */
export function actionLocation(target: Target): string | undefined {
  const where = target.url ? (hostOf(target.url) ?? target.url) : target.path
  if (target.app && where) return `${target.app} · ${where}`
  return target.app ?? where ?? undefined
}

export interface ActionDescription { verb: string; target: string; location: string | undefined }

/** The three Description pieces for a single action; `target` is rendered bold by the row. */
export function actionDescription(a: ActionState): ActionDescription {
  return { verb: actionVerb(a.kind), target: a.target.label, location: actionLocation(a.target) }
}

/** §10.3: residency glyph is shown "only when the action sends data off-device". */
export const showsResidency = (a: { residency: Residency }): boolean => a.residency !== 'local'

/** Map the event-contract Residency (local|lan|cloud) to the aperture glyph's residency set. */
export function residencyGlyphKind(r: Residency): GlyphResidency {
  return r === 'cloud' ? 'cloud' : r === 'lan' ? 'hybrid' : 'local'
}

/** Duration slot (§10.3): mono "1.2s"; sub-second as "820ms". Running → hairline (component). */
export function formatActionDuration(ms: number): string {
  const v = Math.max(0, ms)
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`
}

