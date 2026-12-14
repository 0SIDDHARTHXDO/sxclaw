const vscode = require('vscode')
const fs = require('node:fs/promises')
const path = require('node:path')

async function showWorkspaceFile(root, file) {
  const absolute = await fs.realpath(path.resolve(root, file))
  const relative = path.relative(await fs.realpath(root), absolute)
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('Choose a file inside this project.')
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(absolute))
  return vscode.window.showTextDocument(document)
}

async function activeDocument(root, request) {
  if (!request.editorFile) return
  const editor = await showWorkspaceFile(root, request.editorFile)
  if (editor.document.isDirty || editor.document.getText() !== request.expectedText) {
    throw new Error('The saved file differs from the active editor. Reload or save it and try again.')
  }
  if (request.selections?.length) {
    editor.selections = request.selections.map(({anchor,active}) =>
      new vscode.Selection(anchor.line, anchor.character, active.line, active.character))
  }
  return editor
}

async function formatEditor(root, request) {
  const editor = await activeDocument(root, request)
  if (!editor) throw new Error('Open a saved file to format it.')
  const {document, selection, options} = editor
  const version = document.version
  const settings = {tabSize: Number(options.tabSize) || 4, insertSpaces: options.insertSpaces !== false}
  if (editor.selections.length > 1) throw new Error('Select one range or use a single cursor to format the file.')
  const preferred = vscode.workspace.getConfiguration('editor',document).get('defaultFormatter')
  if (preferred) {
    const extension = vscode.extensions.getExtension(preferred)
    if (!extension) throw new Error('Install the configured formatter '+preferred+' or update editor.defaultFormatter.')
    await extension.activate()
    // Activation may register providers in a later workbench message.
    await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup')
    await new Promise(resolve=>setTimeout(resolve, 350))
    if (document.version !== version || vscode.window.activeTextEditor !== editor)
      throw new Error('The active document changed while starting the formatter.')
    if (selection.isEmpty) await vscode.commands.executeCommand('editor.action.formatDocument.multiple',{formatter:preferred})
    else await vscode.commands.executeCommand('editor.action.formatSelection')
    // The workbench can finish the command before its edit reaches this host.
    for(let i=0;i<20 && document.version===version;i++) await new Promise(resolve=>setTimeout(resolve,50))
    if (!document.isDirty) return []
    return formatResult(document,selection)
  }
  const edits = selection.isEmpty
    ? await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', document.uri, settings)
    : await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', document.uri, selection, settings)
  if (!Array.isArray(edits)) throw new Error('No matching formatter returned edits. Check the language and installed formatters.')
  if (!edits.length) return []
  if (document.version !== version || !await editor.edit(builder => {
    for (const {range,newText} of edits) builder.replace(range,newText)
  })) throw new Error('Document changed while formatting. Reopen the file and try again.')
  return formatResult(document,selection)
}

function formatResult(document,selection) {
  const editedText = document.getText()
  if (editedText.length > 1_048_576) throw new Error('The formatted file exceeds the editor limit.')
  return {editedText, rows:[{id:'format',name:selection.isEmpty ? 'Formatted file. Review and save.' : 'Formatted selection. Review and save.',version:''}]}
}

