// Check actual VSIX assets, including the archive versions shadowed by built-ins.
// Run in the build workspace after phase1-host-install.mjs. No publisher code runs.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join, posix, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { unzipSync } from 'fflate'
import { parseJsoncLoose } from '../apps/desktop/src/main/extension-jsonc.ts'
import textmate from 'vscode-textmate'
import onig from 'vscode-oniguruma'

const root = resolve(process.argv[2])
const read = async name => JSON.parse(await readFile(join(root, name), 'utf8'))
const hashes = await read('sample.json')
const hosts = await read('runtime.json')
const require = createRequire(import.meta.url)
const wasm = await readFile(require.resolve('vscode-oniguruma/release/onig.wasm'))
await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength))
const onigLib = Promise.resolve({
  createOnigScanner: patterns => new onig.OnigScanner(patterns),
  createOnigString: text => new onig.OnigString(text)
})
const results = []
for (const { id, version } of hosts) {
  if (!/^[a-z0-9_-]+\.[a-z0-9_.-]+$/.test(id)) throw Error('Invalid package ID')
  const bytes = await readFile(join(root, id + '.vsix'))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (!hashes.some(r => r.id === id && r.version === version && r.sha256 === sha256)) throw Error('Unrecognized package ' + id)
  let size = 0
  const archive = unzipSync(bytes, { filter(entry) {
    size += entry.originalSize
    if (size > 256 * 1024 * 1024) throw Error('Archive too large')
    return entry.name.startsWith('extension/')
  } })
  const windowsPaths = new Map()
  const casing = new Set()
  for (const key of Object.keys(archive)) {
    const lower = key.toLowerCase()
    windowsPaths.set(lower, windowsPaths.has(lower) ? null : key)
  }
  function asset(path, parent = 'extension/package.json') {
    const key = posix.normalize(posix.join(posix.dirname(parent), path))
    const found = archive[key] ? key : windowsPaths.get(key.toLowerCase())
    if (!key.startsWith('extension/') || !found || !archive[found]?.length) throw Error('Missing asset ' + key)
    if (found !== key) casing.add(key)
    return found
  }
  const source = key => new TextDecoder().decode(archive[key])
  function parse(key) {
    const raw = source(key)
    if (raw.trimStart().startsWith('<')) return textmate.parseRawGrammar(raw, 'data.plist')
    const config = parseJsoncLoose(raw)
    if (!config || typeof config !== 'object') throw Error('Invalid JSONC ' + key)
    return config
  }
  const pkg = parse(asset('package.json'))
  if ((pkg.publisher + '.' + pkg.name).toLowerCase() !== id || pkg.version !== version || pkg.main || pkg.browser) throw Error('Unexpected manifest ' + id)
  const rows = pkg.contributes || {}
  const result = { id, version, sha256, themes: 0, icons: 0, snippets: 0, grammars: 0, dependencies: pkg.extensionDependencies || [], issues: [] }
  const parsed = new Map()
  const guard = (label, fn) => {
    try { fn() } catch (error) { result.issues.push(label + ' ' + String(error).slice(0,180)) }
  }
  for (const key of ['themes','iconThemes','productIconThemes','snippets','grammars']) {
    for (const item of rows[key] || []) guard(item.path, () => {
      const path = asset(item.path)
      const data = parse(path)
      if (key === 'themes') {
        if (data.include) parse(asset(data.include, path))
        if (typeof data.tokenColors === 'string') parse(asset(data.tokenColors, path))
        if (!data.colors && !data.tokenColors && !data.settings && !data.include && !data.semanticTokenColors) throw Error('Empty palette')
        result.themes++
      } else if (key === 'grammars') {
        if (!item.scopeName) throw Error('Missing scope')
        parsed.set(item.scopeName, data)
      } else if (key === 'snippets') {
        const snippets = Object.values(data).filter(s => s?.prefix && (typeof s.body === 'string' || Array.isArray(s.body)))
        if (!snippets.length) throw Error('No usable snippets')
        result.snippets += snippets.length
      } else {
        for (const def of Object.values(data.iconDefinitions || {})) {
          if (def.iconPath) guard(item.path, () => asset(def.iconPath, path))
        }
        for (const font of data.fonts || []) for (const src of font.src || []) asset(src.path, path)
        result.icons++
      }
    })
  }
  const registry = new textmate.Registry({onigLib, loadGrammar: async name => parsed.get(name) || null})
  for (const name of parsed.keys()) {
    try {
      const grammar = await registry.loadGrammar(name)
      const line = grammar.tokenizeLine('const total = 4 + 5; // "test"', textmate.INITIAL, 500)
      if (line.stoppedEarly || !line.tokens.length) throw Error('Tokenizer failed')
      result.grammars++
    } catch (error) { result.issues.push(name + ' ' + String(error).slice(0,180)) }
  }
  registry.dispose()
  result.caseMismatch = [...casing]
  result.issues = [...new Set(result.issues)]
  results.push(result)
}
await writeFile(join(root, 'host-assets.json'), JSON.stringify(results, null, 2))
console.log(results.length, 'archives', results.filter(r => r.issues.length).map(r => [r.id, r.issues.slice(0,2)]))
if (!results.length || results.some(r => r.issues.length || r.caseMismatch.length)) process.exitCode = 1
