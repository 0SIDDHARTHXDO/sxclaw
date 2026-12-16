const vscode = require('vscode')
const assert = require('node:assert/strict')
const {setTimeout: sleep} = require('node:timers/promises')

// Invoked only in a disposable user-data directory by contributions.ps1.
module.exports = async function contributions() {
  const themes = []
  const config = vscode.workspace.getConfiguration('workbench')
  const original = config.inspect('colorTheme').globalValue
  try {
    for (const id of ['akamud.vscode-theme-onedark','dracula-theme.theme-dracula','github.github-vscode-theme','sdras.night-owl']) {
      const extension = vscode.extensions.getExtension(id)
      assert.ok(extension, id)
      const theme = extension.packageJSON.contributes.themes[0]
      const name = theme.id || theme.label
      const before = vscode.window.activeColorTheme
      await config.update('colorTheme', name, vscode.ConfigurationTarget.Global)
      for (let i = 0; i < 100 && vscode.window.activeColorTheme === before; i++) await sleep(100)
      assert.equal(vscode.workspace.getConfiguration('workbench').get('colorTheme'), name)
      assert.notEqual(vscode.window.activeColorTheme, before, 'No theme change for ' + name)
      themes.push(name)
    }
  } finally {
    await config.update('colorTheme', original, vscode.ConfigurationTarget.Global)
  }
  const snippets = []
  for (const [language,name,expected] of [['javascript','consoleLog','console.log'],['python','apply.abs=>int','abs(-7.25)']]) {
    const document = await vscode.workspace.openTextDocument({language, content:''})
    await vscode.window.showTextDocument(document)
    await vscode.commands.executeCommand('editor.action.insertSnippet', {langId:language, name})
    assert.ok(document.getText().includes(expected), 'Missing ' + name)
    snippets.push(name)
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor')
  }
  return { version: vscode.version, themes, snippets }
}
