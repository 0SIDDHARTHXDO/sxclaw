/**
 * Read-only Windows native-debug preflight. No tools or debuggers are executed.
 *
 * PE headers/sections and MSF 7 PDB Info-stream GUID + age are checked using
 * bounded positional reads. A matching identity is NOT full PDB validation,
 * authentication, LLDB/PDB compatibility, or proof that breakpoints will work.
 * Only confined siblings are searched, never CodeView's original directory,
 * symbol servers, source-server commands, or the debugger's search path.
 *
 * Deliberate limits: ELF/Mach-O, legacy PDB identities, hybrid ARM64EC/ARM64X,
 * emulation and remote/cross-architecture debugging are unsupported. PE DWARF
 * is only a section-table indication, not a DWARF-content validation. Realpath
 * and file-change checks reduce races but are not a handle-based launch sandbox;
 * the caller must preserve workspace trust and revalidate immediately at launch.
 */

import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync, type Stats } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface NativeDebugTargetInspection {
  executable: string
  architecture: 'x86' | 'x64' | 'arm64' | 'unknown'
  symbolFormat: 'pdb' | 'dwarf' | 'unknown'
  /** Canonical sibling PDB, or the executable itself for embedded DWARF. */
  symbolsPath: string | null
  /** GUID AND age comparison only; null means missing, unsupported or unverified. */
  symbolsMatch: boolean | null
  notes: string[]
}

export interface NativeDebugValidationOptions {
  adapterId: 'lldb-dap' | 'gdb'
  /** Already-selected, absolute executable path. Never resolved through PATH. */
  adapterPath: string
  /** Defaults to process.arch; x86/ia32 and x64/amd64/x86_64 aliases are accepted. */
  hostArch?: string
}

export type NativeDebugValidationCode =
  | 'E-NATIVE-INVALID'
  | 'E-NATIVE-OUTSIDE-WORKSPACE'
  | 'E-NATIVE-UNSUPPORTED'
  | 'E-NATIVE-ARCH'
  | 'E-NATIVE-ADAPTER'
  | 'E-NATIVE-GDB-PDB'
  | 'E-NATIVE-SYMBOLS-MISSING'
  | 'E-NATIVE-SYMBOLS-MISMATCH'
  | 'E-NATIVE-SYMBOLS-UNVERIFIED'

export class NativeDebugValidationError extends Error {
  readonly code: NativeDebugValidationCode
  constructor(code: NativeDebugValidationCode, message: string) {
    super(message)
    this.name = 'NativeDebugValidationError'
    this.code = code
  }
}

type Architecture = NativeDebugTargetInspection['architecture']
interface Identity { guid: Buffer; age: number }
interface Reader { size: number; read(offset: number, length: number): Buffer }
interface Section { name: string; rva: number; virtualSize: number; raw: number; size: number; flags: number }
interface PeFacts { architecture: Architecture; identity: Identity | null; pdbName: string | null; pdbIndicated: boolean; dwarf: boolean; notes: string[] }

const MAX_READ_BYTES = 4 * 1024 * 1024
const MAX_SLICE_BYTES = 1024 * 1024
const MAX_READ_CALLS = 4096
const MAX_PE_OFFSET = 16 * 1024 * 1024
const MSF7_MAGIC = Buffer.from('Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0', 'binary')
const fail = (code: NativeDebugValidationCode, message: string): never => { throw new NativeDebugValidationError(code, message) }
const requireFact = (condition: boolean, message: string): void => { if (!condition) throw new Error(message) }
const messageOf = (error: unknown): string => error instanceof Error ? error.message : 'unreadable binary'
const contained = (root: string, path: string): boolean => {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}
const sameSnapshot = (a: Stats, b: Stats): boolean =>
  a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs

function checkPath(path: string): void {
  if (typeof path !== 'string' || path.trim().length === 0 || path.length > 32768 || /[\0\r\n]/u.test(path)) {
    fail('E-NATIVE-INVALID', 'Choose a nonempty filesystem path without control characters.')
  }
  if (process.platform === 'win32' && (/^[a-z]:(?![\\/])/iu.test(path) || /^\\\\[?.]\\/u.test(path) || path.replace(/^[a-z]:/iu, '').includes(':'))) {
    fail('E-NATIVE-INVALID', 'Drive-relative, device and alternate-data-stream paths are not supported.')
  }
}

