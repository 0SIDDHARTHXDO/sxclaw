const vscode = require('vscode')
const fs = require('node:fs/promises')
const path = require('node:path')

async function dispatch(request, root) {
  if (!vscode.workspace.isTrusted) throw new Error('Trust this project before running extension tools.')
  if (request.action === 'list') {
    return vscode.extensions.all.filter(ext => path.dirname(ext.extensionPath) !== path.dirname(__dirname) && ext.extensionKind === vscode.ExtensionKind.Workspace)
      .map(ext => ({id: ext.id, name: ext.packageJSON.displayName || ext.id, version: ext.packageJSON.version}))
  }
  if (request.action === 'run') {
    const absolute = await fs.realpath(path.resolve(root, request.value))
    const relative = path.relative(await fs.realpath(root), absolute)
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('Choose a file inside this project.')
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(absolute))
    await vscode.window.showTextDocument(document)
    const runner = vscode.extensions.getExtension('formulahendry.code-runner')
    if (!runner) throw new Error('Install Code Runner to run the selected file.')
    await runner.activate()
    await vscode.commands.executeCommand('code-runner.run')
    return []
  }
  const extension = vscode.extensions.getExtension('ms-python.python')
  if (!extension) throw new Error('Install Microsoft Python to choose an interpreter.')
  const api = (await extension.activate()).environments
  if (!api) throw new Error('The installed Python extension has no environments API.')
  if (request.action === 'select') {
    if (!api.known.some(env => env.id === request.value)) throw new Error('Refresh the interpreter list and choose an available environment.')
    await api.updateActiveEnvironmentPath(request.value, vscode.Uri.file(root))
  } else if (request.action === 'python') {
    await api.refreshEnvironments({force: false})
  } else throw new Error('Unknown extension action.')
  const active = api.getActiveEnvironmentPath(vscode.Uri.file(root))
  return api.known.map(env => ({id: env.id, name: env.executable?.uri?.fsPath || env.path || env.id, version: env.id === active.id || env.path === active.path ? 'Selected' : ''}))
}

exports.activate = async context => {
  const folder = vscode.workspace.workspaceFolders?.[0]
  const directory = process.env.SXCLAW_EXTENSION_BRIDGE
  if (!directory || !folder || !['file', 'vscode-remote'].includes(folder.uri.scheme)) return
  const root = folder.uri.fsPath
  let busy = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      const names = await fs.readdir(directory)
      for (const name of names.filter(n => /^[a-f0-9-]{36}\.request$/.test(n))) {
        const file = path.join(directory, name)
        const request = JSON.parse(await fs.readFile(file, 'utf8'))
        await fs.unlink(file)
        let response
        try { response = {ok: true, rows: await dispatch(request, root)} }
        catch (error) { response = {ok: false, error: error.message || 'Extension action failed.'} }
        await fs.writeFile(file + '.tmp', JSON.stringify(response))
        await fs.rename(file + '.tmp', file + '.result')
      }
    } catch { /* The owner removes the session directory on close. */ }
    finally { busy = false }
  }, 180)
  context.subscriptions.push({dispose: () => clearInterval(timer)})
  await fs.writeFile(path.join(directory, 'ready'), '')
}
