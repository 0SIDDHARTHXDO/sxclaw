/**
 * Tier 1 sandbox tests (Milestone 41).
 *
 * These pin the properties the host promises the main process: extension code has no
 * ambient authority, every API call is permission-gated, and teardown clears timers.
 * They do not claim `vm` is a hard security boundary — the separate process and the
 * user's explicit grant are part of that story (see extension-sandbox.ts).
 */

import { describe, expect, it } from 'vitest'
import { createExtensionSandbox, isExtensionPermission, type SandboxHooks } from './extension-sandbox'

const hooks = (): SandboxHooks & { calls: string[]; readPaths: string[] } => {
  const calls: string[] = []
  const readPaths: string[] = []
  return {
    calls,
    readPaths,
    notification: (level, message) => calls.push(`notification:${level}:${message}`),
    status: (text, tooltip) => calls.push(`status:${text}:${tooltip ?? ''}`),
    log: (level, message) => calls.push(`log:${level}:${message}`),
    readFile: async (path) => {
      readPaths.push(path)
      return `content of ${path}`
    }
  }
}

const SOURCE = `
const calls = []
exports.activate = (context) => {
  context.subscriptions.push(sxclaw.commands.registerCommand('sx.hello', (name) => 'hello ' + name))
  sxclaw.window.showInformationMessage('activated')
  sxclaw.statusBar.setItem({ text: 'SX ready', tooltip: 'Tier 1' })
  calls.push(context.extensionId)
}
exports.deactivate = () => { sxclaw.window.showInformationMessage('deactivated') }
`

