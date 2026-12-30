import { centroid, hasControlPixel } from './coordinates'
import type { Point, UiElement } from './types'

export type GroundingResolution =
  | { readonly ok: true; readonly point: Point; readonly element: UiElement; readonly method: 'uia' }
  | { readonly ok: false; readonly code: 'GROUNDING_CONFLICT' | 'NO_MATCH'; readonly message: string }

const fold = (value: string) => value.trim().toLowerCase()
const exactControl = (e: UiElement, needle: string) => fold(e.name) === needle || fold(e.automationId) === needle

/** One lookup may span several UI frames. An exact target must stay exact even
 * if a loading screen replaces it with a similarly named control. */
export function controlLookup(description: string) {
  const needle = fold(description)
  let exactOnly = false
  return (elements: readonly UiElement[]) => {
    exactOnly ||= !!needle && elements.some(e => exactControl(e, needle))
    const result = resolveElement(elements, description, exactOnly)
    const retry = !!needle && !result.ok && result.code === 'NO_MATCH' &&
      !elements.some(e => e.isPassword && exactControl(e, needle))
    return {result, retry}
  }
}

/**
 * Resolver cascade: UIA semantic match first. Coordinate clicks are only legal
 * when a matching accessibility (or later template) anchor exists.
 */
export function resolveElement(elements: readonly UiElement[], description: string, exactOnly = false): GroundingResolution {
  const needle = description.trim().toLowerCase()
  if (needle.length === 0) {
    return { ok: false, code: 'NO_MATCH', message: 'find_element needs a non-empty description.' }
  }
  // Exact selectors are binding, even when disabled. Do not silently substitute
  // a longer label such as "Save as" for a requested "Save" button.
  const exact = elements.filter(e => exactControl(e, needle))
  const matches = exact.length || exactOnly ? exact : elements.filter(element =>
    [element.name, element.automationId, element.role, element.className].some(value => {
      const text = fold(value)
      const index = text.indexOf(needle)
      if (index < 0) return false
      // A partial label must start a word. "Send" must not click "Resend".
      return index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1]!)
    }))
  if (matches.length === 0) {
    return { ok: false, code: 'NO_MATCH', message: `No UIA element matches "${description}".` }
  }
  // Browser accessibility trees expose both a static label and its input.
  // A label is not an alternative click target when its field is disabled.
  const actionable = matches.filter(element => element.enabled && !element.offscreen &&
    !element.isPassword && hasControlPixel(element.rect) &&
    !(/(?:^|\.)(Text|StaticText)$/iu.test(element.role) && elements.some(field =>
      !field.offscreen && /(?:^|\.)(Edit|ComboBox|Button|CheckBox)$/iu.test(field.role) && fold(field.name) === fold(element.name))))
  const chosen = actionable[0]
  if (chosen === undefined) {
    return { ok: false, code: 'NO_MATCH', message: 'Choose a visible, enabled, non-password control with usable bounds.' }
  }
  if (actionable.length > 1) {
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
