import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseDotnetProjectMetadata } from './dotnet-project'

// This is a conservative check for the "last build" shortcuts. It never runs
// project files. A partial walk cannot be used as evidence that an EXE is fresh.
const maxEntries = 120_000
const maxProjects = 512
const commonOutputs = new Set(['.git', '.idea', '.vs', 'node_modules', 'bin', 'obj', 'out', 'dist', 'build'])
const nativeOutputs = new Set(['CMakeFiles', 'Testing', '_deps'])
const managed = /\.(?:cs|csproj|vb|vbproj|fs|fsi|fsproj|props|targets|resx|xaml|razor|cshtml|editorconfig|manifest|config|ruleset)$/iu
const native = /\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|inl|ipp|ixx|cppm|cuh|cu|rc|def|cmake|vcxproj|props|targets)$/iu
const sharedFiles = ['Directory.Build.props', 'Directory.Build.targets', 'Directory.Packages.props', 'global.json']

function inside(root: string, file: string): boolean {
  const rel = relative(root, file)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

export async function buildInputsChanged(
  workspace: string, directory: string, outputTime: number, projectFile?: string
): Promise<boolean> {
  const root = resolve(workspace)
  const managedProject = projectFile !== undefined
  const folders = new Set([resolve(directory)])
  const checked = new Set<string>()
  let budget = maxEntries
  try {
    if (!Number.isFinite(outputTime) || !inside(root, directory)) return true
    const canonicalRoot = await realpath(root)
    const confined = async (file: string) => inside(root, file) &&
      relative(resolve(canonicalRoot, relative(root, file)), await realpath(file)) === ''
    if (projectFile) {
      const projects = new Set([resolve(projectFile)])
      const ancestors = new Set<string>()
      for (const project of projects) {
        if (projects.size > maxProjects || !await confined(project)) return true
        const meta = await lstat(project)
        if (!meta.isFile() || meta.size > 512 * 1024 || meta.mtimeMs > outputTime) return true
        const xml = await readFile(project, 'utf8')
        const parsed = parseDotnetProjectMetadata(xml)
        const base = dirname(project)
        folders.add(base)
        for (let dir = base; !ancestors.has(dir); dir = dirname(dir)) {
          if (!inside(root, dir)) return true
          ancestors.add(dir)
          if (relative(root, dir) === '') break
        }
        for (const item of parsed.metadata.projectReferences) {
          if (!/\.(csproj|fsproj|vbproj)$/iu.test(item) || /[:*?]/u.test(item)) return true
          const target = resolve(base, item.replace(/\\/gu, '/'))
          if (!inside(root, target)) return true
          projects.add(target)
        }
        if (parsed.notes.some(note => note.includes('ProjectReference'))) return true
      }
      for (const dir of ancestors) {
        const times = await Promise.all(sharedFiles.map(async name => {
          try {
            const item = await lstat(join(dir, name))
            return !item.isFile() || item.mtimeMs > outputTime
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
            return false
          }
        }))
        if (times.some(Boolean)) return true
      }
    }
    // Yield between batches. Avoid one synchronous filesystem call per source
    // on the Electron main thread. Reuse overlapping subtrees only in this run.
    let pending: string[] = []
    const flush = async () => {
      const batch = pending
      pending = []
      const stats = await Promise.all(batch.map(file => lstat(file)))
      return stats.some(s => !s.isFile() || s.mtimeMs > outputTime)
    }
    for (const dir of folders) {
      if (checked.has(dir)) continue
      checked.add(dir)
      if (!await confined(dir)) return true
      const entries = await readdir(dir, { withFileTypes: true })
      budget -= entries.length
      if (budget < 0) return true
      for (const entry of entries) {
        const name = entry.name
        if (entry.isSymbolicLink()) return true
        if (entry.isDirectory()) {
          if (commonOutputs.has(name) || (managedProject ? name === 'packages' :
            nativeOutputs.has(name) || name.startsWith('cmake-build-'))) continue
          folders.add(join(dir, name))
          continue
        }
        const source = managedProject ? managed.test(name) || name === 'packages.lock.json'
          : native.test(name) || /^CMake(?:Lists\.txt|(?:User)?Presets\.json)$/iu.test(name)
        if (!source) continue
        if (!entry.isFile()) return true
        pending.push(join(dir, name))
        if (pending.length === 32 && await flush()) return true
      }
    }
    return await flush()
  } catch {
    return true
  }
}