function confinedRealpath(root: string, candidate: string): string {
  const canonical = realpathSync(candidate)
  if (!contained(root, canonical)) fail('E-NATIVE-OUTSIDE-WORKSPACE', 'The executable or symbol path resolves outside the workspace (including a symlink/junction).')
  return canonical
}

/** No whole-file reads; caps apply to bytes, allocations AND underlying read calls. */
function readBinary<T>(path: string, root: string | null, inspect: (reader: Reader) => T): T {
  const checkCanonicalPath = (): void => {
    const canonical = realpathSync(path)
    if (root !== null && !contained(root, canonical)) fail('E-NATIVE-OUTSIDE-WORKSPACE', 'The binary path moved outside the workspace during inspection.')
    requireFact(relative(path, canonical) === '', 'The binary path changed during inspection; retry before launching.')
  }
  checkCanonicalPath()
  const before = statSync(path)
  requireFact(before.isFile() && Number.isSafeInteger(before.size), 'The binary must be a regular file with a supported size.')
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK)
  const fd = openSync(path, flags)
  try {
    checkCanonicalPath()
    requireFact(sameSnapshot(before, fstatSync(fd)) && sameSnapshot(before, statSync(path)), 'The binary changed while it was being opened.')
    let budget = MAX_READ_BYTES
    let calls = 0
    const reader: Reader = {
      size: before.size,
      read(offset, length) {
        requireFact(Number.isSafeInteger(offset) && Number.isSafeInteger(length) && offset >= 0 && length >= 0 && offset <= before.size && length <= before.size - offset, 'A binary header references data outside the file (truncated or malformed).')
        requireFact(length <= MAX_SLICE_BYTES && length <= budget, 'The binary exceeds the bounded inspection read limit; it cannot be verified.')
        budget -= length
        const data = Buffer.alloc(length)
        let used = 0
        while (used < length) {
          requireFact(++calls <= MAX_READ_CALLS, 'The binary exceeds the bounded inspection read-call limit.')
          const count = readSync(fd, data, used, length - used, offset + used)
          requireFact(count > 0, 'The binary was truncated during inspection.')
          used += count
        }
        return data
      }
    }
    const result = inspect(reader)
    checkCanonicalPath()
    requireFact(sameSnapshot(before, fstatSync(fd)) && sameSnapshot(before, statSync(path)), 'The binary changed during inspection; rebuild or retry before launching.')
    return result
  } finally {
    closeSync(fd)
  }
}

const rangeInFile = (reader: Reader, offset: number, size: number): boolean =>
  Number.isSafeInteger(offset) && Number.isSafeInteger(size) && offset >= 0 && size >= 0 && offset <= reader.size && size <= reader.size - offset
const powerOfTwo = (value: number): boolean => value > 0 && Number.isInteger(Math.log2(value))
const machineArchitecture = (machine: number): Architecture => {
  switch (machine) {
    case 0x014c: return 'x86'
    case 0x8664: return 'x64'
    case 0xaa64: return 'arm64'
    default: return 'unknown'
  }
}
const sameIdentity = (a: Identity, b: Identity): boolean => a.age === b.age && a.guid.equals(b.guid)
const identityText = ({ guid, age }: Identity): string =>
  `${guid.readUInt32LE(0).toString(16).padStart(8, '0')}-${guid.readUInt16LE(4).toString(16).padStart(4, '0')}-${guid.readUInt16LE(6).toString(16).padStart(4, '0')}-${guid.subarray(8, 10).toString('hex')}-${guid.subarray(10).toString('hex')} age ${age}`
