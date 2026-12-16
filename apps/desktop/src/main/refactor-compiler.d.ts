// Narrow API of the TypeScript 5.9 compiler shipped with Monaco. The build's
// native TypeScript CLI has a different API and is never run on user code.
declare module 'monaco-editor/languages/features/typescript/lib/typescriptServices' {
  interface Span { start: number; length: number }
  export interface FileChange {
    fileName: string
    isNewFile?: boolean
    textChanges: readonly { span: Span; newText: string }[]
  }
  interface Diagnostic { code: number; start?: number; length?: number; messageText: string | object }
  interface Selection { pos: number; end: number }
  interface Binding { text: string }
  interface ImportStatement {
    moduleSpecifier: Binding & { getStart(source: object): number; end: number }
    importClause?: { name?: Binding; namedBindings?: { elements?: { propertyName?: Binding; name: Binding }[] } }
  }
  export interface CompilerService {
    getProgram(): {
      getSourceFile(path: string): { symbol?: object; text: string; statements: readonly object[] } | undefined
      getTypeChecker(): { getExportsOfModule(module: object): { name: string; flags: number }[] }
    } | undefined
    getApplicableRefactors(file: string, range: Selection, prefs: object, trigger: string, kind?: string, interactive?: boolean): {
      name: string
      actions: { name: string; kind?: string; notApplicableReason?: string }[]
    }[]
    getEditsForRefactor(file: string, format: object, range: Selection, group: string, action: string,
      prefs: object, options?: {targetFile: string}): { edits: FileChange[]; renameLocation?: number } | undefined
    findRenameLocations(file: string, offset: number, strings: boolean, comments: boolean): readonly {
      fileName: string; textSpan: Span
    }[] | undefined
    getSemanticDiagnostics(file: string): Diagnostic[]
    getSyntacticDiagnostics(file: string): Diagnostic[]
    getCodeFixesAtPosition(file: string, start: number, end: number, codes: number[], format: object, prefs: object): {
      fixName: string; changes: FileChange[]; description: string
    }[]
    getCombinedCodeFix(scope: { type: 'file'; fileName: string }, id: string, format: object, prefs: object): { changes: FileChange[] }
    dispose(): void
  }
  export const typescript: {
    ScriptSnapshot: { fromString(text: string): unknown }
    ScriptTarget: { ES2022: number }
    SymbolFlags: { Value: number }
    isImportDeclaration(node: object): node is ImportStatement
    isStringLiteral(node: object): boolean
    isIdentifier(node: object): node is Binding
    forEachChild(node: object, visit: (child: object) => void): void
    ModuleKind: { ESNext: number }
    ModuleResolutionKind: { Bundler: number }
    JsxEmit: { Preserve: number }
    createLanguageService(host: object): CompilerService
    flattenDiagnosticMessageText(text: Diagnostic['messageText'], newline: string): string
    parseConfigFileTextToJson(path: string, text: string): { config?: { compilerOptions?: { paths?: Record<string, string[]>; baseUrl?: string } }; error?: unknown }
    getLineAndCharacterOfPosition(file: object, position: number): {line: number; character: number}
    createSourceFile(path: string, source: string, target: number): object
  }
}

declare module 'monaco-editor/languages/features/typescript/lib/lib' {
  export const libFileMap: Record<string, string>
}
