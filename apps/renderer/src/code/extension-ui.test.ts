import { describe, expect, it } from 'vitest'
import type { ExtensionContributions, ExtensionHostStatus, InstalledExtension } from '@openassist/shared-contracts'
import {
  contributedContainers,
  extensionStatus,
  parsePinnedViewKeys,
  paletteExtensionCommands,
  safeKeybindings,
  validateConfigurationValue,
  viewKey,
  viewMenuItems,
  visibleViews,
  whenContext
} from './extension-ui'

const contributions = (overrides: Partial<ExtensionContributions> = {}): ExtensionContributions => ({
  viewsContainers: [{ id: 'demo', title: 'Demo', icon: 'media/icon.svg' }],
  views: [
    { id: 'demo.tree', name: 'Tree', containerId: 'demo', type: 'tree', when: null, icon: null },
    { id: 'demo.onlyTs', name: 'TypeScript only', containerId: 'demo', type: 'tree', when: "resourceExtname == '.ts'", icon: null }
  ],
  commands: [
    { id: 'demo.refresh', title: 'Refresh', category: 'Demo', icon: '$(refresh)' },
    { id: 'demo.hello', title: 'Say Hello', category: 'Demo', icon: null }
  ],
  menus: {
    viewTitle: [{ command: 'demo.refresh', when: 'view == demo.tree', group: 'navigation' }],
    viewItemContext: [{ command: 'demo.hello', when: 'view == demo.tree && viewItem == item', group: 'inline' }],
    commandPalette: [
      { command: 'demo.refresh', when: 'true', group: null },
      { command: 'demo.hello', when: 'false', group: null }
    ]
  },
  configuration: [{ key: 'demo.demo.count', title: null, description: null, type: 'integer', default: 1, enum: [], scope: 'window', minimum: 1, maximum: 5 }],
  keybindings: [
    { command: 'demo.refresh', key: 'ctrl+alt+r', mac: null, when: 'view == demo.tree' },
    { command: 'demo.refresh', key: 'ctrl+shift+p', mac: null, when: null },
    { command: 'demo.hello', key: 'ctrl+alt+h', mac: null, when: null },
    { command: 'demo.hello', key: 'ctrl+alt+h', mac: null, when: null },
    { command: 'demo.missing', key: 'ctrl+alt+m', mac: null, when: null }
  ],
  activationEvents: ['onView:demo.tree'],
  ...overrides
})

const extension = (overrides: Partial<InstalledExtension> = {}): InstalledExtension => ({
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
    webviews: [],
    commands: ['demo.refresh', 'demo.hello'],
    configuration: 1,
    keybindings: 3
  },
  contributions: contributions(),
  capabilities: { supported: ['commands'], unsupported: [], limitations: [] },
  unsupported: [],
  tier: 1,
  permissions: { declared: ['commands', 'views', 'configuration'], approved: ['commands', 'views', 'configuration'] },
  installedAt: 1,
  ...overrides
})

const context = (overrides: Partial<Parameters<typeof whenContext>[0]> = {}) =>
  whenContext({ workspaceFolderCount: 1, workspaceName: 'repo', ...overrides })

describe('contributedContainers', () => {
  it('projects enabled extensions only, gives unique tab ids and sorts pinned first', () => {
    const state = {
      installed: [
        extension({ id: 'zeta.demo', displayName: 'Zeta' }),
        extension({ id: 'alpha.demo', displayName: 'Alpha' }),
        extension({ id: 'off.demo', displayName: 'Off', enabled: false })
      ],
      activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] }
    }
    const containers = contributedContainers(state, ['alpha.demo.demo'])
    expect(containers.map((container) => container.extension.id)).toEqual(['alpha.demo', 'zeta.demo'])
    expect(containers[0]?.tabId).toBe('ext.alpha.demo.demo')
    expect(containers[0]?.pinned).toBe(true)
    expect(containers[1]?.pinned).toBe(false)
    expect(containers[0]?.views.map((view) => view.view.id)).toEqual(['demo.tree', 'demo.onlyTs'])
    expect(contributedContainers(state, ['ext.zeta.demo.demo'])[0]?.extension.id).toBe('zeta.demo')
  })

  it('returns nothing for a null state', () => {
    expect(contributedContainers(null, [])).toEqual([])
  })
})

