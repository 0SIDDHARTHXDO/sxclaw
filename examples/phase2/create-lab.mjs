// From the checkout, run with Node 24+ and a new output directory.
import { appendFile, mkdir, copyFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { windowsProfileHeader } from '../../apps/desktop/src/main/windows-profile-header.ts'

if (!process.argv[2]) throw Error('Choose a new output folder for the inventory lab.')
const mode = process.argv[3] ?? 'inventory'
if (!['inventory', 'audit', 'repaired'].includes(mode)) throw Error('Use inventory, audit or repaired.')
const root = resolve(process.argv[2])
await mkdir(root)
await mkdir(join(root, 'src'))
await writeFile(join(root, 'src/sxclaw_windows.hpp'), windowsProfileHeader)
await copyFile(
  new URL(mode === 'inventory' ? './inventory.cpp' : './lock-audit.cpp', import.meta.url),
  join(root, 'src/main.cpp')
)
await copyFile(new URL('./Inventory.cmake', import.meta.url), join(root, 'CMakeLists.txt'))
if (mode === 'repaired')
  await appendFile(join(root, 'CMakeLists.txt'), '\ntarget_compile_definitions(Inventory PRIVATE REPAIRED)\n')
await copyFile(new URL('./workers.py', import.meta.url), join(root, 'workers.py'))
await mkdir(join(root, '.vscode'))
const debug = {
  version: '0.2.0',
  configurations: [
    {
      name: 'Thread lab',
      type: 'python',
      request: 'launch',
      program: '${workspaceFolder}/workers.py',
      stopOnEntry: false
    }
  ]
}
await writeFile(join(root, '.vscode', 'launch.json'), JSON.stringify(debug, null, 2) + '\n')
console.log('Created', root)
