// VS Code test driver. Only activates inside the explicitly designated disposable copy.
const vscode = require('vscode')
const {join,resolve} = require('node:path')
const {writeFileSync} = require('node:fs')
const {performance} = require('node:perf_hooks')
const sleep = ms => new Promise(r=>setTimeout(r,ms))
exports.activate = async () => {
  if (process.env.ASTRA_WORKSPACE_LINKS === '1') return // Driven by import-test.cjs.
  const base = process.env.ASTRA_MEASURE_ROOT
  const report = process.env.ASTRA_MEASURE_JSON
  if (!base || !report || resolve(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '').toLowerCase() !== base.toLowerCase()) return
  const save = data => writeFileSync(report, JSON.stringify(data))
  try {
    const api = vscode.commands
    if (process.env.ASTRA_DEBUG === '1') {
      save(await require('./debug.cjs')(base))
      return
    }
    if (process.env.ASTRA_CONTRIBUTIONS === '1') {
      save(await require('./contributions.cjs')())
      return
    }
    if (process.env.ASTRA_TASKS === '1') {
      save({ version: vscode.version, timings: await require('./tasks.cjs')() })
      return
    }
    if (process.env.ASTRA_WAREHOUSE === '1') {
      save(await require('./warehouse.cjs')(base, report))
      return
    }
    if (process.env.ASTRA_SESSION_EXPECTED) {
      const marker = vscode.Uri.file(join(base,'session-status.txt'))
      await api.executeCommand('qa.session.focus')
      for (let attempt=0;attempt<150;attempt++) {
        const bytes=await vscode.workspace.fs.readFile(marker).then(value=>value,()=>undefined)
        if (bytes && Buffer.from(bytes).toString()===process.env.ASTRA_SESSION_EXPECTED) {
          save({version:vscode.version,session:process.env.ASTRA_SESSION_EXPECTED})
          return
        }
        await sleep(200)
      }
      throw Error('Session did not reach the expected state')
    }
    const uri = vscode.Uri.file(join(base,'probe.ts'))
    const doc = await vscode.workspace.openTextDocument(uri)
    // Opening another preview can replace the file whose diagnostics we need.
    // Pin the probe in this disposable profile just as the SXCLAW driver does.
    await vscode.window.showTextDocument(doc, {preview:false})
    const core = vscode.Uri.file(join(base,'core.ts'))
    await vscode.workspace.openTextDocument(core)
    const rows = []
    for(const mode of ['cold','warm']) {
      const timed = async(fn) => {
        const start=performance.now()
        const result=await fn()
        return [result, Math.round((performance.now()-start)*10)/10]
      }
      const pos = new vscode.Position(1,20)
      const [defs,definitionMs] = await timed(async()=>{
        for(let i=0;i<60;i++) {
          const defs=await api.executeCommand('vscode.executeDefinitionProvider',uri,pos)
          if(defs?.some(d=>(d.targetUri || d.uri).fsPath.endsWith('core.ts'))) return defs
          await sleep(200)
        }
        throw Error('No definition')
      })
      const [refs,referencesMs] = await timed(()=>api.executeCommand('vscode.executeReferenceProvider',uri,pos))
      const [edit,renameMs] = await timed(()=>api.executeCommand('vscode.executeDocumentRenameProvider',core,new vscode.Position(0,17),'reprice'))
      const [completion,completionMs] = await timed(()=>api.executeCommand('vscode.executeCompletionItemProvider',uri,new vscode.Position(2,20)))
      const [local,localMs]=await timed(()=>api.executeCommand('vscode.executeDefinitionProvider',uri,new vscode.Position(2,16)))
      if (!local.some(d=>(d.targetRange||d.range).start.line===1)) throw Error('Local jump failed')
      const [matches,filesMs]=await timed(()=>vscode.workspace.fs.readDirectory(vscode.Uri.file(join(base,'orders'))))
      const hasDiagnostic=()=>vscode.languages.getDiagnostics(uri).some(d=>d.range.start.line===3 && d.severity===vscode.DiagnosticSeverity.Error)
      let refocused = false
      for (let i = 0; i < 300 && !hasDiagnostic(); i++) {
        // Overlapping language requests occasionally cancel the first
        // diagnostic pass. Revisit the unchanged tab once and record it.
        if (i === 50) {
          await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(core), {preview:false})
          await vscode.window.showTextDocument(doc, {preview:false})
          refocused = true
        }
        if (vscode.window.activeTextEditor?.document !== doc) {
          await vscode.window.showTextDocument(doc, {preview:false})
        }
        await sleep(100)
      }
      if(!hasDiagnostic() || matches.length!==320) throw Error('After 30s, diagnostic=' + hasDiagnostic() + ', files=' + matches.length + ', codes=' + JSON.stringify(vscode.languages.getDiagnostics(uri).map(d => d.code)))
      const edits = edit.entries()
      if (edits.length!==322 || edits.reduce((n,pair)=>n+pair[1].length,0)!==643 || refs.length!==643 || !completion.items.some(i=>i.label==='toFixed')) {
        throw Error('Unexpected results: ' + JSON.stringify({mode,edits:edits.length,refs:refs.length,files:matches.length,first:edits.slice(0,3).map(e=>e[0].path.split('/').pop())}))
      }
      rows.push({mode,definitionMs,referencesMs,renameMs,completionMs,filesMs,
        localMs,diagnostic:true,refocused,files:matches.length,refs:refs.length,refFiles:new Set(refs.map(r=>r.uri.fsPath)).size,renamedFiles:edits.length,
        edits: edits.reduce((n,[_,edits])=>n+edits.length,0),completion:completion.items.some(i=>i.label==='toFixed'),
        local:true,definition:true})
    }
    const sdk = vscode.workspace.getConfiguration().get('js/ts.tsdk.path')
    save({version:vscode.version,sdkVersion:sdk && require(join(sdk,'..','package.json')).version,rows})
  }catch(e){save({error:String(e.stack)})}
  finally { await vscode.commands.executeCommand('workbench.action.quit') }
}
