// Step Track tree navigation (PRD §10.13 keyboard / §10.14 "the Step Track is an ARIA `tree`: steps
// are tree items, actions are nested tree items. Arrow keys follow the ARIA tree pattern."). Pure +
// DOM-free (renderer node vitest env): missionModel.missionHotkey resolves the INTENT ('next-step',
// 'next-action', 'jump-live'); THIS module resolves the TARGET NODE and the expand/collapse those
// intents imply, plus the ARIA arrow pattern (Up/Down through visible nodes, Right/Left expand /
// collapse or step in / out) that missionHotkey deliberately does not claim, and Enter expand /
// collapse. Returns node ids / discriminated results / enums, never localized copy, so StepTrack.tsx
// owns wording (no new user-facing string; no en+hi keys owed). Deterministic — no Date.now /
// Math.random; the caller adapts RunStore step + action state into StepTreeStep[].

/** One step in the track and the action node ids nested under it (§10.3 / §10.14 tree items). */
export interface StepTreeStep {
  id: string
  /** Focusable action node ids under this step, in display order. */
  actionIds: readonly string[]
  /** Whether the step is expanded (its actions are visible tree nodes). */
  expanded: boolean
  /** The active / live step — the target of Jump to live (§10.13 L). */
  live?: boolean
}

export type StepTreeNodeKind = 'step' | 'action'
/** A focusable tree node: a step (aria-level 1) or one of its actions (aria-level 2), visible order. */
export interface StepTreeNode {
  id: string
  kind: StepTreeNodeKind
  /** Owning step id (a step node owns itself). */
  stepId: string
  /** 0-based index of the owning step. */
  stepIndex: number
  /** A step with >= 1 action can expand / collapse; always false for an action node. */
  hasChildren: boolean
  /** Step expand state; always false for an action node. */
  expanded: boolean
  /** ARIA aria-level: 1 for steps, 2 for actions (§10.14). */
  level: 1 | 2
  /** Whether the owning step is the live step. */
  live: boolean
}

/** The visible tree nodes in display order: every step, then the actions of each EXPANDED step. */
export function visibleStepTreeNodes(steps: readonly StepTreeStep[]): StepTreeNode[] {
  const out: StepTreeNode[] = []
  steps.forEach((step, stepIndex) => {
    const hasChildren = step.actionIds.length > 0
    const live = step.live === true
    out.push({ id: step.id, kind: 'step', stepId: step.id, stepIndex, hasChildren, expanded: step.expanded, level: 1, live })
    if (step.expanded) {
      for (const actionId of step.actionIds) {
        out.push({ id: actionId, kind: 'action', stepId: step.id, stepIndex, hasChildren: false, expanded: false, level: 2, live })
      }
    }
  })
  return out
}

/** The index of the step that owns `nodeId` (its own id, or one of its action ids), or -1. */
export function stepIndexOfNode(steps: readonly StepTreeStep[], nodeId: string): number {
  return steps.findIndex((s) => s.id === nodeId || s.actionIds.includes(nodeId))
}

/**
 * J / K (§10.13 "Next and previous step"): move focus to the adjacent STEP by owning-step index,
 * clamped. From an action the owning step is the anchor, so J / K stay a coarse step-to-step jump
 * (the finer action -> parent move is ArrowLeft / ArrowUp). From null: first (down) or last (up).
 * Null only when there are no steps.
 */
export function moveStepFocus(steps: readonly StepTreeStep[], currentId: string | null, dir: 1 | -1): string | null {
  if (steps.length === 0) return null
  const edge = dir === 1 ? steps[0]! : steps[steps.length - 1]!
  if (currentId === null) return edge.id
  const cur = stepIndexOfNode(steps, currentId)
  if (cur === -1) return edge.id
  const next = Math.max(0, Math.min(steps.length - 1, cur + dir))
  return steps[next]!.id
}

/**
 * Shift+J / Shift+K (§10.13 "Next and previous action"): move focus to the next / previous ACTION
 * node, in visible order (actions only exist under an expanded step). From a step node its first
 * following / preceding action is the target. Returns null when there is no such action in that
 * direction — an action in a collapsed step is not focusable, so the caller keeps the current focus.
 */
