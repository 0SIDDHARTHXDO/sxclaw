/**
 * SXCLAW fixture extension — a REAL extension entry, not a mock.
 *
 * It uses the same `vscode` module shape a VSIX extension uses: a TreeDataProvider
 * with asynchronous getChildren(), a contributed activity-bar container, registered
 * commands (one on a tree item, one in a view title, one in the palette), declared
 * settings read live through workspace.getConfiguration(), and a settings-change
 * listener that refreshes the tree.
 */

const vscode = require('vscode')

const configuration = () => vscode.workspace.getConfiguration('fixture-explorer')

class FixtureProvider {
  constructor() {
    this.refreshes = 0
    this.emitter = new vscode.EventEmitter()
    this.onDidChangeTreeData = this.emitter.event
  }

  refresh(reason) {
    this.refreshes += 1
    this.lastReason = reason || 'manual'
    this.emitter.fire(undefined)
  }

  getChildren(element) {
    // Real async provider: the host must await it and the renderer must show a
    // loading state before the nodes arrive.
    return new Promise((resolve) => {
      setTimeout(() => {
        const settings = configuration()
        resolve(this.childrenFor(element, settings))
      }, 25)
    })
  }

  childrenFor(element, settings) {
    const prefix = String(settings.get('prefix', 'Node'))
    const mode = String(settings.get('mode', 'alpha'))
    const showDetails = settings.get('showDetails', true) !== false
    const workspace = vscode.workspace.name || 'no-workspace'
    if (!element) {
      return [
        {
          id: 'root-alpha',
          label: `${prefix} A (${mode})`,
          collapsible: vscode.TreeItemCollapsibleState.Collapsed,
          contextValue: 'sample-group',
          description: showDetails ? `workspace ${workspace}` : undefined
        },
        {
          id: 'root-beta',
          label: `${prefix} B`,
          collapsible: vscode.TreeItemCollapsibleState.Collapsed,
          contextValue: 'sample-group',
          description: showDetails ? `refresh ${this.refreshes}` : undefined
        }
      ]
    }
    return [
      {
        id: `${element.id}-child-1`,
        label: `Child 1 of ${element.label}`,
        collapsible: vscode.TreeItemCollapsibleState.None,
        contextValue: 'sample-item',
        description: showDetails ? `refresh ${this.refreshes}` : undefined
      },
      {
        id: `${element.id}-child-2`,
        label: `Child 2 of ${element.label}`,
        collapsible: vscode.TreeItemCollapsibleState.None,
        contextValue: 'sample-item',
        description: showDetails ? `leaf from ${workspace}` : undefined
      }
    ]
  }

  getTreeItem(node) {
    const item = new vscode.TreeItem(node.label, node.collapsible)
    item.id = node.id
    item.description = node.description
    item.tooltip = node.description ? `${node.label} — ${node.description}` : node.label
    item.contextValue = node.contextValue
    item.iconPath = node.contextValue === 'sample-group'
      ? new vscode.ThemeIcon('folder')
      : { light: 'media/item.svg', dark: 'media/item.svg' }
    if (node.contextValue === 'sample-item') {
      item.command = {
        command: 'sxclawFixture.greet',
        title: 'Greet node',
        arguments: [{ id: node.id, label: node.label }]
      }
    }
    return item
  }

  dispose() {
    this.emitter.dispose()
  }
}

let provider = null

exports.activate = (context) => {
  provider = new FixtureProvider()
  context.subscriptions.push(vscode.window.registerTreeDataProvider('sxclawFixture.tree', provider))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawFixture.refresh', () => {
    provider.refresh('command')
    vscode.window.showInformationMessage('Fixture tree refreshed')
    return `refreshed:${provider.refreshes}`
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawFixture.greet', (node) => {
    const label = node && node.label ? node.label : 'item'
    vscode.window.showInformationMessage(`Hello from ${label}`)
    return `greeted:${label}`
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawFixture.palette', () => {
    vscode.window.showInformationMessage('Fixture palette command ran')
    return 'palette-ok'
  }))
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('fixture-explorer')) {
      provider.refresh('configuration')
      vscode.window.showInformationMessage('Fixture settings applied')
    }
  }))
  vscode.window.showInformationMessage('Fixture Explorer activated')
}

exports.deactivate = () => {
  if (provider !== null) provider.dispose()
  provider = null
}
