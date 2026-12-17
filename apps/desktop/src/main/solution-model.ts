/**
 * Passive, bounded solution metadata. This is NOT an MSBuild or full SLNX evaluator.
 *
 * SLNX subset: Solution > Project[Path], or Solution > Folder[Name] > Project[Path].
 * Folder names are virtual, slash-delimited names (including /src/tests/), never
 * filesystem prefixes. See Microsoft's examples:
 * https://github.com/microsoft/vs-solutionpersistence/blob/main/SolutionPersistence.slnx
 * https://devblogs.microsoft.com/dotnet/introducing-slnx-support-dotnet-cli/
 *
 * All returned file paths use workspace-relative forward slashes. References are
 * ProjectReference paths only; package/assembly declarations are reported in notes.
 * Missing, safely confined project/reference paths may be reported, but source
 * files must exist. No referenced project, import, target, SDK or source CONTENT
 * is loaded as a consequence of a reference. No discovery operation writes or
 * executes anything. Only predefined XML escapes / numeric character references
 * are decoded; DTDs, custom entities and external resolution are never supported.
 */
import {
  closeSync, constants, fstatSync, lstatSync, openSync, opendirSync,
  readSync, realpathSync, type Dirent, type Stats
} from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { TextDecoder } from 'node:util'
import { parseDotnetProject } from './dotnet-declarations'
import { parseDotnetProjectMetadata } from './dotnet-project'

export interface SolutionProjectModel {
  /** Stable solution-scoped identity; never derived from a display name. */
  readonly id: string
  readonly name: string
  readonly path: string
  readonly kind: 'csharp' | 'cpp' | 'unknown'
  /** A confined regular file exists, not a claim that it is valid/buildable. */
  readonly exists: boolean
  readonly sourceFiles: string[]
  readonly references: string[]
  readonly frameworks: string[]
  readonly outputType: string | null
  readonly projectSdk: string | null
  readonly testProject: boolean
  readonly packages: string[]
  readonly frameworkReferences: string[]
  readonly notes: string[]
}

type MutableProject = { -readonly [Field in keyof SolutionProjectModel]: SolutionProjectModel[Field] }

export interface SolutionModel {
  readonly path: string
  readonly name: string
  readonly format: 'sln' | 'slnx'
  readonly projects: SolutionProjectModel[]
  readonly notes: string[]
}

/** Hard ceilings, shared across one public call where a total is specified. */
export const SOLUTION_MODEL_LIMITS = Object.freeze({
  manifestBytes: 512 * 1024,
  totalManifestBytes: 4 * 1024 * 1024,
  xmlNodes: 8_000,
  totalParseNodes: 60_000,
  xmlDepth: 32,
  xmlAttributes: 32,
  tokenCharacters: 16_384,
  slnLines: 20_000,
  pathCharacters: 1_024,
  pathSegments: 64,
  directoryDepth: 12,
  entriesPerDirectory: 8_192,
  totalDirectoryEntries: 64_000,
  solutions: 24,
  solutionEntries: 512,
  projectsPerSolution: 256,
  totalProjects: 256,
  sourceFilesPerProject: 8_192,
  totalSourceFiles: 32_768,
  referencesPerProject: 256,
  totalReferences: 4_000,
  frameworksPerProject: 32,
  notes: 64
})

const LIMIT = SOLUTION_MODEL_LIMITS
const SKIP_DIRS = new Set(['bin', 'obj', '.git', 'node_modules', 'build', '.sxclaw', '.vs', '.idea', 'dist', 'out', 'packages',
  '.local', '.cache', '.turbo', '.next', '.venv'])
const CPP_EXTENSIONS = new Set(['.c', '.cc', '.cpp', '.cxx', '.c++', '.ixx', '.cppm', '.h', '.hh', '.hpp', '.hxx', '.h++', '.inl', '.ipp', '.tpp', '.inc'])
const MSBUILD_NAMESPACE = 'http://schemas.microsoft.com/developer/msbuild/2003'
const PROJECT_NOTE = 'Declared metadata only, not evaluated build inputs. Conditions, imports, targets and restore are never executed; package/assembly references are not resolved.'
const SOLUTION_NOTE = 'Passive solution metadata only; no commands, MSBuild evaluation, targets or restore. Discovery skips build/dependency directories and is bounded.'
const FOLDER_TYPES = new Set(['2150e333-8fdc-42a3-9474-1a3956d46de8', '66a26720-8fb5-11d2-aa7e-00c04f688dde'])
const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const PROJECT_LINE = new RegExp(`^Project\\("\\{(${GUID})\\}"\\)\\s*=\\s*"([^"\\r\\n]+)"\\s*,\\s*"([^"\\r\\n]+)"\\s*,\\s*"\\{(${GUID})\\}"\\s*$`, 'iu')
const NESTED_LINE = new RegExp(`^\\{(${GUID})\\}\\s*=\\s*\\{(${GUID})\\}$`, 'iu')
const posix = (value: string): string => value.replace(/\\/gu, '/')
const key = (value: string): string => process.platform === 'win32' ? value.toLowerCase() : value
const brief = (value: string): string => value.replace(/[\x00-\x1f\x7f]/gu, ' ').slice(0, 180)

function note(notes: string[], value: string): void {
  const bounded = value.slice(0, 512)
  if (notes.includes(bounded) || notes.length >= LIMIT.notes) return
  notes.push(notes.length === LIMIT.notes - 1 ? 'Note limit reached; additional diagnostics were omitted.' : bounded)
}

