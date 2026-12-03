// Pure-logic tests for the Workspaces model (§11.4). Node env, no DOM. Deterministic nowMs.
import { describe, it, expect } from 'vitest'
import {
  WORKSPACE_TINTS, TINT_LABEL, TINT_HEX, workspaceTintVar, RESIDENCY_LABEL, COMPUTER_SCOPE_LABEL,
  PERMISSION_CAPABILITIES, PERMISSION_LABEL, PRESET_ORDER, PRESET_LABEL, PRESET_MATRIX, permissionTone,
  NEVER_ALLOW_NOTE, DEFAULT_PRESET, filterWorkspaces, sortWorkspaces, switchShortcut, MAX_SWITCH_HINTS,
  switcherSubtitle, folderCountLabel, offlineFoldersNote, formatLastActive, WORKSPACE_INSPECTOR_TABS,
  workspaceActivityLine,
  INSPECTOR_TAB_LABEL, newWorkspaceDraft, canCreateWorkspace, T20_TIMELINE, T20_COMPLETE_MS,
  TINT_PREVIEW_BLEND, SWITCHER_EMPTY_HINT, switchAnnouncement, switcherRowAccessibleName,
  overviewRowAccessibleName, WORKSPACE_SWITCHER_WIDTH, OVERVIEW_COMPACT_BELOW,
  planWorkspaceTaskMove, WORKSPACE_HOVER_PREFETCH_MS,
  clampSwitcherFocus, moveSwitcherFocus, switcherKeyDecision, type SwitcherKeyEvent,
  type Workspace,
} from './workspacesModel'

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime()
const DAY = 86_400_000
const HOUR = 3_600_000
const MIN = 60_000
function ws(over: Partial<Workspace> = {}): Workspace {
  return {
    id: 'w1', name: 'Research', tint: 'volt', folderCount: 3, residency: 'on-device',
    defaultAgent: 'Researcher', defaultModel: 'Opus 4.8', computerScope: 'apps',
    runningCount: 0, waitingCount: 0, lastActiveMs: NOW - HOUR, ...over,
  }
}

describe('tints', () => {
  it('lists the eight tints with labels and neutral hexes', () => {
    expect(WORKSPACE_TINTS).toEqual(['slate', 'volt', 'iris', 'signal', 'seal', 'amber', 'coral', 'rose'])
    expect(WORKSPACE_TINTS.every((t) => TINT_LABEL[t] && TINT_HEX[t])).toBe(true)
    // Rose is muted graphite per the neutral identity (no pink accent).
    expect(TINT_HEX.rose).toBe('#858D98')
    expect(workspaceTintVar('signal')).toBe('var(--tint-signal)')
  })
})

describe('vocabulary', () => {
  it('labels residency and computer scope', () => {
    expect(RESIDENCY_LABEL['on-device']).toBe('On-device')
    expect(RESIDENCY_LABEL.hybrid).toBe('Hybrid')
    expect(COMPUTER_SCOPE_LABEL.full).toBe('Full control')
    expect(COMPUTER_SCOPE_LABEL.none).toBe('No computer')
  })
})

describe('permission presets (§11.4 matrix)', () => {
  it('has seven capabilities and three presets in order', () => {
    expect(PERMISSION_CAPABILITIES).toHaveLength(7)
    expect(PRESET_ORDER).toEqual(['careful', 'balanced', 'trusted'])
    expect(DEFAULT_PRESET).toBe('balanced')
    expect(PRESET_LABEL.balanced).toBe('Balanced')
    expect(PERMISSION_LABEL['computer-control']).toBe('Computer control')
  })
  it('reproduces the table cells verbatim', () => {
    expect(PRESET_MATRIX.careful['write-files']).toBe('Ask')
    expect(PRESET_MATRIX.balanced['write-files']).toBe('Allow in chosen folders')
    expect(PRESET_MATRIX.balanced.terminal).toBe('Ask')
    expect(PRESET_MATRIX.trusted.terminal).toBe('Allow inside the sandbox folder')
    expect(PRESET_MATRIX.trusted['computer-control']).toBe('Allowed during runs')
  })
  it('never lets purchases be Allow in any preset', () => {
    for (const p of PRESET_ORDER) expect(PRESET_MATRIX[p].purchases).toBe('Always ask')
    expect(NEVER_ALLOW_NOTE).toContain('never be set to Allow')
  })
  it('derives a colour tone per cell', () => {
    expect(permissionTone('Allow')).toBe('allow')
    expect(permissionTone('Allow in chosen folders')).toBe('allow')
    expect(permissionTone('Ask')).toBe('ask')
    expect(permissionTone('Ask first')).toBe('ask')
    expect(permissionTone('Always ask')).toBe('always-ask')
  })
})

