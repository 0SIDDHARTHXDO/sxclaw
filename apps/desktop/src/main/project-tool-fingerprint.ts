import { createHash } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import type { ProjectToolInstallation } from './provisioning-service'

/** Change detector only: this records an approved probe, not an authenticity replacement for a publisher hash. */
export function projectToolFingerprint(tool: ProjectToolInstallation): string | null {
  const paths = [tool.executable]
  if (tool.tool === 'flutter' && tool.archive && process.platform === 'win32') {
    paths.push(join(tool.home, 'bin', 'cache', 'dart-sdk', 'bin', 'dart.exe'),
      join(tool.home, 'bin', 'cache', 'flutter_tools.snapshot'), join(tool.home, 'bin', 'mingit', 'cmd', 'git.exe'))
  }
  if (tool.tool === 'jdk') paths.push(join(tool.home, 'release'), join(tool.home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'))
  if (tool.tool === 'node') paths.push(join(tool.home, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules/npm/bin/npm-cli.js'))
  if (tool.archive) paths.push(tool.archive)
  const hash = createHash('sha256')
  try {
    for (const path of paths) {
      const stat = lstatSync(path)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) return null
      hash.update(JSON.stringify([realpathSync(path), stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, stat.mode]))
    }
    return hash.digest('hex')
  } catch { return null }
}