async function dispatch(request, root) {
  if (!vscode.workspace.isTrusted) throw new Error('Trust this project before running extension tools.')
  if (request.action === 'list') {
    return vscode.extensions.all.filter(ext => path.dirname(ext.extensionPath) !== path.dirname(__dirname) && ext.extensionKind === vscode.ExtensionKind.Workspace)
      .map(ext => ({id: ext.id, name: ext.packageJSON.displayName || ext.id, version: ext.packageJSON.version}))
  }
  if (request.action === 'format') return formatEditor(root,request)
  if (request.action === 'run') {
    await showWorkspaceFile(root, request.value)
    const runner = vscode.extensions.getExtension('formulahendry.code-runner')
    if (!runner) throw new Error('Install Code Runner to run the selected file.')
    await runner.activate()
    await vscode.commands.executeCommand('code-runner.run')
    return []
  }
  if (request.action === 'commands' || request.action === 'invoke') {
    const extension = vscode.extensions.getExtension(request.value)
    if (!extension) throw new Error('The extension is unavailable in this workspace runtime.')
    const declared = extension.packageJSON.contributes?.commands
    const commands = Array.isArray(declared) ? declared.filter(entry => typeof entry?.command === 'string' && !entry.command.startsWith('_')) : []
    // Only expose the selected extension's declared trees and webview views. VS Code
    // registers the matching focus command when the view is contributed.
    const views = Object.values(extension.packageJSON.contributes?.views ?? {}).flat()
      .filter(view => (view?.type === 'webview' || view?.type === 'tree' || view?.type === undefined) && typeof view?.id === 'string' &&
        /^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(view.id) &&
        !commands.some(cmd => cmd.command === view.id + '.focus'))
    const view = views.find(item => item.id + '.focus' === request.commandId)
    for (const item of views) commands.push({
      command:item.id + '.focus', title:'Open ' + (typeof item.name === 'string' ? item.name : item.id)
    })
    // Map a synthetic action only to the selected extension's own editor.
    // Never forward a renderer-provided command name directly to openWith.
    const declaredEditors = extension.packageJSON.contributes?.customEditors
    const editors = new Map()
    for (const item of Array.isArray(declaredEditors) ? declaredEditors : []) {
      if (typeof item?.viewType !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(item.viewType) ||
          !Array.isArray(item.selector)) continue
      const command = 'sxclaw.openWith.' + item.viewType
      if (commands.some(entry => entry.command === command)) continue
      editors.set(command, item)
      commands.push({command, title:'Open with ' + (typeof item.displayName === 'string' ? item.displayName : item.viewType)})
    }
    if (request.action === 'commands') return commands.map(entry => ({
      id: entry.command, name: typeof entry.title === 'string' ? entry.title : entry.title?.value || entry.command, version: ''
    }))
    if (!commands.some(entry => entry.command === request.commandId)) throw new Error('This command is not declared by the selected extension.')
    const editor = await activeDocument(root,request)
    const custom = editors.get(request.commandId)
    if (custom) {
      if (!editor) throw new Error('Open a saved project file before choosing a custom editor.')
      const matches = custom.selector.some(entry => typeof entry?.filenamePattern === 'string' &&
        entry.filenamePattern.length <= 256 &&
        vscode.languages.match({scheme: 'file', pattern: entry.filenamePattern.includes('/') ?
          entry.filenamePattern : '**/' + entry.filenamePattern}, editor.document) > 0)
      if (!matches) throw new Error('This extension does not declare a custom editor for the selected file type.')
      await extension.activate()
      await vscode.commands.executeCommand('vscode.openWith', editor.document.uri, custom.viewType, {preview:false})
      for (let i = 0; i < 30; i++) {
        const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
        if (input instanceof vscode.TabInputCustom && input.viewType === custom.viewType &&
            input.uri.toString() === editor.document.uri.toString()) return { rows: [], panel: true }
        await new Promise(resolve => setTimeout(resolve, 80))
      }
      throw new Error('The custom editor did not open this file. Check the extension activation and workspace requirements.')
    }
    await extension.activate()
    const before = vscode.window.tabGroups.activeTabGroup.activeTab
    await vscode.commands.executeCommand(request.commandId)
    if (view) return {rows:[],panel:true,tree:view.type === 'webview' ? undefined : (view.name || view.id)}
    if (editor && editor.document.isDirty) {
      const editedText = editor.document.getText()
      if (editedText.length > 1_048_576) throw new Error('The edited file exceeds the editor limit.')
      return { rows: [], editedText }
    }
    // Workbench tab updates can arrive just after the command's promise resolves.
    for (let attempt = 0; attempt < 6; attempt++) {
      const active = vscode.window.tabGroups.activeTabGroup.activeTab
      if (active?.input instanceof vscode.TabInputWebview || active?.input instanceof vscode.TabInputCustom) {
        return { rows: [], panel: true }
      }
      if (active && active !== before) break
      await new Promise(resolve => setTimeout(resolve, 65))
    }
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
        try {
          const result = await dispatch(request, root)
          response = Array.isArray(result) ? {ok: true, rows: result} : {ok: true, ...result}
        }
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
