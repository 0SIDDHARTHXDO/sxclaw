const vscode = require('vscode')
const { writeFileSync } = require('node:fs')
const { resolve } = require('node:path')

exports.run = async function run() {
  const base = process.env.ASTRA_MEASURE_ROOT
  const report = process.env.ASTRA_MEASURE_JSON
  const actual = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  if (!base || !report || !actual || resolve(actual).toLowerCase() !== resolve(base).toLowerCase()) {
    throw Error('Expected the isolated import fixture')
  }
  try {
    writeFileSync(report, JSON.stringify(await require('./workspace-links.cjs')(base)))
  } catch (error) {
    writeFileSync(report, JSON.stringify({error:String(error.stack)}))
    throw error
  }
}
