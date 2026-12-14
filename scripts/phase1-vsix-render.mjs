// Run after extension-service.test.ts with SXCLAW_VSIX_DATA=<sample>/data.
// Load sanitized contributions only. No extension code, personal browser profile or network.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import textmate from 'vscode-textmate'
import onig from 'vscode-oniguruma'
import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const folder = resolve(process.argv[2])
const json = async name => JSON.parse(await readFile(join(folder,name),'utf8'))
const entries = await json('activation.json')
const runtime = await json('runtime.json')
const packages = await json('sample.json')
const require = createRequire(import.meta.url)
const wasm = await readFile(require.resolve('vscode-oniguruma/release/onig.wasm'))
await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.byteLength))
const onigLib = Promise.resolve({
  createOnigScanner: patterns => new onig.OnigScanner(patterns),
  createOnigString: text => new onig.OnigString(text)
})
const code = await build({
  stdin:{resolveDir:process.cwd(), contents:`
    import { editor } from 'monaco-editor/editor/editor.api.js'
    import { SnippetParser } from 'monaco-editor/editor/contrib/snippet/browser/snippetParser.js'
    import { themeToMonaco, monacoThemeId } from './apps/renderer/src/code/extension-theme.ts'
    const parser = new SnippetParser()
    window.checkPackage = ({themes,snippets}) => {
      const result = {themes:0, snippets:0, fallbackThemes:0, issues:[]}
      for (const theme of themes) {
        try {
          const id = monacoThemeId(theme.id)
          const data = themeToMonaco(theme)
          editor.defineTheme(id, { ...data, inherit:true })
          editor.setTheme(id)
          if (!data.rules.length && !Object.keys(data.colors).length) result.fallbackThemes++
          result.themes++
        } catch (error) { result.issues.push(theme.id + ' ' + String(error).slice(0,160)) }
      }
      for (const item of snippets) {
        try {
          if (!item.prefixes.length || !item.body.length) throw Error('Empty snippet')
          parser.parse(item.body.join('\\n')).toString()
          result.snippets++
        } catch(error) { result.issues.push(item.name+' '+String(error).slice(0,160)) }
      }
      editor.setTheme('vs-dark')
      return result
    }
  `},loader:{'.css':'empty','.ttf':'empty'},bundle:true,write:false,platform:'browser'
})
const browser = await chromium.launch({channel:process.env.SXCLAW_CHROMIUM_CHANNEL || 'chrome', headless:true})
const results = []
try {
  const page = await browser.newPage({offline:true})
  await page.addScriptTag({content:code.outputFiles[0].text})
  for (const {id,version,sha256} of packages) {
    if (!/^[a-z0-9_-]+\.[a-z0-9_.-]+$/.test(id)) throw Error('Invalid sample ID')
    const row = entries.find(e=>e.id===id && e.sha256===sha256 && e.version===version)
    if (!row) throw Error('Unverified sample '+id)
    if(!row.usable) {
      const host = runtime.find(e=>e.id===id && e.version===version)
      const state = host?.installed ? 'host-registered' : host?.bundled ? 'bundled' : 'rejected'
      results.push({id,version,state,detail:host?.bundled || row.reason})
      continue
    }
    const data = await json('data/'+id+'.json')
    if (data.id!==id || data.sha256!==sha256 || data.version!==version) throw Error('Stale data '+id)
    const result = await page.evaluate(data=>window.checkPackage(data),{themes:data.themes,snippets:data.snippets})
    const registry = new textmate.Registry({onigLib,loadGrammar:async scope=>{
      const text=data.syntax.find(g=>g.scopeName===scope)?.content
      return text ? textmate.parseRawGrammar(text,scope+(text.trimStart().startsWith('{')?'.json':'.plist')) : null
    }})
    let grammars = 0
    for(const g of data.syntax){
      try {
        const grammar=await registry.loadGrammar(g.scopeName)
        const line=grammar.tokenizeLine('const int answer = 42; // "hello"',textmate.INITIAL,500)
        if(!line.tokens.length || line.stoppedEarly) throw Error('Tokenizer failed')
        grammars++
      } catch(error) {result.issues.push(g.scopeName+' '+String(error).slice(0,160))}
    }
    registry.dispose()
    if(grammars!==row.grammars || result.themes!==row.themes || result.snippets!==row.snippets) result.issues.push('Count mismatch')
    results.push({id,version,state:result.issues.length?'inspect':'editor',grammars,...result})
  }
} finally { await browser.close() }
await writeFile(join(folder,'render.json'),JSON.stringify(results,null,2))
console.log(Object.fromEntries(['themes','snippets','grammars','fallbackThemes'].map(k=>[k,results.reduce((n,r)=>n+(r[k]||0),0)])))
const issues=results.filter(r=>r.state==='inspect'||r.state==='rejected')
console.log(results.length,'packages',issues)
if (issues.some(r=>r.state==='inspect') || !results.length) process.exitCode=1