const safePdbName = (name: string): boolean => name.length > 4 && name.length <= 255 &&
  !/[\x00-\x1f\x7f:<>"|?*]/u.test(name) && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(name) && /\.pdb$/iu.test(name)

function pdbBasename(recordedPath: string): string | null {
  // CodeView may contain an absolute Windows/UNC path even when parsed elsewhere.
  // It is metadata, not permission to access that directory.
  const name = recordedPath.replace(/\\/gu, '/').split('/').at(-1) ?? ''
  return safePdbName(name) ? name : null
}

function parsePe(reader: Reader, readSymbols = true): PeFacts {
  const signature = reader.read(0, Math.min(4, reader.size))
  if (signature.length === 4 && (signature.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) || [0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca].includes(signature.readUInt32BE(0)))) {
    fail('E-NATIVE-UNSUPPORTED', 'This bounded validator supports Windows PE images only; ELF/Mach-O and their DWARF/dSYM symbols are not verified.')
  }
  requireFact(signature.length >= 2 && signature.readUInt16LE(0) === 0x5a4d, 'Missing DOS MZ executable signature.')
  const dos = reader.read(0, 64)
  const peOffset = dos.readUInt32LE(0x3c)
  requireFact(peOffset >= 64 && peOffset <= MAX_PE_OFFSET, 'Invalid or unsupported DOS e_lfanew PE-header offset.')
  const pe = reader.read(peOffset, 24)
  requireFact(pe.readUInt32LE(0) === 0x00004550, 'Missing PE signature after the DOS header.')
  const machine = pe.readUInt16LE(4)
  const architecture = machineArchitecture(machine)
  requireFact(machine !== 0, 'The PE machine identifier is missing.')
  const sectionCount = pe.readUInt16LE(6)
  const optionalSize = pe.readUInt16LE(20)
  const characteristics = pe.readUInt16LE(22)
  requireFact(sectionCount > 0 && sectionCount <= 96 && optionalSize >= 96 && optionalSize <= 4096, 'Invalid or unsupported PE header/section count.')
  requireFact((characteristics & 0x0002) !== 0 && (characteristics & 0x2000) === 0, 'The PE image is not an executable application (DLL/object files are not launch targets).')
  const optional = reader.read(peOffset + 24, optionalSize)
  const magic = optional.readUInt16LE(0)
  requireFact(magic === 0x10b || magic === 0x20b, 'The PE optional header is not PE32 or PE32+.')
  requireFact(architecture === 'unknown' || (architecture === 'x86' ? magic === 0x10b : magic === 0x20b), 'The PE machine and optional-header architecture disagree.')
  const directoriesOffset = magic === 0x20b ? 112 : 96
  requireFact(optionalSize >= directoriesOffset, 'The PE optional header is truncated.')
  const directoryCount = optional.readUInt32LE(directoriesOffset - 4)
  requireFact(directoryCount <= 16 && directoriesOffset + directoryCount * 8 <= optionalSize, 'The PE data-directory table is truncated or unsupported.')
  const directory = (index: number): { rva: number; size: number } => index >= directoryCount ? { rva: 0, size: 0 } : {
    rva: optional.readUInt32LE(directoriesOffset + index * 8), size: optional.readUInt32LE(directoriesOffset + index * 8 + 4)
  }
  const clr = directory(14)
  requireFact(clr.rva === 0 && clr.size === 0, 'Managed CLR images require a managed debugger, not this native PE launch path.')
  requireFact([2, 3].includes(optional.readUInt16LE(68)), 'The PE subsystem is not a Windows GUI/console application.')
  const sectionAlignment = optional.readUInt32LE(32)
  const fileAlignment = optional.readUInt32LE(36)
  const imageSize = optional.readUInt32LE(56)
  const headerSize = optional.readUInt32LE(60)
  const tableOffset = peOffset + 24 + optionalSize
  requireFact(powerOfTwo(sectionAlignment) && powerOfTwo(fileAlignment) && sectionAlignment >= fileAlignment && fileAlignment <= 65536 && (sectionAlignment < 4096 ? sectionAlignment === fileAlignment : fileAlignment >= 512), 'Invalid PE section/file alignment.')
  requireFact(headerSize >= tableOffset + sectionCount * 40 && headerSize <= reader.size && headerSize % fileAlignment === 0 && imageSize >= headerSize && imageSize % sectionAlignment === 0, 'Invalid PE image/header size.')
  const sectionTable = reader.read(tableOffset, sectionCount * 40)
  const sections: Section[] = []
  let stringTable: Buffer | null = null
  for (let i = 0; i < sectionCount; i += 1) {
    const entry = sectionTable.subarray(i * 40, (i + 1) * 40)
    let name = entry.subarray(0, 8).toString('ascii').replace(/\0.*$/u, '')
    if (readSymbols && /^\/\d+$/u.test(name)) {
      if (stringTable === null) {
        const symbolTableOffset = pe.readUInt32LE(12)
        const stringOffset = symbolTableOffset + pe.readUInt32LE(16) * 18
        requireFact(symbolTableOffset >= headerSize, 'A long PE section name has no valid COFF string table.')
        const length = reader.read(stringOffset, 4).readUInt32LE(0)
        requireFact(length >= 4 && length <= 256 * 1024, 'The COFF string table exceeds the supported bound.')
        stringTable = reader.read(stringOffset, length)
      }
      const index = Number(name.slice(1))
      const end = stringTable.indexOf(0, index)
      requireFact(index >= 4 && index < stringTable.length && end >= index && end - index <= 255, 'Invalid long PE section name.')
      name = stringTable.toString('ascii', index, end)
    }
    const section: Section = { name, virtualSize: entry.readUInt32LE(8), rva: entry.readUInt32LE(12), size: entry.readUInt32LE(16), raw: entry.readUInt32LE(20), flags: entry.readUInt32LE(36) }
    const span = Math.max(section.virtualSize, section.size)
    requireFact(section.rva >= headerSize && section.rva % sectionAlignment === 0 && span <= imageSize - section.rva, 'Invalid PE section virtual range.')
    requireFact(section.size === 0 || (section.raw >= headerSize && section.raw % fileAlignment === 0 && section.size % fileAlignment === 0 && rangeInFile(reader, section.raw, section.size)), 'A PE section has invalid/truncated raw data.')
    requireFact(!sections.some((other) => (span > 0 && Math.max(other.virtualSize, other.size) > 0 && section.rva < other.rva + Math.max(other.virtualSize, other.size) && other.rva < section.rva + span) || (section.size > 0 && other.size > 0 && section.raw < other.raw + other.size && other.raw < section.raw + section.size)), 'Overlapping PE sections cannot be safely inspected.')
    sections.push(section)
  }
  const entryPoint = optional.readUInt32LE(16)
  requireFact(sections.some((section) => entryPoint >= section.rva && entryPoint - section.rva < section.size && (section.flags & 0x20000000) !== 0), 'The PE entry point is not backed by an executable section.')
  const facts: PeFacts = { architecture, identity: null, pdbName: null, pdbIndicated: false, dwarf: false, notes: [] }
  if (architecture === 'unknown') facts.notes.push(`PE machine 0x${machine.toString(16)} is unsupported; architecture is unverified.`)
  if (!readSymbols) return facts
  facts.dwarf = sections.some((section) => ['.debug_info', '.zdebug_info'].includes(section.name) && section.size > 0)
  const rvaOffset = (rva: number, length: number): number => {
    requireFact(rva > 0 && length > 0 && rva + length <= 0x100000000, 'Invalid PE debug RVA range.')
    if (rva < headerSize && length <= headerSize - rva) return rva
    const section = sections.find((candidate) => rva >= candidate.rva && rva - candidate.rva < candidate.size && length <= candidate.size - (rva - candidate.rva))
    requireFact(section !== undefined, 'A PE debug RVA is not backed by file data.')
    return section!.raw + rva - section!.rva
  }
  const debug = directory(6)
  requireFact((debug.rva === 0) === (debug.size === 0), 'Incomplete PE debug-directory reference.')
  if (debug.size === 0) return facts
  requireFact(debug.size % 28 === 0 && debug.size <= 128 * 28, 'Invalid or oversized PE debug directory.')
  const entries = reader.read(rvaOffset(debug.rva, debug.size), debug.size)
  for (let i = 0; i < entries.length; i += 28) {
    if (entries.readUInt32LE(i + 12) !== 2) continue // IMAGE_DEBUG_TYPE_CODEVIEW
    const size = entries.readUInt32LE(i + 16)
    const rva = entries.readUInt32LE(i + 20)
    const pointer = entries.readUInt32LE(i + 24)
    requireFact(size >= 4 && size <= 64 * 1024 && (rva !== 0 || pointer !== 0), 'Invalid or oversized CodeView record.')
    const offset = rva === 0 ? pointer : rvaOffset(rva, size)
    requireFact(pointer === 0 || pointer === offset, 'CodeView RVA and raw pointer disagree.')
    const cv = reader.read(offset, size)
    const kind = cv.toString('ascii', 0, 4)
    if (kind !== 'RSDS' && kind !== 'NB10') {
      facts.notes.push('Unsupported CodeView record; its symbol identity is unverified.')
      continue
    }
    const pathOffset = kind === 'RSDS' ? 24 : 16
    requireFact(size > pathOffset && cv.indexOf(0, pathOffset) !== -1, 'Truncated CodeView identity/PDB filename.')
    const name = pdbBasename(cv.toString('utf8', pathOffset, cv.indexOf(0, pathOffset)))
    if (facts.pdbIndicated) requireFact(facts.pdbName === name && kind === 'RSDS' && facts.identity !== null, 'Conflicting/ambiguous CodeView records.')
    if (name === null && !facts.pdbIndicated) facts.notes.push('The recorded PDB basename is unsafe/unsupported and was ignored; only a safe same-stem sibling can be considered.')
    facts.pdbIndicated = true
    facts.pdbName = name
    if (kind === 'RSDS') {
      const identity = { guid: Buffer.from(cv.subarray(4, 20)), age: cv.readUInt32LE(20) }
      requireFact(identity.age > 0 && identity.guid.some((value) => value !== 0), 'The RSDS GUID/age identity is empty.')
      requireFact(facts.identity === null || sameIdentity(facts.identity, identity), 'Conflicting CodeView RSDS GUID/age identities.')
      facts.identity = identity
    } else {
      facts.notes.push('Legacy CodeView NB10 identity is unverified; only RSDS GUID/age comparison is supported.')
    }
  }
  if (facts.identity !== null) facts.notes.push(`PE CodeView RSDS ${identityText(facts.identity)}.`)
  if (facts.pdbIndicated) facts.notes.push('Only sibling PDB basenames are searched; recorded CodeView directories and symbol servers are never accessed.')
  return facts
}

