import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ExtensionHostStatus, ExtensionTree, InstalledExtension } from '@openassist/shared-contracts'

/**
 * A newer tree-change event must never be swallowed by an in-flight refresh.
 *
 * Session F regression: saving two contributed settings in quick succession emits
 * two provider refreshes. When the second arrived while the first `getTree` was
 * still pending it was coalesced into the older load, so the UI could settle on
 * rows computed from the previous values.
 */

let getTree: ReturnType<typeof vi.fn>
let useExtensionTreeStore: typeof import('./extension-tree-store')['useExtensionTreeStore']
let useExtensionsStore: typeof import('./extensions-store')['useExtensionsStore']

const extension = {
  id: 'acme.demo',
  version: '1.0.0',
  source: 'vsix',
  enabled: true,
  displayName: 'Demo',
  description: null,
  compatibility: 'compatible',
  status: 'verified-compatible',
  active: {
    languages: [],
    snippets: 0,
    themes: [],
    grammars: [],
    views: ['demo.tree'],
    commands: [],
    configuration: 1,
    keybindings: 0
  },
  contributions: {
    viewsContainers: [],
    views: [],
    commands: [],
    menus: { viewTitle: [], viewItemContext: [], commandPalette: [] },
    configuration: [],
    keybindings: [],
    activationEvents: []
  },
  unsupported: [],
  tier: 1,
  permissions: { declared: ['views'], approved: ['views'] },
  installedAt: 1
} as unknown as InstalledExtension

const tree = (label: string): ExtensionTree => ({
  id: extension.id,
  viewId: 'demo.tree',
  generation: 1,
  nodes: [{
    handle: 1,
    id: 'root',
    label,
    description: null,
    tooltip: null,
    collapsibleState: 0,
    icon: null,
    contextValue: null,
    command: null
  }]
})

beforeAll(async () => {
  const storage = new Map<string, string>()
  getTree = vi.fn()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
      removeItem: (key: string) => { storage.delete(key) }
    },
    desktopApi: {
      extensions: { getTree, onTreeEvent: () => () => undefined },
      codefs: {}
    },
    setTimeout,
    clearTimeout
  })
  ;({ useExtensionTreeStore } = await import('./extension-tree-store'))
  ;({ useExtensionsStore } = await import('./extensions-store'))
})

describe('extension tree refresh queue', () => {
  it('loads again when a newer change arrives during an in-flight refresh', async () => {
    useExtensionsStore.setState({
      state: { installed: [extension], activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] } },
      ensureHost: async () => ({
        state: 'running',
        extensionId: extension.id,
        commands: [],
        views: [{ id: 'demo.tree', extensionId: extension.id }],
        webviews: [],
        activationEvent: 'onView:demo.tree',
        error: null,
        messages: []
      } satisfies ExtensionHostStatus)
    })
    useExtensionTreeStore.getState().resetAll()

    let releaseFirst: (value: { ok: true; data: ExtensionTree }) => void = () => undefined
    getTree
      .mockImplementationOnce(() => new Promise((resolve) => { releaseFirst = resolve }))
      .mockImplementationOnce(async () => ({ ok: true, data: tree('Item A (alpha)') }))

    const first = useExtensionTreeStore.getState().refresh(extension.id, 'demo.tree')
    // Let the first refresh reach its provider round-trip, then deliver the newer
    // provider change while that getTree is still outstanding. It must queue a new
    // load rather than resolve against it.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const second = useExtensionTreeStore.getState().refresh(extension.id, 'demo.tree')
    expect(getTree).toHaveBeenCalledTimes(1)

    releaseFirst({ ok: true, data: tree('Node A (alpha)') })
    await Promise.all([first, second])

    expect(getTree).toHaveBeenCalledTimes(2)
    const state = useExtensionTreeStore.getState().views['acme.demo::demo.tree']
    expect(state?.nodes[1]?.label).toBe('Item A (alpha)')
  })
})
