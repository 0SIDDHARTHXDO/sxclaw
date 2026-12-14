import { typescript as ts } from 'monaco-editor/languages/features/typescript/lib/typescriptServices'

export type Transform = 'function' | 'constant' | 'imports' | 'sort'
export interface RefactorInput {
  action: Transform
  path: string
  source: string
  start: number
  end: number
  tabSize: number
  spaces: boolean
}

export function refactor(input: RefactorInput) {
  return transform(input, false)[0]?.edits ?? []
}

export function selectionActions(input: RefactorInput) {
  return transform(input, true)
}

function transform(input: RefactorInput, menu:boolean) {
  const { source, start, end, action } = input
  const ext = input.path.match(/\.[cm]?[jt]sx?$/iu)?.[0].toLowerCase()
  if (!ext || /\.d\.[cm]?ts$/iu.test(input.path)) throw new Error('Open a JavaScript or TypeScript source file.')
  if (source.length > 2_000_000 || start < 0 || end < start || end > source.length) throw new Error('The selection or document is too large.')
  const file = '/buffer' + ext
  const snapshot = ts.ScriptSnapshot.fromString(source)
  // The service only sees this buffer. Never load workspace plug-ins, configs or scripts.
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest, jsx: ts.JsxEmit.Preserve }),
    getScriptFileNames: () => [file], getScriptVersion: () => '1',
    getScriptSnapshot: (name: string) => name === file ? snapshot : undefined,
    getCurrentDirectory: () => '/', getDefaultLibFileName: () => '/lib.d.ts',
    readFile: (name: string) => name === file ? source : undefined,
    fileExists: (name: string) => name === file
  })
  const format = { tabSize: input.tabSize, indentSize: input.tabSize, convertTabsToSpaces: input.spaces,
    newLineCharacter: source.includes('\r\n') ? '\r\n' : '\n', insertSpaceAfterCommaDelimiter:true,
    insertSpaceBeforeAndAfterBinaryOperators:true, insertSpaceBeforeFunctionParenthesis:false,
    insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces:true }
  try {
    const range = {pos:start, end}
    const named = (title:string, kind:string, changes: ReturnType<typeof service.organizeImports> | undefined) => {
      if (!changes?.length || changes.some(c=>c.fileName!==file || c.isNewFile)) return []
      const edits = changes.flatMap(c=>c.textChanges).sort((a,b)=>a.span.start-b.span.start)
      if(!edits.length || edits.length>512)return []
      let previous=0
      for(const {span} of edits) {
        if(span.start<previous || span.length<0 || span.start+span.length>source.length) return []
        previous=span.start+span.length
      }
      return [{title,kind,edits}]
    }
    if(menu){
      const result: ReturnType<typeof named> = []
      const preferences={allowTextChangesInNewFiles:false}
      for(const group of service.getApplicableRefactors(file,range,preferences,'invoked')){
        for(const option of group.actions){
          if(option.notApplicableReason || option.kind?.startsWith('refactor.move'))continue
          try {
            const change=service.getEditsForRefactor(file,format,range,group.name,option.name,preferences)
            if(change)result.push(...named(option.description,option.kind ?? 'refactor',change.edits))
            if(result.length>=12)return result
          } catch { /* Incomplete syntax may invalidate a single compiler action. */ }
        }
      }
      return result
    }
    const collect = () => {
      if (action === 'imports' || action === 'sort') {
        return service.organizeImports({type:'file', fileName:file, mode:action === 'sort' ? 'SortAndCombine' : 'All'},format,{})
      }
      if (!source.slice(start,end).trim()) throw new Error('Select code to extract first.')
      const prefix = action === 'constant' ? 'refactor.extract.constant' : 'refactor.extract.function'
      for (const group of service.getApplicableRefactors(file, range, {}, 'invoked')) {
        const choice = group.actions.find(a => !a.notApplicableReason && (a.kind === prefix || a.kind?.startsWith(prefix + '.')))
        if (choice) return service.getEditsForRefactor(file,format,range,group.name,choice.name,{})?.edits
      }
      throw new Error('This selection cannot be extracted. Select a complete expression or statement.')
    }
    const changes = collect()
    if (!changes?.length) return []
    const result=named(action,'refactor',changes)
    if(!result.length)throw new Error('The refactor requires another file or contains overlapping edits.')
    return result
  } finally { service.dispose() }
}