/** Reads the MSF directory, then ONLY stream 1's 28-byte identity header. */
function parsePdbIdentity(reader: Reader): Identity {
  const header = reader.read(0, 56)
  requireFact(header.subarray(0, 32).equals(MSF7_MAGIC), 'Not a supported MSF 7 PDB; legacy/portable PDB identities are unverified.')
  const blockSize = header.readUInt32LE(32)
  const blockCount = header.readUInt32LE(40)
  const directorySize = header.readUInt32LE(44)
  const blockMap = header.readUInt32LE(52)
  requireFact(powerOfTwo(blockSize) && blockSize >= 512 && blockSize <= 65536, 'Invalid/unsupported MSF block size.')
  requireFact(blockCount >= 4 && blockCount * blockSize === reader.size && [1, 2].includes(header.readUInt32LE(36)) && header.readUInt32LE(48) === 0, 'Invalid or truncated MSF superblock.')
  requireFact(directorySize >= 12 && directorySize <= MAX_SLICE_BYTES, 'The MSF stream directory exceeds the supported bound.')
  const reservedBlock = (block: number): boolean => block < 3 || block >= blockCount || block % blockSize === 1 || block % blockSize === 2
  const directoryBlockCount = Math.ceil(directorySize / blockSize)
  requireFact(directoryBlockCount * 4 <= blockSize && !reservedBlock(blockMap), 'Unsupported/invalid MSF directory block map.')
  const map = reader.read(blockMap * blockSize, directoryBlockCount * 4)
  const directory = Buffer.alloc(directorySize)
  const directoryBlocks = new Set<number>()
  for (let i = 0; i < directoryBlockCount; i += 1) {
    const block = map.readUInt32LE(i * 4)
    requireFact(!reservedBlock(block) && block !== blockMap && !directoryBlocks.has(block), 'Invalid/duplicate MSF directory block.')
    directoryBlocks.add(block)
    reader.read(block * blockSize, Math.min(blockSize, directorySize - i * blockSize)).copy(directory, i * blockSize)
  }
  const streams = directory.readUInt32LE(0)
  requireFact(streams >= 2 && streams <= 65536 && 4 + streams * 4 <= directory.length, 'Invalid/unsupported PDB stream count.')
  let cursor = 4 + streams * 4
  let infoBlock: number | null = null
  const infoBlocks = new Set<number>()
  for (let i = 0; i < streams; i += 1) {
    const size = directory.readUInt32LE(4 + i * 4)
    if (i === 1) requireFact(size !== 0xffffffff && size >= 28, 'The PDB Info stream is missing or truncated.')
    if (size === 0xffffffff) continue
    requireFact(size <= reader.size, 'A PDB stream exceeds the physical file size.')
    const pages = Math.ceil(size / blockSize)
    requireFact(pages <= Math.floor((directory.length - cursor) / 4), 'The PDB stream block list is truncated.')
    for (let j = 0; j < pages; j += 1) {
      const block = directory.readUInt32LE(cursor + j * 4)
      requireFact(block >= 3 && block < blockCount, 'A PDB stream points outside the file.')
      if (i === 1) {
        requireFact(block !== blockMap && !directoryBlocks.has(block) && !infoBlocks.has(block), 'The PDB Info stream overlaps MSF metadata or repeats a block.')
        infoBlocks.add(block)
        if (j === 0) infoBlock = block
      }
    }
    cursor += pages * 4
  }
  requireFact(infoBlock !== null, 'The PDB Info stream has no data block.')
  // Stream 0 can retain an old directory; do not require global ownership. But
  // the current Info stream must be disjoint from every other stream and from
  // reserved free-page-map blocks, even if the overlapping bytes resemble a GUID.
  cursor = 4 + streams * 4
  for (let i = 0; i < streams; i += 1) {
    const size = directory.readUInt32LE(4 + i * 4)
    if (size === 0xffffffff) continue
    const pages = Math.ceil(size / blockSize)
    for (let j = 0; j < pages; j += 1) {
      const block = directory.readUInt32LE(cursor + j * 4)
      requireFact(i === 1 ? !reservedBlock(block) : !infoBlocks.has(block), 'The PDB Info stream overlaps reserved blocks or another stream.')
    }
    cursor += pages * 4
  }
  const info = reader.read(infoBlock! * blockSize, 28)
  requireFact([20000404, 20030901, 20091201, 20140508].includes(info.readUInt32LE(0)), 'The PDB Info-stream version is unsupported; identity is unverified.')
  const identity = { guid: Buffer.from(info.subarray(12, 28)), age: info.readUInt32LE(8) }
  requireFact(identity.age > 0 && identity.guid.some((value) => value !== 0), 'The PDB Info-stream GUID/age is empty.')
  return identity
}

