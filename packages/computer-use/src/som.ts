import { centroid, hasControlPixel } from './coordinates'
import type { Point, Rect, UiElement } from './types'

export interface SomMark {
  readonly index: number
  readonly element: UiElement
  readonly point: Point
  readonly actionability: number
  readonly stability: number
}

export interface SomAnnotation {
  readonly marks: readonly SomMark[]
  readonly legend: string
}

const MAX_MARKS = 25
const MIN_ACTIONABILITY = 0.6

/**
 * Set-of-Mark annotator (Phase 7). Numbers the actionable UIA elements so the
 * model selects an index instead of regressing coordinates. Actionability
 * carries an animation/stability term; only confident, actionable elements
 * get marks.
 */
export function annotateSom(elements: readonly UiElement[]): SomAnnotation {
  const candidates = elements
    .map((element) => ({ element, actionability: actionabilityOf(element), stability: stabilityOf(element) }))
    .filter((candidate) => candidate.actionability >= MIN_ACTIONABILITY)
    .sort((left, right) => right.actionability - left.actionability)
    .slice(0, MAX_MARKS)

  const marks: SomMark[] = candidates.map((candidate, index) => ({
    index,
    element: candidate.element,
    point: centroid(candidate.element.rect),
    actionability: candidate.actionability,
    stability: candidate.stability
  }))

  const legend = marks
    .map((mark) => `[${mark.index}] ${mark.element.role} "${mark.element.name}" (${Math.round(mark.actionability * 100)}% actionable, ${Math.round(mark.stability * 100)}% stable)`)
    .join('\n')

  return { marks, legend }
}

/** Map a model-selected index back to its element. Refuses unknown indices. */
export function resolveSomIndex(annotation: SomAnnotation, index: number): { ok: true; mark: SomMark } | { ok: false; message: string } {
  const mark = annotation.marks.find((candidate) => candidate.index === index)
  if (mark === undefined) {
    return { ok: false, message: `No mark #${index} in the current annotation. Pick an index from the legend.` }
  }
  if (!mark.element.enabled || mark.element.offscreen) {
    return { ok: false, message: `Mark #${index} is no longer actionable.` }
  }
  return { ok: true, mark }
}

function actionabilityOf(element: UiElement): number {
  if (element.offscreen || !hasControlPixel(element.rect)) return 0
  if (!element.enabled) return 0.1
  if (element.isPassword) return 0
  if (element.name.trim().length > 0) return 0.9
  if (element.automationId.length > 0) return 0.7
  return 0.5
}

function stabilityOf(element: UiElement): number {
  if (element.automationId.length > 0) return 1
  if (element.className.length > 0) return 0.7
  if (element.name.trim().length > 0) return 0.5
  return 0.3
}

export interface TemplateAnchor {
  readonly id: string
  readonly exe: string
  readonly description: string
  readonly rect: Rect
  readonly themeKey: string
  readonly dpiScale: number
  readonly createdAt: number
}

export interface TemplateEnv {
  readonly themeKey: string
  readonly dpiScale: number
}

export type TemplateResolution =
  | { readonly ok: true; readonly point: Point; readonly anchor: TemplateAnchor }
  | { readonly ok: false; readonly code: 'NO_MATCH' | 'STALE_ENV'; readonly message: string }

/**
 * Template anchor store (Phase 7). Per-app atlas of captured control rects.
 * Anchors auto-invalidate when the theme key or DPI scale changes — a stale
 * template must never answer a coordinate query.
 */
export class TemplateAnchorStore {
  readonly #anchors = new Map<string, TemplateAnchor>()
  #nextId = 1

  put(anchor: Omit<TemplateAnchor, 'id' | 'createdAt'> & { id?: string }): TemplateAnchor {
    const id = anchor.id ?? `anchor-${this.#nextId++}`
    const full: TemplateAnchor = { ...anchor, id, createdAt: Date.now() }
    this.#anchors.set(id, full)
    return full
  }

  list(exe?: string): readonly TemplateAnchor[] {
    return [...this.#anchors.values()].filter((anchor) => exe === undefined || anchor.exe === exe)
  }

  invalidate(exe?: string): number {
    let removed = 0
    for (const [id, anchor] of this.#anchors) {
      if (exe === undefined || anchor.exe === exe) {
        this.#anchors.delete(id)
        removed += 1
      }
    }
    return removed
  }

  resolve(exe: string, description: string, env: TemplateEnv): TemplateResolution {
    const needle = description.trim().toLowerCase()
    if (needle.length === 0) {
      return { ok: false, code: 'NO_MATCH', message: 'Template resolution needs a non-empty description.' }
    }
    for (const anchor of this.#anchors.values()) {
      if (anchor.exe !== exe || !hasControlPixel(anchor.rect)) continue
      if (!anchor.description.toLowerCase().includes(needle) && !needle.includes(anchor.description.toLowerCase())) continue
      if (anchor.themeKey !== env.themeKey || anchor.dpiScale !== env.dpiScale) {
        this.#anchors.delete(anchor.id)
        return {
          ok: false,
          code: 'STALE_ENV',
          message: `Template anchor for "${anchor.description}" invalidated (theme or DPI changed). Re-capture required.`
        }
      }
      return { ok: true, point: centroid(anchor.rect), anchor }
    }
    return { ok: false, code: 'NO_MATCH', message: `No template anchor matches "${description}" for ${exe}.` }
  }
}