export function moveActionFocus(steps: readonly StepTreeStep[], currentId: string | null, dir: 1 | -1): string | null {
  const nodes = visibleStepTreeNodes(steps)
  const actionPos = nodes.map((n, i) => (n.kind === 'action' ? i : -1)).filter((i) => i >= 0)
  if (actionPos.length === 0) return null
  const firstId = nodes[actionPos[0]!]!.id
  const lastId = nodes[actionPos[actionPos.length - 1]!]!.id
  if (currentId === null) return dir === 1 ? firstId : lastId
  const pos = nodes.findIndex((n) => n.id === currentId)
  if (pos === -1) return dir === 1 ? firstId : lastId
  const target = dir === 1 ? actionPos.find((p) => p > pos) : [...actionPos].reverse().find((p) => p < pos)
  return target === undefined ? null : nodes[target]!.id
}

export type StepEnterAction = 'expand' | 'collapse' | null
/** Enter on a focused node (§10.13): collapse / expand a step with children; nothing on a leaf/action. */
export function stepEnterAction(steps: readonly StepTreeStep[], focusedId: string | null): StepEnterAction {
  if (focusedId === null) return null
  const step = steps.find((s) => s.id === focusedId)
  if (!step || step.actionIds.length === 0) return null
  return step.expanded ? 'collapse' : 'expand'
}

/** Toggle a step's presence in the caller's expanded-id set (feeds Enter / ArrowRight / ArrowLeft). */
export function toggleStepExpanded(expandedIds: readonly string[], stepId: string): string[] {
  return expandedIds.includes(stepId) ? expandedIds.filter((id) => id !== stepId) : [...expandedIds, stepId]
}

/** L (§10.13): the id of the live step to focus / scroll to, or null when no step is live. */
export function liveStepId(steps: readonly StepTreeStep[]): string | null {
  return steps.find((s) => s.live === true)?.id ?? null
}

export type StepTreeArrow = 'up' | 'down' | 'left' | 'right'
export type StepTreeArrowResult =
  | { type: 'focus'; id: string }
  | { type: 'expand'; stepId: string }
  | { type: 'collapse'; stepId: string }
  | null

/**
 * Resolve an arrow key per the ARIA tree pattern (§10.14). Up / Down step through the visible nodes;
 * Right expands a collapsed step, or on an already-expanded step moves focus into its first action;
 * Left collapses an expanded step, or on an action moves focus to its parent step. Null when the key
 * does nothing at the current node. From null focus, Up / Down enter the tree at the last / first node.
 */
export function stepTreeArrow(
  steps: readonly StepTreeStep[], currentId: string | null, arrow: StepTreeArrow,
): StepTreeArrowResult {
  const nodes = visibleStepTreeNodes(steps)
  if (nodes.length === 0) return null
  if (currentId === null) {
    if (arrow === 'down') return { type: 'focus', id: nodes[0]!.id }
    if (arrow === 'up') return { type: 'focus', id: nodes[nodes.length - 1]!.id }
    return null
  }
  const pos = nodes.findIndex((n) => n.id === currentId)
  if (pos === -1) return arrow === 'down' || arrow === 'up' ? { type: 'focus', id: nodes[0]!.id } : null
  const node = nodes[pos]!
  switch (arrow) {
    case 'down': return pos < nodes.length - 1 ? { type: 'focus', id: nodes[pos + 1]!.id } : null
    case 'up': return pos > 0 ? { type: 'focus', id: nodes[pos - 1]!.id } : null
    case 'right': {
      if (node.kind !== 'step' || !node.hasChildren) return null
      if (!node.expanded) return { type: 'expand', stepId: node.stepId }
      const child = nodes[pos + 1]
      return child && child.kind === 'action' ? { type: 'focus', id: child.id } : null
    }
    case 'left': {
      if (node.kind === 'action') return { type: 'focus', id: node.stepId }
      if (node.kind === 'step' && node.hasChildren && node.expanded) return { type: 'collapse', stepId: node.stepId }
      return null
    }
  }
}