describe('Tier 1 sandbox', () => {
  it('activates in the context, registers a command and invokes it with arguments', async () => {
    const recorder = hooks()
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.tier-one',
      source: SOURCE,
      filename: 'acme.tier-one.js',
      permissions: ['commands', 'notifications', 'status'],
      hooks: recorder
    })
    const activated = await sandbox.activate()
    expect(activated.commands).toEqual(['sx.hello'])
    expect(recorder.calls).toContain('notification:info:activated')
    expect(recorder.calls).toContain('status:SX ready:Tier 1')
    await expect(sandbox.invoke('sx.hello', ['world'])).resolves.toBe('hello world')
    await expect(sandbox.invoke('sx.missing', [])).rejects.toThrow(/not registered/u)
    await sandbox.deactivate()
    expect(recorder.calls).toContain('notification:info:deactivated')
  })

  it('reactivates without duplicating commands or listener work', async () => {
    const recorder = hooks()
    const create = (): ReturnType<typeof createExtensionSandbox> => createExtensionSandbox({
      extensionId: 'acme.tier-one',
      source: SOURCE,
      filename: 'acme.tier-one.js',
      permissions: ['commands', 'notifications', 'status'],
      hooks: recorder
    })
    const first = create()
    await first.activate()
    await expect(first.invoke('sx.hello', ['first'])).resolves.toBe('hello first')
    await first.deactivate()
    const second = create()
    const activated = await second.activate()
    expect(activated.commands).toEqual(['sx.hello'])
    await expect(second.invoke('sx.hello', ['second'])).resolves.toBe('hello second')
    expect(recorder.calls.filter((entry) => entry.startsWith('notification:info:activated'))).toHaveLength(2)
    expect(recorder.calls.filter((entry) => entry.startsWith('notification:info:deactivated'))).toHaveLength(1)
    await second.deactivate()
    expect(recorder.calls.filter((entry) => entry.startsWith('notification:info:deactivated'))).toHaveLength(2)
  })

  it('denies an API whose permission was not granted', async () => {
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.tier-one',
      source: SOURCE,
      filename: 'acme.tier-one.js',
      permissions: ['notifications'],
      hooks: hooks()
    })
    await expect(sandbox.activate()).rejects.toThrow(/Permission "commands" was not granted/u)
  })

  it('has no ambient authority: require only resolves the scoped vscode module', async () => {
    const messages: string[] = []
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.probe',
      source: `
        exports.activate = () => {
          const findings = [typeof require, typeof process, typeof module, typeof globalThis.process].join(',')
          sxclaw.window.showInformationMessage(findings)
          const vscode = require('vscode')
          sxclaw.window.showInformationMessage('vscode:' + typeof vscode.TreeItem + ':' + typeof vscode.window.registerTreeDataProvider)
          let fsState = 'allowed'
          try { require('fs') } catch (error) { fsState = 'denied' }
          sxclaw.window.showInformationMessage('fs:' + fsState)
          let childState = 'allowed'
          try { require('child_process') } catch (error) { childState = 'denied' }
          sxclaw.window.showInformationMessage('child:' + childState)
          let evalState = 'denied'
          try { eval('1 + 1'); evalState = 'allowed' } catch (error) { evalState = 'denied' }
          sxclaw.window.showInformationMessage('eval:' + evalState)
          let fnState = 'denied'
          try { new Function('return 1'); fnState = 'allowed' } catch (error) { fnState = 'denied' }
          sxclaw.window.showInformationMessage('function:' + fnState)
        }
      `,
      filename: 'probe.js',
      permissions: ['notifications'],
      hooks: {
        notification: (_level, message) => messages.push(message),
        status: () => undefined,
        log: () => undefined,
        readFile: async () => ''
      }
    })
    await sandbox.activate()
    expect(messages).toEqual([
      'function,undefined,object,undefined',
      'vscode:function:function',
      'fs:denied',
      'child:denied',
      'eval:denied',
      'function:denied'
    ])
  })

  it('serves readTextFile only with the workspace-read permission and a path', async () => {
    const recorder = hooks()
    const source = `
      exports.activate = () => {
        sxclaw.commands.registerCommand('sx.read', async () => await sxclaw.workspace.readTextFile('README.md'))
      }
    `
    const allowed = createExtensionSandbox({
      extensionId: 'acme.reader',
      source,
      filename: 'reader.js',
      permissions: ['commands', 'workspace-read'],
      hooks: recorder
    })
    await allowed.activate()
    await expect(allowed.invoke('sx.read', [])).resolves.toBe('content of README.md')
    expect(recorder.readPaths).toEqual(['README.md'])

    const denied = createExtensionSandbox({
      extensionId: 'acme.reader',
      source,
      filename: 'reader.js',
      permissions: ['commands'],
      hooks: hooks()
    })
    await denied.activate()
    await expect(denied.invoke('sx.read', [])).rejects.toThrow(/workspace-read/u)
  })

  it('clears timers on deactivate so a disposed extension cannot keep running', async () => {
    const recorder = hooks()
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.timer',
      source: `
        exports.activate = () => {
          setTimeout(() => { sxclaw.window.showInformationMessage('tick') }, 30)
        }
      `,
      filename: 'timer.js',
      permissions: ['notifications'],
      hooks: recorder
    })
    await sandbox.activate()
    await sandbox.deactivate()
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(recorder.calls).not.toContain('notification:info:tick')
  })

  it('rejects an unknown permission name at the boundary', () => {
    expect(isExtensionPermission('commands')).toBe(true)
    expect(isExtensionPermission('fs')).toBe(false)
    expect(isExtensionPermission(42)).toBe(false)
  })

  it('serves a real tree provider with async children, icons, commands and live configuration', async () => {
    const messages: string[] = []
    const treeEvents: string[] = []
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.tree',
      filename: 'tree.js',
      source: `
        const vscode = require('vscode')
        class Provider {
          constructor() {
            this.changed = new vscode.EventEmitter()
            this.onDidChangeTreeData = this.changed.event
          }
          getChildren(element) {
            return Promise.resolve(element
              ? [{ id: 'child', label: 'Child', kids: false }]
              : [{ id: 'root', label: 'Root', kids: true }])
          }
          getTreeItem(element) {
            const item = new vscode.TreeItem(element.label, element.kids ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None)
            item.id = element.id
            item.description = 'desc'
            item.contextValue = element.kids ? 'group' : 'item'
            item.iconPath = element.kids ? new vscode.ThemeIcon('folder') : { dark: 'media/x.svg' }
            if (!element.kids) item.command = { command: 'sx.greet', title: 'Greet', arguments: [{ id: element.id }] }
            return item
          }
          refresh() { this.changed.fire(undefined) }
        }
        let provider = null
        exports.activate = (context) => {
          provider = new Provider()
          context.subscriptions.push(vscode.window.registerTreeDataProvider('demo.tree', provider))
          vscode.commands.registerCommand('sx.greet', (arg) => 'hi ' + arg.id)
          vscode.commands.registerCommand('sx.refresh', () => provider.refresh())
          vscode.commands.registerCommand('sx.flag', () => vscode.workspace.getConfiguration('acme.demo').get('flag'))
          vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('acme.demo')) vscode.window.showInformationMessage('config-changed')
          })
        }
        exports.deactivate = () => { if (provider !== null) provider.changed.dispose() }
      `,
      permissions: ['commands', 'notifications', 'views', 'configuration'],
      views: ['demo.tree'],
      contributedCommands: ['sx.greet', 'sx.refresh', 'sx.flag'],
      configuration: [{ key: 'acme.demo.flag', type: 'boolean', enum: [], default: true }],
      configurationValues: { 'acme.demo.flag': false },
      hooks: {
        notification: (_level, message) => messages.push(message),
        status: () => undefined,
        log: () => undefined,
        readFile: async () => '',
        treeChanged: (viewId) => treeEvents.push(viewId)
      }
    })
    const activated = await sandbox.activate()
    expect(activated.views).toEqual(['demo.tree'])
    expect(activated.commands.sort()).toEqual(['sx.flag', 'sx.greet', 'sx.refresh'])

    const root = await sandbox.getTree('demo.tree', null)
    expect(root.nodes).toHaveLength(1)
    expect(root.nodes[0]).toMatchObject({
      id: 'root',
      label: 'Root',
      description: 'desc',
      collapsibleState: 1,
      contextValue: 'group',
      icon: { kind: 'theme', value: 'folder' },
      command: null
    })
    const child = await sandbox.getTree('demo.tree', root.nodes[0]!.handle)
    expect(child.nodes[0]).toMatchObject({
      id: 'child',
      label: 'Child',
      collapsibleState: 0,
      contextValue: 'item',
      icon: { kind: 'asset', value: 'media/x.svg' },
      command: { command: 'sx.greet', title: 'Greet', arguments: [{ id: 'child' }] }
    })

    await expect(sandbox.invoke('sx.greet', [{ id: 'child' }])).resolves.toBe('hi child')
    await expect(sandbox.invoke('sx.flag', [])).resolves.toBe(false)
    sandbox.updateConfiguration({ 'acme.demo.flag': true })
    await expect(sandbox.invoke('sx.flag', [])).resolves.toBe(true)
    expect(messages).toContain('config-changed')

    await sandbox.invoke('sx.refresh', [])
    expect(treeEvents.filter((viewId) => viewId === 'demo.tree').length).toBeGreaterThanOrEqual(1)
    await sandbox.deactivate()
    await expect(sandbox.getTree('demo.tree', null)).rejects.toThrow(/No tree data provider/u)
  })

  it('refuses tree registration without the views permission or for a view the package does not contribute', async () => {
    const source = `
      const vscode = require('vscode')
      exports.activate = () => {
        vscode.window.registerTreeDataProvider('demo.tree', { getChildren: () => [], getTreeItem: () => ({}) })
      }
    `
    const denied = createExtensionSandbox({
      extensionId: 'acme.tree',
      filename: 'tree.js',
      source,
      permissions: ['commands'],
      views: ['demo.tree'],
      hooks: hooks()
    })
    await expect(denied.activate()).rejects.toThrow(/Permission "views" was not granted/u)

    const undeclared = createExtensionSandbox({
      extensionId: 'acme.tree',
      filename: 'tree.js',
      source: `
        const vscode = require('vscode')
        exports.activate = () => {
          vscode.window.registerTreeDataProvider('other.view', { getChildren: () => [], getTreeItem: () => ({}) })
        }
      `,
      permissions: ['views'],
      views: ['demo.tree'],
      hooks: hooks()
    })
    await expect(undeclared.activate()).rejects.toThrow(/not contributed by this extension/u)
  })

  it('createTreeView exposes the provider event and disposal without inventing nodes', async () => {
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.tree',
      filename: 'tree.js',
      source: `
        const vscode = require('vscode')
        const emitter = new vscode.EventEmitter()
        exports.probe = null
        exports.activate = (context) => {
          const provider = {
            onDidChangeTreeData: emitter.event,
            getChildren: () => [],
            getTreeItem: () => new vscode.TreeItem('x')
          }
          const view = vscode.window.createTreeView('demo.tree', { treeDataProvider: provider })
          exports.probe = view
          context.subscriptions.push(view)
        }
      `,
      permissions: ['views'],
      views: ['demo.tree'],
      hooks: hooks()
    })
    await sandbox.activate()
    await expect(sandbox.getTree('demo.tree', null)).resolves.toMatchObject({ nodes: [] })
    await sandbox.deactivate()
    await expect(sandbox.getTree('demo.tree', null)).rejects.toThrow(/No tree data provider/u)
  })

})