describe('filter + sort', () => {
  const list = [
    ws({ id: 'a', name: 'Research', lastActiveMs: NOW - 2 * HOUR }),
    ws({ id: 'b', name: 'Finance', lastActiveMs: NOW - 10 * MIN }),
    ws({ id: 'c', name: 'Marketing', lastActiveMs: NOW - 3 * DAY }),
  ]
  it('filters by name, case-insensitive', () => {
    expect(filterWorkspaces(list, 'fin').map((w) => w.id)).toEqual(['b'])
    expect(filterWorkspaces(list, '  RESEARCH ').map((w) => w.id)).toEqual(['a'])
    expect(filterWorkspaces(list, '')).toBe(list)
  })
  it('sorts most-recently-active first', () => {
    expect(sortWorkspaces(list).map((w) => w.id)).toEqual(['b', 'a', 'c'])
  })
})

describe('switch hints', () => {
  it('assigns Ctrl+Shift+1..8 to the first eight rows only', () => {
    expect(switchShortcut(0)).toBe('Ctrl+Shift+1')
    expect(switchShortcut(7)).toBe('Ctrl+Shift+8')
    expect(switchShortcut(8)).toBeNull()
    expect(switchShortcut(-1)).toBeNull()
    expect(MAX_SWITCH_HINTS).toBe(8)
  })
})

describe('subtitles + offline note', () => {
  it('builds the switcher second line', () => {
    expect(switcherSubtitle(ws({ folderCount: 3, residency: 'hybrid', lastActiveMs: NOW - 2 * HOUR }), NOW))
      .toBe('3 folders · Hybrid · 2h ago')
  })
  it('pluralises the folder count', () => {
    expect(folderCountLabel(1)).toBe('1 folder')
    expect(folderCountLabel(0)).toBe('0 folders')
    expect(folderCountLabel(4)).toBe('4 folders')
  })
  it('reports offline folders only when some are offline', () => {
    expect(offlineFoldersNote(ws())).toBeNull()
    expect(offlineFoldersNote(ws({ offlineFolderCount: 0 }))).toBeNull()
    expect(offlineFoldersNote(ws({ offlineFolderCount: 1 }))).toBe('1 folder offline')
    expect(offlineFoldersNote(ws({ offlineFolderCount: 2 }))).toBe('2 folders offline')
  })
  it('builds the clock-free §12.2 workspace activity line (running · waiting), Idle when neither', () => {
    expect(workspaceActivityLine(ws({ runningCount: 2, waitingCount: 1 }))).toBe('2 running · 1 waiting')
    expect(workspaceActivityLine(ws({ runningCount: 3, waitingCount: 0 }))).toBe('3 running')
    expect(workspaceActivityLine(ws({ runningCount: 0, waitingCount: 4 }))).toBe('4 waiting')
    expect(workspaceActivityLine(ws({ runningCount: 0, waitingCount: 0 }))).toBe('Idle')
  })
})

describe('formatLastActive', () => {
  it('renders the relative ladder then the ISO date', () => {
    expect(formatLastActive(NOW + MIN, NOW)).toBe('active soon')
    expect(formatLastActive(NOW - 30_000, NOW)).toBe('active just now')
    expect(formatLastActive(NOW - 5 * MIN, NOW)).toBe('5m ago')
    expect(formatLastActive(NOW - 3 * HOUR, NOW)).toBe('3h ago')
    expect(formatLastActive(NOW - 2 * DAY, NOW)).toBe('2d ago')
    expect(formatLastActive(new Date(2026, 0, 9, 8, 0, 0).getTime(), NOW)).toBe('2026-01-09')
  })
})

describe('inspector tabs + new-workspace draft', () => {
  it('orders the six inspector tabs with labels', () => {
    expect(WORKSPACE_INSPECTOR_TABS).toEqual(['general', 'folders', 'apps', 'permissions', 'defaults', 'danger'])
    expect(INSPECTOR_TAB_LABEL.danger).toBe('Danger')
  })
  it('starts a draft and gates Create on a non-empty name', () => {
    const d = newWorkspaceDraft()
    expect(d).toMatchObject({ name: '', tint: 'slate', preset: 'balanced', folders: [] })
    expect(canCreateWorkspace(d)).toBe(false)
    expect(canCreateWorkspace({ name: '   ' })).toBe(false)
    expect(canCreateWorkspace({ name: 'Finance' })).toBe(true)
  })
})

describe('T20 choreography + copy', () => {
  it('encodes the full timeline ending at the complete beat', () => {
    expect(T20_TIMELINE.length).toBeGreaterThanOrEqual(6)
    expect(T20_TIMELINE[0]!.atMs).toBe(0)
    expect(T20_TIMELINE.some((s) => s.durationMs === 900)).toBe(true)
    expect(T20_COMPLETE_MS).toBe(520)
    expect(TINT_PREVIEW_BLEND).toBeCloseTo(0.3)
    expect(WORKSPACE_SWITCHER_WIDTH).toBe(560)
    expect(OVERVIEW_COMPACT_BELOW).toBe(1280)
  })
  it('announces switches and names rows without relying on tint', () => {
    expect(SWITCHER_EMPTY_HINT).toContain('separate')
    expect(switchAnnouncement(ws({ name: 'Finance' }))).toBe('Switched to Finance workspace')
    const name = switcherRowAccessibleName(ws({ name: 'Research', runningCount: 2, waitingCount: 1, offlineFolderCount: 1 }), NOW)
    expect(name).toContain('Research')
    expect(name).toContain('2 running')
    expect(name).toContain('1 need you')
    expect(name).toContain('1 folder offline')
    const ov = overviewRowAccessibleName(ws({ name: 'Finance', runningCount: 1 }), NOW)
    expect(ov).toContain('Finance')
    expect(ov).toContain('1 running')
  })
})

