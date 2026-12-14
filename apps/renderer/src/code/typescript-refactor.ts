import type * as Monaco from 'monaco-editor'
import RefactorWorker from './ts-refactor.worker?worker'
import type { RefactorInput, selectionActions } from './ts-refactor'

// Ask for all applicable scopes only on an explicit refactor request. Automatic
// lightbulbs and diagnostics must never spin up a compiler per keystroke.
export function registerSelectionRefactors(api:typeof Monaco) {
  api.languages.registerCodeActionProvider(['typescript','javascript'],{
    provideCodeActions(model,range,context,token) {
      const only=context.only
      if(!only?.startsWith('refactor') || model.getValueLength()>2_000_000 || token.isCancellationRequested)return null
      const version=model.getVersionId()
      const options=model.getOptions()
      const input:RefactorInput={
        action:'function',path:model.uri.path,source:model.getValue(),
        start:model.getOffsetAt(range.getStartPosition()),end:model.getOffsetAt(range.getEndPosition()),
        tabSize:options.tabSize,spaces:options.insertSpaces
      }
      return new Promise<Monaco.languages.CodeActionList|null>(resolve=>{
        const worker=new RefactorWorker()
        const timeout=setTimeout(()=>finish(null),15000)
        const cancellation=token.onCancellationRequested(()=>finish(null))
        function finish(list:Monaco.languages.CodeActionList|null){
          clearTimeout(timeout)
          worker.terminate()
          cancellation.dispose()
          resolve(list)
        }
        worker.onerror=()=>finish(null)
        worker.onmessage=({data}:MessageEvent<{actions?:ReturnType<typeof selectionActions>}>)=>{
          if(!data.actions || token.isCancellationRequested || model.isDisposed() || model.getVersionId()!==version)return finish(null)
          const actions=data.actions.filter(a=>a.kind.startsWith(only)).map(({title,kind,edits})=>({
            title,kind,edit:{edits:edits.map(({span,newText})=>({
              resource:model.uri,versionId:version,textEdit:{
                range:api.Range.fromPositions(model.getPositionAt(span.start),model.getPositionAt(span.start+span.length)),
                text:newText
              }
            }))}
          }))
          finish({actions,dispose(){}})
        }
        worker.postMessage({...input,menu:true})
      })
    }
  },{providedCodeActionKinds:['refactor']})
}
