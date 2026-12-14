// The browser distribution bundled with Monaco exposes a small service entry point.
declare module 'monaco-editor/languages/features/typescript/lib/typescriptServices' {
  interface Change { fileName: string; isNewFile?: boolean; textChanges: {span: {start:number; length:number}; newText:string}[] }
  interface Range { pos:number; end:number }
  export const typescript: {
    ScriptSnapshot: {fromString(source:string):unknown}
    ScriptTarget: { Latest:number }
    JsxEmit: { Preserve:number }
    createLanguageService(host:object): {
      getApplicableRefactors(file:string, range:Range, prefs:object, reason:string): {
        name:string; actions:{ name:string; description:string; kind?:string; notApplicableReason?:string }[]
      }[]
      getEditsForRefactor(file:string, format:object, range:Range, name:string, action:string, prefs:object): {edits:Change[]}|undefined
      organizeImports(scope:object, format:object, prefs:object):Change[]
      dispose():void
    }
  }
}
