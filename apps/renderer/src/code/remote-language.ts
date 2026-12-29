import type { editor, IDisposable } from 'monaco-editor'
import type { RemoteLanguageInput } from '@openassist/shared-contracts'
import type { MonacoApi } from './monaco-setup'

type Payload<T> = T extends unknown ? Omit<T,'handle'|'sessionId'> : never
type Query = Payload<RemoteLanguageInput>

// Scope providers to one opaque model. Language servers receive plain text,
// never a local file URI, a shell command, or an editor action to execute.
export function connectLanguage(api:MonacoApi, model:editor.ITextModel, sessionId:string, path:string[], report:(text:string)=>void, offer:(item:{path:string[];line:number;column:number})=>void) {
  const {monaco} = api
  const handle = crypto.randomUUID()
  const registrations:IDisposable[] = []
  let closed = false
  let connected = false
  let version = 1
  let timer:ReturnType<typeof setInterval> | undefined
  let pending:ReturnType<typeof setTimeout> | undefined
  const send = (request:Query) => window.desktopApi.codeterm.remoteLanguage({...request,sessionId,handle})
  function close() {
    if (closed) return
    closed = true
    clearInterval(timer)
    clearTimeout(pending)
    for (const registration of registrations) registration.dispose()
    if (!model.isDisposed()) monaco.editor.setModelMarkers(model,handle,[])
    void send({action:'stop'}).catch(()=>{})
  }
  function fail(message:string) {
    if (!closed) { close(); report(message) }
  }
  let synced = -1
  let syncing: Promise<void> | undefined
  async function drain() {
    while (connected && !closed && synced !== model.getVersionId()) {
      const revision = model.getVersionId()
      const text = model.getValue()
      if (text.length > 524288) return fail('The draft exceeds the remote language tools limit.')
      const result = await send({action:'change', version:++version, text})
      if (result.kind === 'error') return fail(result.message)
      synced = revision
    }
  }
  // Hover, symbols and save must wait for the acknowledged revision. Read the
  // latest draft after each write so rapid edits never queue full text copies.
  async function flush(): Promise<void> {
    clearTimeout(pending)
    while (connected && !closed && synced !== model.getVersionId()) {
      syncing ??= drain().finally(() => { syncing = undefined })
      await syncing
    }
  }
  let checking = false
  async function diagnostics() {
    if (closed || checking || synced !== model.getVersionId()) return
    checking = true
    try {
      const result = await send({action:'diagnostics'})
      if (closed) return
      if (result.kind === 'error') return fail(result.message)
      if (result.kind !== 'diagnostics' || result.version !== version || synced !== model.getVersionId()) return
      const severity = {error:monaco.MarkerSeverity.Error,warning:monaco.MarkerSeverity.Warning,info:monaco.MarkerSeverity.Info,hint:monaco.MarkerSeverity.Hint}
      monaco.editor.setModelMarkers(model,handle,result.items.map(item=>({
        message:item.message,severity:severity[item.severity],source:'Remote',
        startLineNumber:item.start.line+1,startColumn:item.start.character+1,
        endLineNumber:item.end.line+1,endColumn:item.end.character+1
      })))
    } catch { fail('Remote language connection interrupted.') }
    finally {checking = false}
  }
  async function start() {
    const ready = await send({action:'start',path})
    if (closed) return
    if (ready.kind !== 'ready') return fail(ready.kind==='error'?ready.message:'Language server unavailable.')
    connected = true
    // A file may have changed between opening the editor and connecting.
    await flush()
    if (closed) return
    const selector = {scheme:model.uri.scheme,language:model.getLanguageId()}
    const requestAt = async (action:'hover'|'definition'|'completion'|'references',line:number,character:number) => {
      const at = model.getVersionId()
      try {
        await flush()
        if (closed || model.getVersionId() !== at) return
        const result = await send({action,position:{line:line-1,character:character-1}})
        if (!closed && model.getVersionId() === at) return result
      } catch {fail('Remote language connection interrupted.')}
      return
    }
    registrations.push(
      model.onDidChangeContent(()=>{
        clearTimeout(pending)
        pending=setTimeout(()=>{void flush().catch(()=>fail('Could not sync the remote draft.'))},250)
      }),
      monaco.languages.registerHoverProvider(selector,{
        async provideHover(doc,pos,token) {
          if (doc !== model) return null
          const result = await requestAt('hover',pos.lineNumber,pos.column)
          if (token.isCancellationRequested || result?.kind !== 'hover' || !result.text) return null
          return {contents:[{value:result.text.split('\n').map(line=>'    '+line).join('\n'),isTrusted:false}]}
        }
      }),
      monaco.languages.registerDefinitionProvider(selector,{
        async provideDefinition(doc,pos,token) {
          if (doc !== model) return null
          const result=await requestAt('definition',pos.lineNumber,pos.column)
          if (token.isCancellationRequested || result?.kind !== 'definition' || !result.position) return null
          const {line,character}=result.position
          if (result.path) {
            offer({path:result.path,line:line+1,column:character+1})
            return null
          }
          return {uri:doc.uri,range:new monaco.Range(line+1,character+1,line+1,character+1)}
        }
      }),
      monaco.languages.registerReferenceProvider(selector,{
        async provideReferences(doc,pos,_context,token) {
          if (doc !== model) return []
          const result=await requestAt('references',pos.lineNumber,pos.column)
          if (token.isCancellationRequested || result?.kind !== 'references') return []
          return result.positions.map(({line,character})=>{
            const word = doc.getWordAtPosition({lineNumber:line+1,column:character+1})
            return {uri:doc.uri,range:new monaco.Range(line+1,character+1,line+1,word?.endColumn ?? character+1)}
          })
        }
      }),
      monaco.languages.registerDocumentSymbolProvider(selector,{
        async provideDocumentSymbols(doc,token) {
          if (doc !== model || closed) return []
          const at = model.getVersionId()
          try {
          await flush()
          if (closed || token.isCancellationRequested || model.getVersionId() !== at) return []
          const result = await send({action:'symbols'})
          if (closed || token.isCancellationRequested || model.getVersionId() !== at || result.kind !== 'symbols') return []
          return result.items.map(({name,position:p})=>{
            const range = new monaco.Range(p.line+1,p.character+1,p.line+1,p.character+1)
            return {name,range,selectionRange:range,detail:'Remote',kind:monaco.languages.SymbolKind.Variable,tags:[]}
          })
          } catch { fail('Remote language connection interrupted.'); return [] }
        }
      }),
      monaco.languages.registerCompletionItemProvider(selector,{
        triggerCharacters:['.'],
        async provideCompletionItems(doc,pos,_context,token) {
          if (doc !== model) return {suggestions:[]}
          const result=await requestAt('completion',pos.lineNumber,pos.column)
          if (token.isCancellationRequested || result?.kind !== 'completion') return {suggestions:[]}
          const word=doc.getWordUntilPosition(pos)
          const range=new monaco.Range(pos.lineNumber,word.startColumn,pos.lineNumber,pos.column)
          return {suggestions:result.labels.map(label=>({label,range,insertText:label,
            sortText:'0_'+label,kind:monaco.languages.CompletionItemKind.Text,detail:'Remote · '+ready.name}))}
        }
      })
    )
    report('Connected · ' + ready.name)
    timer=setInterval(()=>{void diagnostics()},1200)
    void diagnostics()
  }
  void start().catch(()=>fail('Could not start remote language tools.'))
  return {close, saved:async()=>{
    if (!connected || closed) return
    const at = model.getVersionId()
    await flush()
    if (closed || model.getVersionId() !== at) return
    const result = await send({action:'saved'})
    if (result.kind === 'error') fail(result.message)
  }}
}
