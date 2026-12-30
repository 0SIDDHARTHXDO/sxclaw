// Each matcher supplies a literal path and a public declaration name. Never
// copy the declaration body, initializer or documentation into the prompt.
function language(path: string) {
  if (/\.[cm]?[jt]sx?$/i.test(path)) return {
    imports: /^\s*(?:import|export)\s+(?:[^'"\n;]+\s+from\s+)?["'](\.{1,2}\/[^'"\n]+)["']/gm,
    symbols: /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:const|function|class|enum|type|interface|let)\s+([A-Za-z_$][\w$]{1,79})\b/gm,
    js:true
  }
  if (/\.(?:c|cc|cpp|cxx|h|hpp|hh|hxx)$/.test(path)) return {
    imports:/^[ \t]*#\s*include\s*"([\w./+-]+\.(?:h|hh|hpp|hxx))"/gm,
    symbols:/^[ \t]*(?:class|struct|enum(?:\s+class)?|namespace|using)\s+([A-Za-z]\w{1,79})\b/gm
  }
  if (path.endsWith('.dart')) return {
    imports:/^[ \t]*(?:import|export)\s+['"]([\w./-]+\.dart)['"]/gm,
    symbols:/^(?:abstract\s+|final\s+)?(?:class|mixin|enum|extension|typedef)\s+([a-zA-Z]\w{1,79})\b/gm
  }
  if (path.endsWith('.py')) return {
    imports:/^[ \t]*from\s+(\.+[\w.]+)\s+import\s+/gm,
    symbols:/^(?:async\s+)?(?:class|def)\s+([A-Za-z]\w{1,79})\b/gm,
    python:true
  }
  return undefined
}

/** Only resolve direct relative imports. Unrelated tabs never contribute text. */
export function relatedExports(path: string, prefix: string, opened: ReadonlyMap<string, () => string>): string[] {
  const rules = language(path)
  if (!rules) return []
  const symbols = new Set<string>()
  const seen = new Set<string>()
  let budget = 8
  for (const match of prefix.matchAll(rules.imports)) {
    const folder = path.replaceAll('\\', '/').split('/').slice(0, -1)
    let invalid = false
    let reference = match[1]!
    if (rules.python) {
      const dots = reference.match(/^\.+/)![0].length
      if (dots > folder.length || dots === reference.length) continue
      reference = '../'.repeat(dots-1) + reference.slice(dots).replaceAll('.','/') + '.py'
    }
    if (reference.startsWith('/') || reference.includes('\\')) continue
    for (const part of reference.split('/')) {
      if (part === '..') { if (!folder.pop()) invalid = true }
      else if (part && part !== '.') folder.push(part)
    }
    if (invalid) continue
    const spec = folder.join('/')
    const stem = spec.replace(/\.[cm]?jsx?$/, '')
    const candidates = rules.js ? [spec, ...['.ts','.tsx','.js','.jsx','.mjs','.mts','.cjs','.cts','/index.ts','/index.tsx','/index.js'].map(ext => stem + ext)] : [spec]
    const resolved = candidates.find(candidate => opened.has(candidate))
    if (!resolved || seen.has(resolved)) continue
    seen.add(resolved)
    for (const m of opened.get(resolved)!().slice(0, 32_000).matchAll(rules.symbols)) {
      if (!/secret|password|token|credential|apikey|privatekey/i.test(m[1]!.replaceAll('_',''))) symbols.add(m[1]!)
      if (symbols.size === 24) return [...symbols]
    }
    if (--budget === 0) break
  }
  return [...symbols]
}