class ScanFailure extends Error {}
const fail = (message: string): never => { throw new ScanFailure(message) }
const reason = (error: unknown): string => error instanceof ScanFailure ? error.message : 'File or directory could not be inspected safely.'
const inside = (root: string, candidate: string): boolean => {
  const path = relative(root, candidate)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

interface Context {
  readonly root: string
  readonly taskOnly: boolean
  bytes: number
  nodes: number
  entries: number
  projects: number
  sources: number
  references: number
  readonly directories: Map<string, { entries: Dirent[]; notes: string[] }>
  readonly projectCache: Map<string, SolutionProjectModel | null>
}

function context(root: string, taskOnly = false): Context | null {
  try {
    const canonical = realpathSync.native(resolve(root))
    if (!lstatSync(canonical).isDirectory()) return null
    return { root: canonical, taskOnly, bytes: 0, nodes: 0, entries: 0, projects: 0, sources: 0, references: 0, directories: new Map(), projectCache: new Map() }
  } catch { return null }
}

/** Internal .. segments are allowed only when they stay inside the workspace. */
function declaredPath(base: string, value: string): string {
  const path = posix(value.trim())
  if (!path || path.length > LIMIT.pathCharacters || path.startsWith('/') || path.startsWith('~') || /[\x00-\x1f\x7f<>:"|?*]/u.test(path)) {
    return fail(`Refused invalid, absolute or wildcard path: "${brief(value)}".`)
  }
  if (/[$@%]\(|%[0-9a-f]{2}/iu.test(path)) return fail(`Unsupported MSBuild expression/escape in path: "${brief(value)}".`)
  const parts = base && base !== '.' ? posix(base).split('/') : []
  const segments = path.split('/')
  if (segments.length > LIMIT.pathSegments) return fail('Path segment limit exceeded.')
  for (const segment of segments) {
    if (segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0) return fail(`Refused path traversal outside the workspace: "${brief(value)}".`)
      parts.pop()
    } else {
      if (!segment || /[. ]$/u.test(segment) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(segment)) {
        return fail(`Refused unsupported path segment: "${brief(value)}".`)
      }
      parts.push(segment)
    }
  }
  const result = parts.join('/')
  if (!result || result.length > LIMIT.pathCharacters || parts.length > LIMIT.pathSegments) return fail('Path length/segment limit exceeded.')
  return result
}

interface CheckedFile { readonly absolute: string; readonly stat: Stats }

/** Check every ancestor, including parents of a missing file. Never follow links. */
function checkedPath(ctx: Context, path: string, kind: 'file' | 'directory'): CheckedFile | null {
  let absolute = ctx.root
  if (key(realpathSync.native(ctx.root)) !== key(ctx.root)) return fail('Workspace root changed or resolves outside its canonical boundary.')
  const segments = path ? path.split('/') : []
  let stat = lstatSync(absolute)
  if (stat.isSymbolicLink() || !stat.isDirectory()) return fail('Workspace root changed or became a symbolic link/junction.')
  for (let index = 0; index < segments.length; index += 1) {
    absolute = join(absolute, segments[index] as string)
    try { stat = lstatSync(absolute) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    if (stat.isSymbolicLink()) return fail(`Refused symbolic link/junction: ${brief(path)}.`)
    const canonical = realpathSync.native(absolute)
    if (!inside(ctx.root, canonical)) return fail(`Refused path resolving outside the workspace: ${brief(path)}.`)
    if (index < segments.length - 1 && !stat.isDirectory()) return fail(`Path ancestor is not a directory: ${brief(path)}.`)
    absolute = canonical
  }
  if (kind === 'file' ? !stat.isFile() : !stat.isDirectory()) return fail(`Not a regular ${kind}: ${brief(path)}.`)
  return { absolute, stat }
}

/** Bounded descriptor reads, not readFile (which can grow without a byte cap). */
function readText(ctx: Context, path: string, initial?: CheckedFile): { text: string; encoding: string } {
  const checked = initial ?? checkedPath(ctx, path, 'file')
  if (checked === null) return fail(`Missing file: ${brief(path)}.`)
  if (checked.stat.size > LIMIT.manifestBytes) return fail(`Manifest byte limit (${LIMIT.manifestBytes}) exceeded: ${brief(path)}.`)
  if (checked.stat.size > LIMIT.totalManifestBytes - ctx.bytes) return fail('Total manifest byte limit exceeded; remaining metadata is omitted.')
  let fd: number | undefined
  try {
    fd = openSync(checked.absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const before = fstatSync(fd)
    if (!before.isFile() || before.dev !== checked.stat.dev || before.ino !== checked.stat.ino || before.size !== checked.stat.size) {
      return fail('Manifest changed while opening; metadata was refused.')
    }
    const current = checkedPath(ctx, path, 'file')
    if (current === null || current.stat.dev !== before.dev || current.stat.ino !== before.ino) return fail('Manifest path changed while opening; metadata was refused.')
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null)
      if (count === 0) break
      offset += count
      ctx.bytes += count
    }
    const after = fstatSync(fd)
    if (offset !== bytes.length || after.size !== before.size || after.mtimeMs !== before.mtimeMs) return fail('Manifest changed while reading; metadata was refused.')
    const finalPath = checkedPath(ctx, path, 'file')
    if (finalPath === null || finalPath.stat.dev !== before.dev || finalPath.stat.ino !== before.ino) return fail('Manifest path changed while reading; metadata was refused.')
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
    try { return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding } } catch {
      return fail('Unsupported or malformed text encoding; only UTF-8 and BOM-marked UTF-16 are supported.')
    }
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function directoryEntries(ctx: Context, path: string, notes: string[]): Dirent[] {
  const cacheKey = key(path)
  let cached = ctx.directories.get(cacheKey)
  if (cached === undefined) {
    cached = { entries: [], notes: [] }
    let directory: ReturnType<typeof opendirSync> | undefined
    try {
      const checked = checkedPath(ctx, path, 'directory')
      if (checked === null) return []
      directory = opendirSync(checked.absolute, { bufferSize: 32 })
      // Stream entries: readdirSync would allocate an unbounded directory first.
      while (true) {
        if (cached.entries.length >= LIMIT.entriesPerDirectory || ctx.entries >= LIMIT.totalDirectoryEntries) {
          note(cached.notes, `Directory entry limit reached at ${brief(path || '.')}; discovery is partial.`)
          break
        }
        const entry = directory.readSync()
        if (entry === null) break
        ctx.entries += 1
        cached.entries.push(entry)
      }
      cached.entries.sort((left, right) => left.name.localeCompare(right.name))
    } catch (error) { note(cached.notes, reason(error)) } finally {
      try { directory?.closeSync() } catch { note(cached.notes, `Directory could not be closed after reading: ${brief(path || '.')}.`) }
    }
    ctx.directories.set(cacheKey, cached)
  }
  for (const message of cached.notes) note(notes, message)
  return cached.entries
}

function walkFiles(ctx: Context, start: string, notes: string[], accepts: (path: string) => boolean, maximum: number): string[] {
  const files: string[] = []
  if (maximum <= 0) { note(notes, 'Source/file result limit reached; discovery is partial.'); return files }
  const walk = (directory: string, depth: number): void => {
    try { if (checkedPath(ctx, directory, 'directory') === null) return } catch (error) { note(notes, reason(error)); return }
    const directories: string[] = []
    for (const entry of directoryEntries(ctx, directory, notes)) {
      if (files.length >= maximum) { note(notes, 'Source/file result limit reached; discovery is partial.'); return }
      if (entry.isSymbolicLink()) { note(notes, `Skipped symbolic link/junction: ${brief(directory ? `${directory}/${entry.name}` : entry.name)}.`); continue }
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name.toLowerCase())) continue
      if (!entry.isDirectory() && !accepts(entry.name)) continue
      try {
        const path = declaredPath(directory, entry.name)
        if (entry.isDirectory()) {
          if (depth >= LIMIT.directoryDepth) note(notes, `Directory depth limit reached at ${brief(path)}; discovery is partial.`)
          else directories.push(path)
        } else if (checkedPath(ctx, path, 'file') !== null) files.push(path)
      } catch (error) { note(notes, reason(error)) }
    }
    for (const path of directories) {
      if (files.length >= maximum) { note(notes, 'Source/file result limit reached; discovery is partial.'); break }
      walk(path, depth + 1)
    }
  }
  walk(start, 0)
  return files.sort((left, right) => left.localeCompare(right))
}

interface XmlNode {
  readonly name: string
  readonly attributes: Map<string, string>
  readonly children: XmlNode[]
  text: string
}
const XML_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*/u
const XML_BAD_CHARACTER = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u

function xmlText(value: string): string {
  if (XML_BAD_CHARACTER.test(value)) return fail('Malformed XML: invalid character.')
  return value.replace(/&([^;\s<&]*);|&/gu, (whole: string, entity: string | undefined): string => {
    const predefined: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
    if (entity !== undefined && Object.hasOwn(predefined, entity)) return predefined[entity] as string
    if (entity !== undefined && /^#(?:[0-9]{1,7}|x[0-9a-f]{1,6})$/iu.test(entity)) {
      const code = entity[1]?.toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10)
      if (code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && code !== 0xfffe && code !== 0xffff)) return String.fromCodePoint(code)
    }
    return fail(`Unsupported or malformed XML entity/character reference: ${brief(whole)}.`)
  })
}

