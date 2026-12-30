import { posix } from 'node:path'

// Only resolve within the already screened project snapshot. Never execute a
// language's loader, inspect global packages or open paths supplied by source.
const cpp = /\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|inl|ipp)$/i
const quoted = /^#\s*include\s*"([\w./+-]+)"\s*$/
const rustRoot = /^(?:lib|main|mod)\.rs$/
const jvm = /\.(?:java|kt)$/
const simplePath = /^[\w./+-]+$/

// Preserve quoted import arguments while excluding commented-out declarations
// and multiline strings. Dynamic expressions aren't evidence for a build.
function* declarations(path: string, text: string) {
  const script = /\.(?:py|rb)$/.test(path)
  let close = ''
  for (const line of text.split(/\r?\n/)) {
    let code = close ? '!' : ''
    for (let i = 0; i < line.length;) {
      if (close) {
        const end = line.indexOf(close, i)
        if (end < 0) break
        i = end + close.length
        close = ''
        continue
      }
      if (script ? line[i] === '#' : line.startsWith('//', i)) break
      if (!script && line.startsWith('/*', i)) {
        close = '*/'
        code += ' '
        i += 2
        continue
      }
      const c = line[i]!
      if (c === '"' || c === "'" || c === '\x60') {
        if (line.startsWith(c.repeat(3), i)) {
          close = c.repeat(3)
          code += '!'
          i += 3
          continue
        }
        const start = i++
        while (i < line.length) {
          if (line[i] === '\\') i += 2
          else if (line[i++] === c) break
        }
        code += line.slice(start, i)
      } else { code += c; i++ }
    }
    if (code.trim()) yield code.trim()
  }
}

export function sourceImports(path: string, text: string): string[] | undefined {
  if (!cpp.test(path) && !/\.(?:rs|rb|dart|php|py|java|kt|go)$/.test(path)) return
  const specs = new Set<string>()
  let goGroup = false
  for (const line of declarations(path, text)) {
    if (specs.size >= 1024) break
    let value: string | undefined
    if (cpp.test(path)) value = quoted.exec(line)?.[1]
    else if (path.endsWith('.rs')) value = /^(?:pub(?:\(\w+\))?\s+)?mod\s+(\w+)\s*;$/.exec(line)?.[1]
    else if (path.endsWith('.rb')) value = /^require_relative(?:\s+|\s*\(\s*)['"]([\w./+-]+)['"]\s*\)?$/.exec(line)?.[1]
    else if (path.endsWith('.php')) value = /^(?:<\?php\s+)?(?:require|include)(?:_once)?\s*\(?\s*__DIR__\s*\.\s*['"]\/([\w./+-]+)['"]\s*\)?\s*;$/.exec(line)?.[1]
    else if (path.endsWith('.dart')) value = /^(?:import|export|part)\s+['"]([\w./+-]+\.dart)['"](?:\s+(?:as|show|hide)\s+[\w, ]+)?\s*;$/.exec(line)?.[1]
    else if (jvm.test(path)) {
      const decl = /^(import|package)\s+([\w.]+)(?:\s+as\s+\w+)?\s*;?$/.exec(line)
      if (decl) value = (decl[1] === 'package' ? 'package:' : '') + decl[2]
    } else if (path.endsWith('.go')) {
      if (/^import\s*\($/.test(line)) { goGroup = true; continue }
      if (line === ')') { goGroup = false; continue }
      if (goGroup || /^import\s/.test(line)) value = /^(?:import\s+)?(?:[\w.]+\s+)?"([\w./+-]+)"$/.exec(line)?.[1]
    } else {
      const from = /^from\s+([.\w]+)\s+import\s+(.+)$/.exec(line)
      const items = from?.[2] ?? /^import\s+(.+)$/.exec(line)?.[1]
      if (!items) continue
      const base = from?.[1] ?? ''
      if (/\w$/.test(base)) specs.add(base)
      for (const item of items.replace(/^\(|\)$/g,'').split(',')) {
        const name = /^([\w.]+)(?:\s+as\s+\w+)?$/.exec(item.trim())?.[1]
        if (name) specs.add(base + (/\w$/.test(base) ? '.' : '') + name)
      }
    }
    if (value) specs.add(value)
  }
  return [...specs]
}

type Snapshot = ReadonlyMap<string, { imports: string[] }>

export class SourceLinks {
  readonly #types = new Map<string, string | null>()
  readonly #go = new Map<string, string[]>()
  constructor(readonly files: Snapshot, modules: Map<string,string>) {
    for (const [path, file] of files) {
      if (jvm.test(path)) {
        const pkg = file.imports.find(spec => spec.startsWith('package:'))
        if (!pkg) continue
        const name = pkg.slice(8) + '.' + posix.basename(path, posix.extname(path))
        this.#types.set(name, this.#types.has(name) ? null : path)
      }
      if (modules.size && path.endsWith('.go') && !path.endsWith('_test.go')) {
        const dir = posix.dirname(path)
        let root = dir
        while (root !== '.' && !modules.has(root)) root = posix.dirname(root)
        const mod = modules.get(root)
        if (!mod) continue
        const relative = root === '.' ? dir : dir.slice(root.length).replace(/^\//,'')
        const id = mod === 'std' ? relative : posix.join(mod, relative)
        const list = this.#go.get(id) ?? []
        if (list.length < 12) list.push(path)
        this.#go.set(id, list)
      }
    }
  }

  // Package membership alone doesn't prove a build variant or classpath.
  // These are navigation hints and never schedule a project command.
  hints(path: string, spec: string): string[] | undefined {
    if (path.endsWith('.go')) return this.#go.get(spec) ?? []
    if (!jvm.test(path)) return
    const type = this.#types.get(spec)
    return type ? [type] : []
  }

  resolve(path: string, spec: string): string | null | undefined {
    if (!cpp.test(path) && !/\.(?:rs|rb|php|dart)$/.test(path)) return
    if (!simplePath.test(spec) || spec.startsWith('/')) return null
    const dir = posix.dirname(path)
    if (path.endsWith('.rs')) {
      if (!/^\w+$/.test(spec)) return null
      const base = posix.join(dir, rustRoot.test(posix.basename(path)) ? '' : posix.basename(path,'.rs'), spec)
      const hits = [base + '.rs', base + '/mod.rs'].filter(file => this.files.has(file))
      return hits.length === 1 ? hits[0] : null
    }
    const target = posix.join(dir, path.endsWith('.rb') && !spec.endsWith('.rb') ? spec + '.rb' : spec)
    if (cpp.test(path) ? !cpp.test(target) : !target.endsWith(posix.extname(path))) return null
    return this.files.has(target) ? target : null
  }
}
