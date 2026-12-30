import { posix } from 'node:path'

export type ImpactRequest = { paths: string[]; folders: string[] }
export type Impact = { projects: string[]; partial: boolean; visited: number }
type Consumers = ReadonlyMap<string, readonly {path:string; via:string}[]>
export type ProjectReferences = ReadonlyMap<string, readonly string[]>
export const msbuildInput = /\.(?:cs|csproj|vcxproj|c|cc|cpp|cxx|h|hh|hpp|hxx|xaml|resx|rc)$/iu

/** Use the actual task cwd for approval, even when Windows supplied backslashes. */
export function projectOwner(folders: readonly string[]) {
  const byPath = new Map(folders.map(dir => [posix.normalize(dir.replaceAll('\\','/')).replace(/\/$/,''),dir]))
  return (file:string) => {
    let dir = posix.dirname(file.replaceAll('\\','/'))
    while (dir !== '.' && dir !== '/') {
      const found = byPath.get(dir)
      if (found) return found
      dir = posix.dirname(dir)
    }
    return '.'
  }
}

// Only follow concrete file imports. A route match, symbol guess, etc. may
// suggest files to read but is never enough to request another project's scripts.
export function affectedProjects({paths,folders}:ImpactRequest, consumers:Consumers, references?:ProjectReferences): Impact {
  const owner = projectOwner(folders)
  const queue = [...new Set(paths.map(path => path.replaceAll('\\','/')))]
  const seen = new Set(queue)
  const projects = new Set(queue.map(owner))
  const edges = new Map<string,Set<string>>()
  let scanned = 0, partial = false
  if (references?.size && queue.some(file => msbuildInput.test(file))) {
    // Walk from an edited project to the projects that reference its exact
    // manifest. A runnable folder can have several projects, so on a source
    // edit use every manifest there and flag ambiguous ownership for review.
    const key = (file:string) => process.platform === 'win32' ? file.toLowerCase() : file
    const actual = new Map([...references.keys()].map(path => [key(path),path]))
    const dependents = new Map<string,Set<string>>()
    const counts = new Map<string,number>()
    const known = new Set(folders)
    for (const [path,targets] of references) {
      const project = owner(path)
      counts.set(project,(counts.get(project) ?? 0)+1)
      for (const target of targets) {
        const match = actual.get(key(target))
        if (!match) continue
        const dependency = owner(match)
        if (dependency === project) continue
        const list = dependents.get(dependency) ?? new Set<string>()
        list.add(project)
        dependents.set(dependency,list)
      }
    }
    const pending = new Set(queue.filter(path=>msbuildInput.test(path)).map(owner))
    for (const project of pending) {
      if ((counts.get(project) ?? 0) > 1) partial = true
      for (const consumer of dependents.get(project) ?? []) {
        if (!known.has(consumer)) { partial = true; continue }
        const next = edges.get(project) ?? new Set<string>()
        edges.set(project,next.add(consumer))
        projects.add(consumer)
        pending.add(consumer)
      }
    }
  }
  outer: for (let i = 0; i < queue.length; i++) {
    const file = queue[i]!
    const from = owner(file)
    const next = consumers.get(file) ?? []
    if (next.length >= 2000) partial = true
    for (const link of next) {
      if (++scanned > 30_000 || seen.size >= 10_000) { partial = true; break outer }
      if (link.via !== 'import' || !/\.(?:[cm]?[jt]sx?|py|rb|php|dart|rs|c|cc|cpp|cxx|h|hh|hpp|hxx|inl|ipp)$/i.test(link.path)) continue
      const to = owner(link.path)
      // A project outside all known roots has no command to approve.
      if (from !== to && (to !== '.' || folders.includes('.'))) {
        projects.add(to)
        const dependents = edges.get(from) ?? new Set<string>()
        dependents.add(to)
        edges.set(from,dependents)
      }
      if (seen.has(link.path)) continue
      seen.add(link.path)
      queue.push(link.path)
    }
  }
  // Check shared packages before consumers, even if a consumer was edited first.
  const incoming = new Map<string,number>([...projects].map(p => [p,0]))
  for (const [from,targets] of edges) {
    if (projects.has(from)) for (const to of targets) incoming.set(to,incoming.get(to)!+1)
  }
  const order = [...projects].filter(p => !incoming.get(p)).sort()
  for (const project of order) {
    for (const next of edges.get(project) ?? []) {
      incoming.set(next,incoming.get(next)!-1)
      if (!incoming.get(next)) order.push(next)
    }
  }
  // Cyclic projects still need checks, once per folder.
  const cycle = [...projects].filter(p => incoming.get(p)).sort()
  return {projects:order.concat(cycle),partial,visited:seen.size}
}
