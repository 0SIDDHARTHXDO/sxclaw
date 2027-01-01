import { chmodSync, lstatSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// Run the real process tests against the same owner the desktop build uses.
if (process.platform === 'win32') await import('./build-windows-task-job.mjs')

if (process.platform === 'darwin') {
  // npm can unpack node-pty's prebuilt spawn-helper without the execute bit.
  const require = createRequire(import.meta.url)
  const root = dirname(require.resolve('node-pty/package.json'))
  const helper = join(root, 'prebuilds', 'darwin-' + process.arch, 'spawn-helper')
  const info = lstatSync(helper, { throwIfNoEntry: false })
  if (info?.isFile() && !(info.mode & 0o100)) chmodSync(helper, 0o755)
}
