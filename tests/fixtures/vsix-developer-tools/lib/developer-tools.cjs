/**
 * SXCLAW Session J fixture — a REAL extension using the newly implemented APIs.
 * Uri/file reads, read-only workspace.fs, output channels, Quick Pick, Input Box,
 * validation, configuration and a real async tree provider.
 */

const vscode = require('vscode')

let extensionUri = null
let provider = null
let channel = null
let extensionContext = null
let observedDocument = null
let observedEvents = []

class WorkspaceProvider {
  constructor() {
    this.emitter = new vscode.EventEmitter()
    this.onDidChangeTreeData = this.emitter.event
    this.refreshCount = 0
  }

  refresh() {
    this.refreshCount += 1
    this.emitter.fire(undefined)
  }

  async getChildren(element) {
    if (!element) {
      const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
      return [
        { id: 'readme', label: 'README.md', kind: 'file', uri: folder && vscode.Uri.joinPath(folder.uri, 'README.md') },
        { id: 'package', label: 'package.json', kind: 'file', uri: folder && vscode.Uri.joinPath(folder.uri, 'package.json') },
        { id: 'tree', label: 'Project tree', kind: 'directory', uri: folder && folder.uri }
      ]
    }
    if (element.id === 'readme') {
      const bytes = await vscode.workspace.fs.readFile(element.uri)
      return [{ id: 'readme-content', label: new TextDecoder().decode(bytes).trim(), kind: 'text' }]
    }
    if (element.kind === 'directory') {
      const entries = await vscode.workspace.fs.readDirectory(element.uri)
      return entries.slice(0, 20).map(([name, type]) => ({
        id: `entry-${name}`,
        label: name,
        kind: type === vscode.FileType.Directory ? 'directory' : 'file',
        uri: vscode.Uri.joinPath(element.uri, name)
      }))
    }
    return []
  }

  async getTreeItem(node) {
    const collapsible = node.kind === 'directory' || node.id === 'readme'
    const item = new vscode.TreeItem(node.label, collapsible ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None)
    item.id = node.id
    item.contextValue = node.kind
    item.iconPath = new vscode.ThemeIcon(node.kind === 'directory' ? 'folder' : 'file')
    const settings = vscode.workspace.getConfiguration('fixture-developer-tools')
    if (node.kind === 'text') {
      item.description = 'README contents'
    } else if (settings.get('showDetails', true) !== false) {
      try {
        const info = await vscode.workspace.fs.stat(node.uri)
        item.description = node.kind === 'file' ? `${info.size} bytes` : 'directory'
      } catch (_) {
        item.description = 'unreadable'
      }
    }
    return item
  }

  dispose() {
    this.emitter.dispose()
  }
}

