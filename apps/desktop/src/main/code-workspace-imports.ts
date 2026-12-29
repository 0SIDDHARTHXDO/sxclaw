import { posix } from 'node:path'

// This resolver only returns project-relative candidates. The caller must still
// match a candidate against the scanned files. No Node resolution, config
// execution, node_modules traversal or package installation takes place here.
type Rule = { key: string; esm?: string; cjs?: string }
type Manifest = { name?: string; workspaces: string[]; rules: Rule[] }
const validName = /^(?:@[\w.-]+\/)?[\w.-]+$/
const invalidPart = (part: string) => !part || part === '.' || part === '..' || part === 'node_modules'
const record = (value: unknown): value is Record<string,unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function target(value: unknown, mode: 'require' | 'import', depth = 0): string | undefined {
  if (typeof value === 'string') {
    if (!value.startsWith('./') || value.length > 240 || /[\\:#?%\s]/.test(value) ||
        value.slice(2).split('/').some(invalidPart)) return
    return value.slice(2)
  }
  if (!record(value) || depth >= 4) return
  for (const [condition, item] of Object.entries(value)) {
    if (condition === mode || condition === 'node' || condition === 'default') return target(item,mode,depth + 1)
  }
}

export function workspaceManifest(raw: string): Manifest {
  const json: unknown = JSON.parse(raw)
  if (!record(json)) throw Error('Invalid package manifest')
  const patterns = record(json.workspaces) ? json.workspaces.packages : json.workspaces
  const workspaces = Array.isArray(patterns) ? patterns.slice(0,128)
    .filter((p): p is string => typeof p === 'string' && p.length <= 200)
    .map(p => p.replace(/^(!?)\.\//,'$1').replace(/\/+$/,'')) : []
  const rules: Rule[] = []
  const exports = json.exports
  if (exports === undefined) {
    const main = typeof json.main === 'string' ? json.main.replace(/^\.\//,'') : 'index'
    const entry = target('./' + main,'import')
    if (entry) rules.push({key:'.',esm:entry,cjs:entry})
    rules.push({key:'./*',esm:'*',cjs:'*'})
  } else {
    const entries = record(exports) && Object.keys(exports).some(key => key.startsWith('.'))
      ? Object.entries(exports) : [['.',exports] as const]
    for (const [key,value] of entries.slice(0,256)) {
      if (key !== '.' && (!key.startsWith('./') || key.split('*').length > 2)) continue
      const esm = target(value,'import'), cjs = target(value,'require')
      // A null or unsupported exact export must still block a wildcard.
      rules.push({key,...(esm ? {esm} : {}),...(cjs ? {cjs} : {})})
    }
    const priority = (key:string) => key.includes('*') ? key.indexOf('*') : Infinity
    rules.sort((a,b) => priority(b.key) - priority(a.key) || b.key.length - a.key.length)
  }
  const name = json.name
  return {workspaces,rules,...(typeof name === 'string' && validName.test(name) ? {name} : {})}
}

// Match common npm/Yarn directory declarations (including exclusions).
// Restrict patterns to segments rather than evaluating arbitrary glob syntax.
function member(folder: string, patterns: string[]): boolean {
  const parts = folder.split('/')
  let included = false
  for (const pattern of patterns) {
    const path = pattern.replace(/^!/,'').split('/')
    const recursive = path.at(-1) === '**'
    if (recursive) path.pop()
    if ((recursive ? parts.length > path.length : parts.length === path.length) &&
        path.every((part,i) => part === '*' || part === parts[i])) {
      if (pattern.startsWith('!')) return false
      included = true
    }
  }
  return included
}

export class WorkspacePackages {
  readonly #members = new Map<string, Map<string, {directory:string; manifest:Manifest} | null>>()
  constructor(manifests: Map<string,Manifest>) {
    for (const [directory,manifest] of manifests) {
      if (!manifest.name || directory === '.') continue
      let parent = posix.dirname(directory)
      for (;;) {
        const patterns = manifests.get(parent)?.workspaces
        if (patterns?.length && member(parent === '.' ? directory : directory.slice(parent.length+1), patterns)) {
          const registry = this.#members.get(parent) ?? new Map()
          registry.set(manifest.name, registry.has(manifest.name) ? null : {directory,manifest})
          this.#members.set(parent,registry)
          break
        }
        if (parent === '.') break
        parent = posix.dirname(parent)
      }
    }
  }

  resolve(path: string, spec: string, mode: 'esm' | 'cjs'): {file:string; manifest:string} | undefined {
    if (!this.#members.size || /[\\:#?%\s*]/.test(spec)) return
    const parts = spec.split('/')
    if (parts.some(invalidPart)) return
    const name = parts.splice(0,spec.startsWith('@') ? 2 : 1).join('/')
    const subpath = parts.length ? './' + parts.join('/') : '.'
    let dir = posix.dirname(path)
    while (dir !== '.' && !this.#members.has(dir)) dir = posix.dirname(dir)
    const pkg = this.#members.get(dir)?.get(name)
    if (!pkg) return
    for (const rule of pkg.manifest.rules) {
      const star = rule.key.indexOf('*')
      const start = rule.key.slice(0,star), end = rule.key.slice(star+1)
      if (star < 0 ? rule.key !== subpath : !subpath.startsWith(start) ||
          !subpath.endsWith(end) || subpath.length <= start.length + end.length) continue
      const value = rule[mode]
      if (!value || (star < 0 && value.includes('*'))) return
      const segment = subpath.slice(star,subpath.length-end.length)
      const expanded = value.replaceAll('*', () => segment)
      if (expanded.split('/').some(invalidPart)) return
      return {file:pkg.directory + '/' + expanded, manifest:pkg.directory + '/package.json'}
    }
  }
}
