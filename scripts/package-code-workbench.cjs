const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { mkdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { version, archiveSha256, verifyNode } = require('./workbench-distribution.cjs')

// electron-builder filters nested node_modules even in extraResources. The
// upstream distribution includes its own remote extension host dependencies.
module.exports = async ({ appOutDir, electronPlatformName, packager, targets }) => {
  if (electronPlatformName !== 'win32') return
  if (targets?.some(target => target.name === 'nsis')) {
    require('./check-windows-update-config.cjs').checkWindowsUpdateConfig(appOutDir)
  }
  const archive = join(packager.projectDir, '.local', `vscodium-reh-web-${version}.tar.gz`)
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex')
  if (digest !== archiveSha256) throw new Error('Extension runtime archive failed verification')
  const target = join(appOutDir, 'resources', 'code-workbench')
  mkdirSync(target, {recursive: true})
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', target])
  require('node:fs').cpSync(join(packager.projectDir, 'scripts', 'workspace-bridge'), join(target, 'extensions', 'sxclaw-workspace-bridge'), {recursive: true})
  require('node:fs').cpSync(join(packager.projectDir, 'scripts', 'workspace-runtime-notices'), join(target, 'notices'), {recursive: true})
  verifyNode(target)
  require('./workbench-distribution.cjs').wireStorage(target)
  execFileSync(join(target, 'node.exe'), [join(target, 'out', 'server-main.js'), '--version'], {timeout: 30_000})
  verifyNode(target)
}
