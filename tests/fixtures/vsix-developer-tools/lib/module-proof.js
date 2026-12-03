const vscode = require('vscode')
const config = require('../module-config.json')
const cycle = require('./cycle-a')
const singleton = require('./singleton')
singleton.loads += 1

exports.register = context => context.subscriptions.push(vscode.commands.registerCommand('sxclawTools.modules', () => {
  let refused = 0
  for (const name of ['fs', 'node:child_process', '../../../outside.js']) {
    try { require(name) } catch { refused += 1 }
  }
  return JSON.stringify({
    label: config.label, cycle: cycle.peer, loads: require('./singleton.js').loads,
    sameJson: config === require('../module-config.json'), refused,
    process: typeof process, paths: __filename.endsWith('module-proof.js') && __dirname.endsWith('lib')
  })
}))