/** Inspection throws on invalid images/paths, but reports absent/unverified PDBs. */
export function inspectNativeDebugTarget(workspaceRoot: string, executableRelativeOrAbsolute: string): NativeDebugTargetInspection {
  try {
    checkPath(workspaceRoot)
    checkPath(executableRelativeOrAbsolute)
    const lexicalRoot = resolve(workspaceRoot)
    const root = realpathSync(lexicalRoot)
    requireFact(statSync(root).isDirectory(), 'The workspace root is not a directory.')
    const candidate = resolve(lexicalRoot, executableRelativeOrAbsolute)
    if (!contained(lexicalRoot, candidate) && !contained(root, candidate)) fail('E-NATIVE-OUTSIDE-WORKSPACE', 'The executable must be inside the workspace.')
    const executable = confinedRealpath(root, candidate)
    const facts = readBinary(executable, root, (reader) => parsePe(reader))
    const result: NativeDebugTargetInspection = {
      executable, architecture: facts.architecture, symbolFormat: facts.pdbIndicated ? 'pdb' : facts.dwarf ? 'dwarf' : 'unknown',
      symbolsPath: null, symbolsMatch: null, notes: [...facts.notes, 'Static header/symbol-identity inspection only; no debugger, DAP launch or breakpoint acceptance was performed.']
    }
    if (facts.dwarf && !facts.pdbIndicated) {
      result.symbolsPath = executable
      result.notes.push('An embedded DWARF info section is present; its contents, source lines and adapter support are unverified.')
      return result
    }
    const defaultName = `${basename(executable, extname(executable))}.pdb`
    const names = [...new Set(facts.pdbName === null ? [defaultName] : [facts.pdbName, defaultName])].filter(safePdbName)
    for (const name of names) {
      let pdb: string
      try {
        pdb = confinedRealpath(root, join(dirname(executable), name))
      } catch (error) {
        if (error instanceof NativeDebugValidationError) throw error
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') continue
        result.notes.push(`PDB identity unverified: ${messageOf(error)}`)
        return result
      }
      result.symbolsPath = pdb
      try {
        const identity = readBinary(pdb, root, parsePdbIdentity)
        result.symbolFormat = 'pdb'
        if (facts.identity === null) {
          result.notes.push('Sibling PDB Info-stream identity was read, but the PE has no supported RSDS identity; symbols remain unverified.')
        } else {
          result.symbolsMatch = sameIdentity(facts.identity, identity)
          result.notes.push(`PDB Info-stream ${identityText(identity)} ${result.symbolsMatch ? 'matches' : 'does NOT match'} the PE RSDS GUID and age.`)
        }
        result.notes.push('Only PDB identity was compared: type/line streams, FASTLINK dependencies, authenticity and LLDB/PDB loading are unverified.')
      } catch (error) {
        if (error instanceof NativeDebugValidationError) throw error
        result.notes.push(`PDB identity unverified: ${messageOf(error)}`)
      }
      // Never hide a bad recorded sibling by silently choosing another PDB.
      return result
    }
    result.notes.push(facts.pdbIndicated
      ? `No sibling PDB found (${names.join(', ')}); symbol identity is unverified. Build/copy the matching Debug PDB beside the executable.`
      : 'No supported CodeView PDB or embedded DWARF info section found; filenames and arbitrary string markers are not evidence of valid symbols.')
    return result
  } catch (error) {
    if (error instanceof NativeDebugValidationError) throw error
    return fail('E-NATIVE-INVALID', `Cannot inspect the native executable: ${messageOf(error)}`)
  }
}