function xmlTag(body: string): { name: string; attributes: Map<string, string> } {
  const name = XML_NAME.exec(body)?.[0]
  if (!name) return fail('Malformed XML: invalid element name.')
  const attributes = new Map<string, string>()
  let index = name.length
  while (index < body.length) {
    const whitespace = /^\s+/u.exec(body.slice(index))?.[0]
    if (!whitespace) return fail('Malformed XML: attributes must be separated by whitespace.')
    index += whitespace.length
    if (index === body.length) break
    if (attributes.size >= LIMIT.xmlAttributes) return fail('XML attribute limit exceeded.')
    const attribute = XML_NAME.exec(body.slice(index))?.[0]
    if (!attribute || attributes.has(attribute)) return fail('Malformed XML: invalid or duplicate attribute.')
    index += attribute.length
    const equals = /^\s*=\s*(["'])/u.exec(body.slice(index))
    if (!equals) return fail('Malformed XML: attribute values must be quoted.')
    index += equals[0].length
    const end = body.indexOf(equals[1] as string, index)
    if (end < 0) return fail('Malformed XML: unclosed attribute value.')
    const value = body.slice(index, end)
    if (value.includes('<')) return fail('Malformed XML: unescaped < in attribute.')
    attributes.set(attribute, xmlText(value))
    index = end + 1
  }
  return { name, attributes }
}

/** Small strict tokenizer/tree builder. No resolver, evaluation or recovery of partial XML. */
function parseXml(ctx: Context, file: { text: string; encoding: string }): XmlNode {
  const xml = file.text
  const stack: XmlNode[] = []
  let root: XmlNode | undefined
  let index = 0
  let nodes = 0
  let declarationSeen = false
  while (index < xml.length) {
    if (++nodes > LIMIT.xmlNodes || ++ctx.nodes > LIMIT.totalParseNodes) return fail('XML node/total parse node limit exceeded.')
    if (xml.startsWith('<!--', index)) {
      const end = xml.indexOf('-->', index + 4)
      const comment = xml.slice(index + 4, end)
      if (end < 0 || comment.includes('--') || comment.endsWith('-') || XML_BAD_CHARACTER.test(comment)) return fail('Malformed XML: invalid/unclosed comment.')
      index = end + 3
      continue
    }
    if (xml.startsWith('<?', index)) {
      const end = xml.indexOf('?>', index + 2)
      if (end < 0 || end - index > LIMIT.tokenCharacters) return fail('Malformed XML declaration or token limit exceeded.')
      const declaration = xmlTag(xml.slice(index + 2, end))
      if (index !== 0 || declarationSeen || declaration.name !== 'xml' || root !== undefined) return fail('Unsupported XML processing instruction; no external resolution is performed.')
      declarationSeen = true
      if (declaration.attributes.get('version') !== '1.0' || [...declaration.attributes.keys()].some((name) => !['version', 'encoding', 'standalone'].includes(name))) return fail('Unsupported XML declaration (only XML 1.0).')
      const encoding = declaration.attributes.get('encoding')?.toLowerCase()
      if (encoding !== undefined && encoding !== file.encoding && !(encoding === 'utf-16' && file.encoding.startsWith('utf-16'))) return fail('Unsupported or mismatched XML encoding declaration.')
      const standalone = declaration.attributes.get('standalone')
      if (standalone !== undefined && standalone !== 'yes' && standalone !== 'no') return fail('Malformed XML standalone declaration.')
      index = end + 2
      continue
    }
    if (xml.startsWith('<!', index)) return fail('Unsupported XML declaration: DTD, ENTITY and CDATA are refused; no external resolution is performed.')
    if (xml[index] !== '<') {
      const next = xml.indexOf('<', index)
      const end = next < 0 ? xml.length : next
      const raw = xml.slice(index, end)
      if (raw.includes(']]>') || raw.length > LIMIT.tokenCharacters) return fail('Malformed XML text or text token limit exceeded.')
      const text = xmlText(raw)
      const parent = stack[stack.length - 1]
      if (parent === undefined) { if (text.trim()) return fail('Malformed XML: text outside the root element.') }
      else {
        if (parent.text.length + text.length > LIMIT.tokenCharacters) return fail('XML element text limit exceeded.')
        parent.text += text
      }
      index = end
      continue
    }
    let end = index + 1
    let quote = ''
    for (; end < xml.length; end += 1) {
      if (end - index > LIMIT.tokenCharacters) return fail('XML token limit exceeded.')
      const character = xml[end] as string
      if (quote) { if (character === quote) quote = '' }
      else if (character === '"' || character === "'") quote = character
      else if (character === '>') break
    }
    if (end === xml.length) return fail('Malformed XML: unclosed tag.')
    let body = xml.slice(index + 1, end)
    if (body.startsWith('/')) {
      const name = body.slice(1).trimEnd()
      if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/u.test(name) || stack.pop()?.name !== name) return fail('Malformed XML: mismatched closing tag.')
    } else {
      const selfClosing = body.endsWith('/')
      if (selfClosing) body = body.slice(0, -1)
      const tag = xmlTag(body)
      if (stack.length >= LIMIT.xmlDepth) return fail('XML depth limit exceeded.')
      const node: XmlNode = { ...tag, children: [], text: '' }
      const parent = stack[stack.length - 1]
      if (parent === undefined) {
        if (root !== undefined) return fail('Malformed XML: multiple root elements.')
        root = node
      } else parent.children.push(node)
      if (!selfClosing) stack.push(node)
    }
    index = end + 1
  }
  if (stack.length || root === undefined) return fail('Malformed XML: missing root or unclosed element.')
  return root
}

function namespaceSupported(node: XmlNode, namespace: string, notes: string[]): boolean {
  const declared = node.attributes.get('xmlns')
  if (node.name.includes(':') || (declared !== undefined && declared !== '' && declared !== namespace)) {
    note(notes, `Unsupported XML namespace on ${brief(node.name)}; subtree ignored.`)
    return false
  }
  for (const name of node.attributes.keys()) {
    if (name.includes(':')) note(notes, `Unsupported namespaced XML attribute ${brief(name)} on ${brief(node.name)}; never resolved or used as a filesystem base.`)
  }
  return true
}

function conditionNote(node: XmlNode, notes: string[]): void {
  if (node.attributes.has('Condition')) note(notes, 'MSBuild Condition attributes are not evaluated; literal declarations may be inactive for the current configuration.')
}

function values(value: string, notes: string[]): string[] {
  const parts = value.split(';').map((part) => part.trim()).filter(Boolean)
  if (parts.length > LIMIT.sourceFilesPerProject) note(notes, 'Declared item list limit reached; additional values omitted.')
  return parts.slice(0, LIMIT.sourceFilesPerProject)
}

function literalValue(node: XmlNode, notes: string[]): string | null {
  const value = node.text.trim()
  if (node.children.length || /[$@%]\(/u.test(value)) {
    note(notes, `Unsupported nonliteral ${brief(node.name)} value; not evaluated.`)
    return null
  }
  return value
}

function projectKind(path: string): SolutionProjectModel['kind'] {
  const extension = extname(path).toLowerCase()
  return extension === '.csproj' ? 'csharp' : extension === '.vcxproj' ? 'cpp' : 'unknown'
}

function projectMetadata(ctx: Context, path: string): SolutionProjectModel | null {
  if (ctx.projectCache.has(key(path))) return ctx.projectCache.get(key(path)) ?? null
  const kind = projectKind(path)
  const notes = [PROJECT_NOTE]
  let checked: CheckedFile | null
  try { checked = checkedPath(ctx, path, 'file') } catch { ctx.projectCache.set(key(path), null); return null }
  const model: MutableProject = {
    id: `${kind}:${path}`, path, name: basename(path, extname(path)), kind, exists: checked !== null,
    sourceFiles: [], references: [], frameworks: [], outputType: null,
    projectSdk: null, testProject: false, packages: [], frameworkReferences: [], notes
  }
  if (checked === null) note(notes, `Missing project file: ${brief(path)}.`)
  else if (kind === 'unknown') note(notes, 'Unsupported project format; only .csproj and .vcxproj metadata are read.')
  else {
    try {
      const text = readText(ctx, path, checked)
      readProjectMetadata(ctx, model, parseXml(ctx, text))
      if (kind === 'csharp') {
        const parsed = parseDotnetProjectMetadata(text.text)
        model.projectSdk = parsed.metadata.projectSdk
        model.testProject = parsed.metadata.isTestProject
        model.packages = parsed.metadata.packageReferences.slice(0, LIMIT.referencesPerProject).map((entry) => entry.version === null ? entry.id : `${entry.id} ${entry.version}`)
        model.frameworkReferences = [...parsed.metadata.frameworkReferences]
        if (parsed.metadata.isTestProject) note(notes, 'Test-project indicator is declared metadata (IsTestProject or a known test package); test execution is not run during discovery.')
        for (const metadataNote of parsed.notes) note(notes, metadataNote)
      }
    } catch (error) { note(notes, reason(error)) }
  }
  ctx.projectCache.set(key(path), model)
  return model
}

function readProjectMetadata(ctx: Context, model: MutableProject, root: XmlNode): void {
  const { notes, kind } = model
  if (root.name !== 'Project' || !namespaceSupported(root, MSBUILD_NAMESPACE, notes)) { note(notes, 'Unsupported project XML root; expected Project.'); return }
  const directory = posix(dirname(model.path)) === '.' ? '' : posix(dirname(model.path))
  const sourceItems: XmlNode[] = []
  const removeItems: XmlNode[] = []
  const referenceItems: XmlNode[] = []
  const outputs = new Set<string>()
  let sdk = false
  let implicitDisabled = false
  let explicitIncludes = false
  conditionNote(root, notes)
  if (root.attributes.has('Condition')) implicitDisabled = true
  const registerSdk = (value: string): void => {
    for (const item of value.split(';')) {
      if (/^Microsoft\.NET\.Sdk(?:\.[A-Za-z0-9_.-]+)?(?:\/[A-Za-z0-9.+_-]+)?$/u.test(item.trim())) sdk = true
      else note(notes, `Unsupported/custom SDK declaration "${brief(item)}"; not loaded.`)
    }
  }
  const sdkAttribute = root.attributes.get('Sdk')
  if (sdkAttribute !== undefined) registerSdk(sdkAttribute)
  for (const group of root.children) {
    if (!namespaceSupported(group, MSBUILD_NAMESPACE, notes)) { implicitDisabled = true; continue }
    conditionNote(group, notes)
    if (group.name === 'Sdk') {
      registerSdk(group.attributes.get('Name') ?? '')
      if (group.attributes.has('Condition')) implicitDisabled = true
    } else if (group.name === 'PropertyGroup') {
      for (const property of group.children) {
        if (!namespaceSupported(property, MSBUILD_NAMESPACE, notes)) continue
        conditionNote(property, notes)
        const name = property.name
        if (['EnableDefaultCompileItems', 'EnableDefaultItems'].includes(name)) {
          const value = literalValue(property, notes)?.toLowerCase()
          if (value !== 'true' || group.attributes.has('Condition') || property.attributes.has('Condition')) {
            implicitDisabled = true
            note(notes, `${name} disables or makes SDK implicit source inclusion uncertain; implicit scan omitted.`)
          }
        } else if (['DefaultItemExcludes', 'DefaultExcludesInProjectFolder', 'OverrideDefaultCompileItems'].includes(name)) {
          implicitDisabled = true
          note(notes, `Unsupported ${name} source controls; SDK implicit scan omitted rather than guessing.`)
        } else if (['TargetFramework', 'TargetFrameworks', 'TargetFrameworkVersion', 'OutputType', 'ConfigurationType'].includes(name)) {
          const value = literalValue(property, notes)
          if (value === null) continue
          if (name === 'OutputType' || name === 'ConfigurationType') {
            if ((kind === 'csharp' && name !== 'OutputType') || (kind === 'cpp' && name !== 'ConfigurationType')) continue
            if (/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u.test(value)) outputs.add(value)
            else note(notes, `Unsupported/nonliteral ${name}; no output type inferred.`)
          } else {
            for (const part of value.split(';')) {
              if (!/^[A-Za-z0-9._-]{1,64}$/u.test(part.trim())) note(notes, `Unsupported/nonliteral ${name} entry; omitted.`)
            }
            const frameworks = name === 'TargetFrameworkVersion'
              ? (/^[A-Za-z0-9._-]{1,64}$/u.test(value) ? [value] : [])
              : parseDotnetProject(`<Project><${name}>${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</${name}></Project>`).targetFrameworks
            for (const framework of frameworks) {
              if (model.frameworks.includes(framework)) continue
              if (model.frameworks.length >= LIMIT.frameworksPerProject) { note(notes, 'Declared framework limit reached; additional values omitted.'); break }
              model.frameworks.push(framework)
            }
            if (name === 'TargetFrameworkVersion') note(notes, 'Legacy TargetFrameworkVersion is reported as declared, not converted to an SDK target framework.')
          }
        }
      }
    } else if (group.name === 'ItemGroup') {
      for (const item of group.children) {
        if (!namespaceSupported(item, MSBUILD_NAMESPACE, notes)) { implicitDisabled = true; continue }
        conditionNote(item, notes)
        const source = kind === 'csharp' ? item.name === 'Compile' : item.name === 'ClCompile' || item.name === 'ClInclude'
        if (source) {
          for (const child of item.children) {
            conditionNote(child, notes)
            note(notes, `Source item ${brief(child.name)} metadata is not evaluated; Link/DependentUpon/ExcludedFromBuild do not redefine declared paths or prove active build inputs.`)
          }
          for (const attribute of item.attributes.keys()) {
            if (!['Include', 'Exclude', 'Remove', 'Update', 'Condition'].includes(attribute)) note(notes, `Unsupported ${item.name} attribute ${brief(attribute)}; ignored.`)
          }
          if (item.attributes.has('Include')) { explicitIncludes = true; sourceItems.push(item) }
          if (item.attributes.has('Remove')) removeItems.push(item)
          if (item.attributes.has('Update')) note(notes, `${item.name} Update metadata does not declare additional source files and is not evaluated.`)
          if (!['Include', 'Remove', 'Update'].some((attribute) => item.attributes.has(attribute))) note(notes, `Unsupported ${item.name} item without Include/Remove/Update.`)
        } else if (item.name === 'ProjectReference') referenceItems.push(item)
        else if (item.name === 'PackageReference' || item.name === 'Reference') {
          const include = item.attributes.get('Include') ?? item.attributes.get('Update') ?? ''
          note(notes, `${item.name} "${brief(include)}" is declared only; no package/assembly or HintPath is resolved.`)
        }
      }
    } else if (group.name === 'Choose') {
      implicitDisabled = true
      note(notes, 'Unsupported MSBuild Choose/When/Otherwise; subtree not evaluated and implicit sources not guessed.')
    } else {
      note(notes, `MSBuild ${brief(group.name)} subtree is not evaluated or followed (including any imports, tasks and target-generated items).`)
    }
  }
  if (outputs.size > 1) note(notes, 'Conflicting declared output types (possibly configuration-dependent); no single output type inferred.')
  model.outputType = outputs.size === 1 ? [...outputs][0] ?? null : null
  const removals = new Set<string>()
  let uncertainRemovals = false
  for (const item of removeItems) {
    for (const value of values(item.attributes.get('Remove') ?? '', notes)) {
      try { removals.add(key(declaredPath(directory, value))) } catch (error) { uncertainRemovals = true; note(notes, `Unsupported source Remove: ${reason(error)}`) }
    }
    if (item.attributes.has('Condition')) note(notes, 'Conditional source Remove is conservatively omitted from sources; condition not evaluated.')
  }
  const sourceSet = new Set<string>()
  const sourceLimitReached = (): boolean => model.sourceFiles.length >= LIMIT.sourceFilesPerProject || ctx.sources >= LIMIT.totalSourceFiles
  const sourceExtension = (path: string): boolean => kind === 'csharp' ? extname(path).toLowerCase() === '.cs' : CPP_EXTENSIONS.has(extname(path).toLowerCase())
  // walkFiles already validated each implicit source, including every ancestor.
  // No file is opened here. Explicit declarations still require the same checks.
  const addSource = (path: string, origin: 'declared' | 'walk'): void => {
    if (sourceSet.has(key(path)) || removals.has(key(path))) return
    if (sourceLimitReached()) { note(notes, 'Source file result limit reached; source list is partial.'); return }
    if (!sourceExtension(path)) { note(notes, `Unsupported source/header extension: ${brief(path)}.`); return }
    try {
      if (origin === 'declared' && checkedPath(ctx, path, 'file') === null) { note(notes, `Missing declared source file: ${brief(path)}.`); return }
      sourceSet.add(key(path))
      model.sourceFiles.push(path)
      ctx.sources += 1
    } catch (error) { note(notes, reason(error)) }
  }
  // Build discovery consumes targets, project references and test indicators only.
  // Keep full source discovery for the explorer and the public solution index.
  if (ctx.taskOnly) {
    note(notes, 'Build discovery omitted the source list.')
  } else if (uncertainRemovals) {
    note(notes, 'Unsupported source removal patterns; source discovery omitted rather than reporting possibly removed inputs.')
  } else if (explicitIncludes) {
    if (sdk) note(notes, 'Explicit source Include declarations take precedence over the SDK implicit scan; this is not the evaluated MSBuild item list.')
    for (const item of sourceItems) {
      if (sourceLimitReached()) { note(notes, 'Source file result limit reached; source list is partial.'); break }
      const excluded = new Set<string>()
      let unsupportedExclude = false
      for (const value of values(item.attributes.get('Exclude') ?? '', notes)) {
        try { excluded.add(key(declaredPath(directory, value))) } catch (error) { unsupportedExclude = true; note(notes, `Unsupported source Exclude: ${reason(error)}`) }
      }
      if (unsupportedExclude) continue
      const includes = values(item.attributes.get('Include') ?? '', notes)
      if (!includes.length) note(notes, `Malformed ${item.name} Include: no path.`)
      for (const value of includes) {
        if (sourceLimitReached()) { note(notes, 'Source file result limit reached; source list is partial.'); break }
        try {
          const path = declaredPath(directory, value)
          if (!excluded.has(key(path))) addSource(path, 'declared')
        } catch (error) { note(notes, reason(error)) }
      }
    }
  } else if (kind === 'csharp' && sdk && !implicitDisabled) {
    note(notes, 'Sources use a bounded SDK-style **/*.cs approximation, excluding bin/obj/.git/node_modules/build/.sxclaw and dependency/output directories; imports and generated items are not evaluated.')
    for (const path of walkFiles(ctx, directory, notes, sourceExtension, Math.min(LIMIT.sourceFilesPerProject, LIMIT.totalSourceFiles - ctx.sources))) addSource(path, 'walk')
  } else if (!explicitIncludes) {
    note(notes, kind === 'cpp' ? 'No explicit ClCompile/ClInclude source items; C++ sources are not guessed.' : 'No explicit Compile items and no enabled, recognized SDK default; C# sources are not guessed.')
  }
  const referenceSet = new Set<string>()
  for (const item of referenceItems) {
    if (model.references.length >= LIMIT.referencesPerProject || ctx.references >= LIMIT.totalReferences) { note(notes, 'Project reference/total reference limit reached; remaining declarations omitted.'); break }
    const includes = values(item.attributes.get('Include') ?? '', notes)
    if (!includes.length) note(notes, 'Unsupported ProjectReference without a literal Include path.')
    if (item.attributes.has('Exclude') || item.attributes.has('Remove')) {
      note(notes, 'Unsupported ProjectReference Exclude/Remove; affected declaration omitted.')
      continue
    }
    for (const value of includes) {
      if (model.references.length >= LIMIT.referencesPerProject || ctx.references >= LIMIT.totalReferences) { note(notes, 'Project reference/total reference limit reached; remaining declarations omitted.'); break }
      try {
        const path = declaredPath(directory, value)
        if (referenceSet.has(key(path))) continue
        if (checkedPath(ctx, path, 'file') === null) note(notes, `Missing declared project reference: ${brief(path)} (not followed).`)
        referenceSet.add(key(path))
        model.references.push(path)
        ctx.references += 1
      } catch (error) { note(notes, `Project reference not followed: ${reason(error)}`) }
    }
  }
  model.sourceFiles.sort((left, right) => left.localeCompare(right))
  model.references.sort((left, right) => left.localeCompare(right))
}

interface ProjectDeclaration { readonly name: string; readonly path: string; readonly notes: string[] }
interface SlnEntry extends ProjectDeclaration { readonly id: string; readonly type: string }

function slnProjects(ctx: Context, text: string, notes: string[]): ProjectDeclaration[] {
  const entries: SlnEntry[] = []
  const parents = new Map<string, string>()
  let pending: SlnEntry | null = null
  let nested = false
  let header = false
  let index = 0
  let lines = 0
  while (index < text.length) {
    if (++lines > LIMIT.slnLines || ++ctx.nodes > LIMIT.totalParseNodes) { note(notes, 'SLN line/total parse node limit reached; solution is partial.'); break }
    const newline = text.indexOf('\n', index)
    const end = newline < 0 ? text.length : newline
    const line = text.slice(index, end).trim()
    index = end + 1
    if (line.length > LIMIT.tokenCharacters) { note(notes, 'SLN line length limit exceeded; solution is partial.'); pending = null; break }
    if (line.startsWith('Microsoft Visual Studio Solution File, Format Version ')) { header = true; continue }
    if (/^Project\s*\(/iu.test(line)) {
      if (pending !== null) note(notes, 'Malformed SLN: Project block missing EndProject; incomplete entry omitted.')
      const match = PROJECT_LINE.exec(line)
      pending = match ? { type: (match[1] as string).toLowerCase(), name: match[2] as string, path: match[3] as string, id: (match[4] as string).toLowerCase(), notes: [] } : null
      if (pending === null) note(notes, `Malformed SLN Project declaration omitted: ${brief(line)}.`)
    } else if (line === 'EndProject') {
      if (pending !== null) {
        if (entries.length >= LIMIT.solutionEntries) { note(notes, 'Solution entry limit reached; remaining projects/folders omitted.'); break }
        if (entries.some((entry) => entry.id === pending?.id)) note(notes, `Duplicate SLN project GUID omitted: ${brief(pending.name)}.`)
        else entries.push(pending)
      }
      pending = null
    } else if (pending !== null) {
      if (line.startsWith('ProjectSection(')) note(pending.notes, `SLN ${brief(line)} metadata is not evaluated; solution items are not project source files.`)
    } else if (/^GlobalSection\(NestedProjects\)\s*=/u.test(line)) nested = true
    else if (line === 'EndGlobalSection') nested = false
    else if (nested && line) {
      const match = NESTED_LINE.exec(line)
      if (match && parents.size < LIMIT.solutionEntries) parents.set((match[1] as string).toLowerCase(), (match[2] as string).toLowerCase())
      else note(notes, 'Malformed or over-limit SLN NestedProjects declaration omitted.')
    }
  }
  if (!header) note(notes, 'Malformed SLN: missing Visual Studio solution header; only complete literal Project records are reported.')
  if (pending !== null) note(notes, 'Malformed SLN: Project block missing EndProject; incomplete entry omitted.')
  const folders = new Map(entries.filter((entry) => FOLDER_TYPES.has(entry.type)).map((entry) => [entry.id, entry]))
  for (const folder of folders.values()) {
    note(notes, `Virtual solution folder "${brief(folder.name)}"; not a filesystem directory or buildable project.`)
    for (const message of folder.notes) note(notes, message)
  }
  const projects = entries.filter((entry) => !FOLDER_TYPES.has(entry.type))
  for (const project of projects) {
    const names: string[] = []
    const seen = new Set<string>([project.id])
    let parent = parents.get(project.id)
    while (parent !== undefined) {
      if (seen.has(parent) || seen.size > LIMIT.xmlDepth) { note(project.notes, 'Malformed/cyclic or over-depth virtual solution folder hierarchy; remaining membership omitted.'); break }
      seen.add(parent)
      const folder = folders.get(parent)
      if (folder === undefined) { note(project.notes, 'Malformed virtual solution folder membership: parent is not a declared solution folder.'); break }
      names.unshift(folder.name)
      parent = parents.get(parent)
    }
    if (names.length) note(project.notes, `Virtual solution folder: /${brief(names.join('/'))}/ (not a filesystem prefix).`)
  }
  return projects
}

function slnxProjects(root: XmlNode, notes: string[]): ProjectDeclaration[] {
  note(notes, 'SLNX subset only: Solution, Folder Name and Project Path. Folder names are virtual; project paths remain relative to the solution file. Other schema constructs are not evaluated.')
  if (root.name !== 'Solution' || !namespaceSupported(root, '', notes)) { note(notes, 'Unsupported SLNX root; expected an unqualified Solution element.'); return [] }
  const projects: ProjectDeclaration[] = []
  let entries = 0
  const takeEntry = (): boolean => {
    if (entries >= LIMIT.solutionEntries) { note(notes, 'Solution entry limit reached; remaining project/folder declarations omitted.'); return false }
    entries += 1
    return true
  }
  const unsupportedAttributes = (node: XmlNode, allowed: string[]): void => {
    for (const attribute of node.attributes.keys()) if (!allowed.includes(attribute)) note(notes, `Unsupported SLNX ${node.name} attribute ${brief(attribute)}; ignored.`)
    if (node.text.trim()) note(notes, `Unsupported text inside SLNX ${node.name}; ignored.`)
  }
  unsupportedAttributes(root, [])
  const addProject = (node: XmlNode, folder: string | null): void => {
    if (!takeEntry()) return
    if (!namespaceSupported(node, '', notes)) return
    unsupportedAttributes(node, ['Path'])
    const path = node.attributes.get('Path')
    if (!path?.trim()) { note(notes, 'Malformed SLNX Project: missing Path attribute.'); return }
    for (const child of node.children) note(notes, `Unsupported SLNX Project child ${brief(child.name)}; subtree ignored.`)
    projects.push({ name: basename(posix(path), extname(posix(path))), path, notes: folder === null ? [] : [`Virtual solution folder: ${brief(folder)} (not a filesystem prefix).`] })
  }
  for (const child of root.children) {
    if (entries >= LIMIT.solutionEntries) { note(notes, 'Solution entry limit reached; remaining project/folder declarations omitted.'); break }
    if (!namespaceSupported(child, '', notes)) continue
    if (child.name === 'Project') addProject(child, null)
    else if (child.name === 'Folder') {
      if (!takeEntry()) break
      unsupportedAttributes(child, ['Name'])
      const name = child.attributes.get('Name')
      if (!name || name.length > LIMIT.pathCharacters || !/^\/(?:[^/\\\x00-\x1f]+\/)+$/u.test(name)) { note(notes, 'Malformed/unsupported SLNX Folder Name; expected a slash-delimited virtual name such as /src/tests/.'); continue }
      note(notes, `Virtual solution folder "${brief(name)}"; not a filesystem directory or buildable project.`)
      for (const item of child.children) {
        if (entries >= LIMIT.solutionEntries) { note(notes, 'Solution entry limit reached; remaining project/folder declarations omitted.'); break }
        if (item.name === 'Project') addProject(item, name)
        else note(notes, `Unsupported SLNX Folder child ${brief(item.name)}; subtree ignored (nested folders use slash-delimited Name in this subset).`)
      }
    } else note(notes, `Unsupported SLNX Solution child ${brief(child.name)}; subtree ignored.`)
  }
  return projects
}

/**
 * Synchronous, read-only and fail-closed. Invalid/unreadable roots yield [];
 * discovered malformed solutions remain visible with notes and no invented data.
 * No process or filesystem write APIs are used, and no global cache survives a call.
 */
export function readSolutionModels(workspaceRoot: string, manifests?: readonly string[], mode: 'full' | 'tasks' = 'full'): SolutionModel[] {
  const ctx = context(workspaceRoot, mode === 'tasks')
  if (ctx === null) return []
  const scanNotes: string[] = []
  // Task discovery already knows its solution paths. Avoid walking the rest
  // of the repository, particularly generated native build directories.
  const isSolution = (path: string) => /\.slnx?$/iu.test(path)
  const paths = manifests === undefined
    ? walkFiles(ctx, '', scanNotes, isSolution, LIMIT.solutions)
    : [...new Set(manifests)].slice(0, LIMIT.solutions).flatMap(name => {
        try {
          const path = declaredPath('', name)
          return isSolution(path) && checkedPath(ctx, path, 'file') ? [path] : []
        } catch { return [] }
      })
  const models: SolutionModel[] = []
  let returnedSources = 0
  let returnedReferences = 0
  for (const path of paths) {
    const notes = [SOLUTION_NOTE]
    const model: SolutionModel = { path, name: basename(path, extname(path)), format: extname(path).toLowerCase() === '.slnx' ? 'slnx' : 'sln', projects: [], notes }
    models.push(model)
    try {
      const file = readText(ctx, path)
      const declarations = model.format === 'slnx' ? slnxProjects(parseXml(ctx, file), notes) : slnProjects(ctx, file.text, notes)
      const added = new Set<string>()
      for (const declaration of declarations) {
        if (model.projects.length >= LIMIT.projectsPerSolution || ctx.projects >= LIMIT.totalProjects) { note(notes, 'Project result limit reached; remaining declarations omitted.'); break }
        try {
          const projectPath = declaredPath(posix(dirname(path)), declaration.path)
          if (added.has(key(projectPath))) { note(notes, `Duplicate project path omitted: ${brief(projectPath)}.`); continue }
          const metadata = projectMetadata(ctx, projectPath)
          if (metadata === null) { note(notes, `Refused unsafe/unreadable project path (including symlink/junction or outside-workspace resolution): ${brief(projectPath)}.`); continue }
          added.add(key(projectPath))
          ctx.projects += 1
          const projectNotes = [...metadata.notes]
          for (const message of declaration.notes) note(projectNotes, message)
          const sourceFiles = metadata.sourceFiles.slice(0, LIMIT.totalSourceFiles - returnedSources)
          const references = metadata.references.slice(0, LIMIT.totalReferences - returnedReferences)
          if (sourceFiles.length < metadata.sourceFiles.length) note(projectNotes, 'Total returned source file limit reached; source list is partial.')
          if (references.length < metadata.references.length) note(projectNotes, 'Total returned reference limit reached; reference list is partial.')
          returnedSources += sourceFiles.length
          returnedReferences += references.length
          model.projects.push({ ...metadata, id: `${path}#${projectPath}`, name: brief(declaration.name), sourceFiles, references, frameworks: [...metadata.frameworks], notes: projectNotes })
        } catch (error) { note(notes, reason(error)) }
      }
    } catch (error) { note(notes, reason(error)) }
    for (const message of scanNotes) note(notes, message)
  }
  return models
}

/**
 * Existing confined C# sources / C++ sources and headers, workspace-relative.
 * Same metadata rules and budgets as readSolutionModels. Invalid/unsafe/malformed
 * projects yield []; diagnostic notes are available through the solution models.
 */
export function readProjectSources(root: string, projectRelative: string): string[] {
  const ctx = context(root)
  if (ctx === null) return []
  try {
    const path = declaredPath('', projectRelative)
    if (projectKind(path) === 'unknown') return []
    return [...(projectMetadata(ctx, path)?.sourceFiles ?? [])]
  } catch { return [] }
}
