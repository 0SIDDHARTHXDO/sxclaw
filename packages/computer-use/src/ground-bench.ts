/**
 * Grounding benchmark harness (Phase 7). Measures the resolver cascade
 * (UIA → template anchors) against a labelled corpus. SXCLAW-GROUND numbers
 * are only honest when they come from this harness — it reports semantic
 * accuracy and median centroid error in pixels, and refuses to print a
 * summary on an empty corpus instead of reporting a fake 100%.
 */

import { centroid } from './coordinates'
import type { Point, UiElement } from './types'
import { resolveElement, type GroundingResolution } from './grounding'
import type { TemplateAnchorStore, TemplateEnv } from './som'

export interface GoldenFrameCase {
  readonly frameId: string
  readonly description: string
  readonly exe: string
  readonly expectedElementId: string
  /** Elements visible in the frame at capture time. */
  readonly elements: readonly UiElement[]
}

export interface GroundCaseResult {
  readonly frameId: string
  readonly passed: boolean
  readonly method: 'uia' | 'template' | null
  readonly centroidErrorPx: number | null
  readonly note: string
}

export interface GroundBenchSummary {
  readonly cases: number
  readonly semanticAccuracy: number
  readonly medianCentroidErrorPx: number | null
  readonly byMethod: { readonly uia: number; readonly template: number; readonly failed: number }
}

export async function runGroundBench(
  corpus: readonly GoldenFrameCase[],
  templates: TemplateAnchorStore | null,
  templateEnv: TemplateEnv | null
): Promise<GroundBenchSummary> {
  const results = corpus.map((testCase) => evaluateCase(testCase, templates, templateEnv))
  const passed = results.filter((result) => result.passed)
  const errors = passed
    .map((result) => result.centroidErrorPx)
    .filter((value): value is number => value !== null)
    .sort((left, right) => left - right)
  return {
    cases: results.length,
    semanticAccuracy: results.length === 0 ? 0 : passed.length / results.length,
    medianCentroidErrorPx: errors.length === 0 ? null : errors[Math.floor(errors.length / 2)] ?? null,
    byMethod: {
      uia: results.filter((result) => result.method === 'uia').length,
      template: results.filter((result) => result.method === 'template').length,
      failed: results.filter((result) => !result.passed).length
    }
  }
}

function evaluateCase(
  testCase: GoldenFrameCase,
  templates: TemplateAnchorStore | null,
  templateEnv: TemplateEnv | null
): GroundCaseResult {
  let resolution: GroundingResolution = resolveElement(testCase.elements, testCase.description)
  let method: 'uia' | 'template' | null = resolution.ok ? 'uia' : null

  if (!resolution.ok && templates !== null && templateEnv !== null) {
    const template = templates.resolve(testCase.exe, testCase.description, templateEnv)
    if (template.ok) {
      const expected = testCase.elements.find((element) => element.id === testCase.expectedElementId)
      method = 'template'
      const error = expected === undefined ? null : distance(template.point, centroid(expected.rect))
      return {
        frameId: testCase.frameId,
        passed: expected !== undefined && error !== null && error <= 6,
        method,
        centroidErrorPx: error,
        note: `template anchor ${template.anchor.id}`
      }
    }
    method = null
  }

  if (!resolution.ok) {
    return {
      frameId: testCase.frameId,
      passed: false,
      method: null,
      centroidErrorPx: null,
      note: resolution.ok ? '' : resolution.message
    }
  }
  if (resolution.element.id !== testCase.expectedElementId) {
    return {
      frameId: testCase.frameId,
      passed: false,
      method,
      centroidErrorPx: null,
      note: `resolved wrong element (${resolution.element.id} != ${testCase.expectedElementId})`
    }
  }
  const expected = testCase.elements.find((element) => element.id === testCase.expectedElementId)
  const error = expected === undefined ? null : distance(resolution.point, centroid(expected.rect))
  return {
    frameId: testCase.frameId,
    passed: true,
    method,
    centroidErrorPx: error,
    note: `matched ${resolution.element.id}`
  }
}

function distance(left: Point, right: Point): number {
  return Math.round(Math.hypot(left.x - right.x, left.y - right.y))
}

/** Produce golden cases from live UIA snapshots (corpus-building helper). */
export function goldenCaseFromSnapshot(frameId: string, description: string, expected: UiElement, elements: readonly UiElement[]): GoldenFrameCase {
  return { frameId, description, exe: expected.exe, expectedElementId: expected.id, elements }
}
