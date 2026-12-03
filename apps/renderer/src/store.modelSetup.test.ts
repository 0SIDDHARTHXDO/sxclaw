/**
 * The shared model-setup surface.
 *
 * Every "Set up a model" affordance (Agent status card, composer chip, CODE dock
 * hint, in-editor agent hint) raises the SAME flag. Before this, only one of the
 * four was a control at all and the panel it targeted could be collapsed, which is
 * why clicking it on a fresh install did nothing. This pins the wiring those four
 * call sites depend on.
 */
import { afterEach, expect, test, vi } from 'vitest'
import { useShellStore } from './store'

afterEach(() => {
  useShellStore.setState({ modelSetupOpen: false })
  vi.unstubAllGlobals()
})

test('openModelSetup raises the one dialog and close hides it', () => {
  expect(useShellStore.getState().modelSetupOpen).toBe(false)
  useShellStore.getState().openModelSetup()
  expect(useShellStore.getState().modelSetupOpen).toBe(true)
  useShellStore.getState().closeModelSetup()
  expect(useShellStore.getState().modelSetupOpen).toBe(false)
})

test('raising setup does not move the user out of the section they are in', () => {
  useShellStore.setState({ primarySection: 'code', rightTab: 'runs', rightPanelCollapsed: true })
  useShellStore.getState().openModelSetup()
  const state = useShellStore.getState()
  // The dialog is mounted above every section, so a CODE user stays in CODE — the
  // old behaviour (switch the right panel tab) was invisible there.
  expect(state.primarySection).toBe('code')
  expect(state.rightTab).toBe('runs')
  expect(state.rightPanelCollapsed).toBe(true)
  expect(state.modelSetupOpen).toBe(true)
})
