// Only called in an isolated copy. The runner verifies the files on disk
// independently before letting the editor undo its own workspace edit.
const vscode = require('vscode')
const {join} = require('node:path')
const {existsSync, writeFileSync} = require('node:fs')
const {setTimeout: sleep} = require('node:timers/promises')
module.exports = async function warehouse(root, result) {
  const uri = vscode.Uri.file(join(root,'ledger.mjs'))
  const doc = await vscode.workspace.openTextDocument(uri)
  const documents = [doc]
  for (const name of ['build.mjs','ledger.test.mjs']) {
    documents.push(await vscode.workspace.openTextDocument(vscode.Uri.file(join(root,name))))
  }
  const save = async () => {
    for (const file of documents) {
      if (file.isDirty && !await file.save()) throw Error('Could not save '+file.fileName)
    }
  }
  await vscode.window.showTextDocument(doc)
  const pos = new vscode.Position(0,14)
  // The command can be registered before the JS provider is active.
  // Poll read-only previews, never retry the mutation.
  let change
  for(let i=0;i<60;i++) {
    change = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',uri,pos,'InventoryLedger')
    if (change?.size === 3) break
    await sleep(250)
  }
  if (!change || change.size !== 3) throw Error('Expected a workspace edit covering three files, got '+change?.size)
  if (!await vscode.workspace.applyEdit(change)) throw Error('Could not apply rename')
  await save()
  writeFileSync(result+'.changed','ready')
  for (let i=0;i<600&&!existsSync(result+'.verified');i++) await sleep(100)
  if (!existsSync(result+'.verified')) throw Error('Timed out waiting for inventory verification')
  await vscode.commands.executeCommand('undo')
  await save()
  return {version:vscode.version,files:change.size,undo:doc.getText().startsWith('export class Ledger {')}
}