describe('planWorkspaceTaskMove (§11.4 pt6) + hover prefetch (pt18)', () => {
  it('is a no-op when the target is the source workspace', () => {
    expect(planWorkspaceTaskMove({ fromWorkspaceId: 'w1', toWorkspaceId: 'w1', isRunning: false })).toBe('noop')
    expect(planWorkspaceTaskMove({ fromWorkspaceId: 'w1', toWorkspaceId: 'w1', isRunning: true })).toBe('noop')
  })
  it('confirms first when a running task is dropped on a different workspace', () => {
    expect(planWorkspaceTaskMove({ fromWorkspaceId: 'w1', toWorkspaceId: 'w2', isRunning: true })).toBe('confirm')
  })
  it('moves immediately when an idle task is dropped on a different workspace', () => {
    expect(planWorkspaceTaskMove({ fromWorkspaceId: 'w1', toWorkspaceId: 'w2', isRunning: false })).toBe('move')
  })
  it('pre-fetches after the §11.4 pt18 hover dwell', () => {
    expect(WORKSPACE_HOVER_PREFETCH_MS).toBe(150)
  })
})

describe('switcher combobox keyboard (§11.4 pt9/pt14)', () => {
  const key = (over: Partial<SwitcherKeyEvent>): SwitcherKeyEvent => ({ key: 'x', ...over })
  it('clamps the focus into the shown-list bounds; empty list pins to 0', () => {
    expect(clampSwitcherFocus(5, 3)).toBe(2)
    expect(clampSwitcherFocus(-2, 3)).toBe(0)
    expect(clampSwitcherFocus(1, 3)).toBe(1)
    expect(clampSwitcherFocus(4, 0)).toBe(0)
  })
  it('moves focus clamped at both ends, never wrapping', () => {
    expect(moveSwitcherFocus(0, -1, 3)).toBe(0)   // already at top → stays
    expect(moveSwitcherFocus(2, 1, 3)).toBe(2)    // already at bottom → stays
    expect(moveSwitcherFocus(0, 1, 3)).toBe(1)
    expect(moveSwitcherFocus(2, -1, 3)).toBe(1)
    expect(moveSwitcherFocus(0, 1, 0)).toBe(0)    // empty list
  })
  it('resolves Ctrl/Cmd+Shift+1..8 to a direct FULL-list switch, checked before the arrows', () => {
    expect(switcherKeyDecision(key({ key: '3', ctrlKey: true, shiftKey: true }), 0, 5)).toEqual({ kind: 'switch', fullIndex: 2 })
    expect(switcherKeyDecision(key({ key: '1', metaKey: true, shiftKey: true }), 0, 5)).toEqual({ kind: 'switch', fullIndex: 0 })
    expect(switcherKeyDecision(key({ key: '8', ctrlKey: true, shiftKey: true }), 0, 5)).toEqual({ kind: 'switch', fullIndex: 7 })
  })
  it('does not claim the chord without both modifiers, or outside 1..8', () => {
    expect(switcherKeyDecision(key({ key: '3', ctrlKey: true }), 0, 5)).toBeNull()          // no Shift
    expect(switcherKeyDecision(key({ key: '3', shiftKey: true }), 0, 5)).toBeNull()         // no Ctrl/Cmd
    expect(switcherKeyDecision(key({ key: '9', ctrlKey: true, shiftKey: true }), 0, 5)).toBeNull()
    expect(switcherKeyDecision(key({ key: '0', ctrlKey: true, shiftKey: true }), 0, 5)).toBeNull()
  })
  it('maps arrows to a clamped move, Enter to confirm the clamped focus, Escape to close', () => {
    expect(switcherKeyDecision(key({ key: 'ArrowDown' }), 0, 3)).toEqual({ kind: 'move', focus: 1 })
    expect(switcherKeyDecision(key({ key: 'ArrowUp' }), 0, 3)).toEqual({ kind: 'move', focus: 0 })
    expect(switcherKeyDecision(key({ key: 'Enter' }), 5, 3)).toEqual({ kind: 'confirm', shownIndex: 2 })
    expect(switcherKeyDecision(key({ key: 'Escape' }), 0, 3)).toEqual({ kind: 'close' })
  })
  it('returns null for anything else, so the key reaches the filter field', () => {
    expect(switcherKeyDecision(key({ key: 'a' }), 0, 3)).toBeNull()
    expect(switcherKeyDecision(key({ key: 'Tab' }), 0, 3)).toBeNull()
    expect(switcherKeyDecision(key({ key: ' ' }), 0, 3)).toBeNull()
  })
})


