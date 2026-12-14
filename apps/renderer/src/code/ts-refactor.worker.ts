import { selectionActions, refactor, type RefactorInput } from './ts-refactor'
self.onmessage = (event: MessageEvent<RefactorInput & {menu?:boolean}>) => {
  try { self.postMessage(event.data.menu ? {actions:selectionActions(event.data)} : { edits: refactor(event.data) }) }
  catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'Refactor failed.' }) }
}
