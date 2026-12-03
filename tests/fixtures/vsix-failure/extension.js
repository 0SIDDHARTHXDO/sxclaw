/** SXCLAW Session J failure/isolation fixture. All commands run real host code. */

const vscode = require('vscode')

class FailureProvider {
  getChildren() {
    return [{ id: 'failure-root', label: 'Failure Lab is active' }]
  }

  getTreeItem(node) {
    return new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None)
  }
}

exports.activate = (context) => {
  context.subscriptions.push(vscode.window.registerTreeDataProvider('sxclawFailure.tree', new FailureProvider()))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawFailure.unsupported', async () => {
    let write = 'not-attempted'
    try {
      const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
      if (folder) await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder.uri, 'should-not-exist.txt'), new Uint8Array([1]))
      write = 'unexpectedly-allowed'
    } catch (error) {
      write = error.message
    }
    return JSON.stringify({
      createWebviewPanel: typeof vscode.window.createWebviewPanel,
      createTerminal: typeof vscode.window.createTerminal,
      languages: typeof vscode.languages,
      write
    })
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawFailure.throw', () => {
    throw new Error('fixture command failed on purpose')
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawFailure.hang', () => {
    while (true) { /* deliberately blocks the disposable host; the manager kills it */ }
  }))
}

exports.deactivate = () => undefined
