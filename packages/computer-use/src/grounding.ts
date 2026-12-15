import { centroid } from './coordinates'
import type { Point, UiElement } from './types'

export type GroundingResolution =
  | { readonly ok: true; readonly point: Point; readonly element: UiElement; readonly method: 'uia' }
  | { readonly ok: false; readonly code: 'GROUNDING_CONFLICT' | 'NO_MATCH'; readonly message: string }

/**
 * Resolver cascade: UIA semantic match first. Coordinate clicks are only legal
 * when a matching accessibility (or later template) anchor exists.
 */
export function resolveElement(elements: readonly UiElement[], description: string): GroundingResolution {
  const needle = description.trim().toLowerCase()
  if (needle.length === 0) {
    return { ok: false, code: 'NO_MATCH', message: 'find_element needs a non-empty description.' }
  }
  const matches = elements.filter((element) => {
    const blob = `${element.name} ${element.automationId} ${element.role} ${element.className}`.toLowerCase()
    return blob.includes(needle)
  })
  if (matches.length === 0) {
    return { ok: false, code: 'NO_MATCH', message: `No UIA element matches "${description}".` }
  }
  // Browser accessibility trees expose both a static label and its input.
  // A label is not an alternative click target when its field is disabled.
  const actionable = matches.filter(element => element.enabled && !element.offscreen &&
    !(/(?:^|\.)(Text|StaticText)$/iu.test(element.role) && matches.some(field =>
      !field.offscreen && /(?:^|\.)(Edit|ComboBox|Button|CheckBox)$/iu.test(field.role) && field.name === element.name)))
  const chosen = actionable[0] ?? matches[0]
  if (chosen === undefined) {
    return { ok: false, code: 'NO_MATCH', message: `No UIA element matches "${description}".` }
  }
  if (actionable.length > 1 && namesConflict(actionable)) {
    return {
      ok: false,
      code: 'GROUNDING_CONFLICT',
      message: `Multiple controls match "${description}". Be more specific.`
    }
  }
  return { ok: true, point: centroid(chosen.rect), element: chosen, method: 'uia' }
}

export function assertCoordinateAnchor(hasAnchor: boolean): void {
  if (!hasAnchor) {
    throw new Error('Coordinate resolver refused: no valid matching anchor.')
  }
}

function namesConflict(elements: readonly UiElement[]): boolean {
  const names = new Set(elements.map((element) => element.name.toLowerCase()))
  return names.size > 1
}
