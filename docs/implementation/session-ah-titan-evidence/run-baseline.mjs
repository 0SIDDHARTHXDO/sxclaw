import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const root = process.cwd()
const output = path.join(root, 'docs/implementation/session-ah-titan-evidence/baseline-gates')
fs.mkdirSync(output)
const commands = [
  ['typecheck', process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.node.json']],
  ['renderer-typecheck', process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'apps/renderer/tsconfig.json']],
  ['unit', process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--reporter=json', `--outputFile=${path.join(output, 'unit.json')}`]]
]
const receipts = []
for (const [name, command, args] of commands) {
  const log = fs.openSync(path.join(output, `${name}.log`), 'wx')
  const startedAt = new Date().toISOString()
  const result = spawnSync(command, args, { cwd: root, stdio: ['ignore', log, log], windowsHide: true, timeout: 900_000 })
  fs.closeSync(log)
  receipts.push({ name, command, args, startedAt, endedAt: new Date().toISOString(), exit: result.status, signal: result.signal, error: result.error?.message ?? null })
  fs.writeFileSync(path.join(output, 'commands.json'), JSON.stringify(receipts, null, 2) + '\n')
  console.log(JSON.stringify(receipts.at(-1)))
}
process.exitCode = receipts.every(r => r.exit === 0) ? 0 : 1