exports.activate = (context) => {
  extensionUri = context.extensionUri
  extensionContext = context
  provider = new WorkspaceProvider()
  channel = vscode.window.createOutputChannel('Developer Tools')
  context.subscriptions.push(channel)
  context.subscriptions.push(vscode.window.registerTreeDataProvider('sxclawTools.dev', provider))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.readFile', async () => {
    const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
    if (!folder) throw new Error('No workspace folder')
    const uri = vscode.Uri.joinPath(folder.uri, 'README.md')
    const bytes = await vscode.workspace.fs.readFile(uri)
    const text = new TextDecoder().decode(bytes)
    channel.appendLine(`readFile(${uri.toString()}) -> ${text.trim()}`)
    channel.show()
    vscode.window.showInformationMessage(`Read ${text.trim()}`)
    return text.trim()
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.textTypes', () => {
    const selection = new vscode.Selection(2, 4, 0, 1)
    const edit = vscode.TextEdit.replace(selection, 'replacement')
    const edits = new vscode.WorkspaceEdit()
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'README.md')
    edits.insert(uri, new vscode.Position(0, 0), 'proposed')
    return JSON.stringify({ files: edits.size, proposed: edits.get(uri)[0].newText, reversed: selection.isReversed, startLine: edit.range.start.line,
      text: edit.newText, eol: vscode.TextEdit.setEndOfLine(vscode.EndOfLine.CRLF).newEol,
      shifted: new vscode.Position(0, 1).translate(2, 3).character })
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.document', async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'README.md')
    const doc = await vscode.workspace.openTextDocument(uri)
    return JSON.stringify({ text: doc.getText(), dirty: doc.isDirty, version: doc.version, language: doc.languageId, lineCount: doc.lineCount })
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.editDocument', async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'README.md')
    await vscode.workspace.openTextDocument(uri)
    const edit = new vscode.WorkspaceEdit()
    edit.insert(uri, new vscode.Position(0, 0), 'extension-edit: ')
    const applied = await vscode.workspace.applyEdit(edit)
    const stale = await vscode.workspace.applyEdit(edit)
    return JSON.stringify({ applied, stale })
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.saveDocument', async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'README.md')
    const doc = await vscode.workspace.openTextDocument(uri)
    return JSON.stringify({ saved: await doc.save() })
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.observeDocument', async () => {
    observedEvents = []
    observedDocument = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'README.md'))
    return 'observing'
  }))
  let heldEditor
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.selection', () => {
    const editor = vscode.window.activeTextEditor
    if (editor && !heldEditor) heldEditor = editor
    return JSON.stringify(editor ? { file: editor.document.fileName, text: editor.document.getText(editor.selection),
      sameEditor: heldEditor === editor, heldText: heldEditor.document.getText(heldEditor.selection),
      line: editor.selection.active.line, character: editor.selection.active.character,
      reversed: editor.selection.isReversed, selections: editor.selections.length } : { active: false })
  }))
  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(event => {
    if (event.document === observedDocument) observedEvents.push('changed')
  }))
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(document => {
    if (document === observedDocument) observedEvents.push('saved')
  }))
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => {
    if (document === observedDocument) observedEvents.push('closed')
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.observedState', () => JSON.stringify({
    text: observedDocument && observedDocument.getText(), dirty: observedDocument && observedDocument.isDirty,
    closed: observedDocument && observedDocument.isClosed, events: observedEvents,
    count: vscode.workspace.textDocuments.length
  })))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.batchDocument', async () => {
    const root = vscode.workspace.workspaceFolders[0].uri
    const uris = ['README.md', 'NOTES.md'].map(name => vscode.Uri.joinPath(root, name))
    const edit = new vscode.WorkspaceEdit()
    for (const uri of uris) {
      await vscode.workspace.openTextDocument(uri)
      edit.insert(uri, new vscode.Position(0, 0), 'batch-edit: ')
    }
    const applied = await vscode.workspace.applyEdit(edit)
    const stale = await vscode.workspace.applyEdit(edit)
    const texts = []
    for (const uri of uris) texts.push((await vscode.workspace.openTextDocument(uri)).getText())
    return JSON.stringify({ applied, stale, texts })
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.fsInfo', async () => {
    const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
    if (!folder) throw new Error('No workspace folder')
    const info = await vscode.workspace.fs.stat(folder.uri)
    const entries = await vscode.workspace.fs.readDirectory(folder.uri)
    const readonly = await vscode.workspace.fs.isWritableFileSystem('file')
    const summary = JSON.stringify({
      scheme: folder.uri.scheme,
      path: folder.uri.path,
      fsPath: folder.uri.fsPath,
      type: info.type,
      count: entries.length,
      writable: readonly
    })
    channel.appendLine(summary)
    channel.show()
    return summary
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.pick', async () => {
    const picked = await vscode.window.showQuickPick(
      ['Alpha', 'Beta', { label: 'Gamma', description: 'third option' }],
      { title: 'Choose a project action', placeHolder: 'Filter actions…' }
    )
    const label = picked && typeof picked === 'object' ? picked.label : picked
    channel.appendLine(`quickPick -> ${label || 'cancelled'}`)
    channel.show()
    return label || 'cancelled'
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.input', async () => {
    const value = await vscode.window.showInputBox({
      title: 'Project label',
      prompt: 'At least three characters',
      placeHolder: 'release-candidate',
      validateInput: (text) => text.length < 3 ? 'Use at least 3 characters' : null
    })
    channel.appendLine(`inputBox -> ${value || 'cancelled'}`)
    channel.show()
    return value || 'cancelled'
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.output', () => {
    channel.appendLine(`workspace=${vscode.workspace.name || 'none'}`)
    channel.appendLine('output-channel-ok')
    channel.show()
    return 'output-ok'
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.bulk', () => {
    for (let index = 0; index < 4000; index += 1) {
      channel.appendLine(`line ${index} ${'x'.repeat(40)}`)
    }
    channel.show()
    return 'bulk-ok'
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.state', async () => {
    const count = (extensionContext.globalState.get('count', 0) || 0) + 1
    await extensionContext.globalState.update('count', count)
    await extensionContext.workspaceState.update('workspaceName', vscode.workspace.name || 'none')
    await extensionContext.secrets.store('fixture-token', 'fixture-secret-value')
    const token = await extensionContext.secrets.get('fixture-token')
    await extensionContext.secrets.delete('fixture-token')
    const result = JSON.stringify({
      global: extensionContext.globalState.get('count'),
      workspace: extensionContext.workspaceState.get('workspaceName'),
      keys: extensionContext.globalState.keys(),
      secret: token
    })
    channel.appendLine(`state -> ${result}`)
    return result
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.stateRead', () => {
    const result = JSON.stringify({
      global: extensionContext.globalState.get('count', 0),
      workspace: extensionContext.workspaceState.get('workspaceName', 'unset'),
      keys: extensionContext.globalState.keys()
    })
    channel.appendLine(`stateRead -> ${result}`)
    return result
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.secretHas', async () => {
    const token = await extensionContext.secrets.get('fixture-token')
    return token === undefined ? 'missing' : token
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.auth', async () => {
    const session = await vscode.authentication.getSession('sxclaw.local', ['profile'], { createIfNone: true })
    if (!session) return 'cancelled'
    const result = JSON.stringify({
      account: session.account.label,
      scopes: session.scopes,
      hasToken: typeof session.accessToken === 'string' && session.accessToken.length > 20,
      id: session.id
    })
    channel.appendLine(`auth -> ${result}`)
    return result
  }))

  context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.authRemove', async () => {
    const session = await vscode.authentication.getSession('sxclaw.local', ['profile'], { createIfNone: false, silent: true })
    if (!session) return 'none'
    const removed = await vscode.authentication.removeSession('sxclaw.local', session.id)
    return removed ? 'removed' : 'not-removed'
  }))

  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('fixture-developer-tools')) provider.refresh()
  }))
  return extensionUri.toString()
}

exports.deactivate = () => {
  if (provider !== null) provider.dispose()
  provider = null
  channel = null
}