function hostArchitecture(value: string): Architecture {
  switch (value.toLowerCase()) {
    case 'x86': case 'ia32': case 'i386': return 'x86'
    case 'x64': case 'amd64': case 'x86_64': return 'x64'
    case 'arm64': case 'aarch64': return 'arm64'
    default: return 'unknown'
  }
}
const canHost = (host: Architecture, target: Architecture): boolean =>
  host !== 'unknown' && target !== 'unknown' && (host === target || (host === 'x64' && target === 'x86'))

/**
 * Conservative local-launch gate. PDBs must positively match; GDB/PDB is refused.
 * The selected adapter's PE architecture is inspected, never inferred from its
 * filename or executed. Successful return still does NOT certify LLDB or DAP.
 */
export function validateNativeDebugTarget(root: string, executable: string, options: NativeDebugValidationOptions): NativeDebugTargetInspection {
  const result = inspectNativeDebugTarget(root, executable)
  if (options?.adapterId !== 'lldb-dap' && options?.adapterId !== 'gdb') fail('E-NATIVE-ADAPTER', 'Select lldb-dap or gdb explicitly.')
  const host = hostArchitecture(options.hostArch ?? process.arch)
  if (!canHost(host, result.architecture)) fail('E-NATIVE-ARCH', `Target architecture ${result.architecture} is incompatible or unverified on host ${options.hostArch ?? process.arch}; emulation/cross-architecture debugging is not assumed.`)
  if (options.adapterId === 'gdb' && result.symbolFormat === 'pdb') fail('E-NATIVE-GDB-PDB', 'GDB cannot use this MSVC/CodeView PDB symbol target. Build with supported DWARF symbols or select an LLDB adapter whose PDB support is separately verified.')
  if (result.symbolFormat === 'unknown' || result.symbolsPath === null) fail('E-NATIVE-SYMBOLS-MISSING', 'The PE target lacks usable sibling PDB/embedded DWARF symbols. Build Debug symbols beside the executable before launching.')
  if (result.symbolFormat === 'pdb' && result.symbolsMatch === false) fail('E-NATIVE-SYMBOLS-MISMATCH', 'The sibling PDB GUID/age does not match the executable CodeView RSDS identity. Rebuild/copy the matching PDB; do not launch with stale symbols.')
  if (result.symbolFormat === 'pdb' && result.symbolsMatch !== true) fail('E-NATIVE-SYMBOLS-UNVERIFIED', 'The sibling PDB identity is unverified or malformed. A matching filename is not sufficient for native launch.')
  let adapter: PeFacts
  try {
    checkPath(options.adapterPath)
    requireFact(isAbsolute(options.adapterPath), 'The selected adapter path must be absolute, not a command/PATH lookup.')
    adapter = readBinary(realpathSync(options.adapterPath), null, (reader) => parsePe(reader, false))
  } catch (error) {
    return fail('E-NATIVE-ADAPTER', `Cannot inspect the selected native adapter: ${messageOf(error)}`)
  }
  if (!canHost(host, adapter.architecture) || !canHost(adapter.architecture, result.architecture)) fail('E-NATIVE-ARCH', `Selected adapter architecture ${adapter.architecture}, target ${result.architecture} and host ${host} are not a supported local architecture combination.`)
  result.notes.push('Selected adapter PE architecture checked only; its identity, DAP protocol and debug capabilities are unverified.')
  if (result.symbolFormat === 'pdb') result.notes.push('LLDB/PDB compatibility is unverified for this selected adapter; a GUID/age match is not evidence of successful LLDB symbol loading.')
  if (adapter.architecture !== result.architecture) result.notes.push('x64-to-x86 is allowed by the static architecture policy; adapter cross-bitness support still requires a real debugging test.')
  return result
}
