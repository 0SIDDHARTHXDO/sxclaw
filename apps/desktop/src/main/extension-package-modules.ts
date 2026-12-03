import { lstatSync, readFileSync, realpathSync, type Stats } from 'node:fs'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'

export interface PackageModule { filename: string; source: string; format: 'commonjs' | 'json' }
export type PackageModuleReader = (specifier: string, parent: string) => PackageModule
const MAX_FILE = 2 * 1024 * 1024
const MAX_TOTAL = 16 * 1024 * 1024
const MAX_FILES = 256

/** Read only packaged code/data. Never delegate to Node's ambient require resolver. */
export function createPackageModuleReader(packageRoot: string): PackageModuleReader {
  const root = realpathSync(packageRoot)
  const sources = new Map<string, string>()
  let bytes = 0
  const confined = (path: string): string => {
    const local = relative(root, path)
    if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error('Module path is outside the extension package.')
    return local
  }
  const metadata = (path: string): Stats | null => {
    const local = confined(path)
    let cursor = root
    for (const segment of local.split(sep).filter(Boolean)) {
      cursor = resolve(cursor, segment)
      try {
        const info = lstatSync(cursor)
        if (info.isSymbolicLink()) throw new Error('Extension module symlinks are not supported.')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return null
        throw error
      }
    }
    // Recheck real confinement before reading, including a replaced package root.
    if (realpathSync(root) !== root) throw new Error('The extension package root changed.')
    confined(realpathSync(path))
    return lstatSync(path)
  }
  const read = (path: string): string => {
    const cached = sources.get(path)
    if (cached !== undefined) return cached
    const info = metadata(path)
    if (!info?.isFile() || info.size > MAX_FILE) throw new Error('An extension module is missing or exceeds 2 MB.')
    if (sources.size >= MAX_FILES || bytes + info.size > MAX_TOTAL) throw new Error('Extension module graph exceeds its 256-file / 16 MB limit.')
    const data = readFileSync(path)
    if (data.byteLength > MAX_FILE || bytes + data.byteLength > MAX_TOTAL) throw new Error('Extension module source exceeds its size limit.')
    bytes += data.byteLength
    const source = data.toString('utf8').replace(/^\uFEFF/u, '')
    sources.set(path, source)
    return source
  }
  const locateFile = (path: string): string | null => {
    for (const candidate of [path, `${path}.js`, `${path}.json`]) {
      const info = metadata(candidate)
      if (!info?.isFile()) continue
      if (!['.js', '.cjs', '.json'].includes(extname(candidate))) throw new Error('Only CommonJS .js/.cjs and JSON package modules are supported.')
      return candidate
    }
    return null
  }
  const locate = (path: string, visited = new Set<string>()): string | null => {
    if (visited.has(path) || visited.size >= 16) throw new Error('Recursive extension package entry resolution.')
    visited.add(path)
    const file = locateFile(path)
    if (file) return file
    if (!metadata(path)?.isDirectory()) return null
    const manifestPath = resolve(path, 'package.json')
    if (metadata(manifestPath)?.isFile()) {
      const manifest: unknown = JSON.parse(read(manifestPath))
      const main = typeof manifest === 'object' && manifest !== null ? (manifest as { main?: unknown }).main : undefined
      if (typeof main === 'string' && main.length > 0) {
        if (isAbsolute(main) || /[\0:\\]/u.test(main)) throw new Error('Invalid extension package main path.')
        const entry = resolve(path, main)
        confined(entry)
        if (entry !== path) {
          const target = locate(entry, visited)
          if (target) return target
        }
      }
    }
    return locateFile(resolve(path, 'index'))
  }
  return (specifier, parent) => {
    if (!(specifier.startsWith('./') || specifier.startsWith('../')) || /[\0:\\]/u.test(specifier) || specifier.length > 4096) {
      throw new Error('Only relative package modules and the scoped "vscode" API are available to extensions.')
    }
    if (isAbsolute(parent) || /[\0:\\]/u.test(parent)) throw new Error('Invalid parent extension module.')
    const parentPath = resolve(root, parent)
    confined(parentPath)
    const path = locate(resolve(dirname(parentPath), specifier))
    if (!path) throw new Error(`Cannot find packaged module "${specifier}" from "${parent}".`)
    return { filename: confined(path).split(sep).join('/'), source: read(path), format: extname(path) === '.json' ? 'json' : 'commonjs' }
  }
}
