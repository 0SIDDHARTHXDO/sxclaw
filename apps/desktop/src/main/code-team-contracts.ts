import { posix } from 'node:path'
import { parseScript } from './code-project-lens'

// Compare static named imports within the approved batch only. Do not load the
// project, execute a bundler, follow aliases, or guess how CommonJS exports map.
function missingImports(files: ReadonlyMap<string, string>) {
  const modules = new Map<string, Set<string>>()
  const requests: { from: string; spec: string; name: string }[] = []
  for (const [path, content] of files) {
    if (!/\.(?:[m]?[jt]sx?)$/i.test(path)) continue
    const names = new Set<string>()
    let complete = true, esm = false
    try {
      for (const node of parseScript(path, content).program.body) {
        if (node.type === 'ImportDeclaration' && node.source.value.startsWith('.')) {
          for (const spec of node.specifiers) {
            if (spec.type === 'ImportSpecifier') requests.push({from:path, spec:node.source.value,
              name:spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value})
          }
        }
        if (node.type === 'ExportAllDeclaration') complete = false
        if (node.type === 'ExportDefaultDeclaration') { esm = true; names.add('default') }
        if (node.type !== 'ExportNamedDeclaration') continue
        esm = true
        const decl = node.declaration
        if (decl?.type === 'VariableDeclaration') {
          for (const variable of decl.declarations) {
            if (variable.id.type === 'Identifier') names.add(variable.id.name)
            else complete = false
          }
        } else if (decl) {
          if ('id' in decl && decl.id?.type === 'Identifier') names.add(decl.id.name)
          else complete = false
        }
        for (const spec of node.specifiers) names.add(spec.exported.type === 'Identifier' ? spec.exported.name : spec.exported.value)
      }
    } catch { continue } // The caller checks syntax of every proposed script.
    if (complete && esm) modules.set(path, names)
  }
  const issues = new Set<string>()
  for (const {from, spec, name} of requests) {
    const base = posix.join(posix.dirname(from), spec)
    const targets = files.has(base) ? [base] : [...files.keys()].filter(key => {
      const stem = key.replace(/\.[m]?[jt]sx?$/i, '')
      return stem === base.replace(/\.js$/, '') || stem === base + '/index'
    })
    if (targets.length !== 1) continue
    const target = targets[0]!
    const exports = modules.get(target)
    if (exports && !exports.has(name)) issues.add(from + ' imports ' + name + ' from ' + target)
  }
  return issues
}

export function checkTeamImports(original: ReadonlyMap<string,string>, proposed: ReadonlyMap<string,string>) {
  const prior = missingImports(original)
  for (const issue of missingImports(proposed)) {
    if (!prior.has(issue)) throw new Error('New missing export. ' + issue + '. Update both files together. No files were merged.')
  }
}
