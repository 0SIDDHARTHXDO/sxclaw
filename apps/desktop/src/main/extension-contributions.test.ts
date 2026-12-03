import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { hasActivatableContributions, parseContributions, resolvePackageIcon } from './extension-contributions'

const directories: string[] = []
afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true })
})

const packageDir = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-contrib-'))
  directories.push(directory)
  mkdirSync(join(directory, 'media'), { recursive: true })
  writeFileSync(join(directory, 'media', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8')
  return directory
}

const base = (overrides: Record<string, unknown> = {}) => ({
  extensionId: 'acme.demo',
  publisher: 'acme',
  name: 'demo',
  packageDir: packageDir(),
  contributes: {},
  activationEvents: [],
  engines: undefined,
  ...overrides
})

describe('parseContributions', () => {
  it('validates containers, views, commands, menus, settings and keybindings', () => {
    const parsed = parseContributions(base({
      contributes: {
        viewsContainers: { activitybar: [{ id: 'demo', title: 'Demo', icon: 'media/icon.svg' }] },
        views: { demo: [{ id: 'demo.tree', name: 'Tree', when: "view == 'demo.tree'" }] },
        commands: [
          { command: 'demo.refresh', title: 'Refresh', icon: '$(refresh)' },
          { command: 'demo.greet', title: 'Greet', category: 'Demo' }
        ],
        menus: {
          'view/title': [{ command: 'demo.refresh', when: 'view == demo.tree', group: 'navigation' }],
          'view/item/context': [{ command: 'demo.greet', when: 'viewItem == item' }],
          commandPalette: [{ command: 'demo.greet', when: 'true' }]
        },
        configuration: {
          properties: {
            'demo.flag': { type: 'boolean', default: true, description: 'Flag' },
            'demo.mode': { type: 'string', enum: ['a', 'b'], default: 'b' },
            'demo.count': { type: 'integer', default: 4, minimum: 1, maximum: 10 }
          }
        },
        keybindings: [{ command: 'demo.refresh', key: 'ctrl+alt+r', when: 'view == demo.tree' }]
      },
      activationEvents: ['onView:demo.tree', 'onCommand:demo.refresh']
    }))
    expect(parsed.unsupported).toEqual([])
    expect(parsed.contributions.viewsContainers).toEqual([{ id: 'demo', title: 'Demo', icon: 'media/icon.svg' }])
    expect(parsed.contributions.views[0]).toMatchObject({ id: 'demo.tree', containerId: 'demo' })
    expect(parsed.contributions.commands.map((command) => command.id)).toEqual(['demo.refresh', 'demo.greet'])
    expect(parsed.contributions.menus.viewTitle[0]?.command).toBe('demo.refresh')
    expect(parsed.contributions.configuration.find((property) => property.key === 'demo.mode')).toMatchObject({
      type: 'enum',
      default: 'b',
      enum: ['a', 'b']
    })
    expect(parsed.contributions.configuration.find((property) => property.key === 'demo.count')?.type).toBe('integer')
    expect(parsed.contributions.keybindings).toEqual([{ command: 'demo.refresh', key: 'ctrl+alt+r', mac: null, when: 'view == demo.tree' }])
    expect(parsed.contributions.activationEvents.sort()).toEqual(['onCommand:demo.refresh', 'onView:demo.tree'])
    expect(hasActivatableContributions(parsed.contributions, false)).toBe(true)
  })

  it('rejects escaping/absolute/missing icons, accepts typed tree/webview views, and audits the reasons', () => {
    const dir = packageDir()
    writeFileSync(join(dir, 'media', 'not-image.txt'), 'nope', 'utf8')
    const parsed = parseContributions(base({
      packageDir: dir,
      contributes: {
        viewsContainers: {
          activitybar: [
            { id: 'escape', title: 'Escape', icon: '../secret.svg' },
            { id: 'absolute', title: 'Absolute', icon: 'C:/windows/icon.svg' },
            { id: 'missing', title: 'Missing', icon: 'media/none.svg' },
            { id: 'text', title: 'Text', icon: 'media/not-image.txt' },
            { id: 'ok', title: 'OK', icon: './media/icon.svg' }
          ],
          panel: [{ id: 'panel', title: 'Panel' }]
        },
        views: {
          escape: [{ id: 'escape.view', name: 'Escape' }],
          ok: [
            { id: 'ok.tree', name: 'Tree' },
            { id: 'ok.webview', name: 'Web', type: 'webview' }
          ]
        }
      }
    }))
    // A bad icon degrades to the UI fallback; it does not hide a usable container.
    expect(parsed.contributions.viewsContainers.map((container) => container.id)).toEqual(['escape', 'absolute', 'missing', 'text', 'ok'])
    expect(parsed.contributions.viewsContainers.filter((container) => container.icon !== null).map((container) => container.id)).toEqual(['ok'])
    expect(parsed.contributions.views.map((view) => view.id)).toEqual(['escape.view', 'ok.tree', 'ok.webview'])
    expect(parsed.contributions.views.find((view) => view.id === 'ok.webview')?.type).toBe('webview')
    expect(parsed.contributions.views.find((view) => view.id === 'ok.tree')?.type).toBe('tree')
    expect(parsed.unsupported).toContain('viewsContainers.panel')
    expect(parsed.unsupported).not.toContain('views.webview')
    expect(parsed.unsupported).not.toContain('views.escape')
    expect(parsed.notes.join(' ')).toMatch(/not a package-relative path/u)
    expect(parsed.notes.join(' ')).toMatch(/is not PNG, SVG, JPEG or WebP/u)
    expect(parsed.notes.join(' ')).toMatch(/could not be read and was skipped/u)
  })

  it('refuses settings outside the package namespace and unsupported types', () => {
    const parsed = parseContributions(base({
      contributes: {
        configuration: {
          properties: {
            'other.flag': { type: 'boolean', default: true },
            'demo.object': { type: 'object', default: {} },
            'demo.broken': { type: 'boolean', default: 'yes' },
            'demo.ok': { type: 'number', default: 2 }
          }
        }
      }
    }))
    expect(parsed.contributions.configuration.map((property) => property.key)).toEqual(['demo.ok'])
    expect(parsed.notes.join(' ')).toMatch(/outside this extension's namespace/u)
    expect(parsed.notes.join(' ')).toMatch(/unsupported type/u)
  })

  it('drops menu items and keybindings that reference commands the package does not contribute', () => {
    const parsed = parseContributions(base({
      contributes: {
        commands: [{ command: 'demo.refresh', title: 'Refresh' }],
        menus: { 'view/title': [{ command: 'other.steal', when: 'true' }] },
        keybindings: [{ command: 'other.steal', key: 'ctrl+alt+x' }]
      }
    }))
    expect(parsed.contributions.menus.viewTitle).toEqual([])
    expect(parsed.contributions.keybindings).toEqual([])
    expect(parsed.notes.join(' ')).toMatch(/not contributed by this package/u)
  })

  it('derives activation events when the manifest declares none and audits unknown events', () => {
    const derived = parseContributions(base({
      contributes: {
        viewsContainers: { activitybar: [{ id: 'demo', title: 'Demo', icon: 'media/icon.svg' }] },
        views: { demo: [{ id: 'demo.tree', name: 'Tree' }] },
        commands: [{ command: 'demo.refresh', title: 'Refresh' }]
      }
    }))
    expect(derived.contributions.activationEvents.sort()).toEqual(['onCommand:demo.refresh', 'onView:demo.tree'])

    const audited = parseContributions(base({
      contributes: { commands: [{ command: 'demo.refresh', title: 'Refresh' }] },
      activationEvents: ['onStartupFinished', 'onView:missing.view', 'onCommand:demo.refresh']
    }))
    expect(audited.contributions.activationEvents).toEqual(['onCommand:demo.refresh'])
    expect(audited.unsupported).toContain('activationEvents.onStartupFinished')
    expect(audited.notes.join(' ')).toMatch(/not supported/u)
  })

  it('resolvePackageIcon is inert for invalid input', () => {
    const notes: string[] = []
    expect(resolvePackageIcon(packageDir(), 42, notes)).toBeNull()
    expect(resolvePackageIcon(packageDir(), 'media/icon.svg', notes)).toBe('media/icon.svg')
  })
})
