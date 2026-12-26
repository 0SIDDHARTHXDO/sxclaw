/** Only resolve direct relative imports. Unrelated tabs never contribute text. */
export function relatedExports(path: string, prefix: string, opened: ReadonlyMap<string, () => string>): string[] {
  if (!/\.[cm]?[jt]sx?$/i.test(path)) return []
  const symbols = new Set<string>()
  let budget = 8
  for (const match of prefix.matchAll(/^\s*import\s+(?:[^'"\n;]+\s+from\s+)?["'](\.{1,2}\/[^'"\n]+)["']/gm)) {
    const folder = path.replaceAll('\\', '/').split('/').slice(0, -1)
    let invalid = false
    for (const part of match[1]!.split('/')) {
      if (part === '..') { if (!folder.pop()) invalid = true }
      else if (part && part !== '.') folder.push(part)
    }
    if (invalid) continue
    const spec = folder.join('/')
    const stem = spec.replace(/\.[cm]?jsx?$/, '')
    const reader = [spec, ...['.ts','.tsx','.js','.jsx','.mjs','.mts','.cjs','.cts','/index.ts','/index.tsx','/index.js'].map(ext => stem + ext)]
      .map(candidate => opened.get(candidate)).find(Boolean)
    if (!reader) continue
    for (const m of reader().slice(0, 32_000).matchAll(/^\s*export\s+(?:default\s+)?(?:async\s+)?(?:const|function|class|enum|type|interface|let)\s+([A-Za-z_$][\w$]{1,79})\b/gm)) {
      if (!/secret|password|token|credential|apikey|privatekey/i.test(m[1]!)) symbols.add(m[1]!)
      if (symbols.size === 24) return [...symbols]
    }
    if (--budget === 0) break
  }
  return [...symbols]
}
