import { describe, expect, it } from 'vitest'
import {
  MAX_WORKSPACE_NAME_PX,
  WORKSPACE_TINTS,
  workspaceSpineNameVisible,
  workspaceTintVar,
  workspaceTriggerLabel,
  workspaceTriggerVisual,
  type Workspace,
} from './workspaceSelectorModel'

const ws: Workspace = { id: 'w1', name: 'Research', tint: 'iris' }

describe('tints', () => {
  it('exposes the eight tints (§5.1)', () => {
    expect(WORKSPACE_TINTS).toEqual(['slate', 'volt', 'iris', 'signal', 'seal', 'amber', 'coral', 'rose'])
  })
  it('resolves to the token layer', () => {
    expect(workspaceTintVar('iris')).toBe('var(--tint-iris)')
  })
})

describe('trigger visual', () => {
  it('prefers loading over open over hover', () => {
    expect(workspaceTriggerVisual({ loading: true, open: true, hover: true }).state).toBe('loading')
    expect(workspaceTriggerVisual({ open: true, hover: true }).state).toBe('open')
    expect(workspaceTriggerVisual({ hover: true }).state).toBe('hover')
    expect(workspaceTriggerVisual({}).state).toBe('default')
  })
  it('carries the offline warning independent of state', () => {
    expect(workspaceTriggerVisual({ open: true, foldersOffline: true }).warning).toBe(true)
    expect(workspaceTriggerVisual({}).warning).toBe(false)
  })
})

describe('spine + label', () => {
  it('hides the spine name below 1440 px', () => {
    expect(workspaceSpineNameVisible(1440)).toBe(true)
    expect(workspaceSpineNameVisible(1439)).toBe(false)
  })
  it('exposes the 200 px name cap', () => {
    expect(MAX_WORKSPACE_NAME_PX).toBe(200)
  })
  it('labels the trigger, noting offline folders', () => {
    expect(workspaceTriggerLabel(ws)).toBe('Workspace: Research.')
    expect(workspaceTriggerLabel({ ...ws, foldersOffline: true })).toBe(
      'Workspace: Research. Some folders are offline.',
    )
  })
})
