import { libFileMap } from 'monaco-editor/languages/features/typescript/lib/lib'
import { posix } from 'node:path'
import { typescript as ts, type CompilerService, type FileChange } from 'monaco-editor/languages/features/typescript/lib/typescriptServices'
import type { ProjectRefactorInput } from '@openassist/shared-contracts'
import type { PatchTypeReport } from '@openassist/shared-contracts'
import type { ReviewSources } from './code-type-review'
import { sourceHash } from './rename-transaction'
import { applyTextEdits, firstChangedLinePreview, type NormalizedTextEdit } from './lsp-workspace-edit'

export interface ProjectChange {
  path: string
  baseHash: string
  next: string
  created: boolean
  edits: NormalizedTextEdit[]
  preview: string
}

export const isScript = (name: string): boolean => /\.[cm]?[jt]sx?$/i.test(name)
export function assertModulePath(path: string): void {
  const parts = path.split('/')
  if (!isScript(path) || /\.d\.[cm]?ts$/i.test(path) || parts.some(part =>
    !part || part.startsWith('.') || /[. ]$|[<>:"\\|?*\u0000-\u001f]/u.test(part) ||
    /^(?:node_modules|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw new Error('Use a workspace-relative JavaScript or TypeScript file path with forward slashes.')
  }
}

// All filenames in the compiler are virtual. No workspace plugins, scripts,
// dependency executables or file system fallback enter this language service.
function compiler(files: ReadonlyMap<string, string>, config?: string, defaultLib = 'lib.es2022.d.ts'): CompilerService {
  const libRoot = '/.compiler/'
  const read = (path: string) => path.startsWith(libRoot) && Object.hasOwn(libFileMap, path.slice(libRoot.length))
    ? libFileMap[path.slice(libRoot.length)] : files.get(path)
  const dirs = new Set(['/', '/.compiler'])
  for (const name of files.keys()) {
    for (let dir = posix.dirname(name); !dirs.has(dir); dir = posix.dirname(dir)) dirs.add(dir)
  }
  const parsed = config ? ts.parseConfigFileTextToJson('tsconfig.json', config) : undefined
  if (parsed?.error) throw new Error('Correct the project configuration before refactoring.')
  const options = parsed?.config?.compilerOptions
  const base = options?.baseUrl
  if (base !== undefined && typeof base !== 'string') throw new Error('Invalid compiler baseUrl.')
  if (options?.paths && Object.values(options.paths).some(paths =>
    !Array.isArray(paths) || !paths.every(path => typeof path === 'string'))) {
    throw new Error('Invalid path mappings in the project configuration.')
  }
  return ts.createLanguageService({
    getCompilationSettings: () => ({
      allowJs: true, checkJs: true, target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve, ...(options?.paths ? {paths: options.paths, pathsBasePath: '/'} : {}),
      ...(base ? {baseUrl: posix.resolve('/', base)} : {})
    }),
    getScriptFileNames: () => Array.from(files.keys()),
    getScriptVersion: () => '1',
    getScriptSnapshot: (name: string) => {
      const text = read(name)
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text)
    },
    getDefaultLibFileName: () => libRoot + defaultLib, getCurrentDirectory: () => '/',
    useCaseSensitiveFileNames: () => true, fileExists: (path: string) => read(path) !== undefined,
    readFile: read, directoryExists: (path: string) => dirs.has(path),
    getDirectories: () => [], readDirectory: () => []
  })
}

function render(change: FileChange, before: string): { next: string; edits: NormalizedTextEdit[] } {
  const source = ts.createSourceFile(change.fileName, before, ts.ScriptTarget.ES2022)
  const edits = change.textChanges.map(({span, newText}) => {
    if (span.start < 0 || span.length < 0 || span.start + span.length > before.length || newText.length > 10_000) {
      throw new Error('This compiler edit exceeds the safe preview limits.')
    }
    const start = ts.getLineAndCharacterOfPosition(source, span.start)
    const end = ts.getLineAndCharacterOfPosition(source, span.start + span.length)
    return { startLine: start.line, startCharacter: start.character, endLine: end.line, endCharacter: end.character, newText }
  }).reverse().sort((a, b) => b.startLine - a.startLine || b.startCharacter - a.startCharacter ||
    b.endLine - a.endLine || b.endCharacter - a.endCharacter)
  if (!edits.length || edits.length > 500) throw new Error('The compiler returned an empty or oversized edit set.')
  return { edits, next: applyTextEdits(before, edits) }
}

/** Compare diagnostics as multisets. Moving an existing error down a line
 * should not count twice, but introducing another occurrence should. */
export function reviewScriptTypes({before, after, renames}: ReviewSources): PatchTypeReport {
  // Include the browser library in reviews. Without it ordinary JS like
  // console.log or document.querySelector is spuriously reported as invalid.
  const original = compiler(before, undefined, 'lib.es2022.full.d.ts')
  const updated = compiler(after, undefined, 'lib.es2022.full.d.ts')
  const report: PatchTypeReport = {checked:after.size, added:0, unresolved:0, findings:[]}
  try {
    for (const [path, source] of after) {
      const old = renames.get(path) ?? path
      const prior = new Map<string, number>()
      if (before.has(old)) {
        for (const text of diagnostics(original, old)) prior.set(text, (prior.get(text) ?? 0) + 1)
      }
      for (const d of [...updated.getSyntacticDiagnostics(path), ...updated.getSemanticDiagnostics(path)]) {
        const message = ts.flattenDiagnosticMessageText(d.messageText, ' ')
        const key = 'TS' + d.code + ' ' + message
        const count = prior.get(key) ?? 0
        if (d.code === 2307 || d.code === 7016) report.unresolved++
        if (count) { prior.set(key, count - 1); continue }
        report.added++
        if (report.findings.length < 12) report.findings.push({
          path: path.slice(1), code:d.code, line:source.slice(0,d.start ?? 0).split(/\r\n?|\n/).length,
          message:message.slice(0,240)
        })
      }
    }
    return report
  } finally {
    original.dispose()
    updated.dispose()
  }
}

function diagnostics(service: CompilerService, path: string): string[] {
  return [...service.getSyntacticDiagnostics(path), ...service.getSemanticDiagnostics(path)]
    .map(d => 'TS' + d.code + ' ' + ts.flattenDiagnosticMessageText(d.messageText, ' '))
}

function checkResult(original: CompilerService, files: Map<string, string>, changes: ProjectChange[], input: ProjectRefactorInput, config?: string): void {
  // The isolated host deliberately excludes node_modules. Moving an existing
  // package import can repeat the same unresolved dependency in its new module.
  // Never excuse a new dependency, missing relative path or another error.
  const inherited = new Set(input.action === 'move' ? diagnostics(original, '/' + input.path)
    .filter(message => /^TS2307 Cannot find module '[a-zA-Z@]/.test(message)) : [])
  const updated = compiler(files, config)
  try {
    for (const change of changes) {
      const name = '/' + change.path
      const prior = new Map<string, number>()
      if (!change.created) {
        for (const message of diagnostics(original, name)) prior.set(message, (prior.get(message) ?? 0) + 1)
      }
      for (const message of diagnostics(updated, name)) {
        if (change.path === input.value && inherited.has(message)) continue
        const remaining = prior.get(message) ?? 0
        if (remaining === 0) throw new Error(change.path + ' would introduce ' + message)
        prior.set(message, remaining - 1)
      }
    }
  } finally { updated.dispose() }
}

// TypeScript updates direct imports but can leave package entry points,
// namespace consumers and external callers pointing at the old module.
function exportsOf(service: CompilerService, path: string) {
  const program = service.getProgram()
  const symbol = program?.getSourceFile(path)?.symbol
  return program && symbol ? program.getTypeChecker().getExportsOfModule(symbol) : []
}

function preserveExports(original: CompilerService, files: Map<string, string>, changes: ProjectChange[], file: string,
  target: string, newline: string, config?: string): void {
  const old = exportsOf(original, file)
  if (!old.length) return
  const moved = compiler(files, config)
  try {
    const remaining = new Set(exportsOf(moved, file).map(symbol => symbol.name))
    const names = old.filter(symbol => !remaining.has(symbol.name))
    if (!names.length) return
    const available = new Set(exportsOf(moved, target).map(symbol => symbol.name))
    if (names.some(({name}) => !available.has(name) || !/^[$_\p{ID_Start}][$\p{ID_Continue}]*$/u.test(name))) {
      throw new Error('The move would remove a public export. Move named declarations separately.')
    }
    const change = changes.find(c => '/' + c.path === file)!
    let specifier = posix.relative(posix.dirname(file), target)
    if (!specifier.startsWith('.')) specifier = './' + specifier
    if (/\.[cm]?tsx?$/i.test(target)) {
      specifier = specifier.replace(/\.([cm]?)tsx?$/i, (_, mode: string) => '.' + mode + 'js')
    }
    const named = names.map(symbol =>
      !(symbol.flags & ts.SymbolFlags.Value) && /\.([cm]?)tsx?$/i.test(file) ? 'type ' + symbol.name : symbol.name)
    const extra = (change.next && !change.next.endsWith('\n') ? newline : '') +
      'export { ' + named.join(', ') + ' } from ' + JSON.stringify(specifier) + ';' + newline
    const before = original.getProgram()?.getSourceFile(file)
    if (!before || extra.length > 10_000 || change.edits.length >= 500) throw new Error('Too many exports to move safely.')
    const point = ts.getLineAndCharacterOfPosition(before, before.text.length)
    change.edits.unshift({startLine:point.line, startCharacter:point.character, endLine:point.line, endCharacter:point.character, newText:extra})
    change.next += extra
    files.set(file, change.next)
  } finally { moved.dispose() }
}

// A stale relative import can be retargeted only when the basename and
// every imported binding identify one module. Leave side effects alone.
function repairPaths(service: CompilerService, files: ReadonlyMap<string,string>, file: string): FileChange[] {
  const source = service.getProgram()?.getSourceFile(file)
  if (!source) return []
  const missing = new Set(service.getSemanticDiagnostics(file).filter(d => d.code === 2307).map(d => d.start))
  const strip = (name: string) => name.replace(/\.[cm]?[tj]sx?$/i, '')
  const fixes: FileChange['textChanges'][number][] = []
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const spec = statement.moduleSpecifier
    const start = spec.getStart(source)
    if (!missing.has(start) || !/^\.\.?\//.test(spec.text)) continue
    const clause = statement.importClause
    const names = clause?.namedBindings?.elements?.map(element => (element.propertyName ?? element.name).text) ?? []
    if (clause?.name) names.push('default')
    if (!names.length) continue
    const stem = strip(posix.basename(spec.text))
    const candidates = [...files.keys()].filter(path => {
      if (path === file || strip(posix.basename(path)) !== stem || /\.d\.[cm]?ts$/i.test(path)) return false
      const exports = new Set(exportsOf(service,path).map(symbol => symbol.name))
      return names.every(name => exports.has(name))
    })
    if (candidates.length > 1) throw new Error('Choose the path for ' + spec.text + ' first. Matches include ' + candidates.slice(0,3).join(', '))
    if (!candidates.length) continue
    let value = posix.relative(posix.dirname(file), candidates[0]!)
    if (!value.startsWith('.')) value = './' + value
    const extension = spec.text.slice(strip(spec.text).length)
    if (!extension && /\.[cm]?tsx?$/i.test(file)) value = strip(value)
    else if (/\.[cm]?jsx?$/i.test(extension)) value = strip(value) + extension
    if (/['"\\\r\n]/.test(value)) throw new Error('Unsupported characters in the replacement path.')
    fixes.push({span:{start:start+1,length:spec.end-start-2},newText:value})
  }
  return fixes.length ? [{fileName:file,textChanges:fixes}] : []
}

export function planProjectChanges(input: ProjectRefactorInput, sources: ReadonlyMap<string, string>, config?: string): ProjectChange[] {
  assertModulePath(input.path)
  const file = '/' + input.path
  const before = sources.get(file)
  if (before === undefined || sourceHash(before) !== input.baseHash) throw new Error('Source changed. Save or reload the editor first.')
  const range = {pos: input.start, end: input.end}
  if (input.end > before.length || input.start > input.end || input.start < 0) throw new Error('Invalid editor selection.')
  if (input.action !== 'fixImports' && !before.slice(input.start, input.end).trim()) {
    throw new Error('Select a complete expression or declaration first.')
  }
  const target = '/' + input.value
  const js = /\.[cm]?jsx?$/i.test(file)
  const prefs = {
    allowTextChangesInNewFiles: true, importModuleSpecifierPreference: 'relative',
    importModuleSpecifierEnding: js || /\.[cm]ts$/i.test(file) ? 'js' : 'auto',
    quotePreference: 'single', includeCompletionsForModuleExports: true
  }
  const format = {
    indentSize: 2, tabSize: 2, convertTabsToSpaces: true, newLineCharacter: before.includes('\r\n') ? '\r\n' : '\n',
    insertSpaceAfterCommaDelimiter: true, insertSpaceBeforeAndAfterBinaryOperators: true,
    insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: true, insertSpaceBeforeFunctionParenthesis: false
  }
  const service = compiler(sources, config)
  try {
    let changes: FileChange[]
    if (input.action === 'move') {
      assertModulePath(input.value)
      if (target.toLowerCase() === file.toLowerCase()) throw new Error('Choose a different destination file.')
      if (js !== /\.[cm]?jsx?$/i.test(target)) throw new Error('Move within the same language to preserve types.')
      if (!sources.has(target) && [...sources.keys()].some(path => path.toLowerCase() === target.toLowerCase())) {
        throw new Error('Use the exact case of the existing destination path.')
      }
      const groups = service.getApplicableRefactors(file, range, prefs, 'invoked', undefined, true)
      const move = groups.flatMap(g => g.actions.map(action => ({group: g.name, action})))
        .find(({action}) => action.kind === 'refactor.move.file' && !action.notApplicableReason)
      if (!move) throw new Error('Select a top-level function, class, type or variable declaration to move.')
      changes = service.getEditsForRefactor(file, format, range, move.group, move.action.name, prefs, {targetFile: target})?.edits ?? []
      if (!changes.some(c => c.fileName === target) || !changes.some(c => c.fileName === file)) {
        throw new Error('The compiler could not move this selection. Check the destination for conflicts.')
      }
    } else if (input.action === 'fixImports') {
      const unresolved = service.getSemanticDiagnostics(file).filter(d => [2304, 2552, 18004, 2686, 1361, 1362].includes(d.code))
      if (unresolved.length > 100) throw new Error('Resolve some unknown names first. At most 100 are checked per file.')
      let available = false
      for (const d of unresolved) {
        if (d.start === undefined || !d.length) continue
        const fixes = service.getCodeFixesAtPosition(file, d.start, d.start + d.length, [d.code], format, prefs)
          .filter(f => f.fixName === 'import')
        if (fixes.length > 1) {
          throw new Error('Choose the import for ' + before.slice(d.start, d.start + d.length) + ' first. ' +
            fixes.map(f => f.description).slice(0, 4).join(' or '))
        }
        if (fixes.length) available = true
      }
      changes = repairPaths(service, sources, file)
      if (available) {
        const added = service.getCombinedCodeFix({ type: 'file', fileName: file }, 'fixMissingImport', format, prefs).changes
        if (added.some(item => item.fileName !== file)) throw new Error('Unexpected import correction scope.')
        changes = [{fileName: file, textChanges: [...changes, ...added].flatMap(item => item.textChanges)}]
      }
      if (!changes.length) throw new Error('No unambiguous import repairs found in this project.')
    } else {
      if (!/^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(input.value) || input.value.length > 128) {
        throw new Error('Enter a valid identifier for the extracted code.')
      }
      // A local variable with the requested name can shadow the generated
      // function at the call site and still typecheck. Fail closed on reuse.
      const source = service.getProgram()?.getSourceFile(file)
      if (!source) throw new Error('The source file is no longer available.')
      const checkName = (node: object): void => {
        if (ts.isIdentifier(node) && node.text === input.value) {
          throw new Error('That name is already used in this file. Choose a unique name.')
        }
        ts.forEachChild(node, checkName)
      }
      checkName(source)
      const kind = input.action === 'extractFunction' ? 'refactor.extract.function' : 'refactor.extract.constant'
      const candidates = service.getApplicableRefactors(file, range, prefs, 'invoked')
        .flatMap(group => group.actions.map(action => ({group: group.name, action})))
        .filter(({action}) => action.kind === kind && !action.notApplicableReason)
      const choice = input.action === 'extractFunction' ? candidates.at(-1) : candidates[0]
      if (!choice) throw new Error('Select a complete expression or statements that share the same scope.')
      const extraction = service.getEditsForRefactor(file, format, range, choice.group, choice.action.name, prefs)
      const change = extraction?.edits[0]
      if (!change || change.fileName !== file || extraction?.edits.length !== 1 || extraction.renameLocation === undefined) {
        throw new Error('The compiler could not safely name this extraction.')
      }
      const intermediate = render(change, before).next
      const extracted = compiler(new Map(sources).set(file, intermediate), config)
      try {
        const locations = extracted.findRenameLocations(file, extraction.renameLocation, false, false)
        if (!locations || locations.length < 2 || locations.some(l => l.fileName !== file)) {
          throw new Error('The extracted declaration could not be resolved safely.')
        }
        // Rename only compiler-linked references inside generated text.
        let offset = 0
        let renamed = 0
        const textChanges = [...change.textChanges].sort((a, b) => a.span.start - b.span.start).map(edit => {
          const start = edit.span.start + offset
          offset += edit.newText.length - edit.span.length
          let newText = edit.newText
          for (const {textSpan} of [...locations].sort((a,b) => b.textSpan.start - a.textSpan.start)) {
            const at = textSpan.start - start
            if (at < 0 || at + textSpan.length > edit.newText.length) continue
            newText = newText.slice(0, at) + input.value + newText.slice(at + textSpan.length)
            renamed++
          }
          return {span: edit.span, newText}
        })
        if (renamed !== locations.length) throw new Error('The selected name conflicts with an existing reference.')
        changes = [{fileName: file, textChanges}]
      } finally { extracted.dispose() }
    }
    const nextFiles = new Map(sources)
    const result: ProjectChange[] = []
    for (const change of changes) {
      const name = change.fileName
      const path = name.slice(1)
      assertModulePath(path)
      const original = sources.get(name)
      const created = original === undefined
      if (!name.startsWith('/') || (created && (input.action !== 'move' || name !== target || !change.isNewFile)) ||
        (!created && change.isNewFile) || nextFiles.get(name) !== original) throw new Error('Unexpected compiler destination.')
      const {edits, next} = render(change, original ?? '')
      if (next === original) continue
      nextFiles.set(name, next)
      result.push({path, created, edits, next, baseHash: sourceHash(original ?? ''), preview: firstChangedLinePreview(original ?? '', next)})
    }
    if (!result.length) throw new Error('No changes found.')
    if (input.action === 'move') preserveExports(service, nextFiles, result, file, target, format.newLineCharacter, config)
    if (nextFiles.size > 1024 || result.some(change => change.path.length > 1024 ||
      Buffer.byteLength(change.next) > 2 * 1024 * 1024)) {
      throw new Error('This refactor would exceed the project or file size limit.')
    }
    checkResult(service, nextFiles, result, input, config)
    return result
  } finally { service.dispose() }
}
