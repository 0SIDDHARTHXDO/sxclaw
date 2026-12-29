// Inspect contributions in a disposable workbench installation. No publisher JS is loaded.
import assert from 'node:assert/strict'
import { readFile, readdir, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, relative, isAbsolute, resolve } from 'node:path'
import onig from 'vscode-oniguruma'
import textmate from 'vscode-textmate'
import json5 from 'json5'

const require = createRequire(import.meta.url)
if (!process.argv[2]) throw Error('Provide the isolated extensions directory')
const installed = resolve(process.argv[2])
const wasm = await readFile(require.resolve('vscode-oniguruma/release/onig.wasm'))
await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset + wasm.byteLength))
const onigLib = Promise.resolve({
  createOnigScanner: patterns => new onig.OnigScanner(patterns),
  createOnigString: text => new onig.OnigString(text)
})
async function read(root, file) {
  const path = await realpath(join(root,file))
  const part = relative(await realpath(root),path)
  assert(!isAbsolute(part) && !part.startsWith('..'))
  return readFile(path,'utf8')
}
const ids = new Set(['beem.monochromator','graphql.vscode-graphql-syntax','r3bl.r3bl-theme',
  'thebearingedge.vscode-sql-lit','rodolphebarbanneau.python-docstring-highlighter'])
const grammars = new Map()
const injections = new Map()
const observed = []
const builtin = resolve('build/code-workbench/extensions')
for (const base of [builtin, installed]) {
  for (const dir of await readdir(base,{withFileTypes:true})) {
    if (!dir.isDirectory()) continue
    const root = join(base,dir.name)
    const manifest = await read(root,'package.json').then(s=>json5.parse(s),()=>null)
    if (!manifest) continue
    const id = (manifest.publisher+'.'+manifest.name).toLowerCase()
    if (base===installed && !ids.has(id)) continue
    const c = manifest.contributes ?? {}
    for (const g of c.grammars ?? []) {
      if (!g.path || !g.scopeName) continue
      grammars.set(g.scopeName, {root, path:g.path})
      for (const target of g.injectTo ?? []) {
        if (!injections.has(target)) injections.set(target,[])
        injections.get(target).push(g.scopeName)
      }
    }
    if (base===builtin) continue
    const stats = {id,version:manifest.version,grammars:c.grammars?.length??0,themes:0,icons:0}
    for (const theme of c.themes??[]) {
      const body = json5.parse(await read(root,theme.path))
      assert(body.colors || body.tokenColors || body.include)
      stats.themes++
    }
    for (const theme of c.iconThemes??[]) {
      const body = json5.parse(await read(root,theme.path))
      assert(Object.keys(body.iconDefinitions).length>0)
      stats.icons++
    }
    observed.push(stats)
  }
}
console.log(observed)
assert.deepEqual(new Set(observed.map(r=>r.id)),ids)
const registry = new textmate.Registry({
  onigLib,
  getInjections: scope => injections.get(scope)??[],
  loadGrammar: async scope => {
    const entry = grammars.get(scope)
    if (!entry) return null
    const body = await read(entry.root,entry.path)
    return entry.path.endsWith('json') ? json5.parse(body) : textmate.parseRawGrammar(body,entry.path)
  }
})
try {
  for (const [language,lines,match] of [
    ['source.js',['const query = sql' + String.fromCharCode(96) + 'SELECT * FROM orders' + String.fromCharCode(96)],'meta.embedded.block.sql'],
    ['source.python',['def total():','    """Compute total.','    Returns:','    """'],'docstring.heading.python'],
    ['source.rust',['let batch: Vec<Order> = Vec::new();'],'meta.generics.monochromator'],
    ['source.graphql',['query Orders { orders { id } }'],'.graphql']
  ]) {
    const grammar = await registry.loadGrammar(language)
    assert(grammar,language)
    let state = textmate.INITIAL
    const scopes = new Set()
    for(const line of lines) {
      const result = grammar.tokenizeLine(line,state,1000)
      assert(!result.stoppedEarly)
      state=result.ruleStack
      for (const token of result.tokens) for (const scope of token.scopes) if(scope!==language) scopes.add(scope)
    }
    assert([...scopes].some(s=>s.includes(match)), language+' produced '+JSON.stringify([...scopes]))
    console.log(language,'matched',match)
  }
} finally {registry.dispose()}