describe('visibleViews / viewMenuItems', () => {
  const container = contributedContainers({
    installed: [extension()],
    activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] }
  }, [])[0]!

  it('evaluates each view when clause against the real context', () => {
    expect(visibleViews(container, context()).map((view) => view.view.id)).toEqual(['demo.tree'])
    expect(visibleViews(container, context({ resourceExtname: '.ts' })).map((view) => view.view.id)).toEqual(['demo.tree', 'demo.onlyTs'])
  })

  it('filters title and item menus by view/viewItem', () => {
    expect(viewMenuItems(container, 'demo.tree', 'viewTitle', context()).map((item) => item.command)).toEqual(['demo.refresh'])
    expect(viewMenuItems(container, 'other.tree', 'viewTitle', context())).toEqual([])
    expect(viewMenuItems(container, 'demo.tree', 'viewItemContext', context(), 'item').map((item) => item.command)).toEqual(['demo.hello'])
    expect(viewMenuItems(container, 'demo.tree', 'viewItemContext', context(), 'folder')).toEqual([])
  })
})

describe('paletteExtensionCommands', () => {
  it('keeps commands whose palette when is true and hides explicit false', () => {
    const state = {
      installed: [extension()],
      activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] }
    }
    expect(paletteExtensionCommands(state, context()).map((entry) => entry.command.id)).toEqual(['demo.refresh'])
  })

  it('exposes every command when no commandPalette menu is declared', () => {
    const state = {
      installed: [extension({
        contributions: contributions({
          menus: { viewTitle: [], viewItemContext: [], commandPalette: [] }
        })
      })],
      activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] }
    }
    expect(paletteExtensionCommands(state, context()).map((entry) => entry.command.id)).toEqual(['demo.refresh', 'demo.hello'])
  })
})

describe('extensionStatus', () => {
  it('derives disabled and activation-failed from real state', () => {
    const failed: ExtensionHostStatus = {
      state: 'failed',
      extensionId: 'acme.demo',
      commands: [],
      views: [],
      webviews: [],
      activationEvent: null,
      error: 'boom',
      messages: []
    }
    expect(extensionStatus(extension(), null)).toBe('verified-compatible')
    expect(extensionStatus(extension({ compatibility: 'partial', status: 'partially-compatible' }), null)).toBe('partially-compatible')
    expect(extensionStatus(extension({ enabled: false, status: 'disabled' }), failed)).toBe('disabled')
    expect(extensionStatus(extension(), failed)).toBe('activation-failed')
    expect(extensionStatus(extension(), { ...failed, extensionId: 'other' })).toBe('verified-compatible')
  })
})

describe('safeKeybindings', () => {
  it('drops IDE-reserved chords, duplicates and commands the package does not contribute', () => {
    const state = {
      installed: [extension()],
      activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] }
    }
    const bindings = safeKeybindings(state, false)
    expect(bindings.map((binding) => binding.chord)).toEqual(['ctrl+alt+r', 'ctrl+alt+h'])
    expect(bindings[0]?.display).toBe('R')
  })

  it('uses the macOS override when one is declared', () => {
    const state = {
      installed: [extension({
        contributions: contributions({
          keybindings: [{ command: 'demo.refresh', key: 'ctrl+alt+r', mac: 'meta+alt+r', when: null }]
        })
      })],
      activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] }
    }
    expect(safeKeybindings(state, true)[0]?.chord).toBe('meta+alt+r')
    expect(safeKeybindings(state, false)[0]?.chord).toBe('ctrl+alt+r')
  })
})

describe('configuration helpers', () => {
  it('validates declared types, enums and ranges', () => {
    const property = contributions().configuration[0]!
    expect(validateConfigurationValue(property, 3)).toBeNull()
    expect(validateConfigurationValue(property, 4.5)).toMatch(/whole number/u)
    expect(validateConfigurationValue(property, 0)).toMatch(/minimum/u)
    expect(validateConfigurationValue(property, '3')).toMatch(/number/u)
    expect(validateConfigurationValue({ ...property, type: 'enum', enum: ['a'] }, 'b')).toMatch(/listed/u)
  })

  it('parses pinned view keys defensively', () => {
    expect(parsePinnedViewKeys('["a","a",2,""]')).toEqual(['a'])
    expect(parsePinnedViewKeys('not json')).toEqual([])
    expect(parsePinnedViewKeys(['b'])).toEqual(['b'])
    expect(parsePinnedViewKeys(null)).toEqual([])
  })

  it('builds stable keys', () => {
    expect(viewKey('acme.demo', 'demo.tree')).toBe('acme.demo::demo.tree')
  })
})
