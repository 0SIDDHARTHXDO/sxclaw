/**
 * Parser/preflight tests, NOT runnable fixture executables or DAP acceptance.
 * The final environment-gated case compiles real MSVC Debug artifacts through
 * CodeTaskService. It never launches a target or invokes any debugger.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  inspectNativeDebugTarget,
  NativeDebugValidationError,
  validateNativeDebugTarget,
  type NativeDebugValidationOptions
} from './native-debug-validation'

const roots: string[] = []
const GUID = Buffer.from('78563412bc9af0de1122334455667788', 'hex')
const AGE = 3
const PE = 0x80
const OPTIONAL = PE + 24
const DEBUG = 0x240
const CODEVIEW = 0x280
const MSF_MAGIC = Buffer.from('Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0', 'binary')

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-native-validation-'))
  roots.push(root)
  return root
}
function write(root: string, name: string, data: Buffer | string): string {
  const path = join(root, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
  return path
}
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

/** Minimal structural PE fixture. Its sections are not executable machine code. */
function peImage(options: { machine?: number; pdbName?: string | null; guid?: Buffer; age?: number; dwarf?: boolean } = {}): Buffer {
  const machine = options.machine ?? 0x8664
  const is32 = machine === 0x14c
  const optionalSize = is32 ? 224 : 240
  const directoryOffset = is32 ? 96 : 112
  const pdbName = options.pdbName === undefined ? 'app.pdb' : options.pdbName
  const longName = Buffer.from('.debug_info\0')
  const file = Buffer.alloc(options.dwarf ? 0x800 + 4 + longName.length : 0x600)
  file.write('MZ', 0)
  file.writeUInt32LE(PE, 0x3c)
  file.write('PE\0\0', PE)
  file.writeUInt16LE(machine, PE + 4)
  file.writeUInt16LE(options.dwarf ? 2 : 1, PE + 6)
  file.writeUInt16LE(optionalSize, PE + 20)
  file.writeUInt16LE(0x0002 | (is32 ? 0x0100 : 0x0020), PE + 22)
  file.writeUInt16LE(is32 ? 0x10b : 0x20b, OPTIONAL)
  file.writeUInt32LE(0x1000, OPTIONAL + 16)
  file.writeUInt32LE(0x1000, OPTIONAL + 20)
  file.writeUInt32LE(0x1000, OPTIONAL + 32)
  file.writeUInt32LE(0x200, OPTIONAL + 36)
  file.writeUInt32LE(options.dwarf ? 0x3000 : 0x2000, OPTIONAL + 56)
  file.writeUInt32LE(0x200, OPTIONAL + 60)
  file.writeUInt16LE(3, OPTIONAL + 68)
  file.writeUInt32LE(16, OPTIONAL + directoryOffset - 4)
  const section = OPTIONAL + optionalSize
  file.write('.text\0', section)
  file.writeUInt32LE(0x400, section + 8)
  file.writeUInt32LE(0x1000, section + 12)
  file.writeUInt32LE(0x400, section + 16)
  file.writeUInt32LE(0x200, section + 20)
  file.writeUInt32LE(0x60000020, section + 36)
  if (pdbName !== null) {
    const name = Buffer.from(`${pdbName}\0`, 'utf8')
    file.writeUInt32LE(0x1040, OPTIONAL + directoryOffset + 6 * 8)
    file.writeUInt32LE(28, OPTIONAL + directoryOffset + 6 * 8 + 4)
    file.writeUInt32LE(2, DEBUG + 12)
    file.writeUInt32LE(24 + name.length, DEBUG + 16)
    file.writeUInt32LE(0x1080, DEBUG + 20)
    file.writeUInt32LE(CODEVIEW, DEBUG + 24)
    file.write('RSDS', CODEVIEW)
    ;(options.guid ?? GUID).copy(file, CODEVIEW + 4)
    file.writeUInt32LE(options.age ?? AGE, CODEVIEW + 20)
    name.copy(file, CODEVIEW + 24)
  }
  if (options.dwarf) {
    const dwarfSection = section + 40
    file.write('/4\0', dwarfSection)
    file.writeUInt32LE(32, dwarfSection + 8)
    file.writeUInt32LE(0x2000, dwarfSection + 12)
    file.writeUInt32LE(0x200, dwarfSection + 16)
    file.writeUInt32LE(0x600, dwarfSection + 20)
    file.writeUInt32LE(0x42000040, dwarfSection + 36)
    file.writeUInt32LE(0x800, PE + 12) // COFF symbol count is zero; strings follow.
    file.writeUInt32LE(4 + longName.length, 0x800)
    longName.copy(file, 0x804)
  }
  return file
}

/** MSF 7 identity fixture, intentionally not proof of complete line/type streams. */
function pdbFile(options: { guid?: Buffer; age?: number; fragmentedDirectory?: boolean; blockSize?: number } = {}): Buffer {
  const blockSize = options.blockSize ?? 512
  const streams = options.fragmentedDirectory ? 150 : 2
  const directory = Buffer.alloc(4 + streams * 4 + 4)
  directory.writeUInt32LE(streams, 0)
  for (let i = 0; i < streams; i += 1) directory.writeUInt32LE(i === 1 ? 28 : 0xffffffff, 4 + i * 4)
  directory.writeUInt32LE(5, 4 + streams * 4)
  const blocks = directory.length > blockSize ? 7 : 6
  const file = Buffer.alloc(blockSize * blocks)
  MSF_MAGIC.copy(file)
  file.writeUInt32LE(blockSize, 32)
  file.writeUInt32LE(1, 36)
  file.writeUInt32LE(blocks, 40)
  file.writeUInt32LE(directory.length, 44)
  file.writeUInt32LE(3, 52)
  file.writeUInt32LE(4, 3 * blockSize)
  directory.subarray(0, blockSize).copy(file, 4 * blockSize)
  if (blocks === 7) {
    file.writeUInt32LE(6, 3 * blockSize + 4)
    directory.subarray(blockSize).copy(file, 6 * blockSize)
  }
  file.writeUInt32LE(20000404, 5 * blockSize)
  file.writeUInt32LE(options.age ?? AGE, 5 * blockSize + 8)
  ;(options.guid ?? GUID).copy(file, 5 * blockSize + 12)
  return file
}
function fixture(options: Parameters<typeof peImage>[0] = {}): { root: string; executable: string } {
  const root = workspace()
  const executable = write(root, 'app.exe', peImage(options))
  write(root, 'app.pdb', pdbFile())
  return { root, executable }
}
function adapter(root: string, machine = 0x8664): NativeDebugValidationOptions {
  return { adapterId: 'lldb-dap', adapterPath: write(root, 'tools/adapter.exe', peImage({ machine, pdbName: null })), hostArch: 'x64' }
}
function expectCode(call: () => unknown, code: NativeDebugValidationError['code']): void {
  try { call() } catch (error) {
    expect(error).toBeInstanceOf(NativeDebugValidationError)
    expect(error).toMatchObject({ code })
    return
  }
  throw new Error(`Expected refusal ${code}, but preflight returned successfully.`)
}

// These are real files and real parser/refusal checks, not mocked DAP responses.
describe('native PE and PDB inspection', () => {
  it.each([[0x14c, 'x86'], [0x8664, 'x64'], [0xaa64, 'arm64']] as const)('reads PE machine %i as %s and compares GUID plus age', (machine, architecture) => {
    const { root, executable } = fixture({ machine })
    const result = inspectNativeDebugTarget(root, 'app.exe')
    expect(result).toMatchObject({ executable: realpathSync(executable), architecture, symbolFormat: 'pdb', symbolsPath: realpathSync(join(root, 'app.pdb')), symbolsMatch: true })
    expect(inspectNativeDebugTarget(root, executable)).toEqual(result)
    expect(result.notes.join('\n')).toContain('12345678-9abc-def0-1122-334455667788 age 3')
    expect(result.notes.join('\n')).toMatch(/LLDB\/PDB loading are unverified/u)
  })

  it.each([512, 4096, 65536])('reads an MSF block size of %i with bounded Info-stream reads', (blockSize) => {
    const { root } = fixture()
    write(root, 'app.pdb', pdbFile({ blockSize }))
    expect(inspectNativeDebugTarget(root, 'app.exe').symbolsMatch).toBe(true)
  })

  it('follows a noncontiguous, multi-block MSF directory to stream 1', () => {
    const { root } = fixture()
    write(root, 'app.pdb', pdbFile({ fragmentedDirectory: true }))
    expect(inspectNativeDebugTarget(root, 'app.exe').symbolsMatch).toBe(true)
  })

  it('uses only the recorded CodeView basename, including a different linker PDB name', () => {
    const { root } = fixture({ pdbName: 'C:\\not-a-search-root\\symbols\\linker-output.pdb' })
    write(root, 'app.pdb', pdbFile({ age: 99 }))
    const expected = write(root, 'linker-output.pdb', pdbFile())
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolsMatch: true, symbolsPath: realpathSync(expected) })
  })

  it('never follows an absolute CodeView PDB directory outside the workspace', () => {
    const outside = workspace()
    const externalPdb = write(outside, 'only-outside.pdb', pdbFile())
    const root = workspace()
    write(root, 'app.exe', peImage({ pdbName: externalPdb }))
    const result = inspectNativeDebugTarget(root, 'app.exe')
    expect(result).toMatchObject({ symbolFormat: 'pdb', symbolsPath: null, symbolsMatch: null })
    expect(result.notes.join('\n')).toContain('recorded CodeView directories and symbol servers are never accessed')
  })

  it.each(['NUL.pdb', 'COM1.pdb', 'C:\\unsafe\\app.pdb:stream'])('ignores unsafe recorded PDB basename %s without opening a device or stream', (pdbName) => {
    const root = workspace()
    write(root, 'app.exe', peImage({ pdbName }))
    const result = inspectNativeDebugTarget(root, 'app.exe')
    expect(result).toMatchObject({ symbolFormat: 'pdb', symbolsPath: null, symbolsMatch: null })
    expect(result.notes.join('\n')).toMatch(/basename is unsafe\/unsupported and was ignored/u)
  })

  it('can match a renamed same-stem sibling only by its actual identity', () => {
    const { root } = fixture({ pdbName: 'old-link-name.pdb' })
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolsMatch: true, symbolsPath: realpathSync(join(root, 'app.pdb')) })
  })

  it('does not hide a bad recorded sibling by falling back to a matching same-stem file', () => {
    const { root } = fixture({ pdbName: 'recorded.pdb' })
    const recorded = write(root, 'recorded.pdb', pdbFile({ age: AGE + 1 }))
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolsMatch: false, symbolsPath: realpathSync(recorded) })
  })

  it.each(['guid', 'age'] as const)('refuses mismatched PDB %s despite the matching filename', (field) => {
    const { root } = fixture()
    const wrong = field === 'guid' ? { guid: Buffer.alloc(16, 0x42) } : { age: AGE + 1 }
    write(root, 'app.pdb', pdbFile(wrong))
    expect(inspectNativeDebugTarget(root, 'app.exe').symbolsMatch).toBe(false)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-MISMATCH')
  })

  it('reports missing PDBs without asserting identity, then refuses launch', () => {
    const root = workspace()
    write(root, 'app.exe', peImage())
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolFormat: 'pdb', symbolsPath: null, symbolsMatch: null })
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-MISSING')
  })

  it('does not turn an arbitrary same-name PDB into valid symbols', () => {
    const { root } = fixture()
    write(root, 'app.pdb', 'PDB: filename alone means nothing')
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolFormat: 'pdb', symbolsMatch: null })
    expect(inspectNativeDebugTarget(root, 'app.exe').notes.join('\n')).toMatch(/identity unverified/u)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-UNVERIFIED')
  })

  it('cannot correlate even a parsed PDB when there is no RSDS identity in the PE', () => {
    const { root } = fixture({ pdbName: null })
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolFormat: 'pdb', symbolsMatch: null })
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-UNVERIFIED')
    write(root, 'app.pdb', 'garbage')
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolFormat: 'unknown', symbolsMatch: null })
  })

  it('explicitly refuses legacy NB10 identities instead of claiming GUID verification', () => {
    const { root } = fixture()
    const image = peImage()
    image.fill(0, CODEVIEW, CODEVIEW + 32)
    image.write('NB10', CODEVIEW)
    image.writeUInt32LE(AGE, CODEVIEW + 12)
    image.write('app.pdb\0', CODEVIEW + 16)
    image.writeUInt32LE(24, DEBUG + 16)
    write(root, 'app.exe', image)
    expect(inspectNativeDebugTarget(root, 'app.exe').notes.join('\n')).toMatch(/NB10 identity is unverified/u)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-UNVERIFIED')
  })
})

describe('malformed native images and bounded metadata', () => {
  const corruptions: Array<[string, (image: Buffer) => void]> = [
    ['DOS signature', (image) => { image.write('NO', 0) }],
    ['enormous e_lfanew', (image) => { image.writeUInt32LE(0xffffffff, 0x3c) }],
    ['PE signature', (image) => { image.write('NOPE', PE) }],
    ['zero machine', (image) => { image.writeUInt16LE(0, PE + 4) }],
    ['wrong optional-header bitness', (image) => { image.writeUInt16LE(0x10b, OPTIONAL) }],
    ['DLL instead of application', (image) => { image.writeUInt16LE(0x2002, PE + 22) }],
    ['non-executable COFF image', (image) => { image.writeUInt16LE(0, PE + 22) }],
    ['excessive section count', (image) => { image.writeUInt16LE(65535, PE + 6) }],
    ['truncated optional header', (image) => { image.writeUInt16LE(100, PE + 20) }],
    ['impossible section alignment', (image) => { image.writeUInt32LE(7, OPTIONAL + 32) }],
    ['truncated section data', (image) => { image.writeUInt32LE(0xfffffe00, OPTIONAL + 240 + 16) }],
    ['unbacked entry point', (image) => { image.writeUInt32LE(0x5000, OPTIONAL + 16) }],
    ['EFI/driver subsystem', (image) => { image.writeUInt16LE(10, OPTIONAL + 68) }],
    ['managed CLR header', (image) => { image.writeUInt32LE(0x1200, OPTIONAL + 112 + 14 * 8) }],
    ['oversized debug directory', (image) => { image.writeUInt32LE(0xfffffffc, OPTIONAL + 112 + 6 * 8 + 4) }],
    ['unbacked debug RVA', (image) => { image.writeUInt32LE(0xfffffff0, OPTIONAL + 112 + 6 * 8) }],
    ['oversized CodeView record', (image) => { image.writeUInt32LE(0xffffffff, DEBUG + 16) }],
    ['CodeView pointer disagreement', (image) => { image.writeUInt32LE(CODEVIEW + 4, DEBUG + 24) }],
    ['unterminated PDB filename', (image) => { image.fill(0x41, CODEVIEW + 24, CODEVIEW + 32) }],
    ['empty RSDS GUID', (image) => { image.fill(0, CODEVIEW + 4, CODEVIEW + 20) }]
  ]
  it.each(corruptions)('rejects %s as an invalid executable', (_name, corrupt) => {
    const root = workspace()
    const image = peImage()
    corrupt(image)
    write(root, 'bad.exe', image)
    expectCode(() => inspectNativeDebugTarget(root, 'bad.exe'), 'E-NATIVE-INVALID')
  })

  it.each(['', 'MZ', 'MZ........ .debug_info app.pdb', 'this is not a PE executable'])('rejects a malformed/truncated .exe (%j)', (contents) => {
    const root = workspace()
    write(root, 'bad.exe', contents)
    expectCode(() => validateNativeDebugTarget(root, 'bad.exe', adapter(root)), 'E-NATIVE-INVALID')
  })

  it('never confuses a raw RSDS marker outside the PE debug directory with PDB metadata', () => {
    const root = workspace()
    const image = peImage({ pdbName: null })
    image.write('RSDS', CODEVIEW)
    GUID.copy(image, CODEVIEW + 4)
    image.writeUInt32LE(AGE, CODEVIEW + 20)
    image.write('app.pdb\0', CODEVIEW + 24)
    write(root, 'app.exe', image)
    expect(inspectNativeDebugTarget(root, 'app.exe')).toMatchObject({ symbolFormat: 'unknown', symbolsMatch: null })
  })

  it('rejects conflicting RSDS records instead of guessing one of two identities', () => {
    const root = workspace()
    const image = peImage()
    image.writeUInt32LE(56, OPTIONAL + 112 + 6 * 8 + 4)
    image.copy(image, DEBUG + 28, DEBUG, DEBUG + 28)
    image.writeUInt32LE(0x1100, DEBUG + 28 + 20)
    image.writeUInt32LE(0x300, DEBUG + 28 + 24)
    image.copy(image, 0x300, CODEVIEW, CODEVIEW + 32)
    image.writeUInt32LE(AGE + 1, 0x300 + 20)
    write(root, 'app.exe', image)
    expectCode(() => inspectNativeDebugTarget(root, 'app.exe'), 'E-NATIVE-INVALID')
  })

  it('rejects missing files, directories, null bytes and Windows alternate streams', () => {
    const root = workspace()
    mkdirSync(join(root, 'directory.exe'))
    for (const name of ['missing.exe', 'directory.exe', 'app.exe\0ignored', '']) {
      expectCode(() => inspectNativeDebugTarget(root, name), 'E-NATIVE-INVALID')
    }
    if (process.platform === 'win32') {
      for (const name of ['app.exe:stream', 'C:app.exe', '\\\\?\\C:\\app.exe']) expectCode(() => inspectNativeDebugTarget(root, name), 'E-NATIVE-INVALID')
    }
  })

  const pdbCorruptions: Array<[string, (pdb: Buffer) => void]> = [
    ['magic', (pdb) => { pdb[0] = 0 }],
    ['block size', (pdb) => { pdb.writeUInt32LE(0x40000000, 32) }],
    ['block count', (pdb) => { pdb.writeUInt32LE(0xffffffff, 40) }],
    ['directory size', (pdb) => { pdb.writeUInt32LE(0x40000000, 44) }],
    ['block-map pointer', (pdb) => { pdb.writeUInt32LE(0xffffffff, 52) }],
    ['directory block pointer', (pdb) => { pdb.writeUInt32LE(0xffffffff, 3 * 512) }],
    ['stream count', (pdb) => { pdb.writeUInt32LE(0xffffffff, 4 * 512) }],
    ['Info stream size', (pdb) => { pdb.writeUInt32LE(0xfffffffe, 4 * 512 + 8) }],
    ['Info stream block', (pdb) => { pdb.writeUInt32LE(0xffffffff, 4 * 512 + 12) }],
    ['Info metadata overlap', (pdb) => { pdb.writeUInt32LE(4, 4 * 512 + 12) }],
    ['Info stream shared with another stream', (pdb) => {
      pdb.writeUInt32LE(20, 44)
      pdb.writeUInt32LE(28, 4 * 512 + 4)
      pdb.writeUInt32LE(5, 4 * 512 + 16)
    }],
    ['Info stream version', (pdb) => { pdb.writeUInt32LE(1, 5 * 512) }]
  ]
  it.each(pdbCorruptions)('leaves a corrupt PDB %s unverified and refuses launch', (_name, corrupt) => {
    const { root } = fixture()
    const pdb = pdbFile()
    corrupt(pdb)
    write(root, 'app.pdb', pdb)
    const result = inspectNativeDebugTarget(root, 'app.exe')
    expect(result.symbolsMatch).toBeNull()
    expect(result.notes.join('\n')).toMatch(/PDB identity unverified/u)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-UNVERIFIED')
  })
})

describe('canonical path confinement', () => {
  it('rejects lexical escapes and absolute outside paths', () => {
    const { root } = fixture()
    const outside = workspace()
    const executable = write(outside, 'outside.exe', peImage())
    expectCode(() => inspectNativeDebugTarget(root, executable), 'E-NATIVE-OUTSIDE-WORKSPACE')
    expectCode(() => inspectNativeDebugTarget(root, '../outside.exe'), 'E-NATIVE-OUTSIDE-WORKSPACE')
    expectCode(() => inspectNativeDebugTarget(root, `${root}-prefix-lookalike/outside.exe`), 'E-NATIVE-OUTSIDE-WORKSPACE')
  })

  it('rejects a symlink/junction directory escape even when the lexical path is confined', () => {
    const { root } = fixture()
    const outside = workspace()
    write(outside, 'outside.exe', peImage())
    symlinkSync(outside, join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
    expectCode(() => inspectNativeDebugTarget(root, 'escape/outside.exe'), 'E-NATIVE-OUTSIDE-WORKSPACE')
  })

  it('rejects an escaping PDB symlink/junction rather than reading the target', () => {
    const root = workspace()
    const outside = workspace()
    write(root, 'app.exe', peImage())
    symlinkSync(outside, join(root, 'app.pdb'), process.platform === 'win32' ? 'junction' : 'dir')
    expectCode(() => inspectNativeDebugTarget(root, 'app.exe'), 'E-NATIVE-OUTSIDE-WORKSPACE')
  })

  it('allows an in-workspace alias and a symlinked workspace, returning the canonical executable', () => {
    const container = workspace()
    const root = join(container, 'real')
    const executable = write(root, 'bin/app.exe', peImage())
    write(root, 'bin/app.pdb', pdbFile())
    symlinkSync(join(root, 'bin'), join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir')
    const aliasRoot = join(container, 'workspace-alias')
    symlinkSync(root, aliasRoot, process.platform === 'win32' ? 'junction' : 'dir')
    for (const [workspaceRoot, input] of [[root, 'alias/app.exe'], [aliasRoot, 'bin/app.exe'], [aliasRoot, executable]]) {
      expect(inspectNativeDebugTarget(workspaceRoot!, input!).executable).toBe(realpathSync(executable))
    }
  })
})

describe('adapter/architecture launch preflight, not DAP acceptance', () => {
  it.each([
    [0xaa64, 'x64'], [0x8664, 'ia32'], [0x8664, 'arm64'], [0x8664, 'unknown'], [0xa641, 'x64']
  ] as const)('refuses target machine %i on host %s without guessing emulation', (machine, hostArch) => {
    const { root } = fixture({ machine })
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', { ...adapter(root), hostArch }), 'E-NATIVE-ARCH')
  })

  it('refuses incompatible adapter architecture rather than trusting its filename', () => {
    const { root } = fixture()
    for (const machine of [0x14c, 0xaa64]) expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root, machine)), 'E-NATIVE-ARCH')
  })

  it('accepts same-bitness static facts but explicitly leaves LLDB/PDB and DAP unverified', () => {
    const { root } = fixture()
    const result = validateNativeDebugTarget(root, 'app.exe', adapter(root))
    expect(result.symbolsMatch).toBe(true)
    expect(result.notes.join('\n')).toMatch(/LLDB\/PDB compatibility is unverified/u)
    expect(result.notes.join('\n')).toMatch(/DAP protocol and debug capabilities are unverified/u)
  })

  it('accepts x64-to-x86 with a cross-bitness caveat, and same-architecture ARM64', () => {
    const { root } = fixture({ machine: 0x14c })
    expect(validateNativeDebugTarget(root, 'app.exe', { ...adapter(root), hostArch: 'amd64' }).notes.join('\n')).toMatch(/cross-bitness support still requires a real debugging test/u)
    const arm = fixture({ machine: 0xaa64 })
    expect(validateNativeDebugTarget(arm.root, 'app.exe', { ...adapter(arm.root, 0xaa64), hostArch: 'arm64' }).architecture).toBe('arm64')
  })

  it('refuses GDB plus MSVC/CodeView PDB even when GUID/age match', () => {
    const { root } = fixture()
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', { ...adapter(root), adapterId: 'gdb' }), 'E-NATIVE-GDB-PDB')
    rmSync(join(root, 'app.pdb'))
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', { ...adapter(root), adapterId: 'gdb' }), 'E-NATIVE-GDB-PDB')
  })

  it('requires an absolute, structurally valid selected adapter, but permits an outside installation', () => {
    const { root } = fixture()
    const invalid = write(root, 'invalid-adapter.exe', 'not a PE')
    for (const path of ['lldb-dap', join(root, 'missing.exe'), invalid]) {
      expectCode(() => validateNativeDebugTarget(root, 'app.exe', { adapterId: 'lldb-dap', adapterPath: path, hostArch: 'x64' }), 'E-NATIVE-ADAPTER')
    }
    const installation = workspace()
    expect(validateNativeDebugTarget(root, 'app.exe', adapter(installation)).symbolsMatch).toBe(true)
  })
})

describe('honest DWARF and non-Windows limits', () => {
  it('does not infer DWARF from arbitrary string markers in an executable', () => {
    const root = workspace()
    const image = peImage({ pdbName: null })
    image.write('.debug_info .debug_line', 0x300)
    write(root, 'app.exe', image)
    expect(inspectNativeDebugTarget(root, 'app.exe').symbolFormat).toBe('unknown')
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', adapter(root)), 'E-NATIVE-SYMBOLS-MISSING')
  })

  it('recognizes embedded PE DWARF section metadata while leaving the contents unverified', () => {
    const root = workspace()
    const executable = write(root, 'app.exe', peImage({ pdbName: null, dwarf: true }))
    const result = validateNativeDebugTarget(root, 'app.exe', { ...adapter(root), adapterId: 'gdb' })
    expect(result).toMatchObject({ symbolFormat: 'dwarf', symbolsPath: realpathSync(executable), symbolsMatch: null })
    expect(result.notes.join('\n')).toMatch(/contents, source lines and adapter support are unverified/u)
  })

  it.each([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from([0xcf, 0xfa, 0xed, 0xfe])])('explicitly refuses unsupported ELF/Mach-O instead of accepting guessed DWARF', (magic) => {
    const root = workspace()
    write(root, 'app', Buffer.concat([magic, Buffer.alloc(60)]))
    expectCode(() => inspectNativeDebugTarget(root, 'app'), 'E-NATIVE-UNSUPPORTED')
  })
})

const existingMsvc = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
const realMsvcAvailable = process.platform === 'win32' && process.arch === 'x64' && existsSync(join(existingMsvc, 'VC/Tools/MSVC'))
it.skipIf(!realMsvcAvailable)('parses actual MSVC Debug EXE/PDB pairs built by CodeTaskService, then refuses replacement and tampering (no debugger)', async () => {
  const { CodeTaskService } = await import('./code-task-service')
  const { ToolchainSelections } = await import('./toolchain-selections')
  const root = join(workspace(), 'real Debug artifacts')
  mkdirSync(root)
  const data = new Map<string, unknown>()
  const selections = new ToolchainSelections({
    get: (key, schema) => data.has(key) ? schema.parse(data.get(key)) : undefined,
    set: (key, value) => { data.set(key, value) }
  })
  // Only an existing installation, selected in an in-memory settings store.
  await selections.select('msvc', 'workspace', root, existingMsvc)
  write(root, 'app.cpp', 'int main() { volatile int native_debug_answer = 42; return native_debug_answer; }\n')
  write(root, 'other.cpp', 'int main() { volatile int different_native_answer = 7; return different_native_answer; }\n')
  write(root, '.vscode/tasks.json', JSON.stringify({ version: '2.0.0', tasks: ['app', 'other'].map((name) => ({
    label: name, type: 'process', command: 'cl', args: [
      '/nologo', '/EHsc', '/Zi', '/Od', '/MDd', `/Fd:${name}-compiler.pdb`, `${name}.cpp`, `/Fe:${name}.exe`, `/Fo:${name}.obj`,
      '/link', '/DEBUG:FULL', '/INCREMENTAL:NO', `/PDB:${name}.pdb`
    ]
  })) }))
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined))
  const service = new CodeTaskService({
    getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted',
    getChildEnv: () => selections.compose(root, baseEnv), onEvent: () => undefined, runTimeoutMs: 45_000
  })
  try {
    for (const name of ['app', 'other']) {
      const build = await service.runToCompletion(`vscode:${name}`)
      expect(build.run.state, build.output).toBe('passed')
      expect(inspectNativeDebugTarget(root, `${name}.exe`)).toMatchObject({ architecture: 'x64', symbolFormat: 'pdb', symbolsMatch: true })
    }
    // Negative preflight stops BEFORE consulting/launching an adapter. None exists.
    const noDebugger: NativeDebugValidationOptions = { adapterId: 'lldb-dap', adapterPath: join(root, 'no-debugger-is-invoked.exe'), hostArch: 'x64' }
    const originalPdb = readFileSync(join(root, 'app.pdb'))
    const originalExe = readFileSync(join(root, 'app.exe'))
    const tamperedIdentity = Buffer.from(originalExe)
    // This test owns compiler-produced bytes; the production parser locates
    // RSDS via PE directories, not by scanning strings as this mutation does.
    const rsds = tamperedIdentity.indexOf(Buffer.from('RSDS'))
    expect(rsds).toBeGreaterThan(0)
    tamperedIdentity.writeUInt32LE(tamperedIdentity.readUInt32LE(rsds + 20) + 1, rsds + 20)
    write(root, 'app.exe', tamperedIdentity)
    expect(inspectNativeDebugTarget(root, 'app.exe').symbolsMatch).toBe(false)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', noDebugger), 'E-NATIVE-SYMBOLS-MISMATCH')
    write(root, 'app.exe', originalExe)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', { ...noDebugger, adapterId: 'gdb' }), 'E-NATIVE-GDB-PDB')
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', { ...noDebugger, hostArch: 'ia32' }), 'E-NATIVE-ARCH')
    copyFileSync(join(root, 'other.pdb'), join(root, 'app.pdb'))
    expect(inspectNativeDebugTarget(root, 'app.exe').symbolsMatch).toBe(false)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', noDebugger), 'E-NATIVE-SYMBOLS-MISMATCH')
    originalPdb[0] = 0
    write(root, 'app.pdb', originalPdb)
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', noDebugger), 'E-NATIVE-SYMBOLS-UNVERIFIED')
    rmSync(join(root, 'app.pdb'))
    expectCode(() => validateNativeDebugTarget(root, 'app.exe', noDebugger), 'E-NATIVE-SYMBOLS-MISSING')
    const malformedExe = readFileSync(join(root, 'app.exe'))
    malformedExe.write('NO', 0)
    write(root, 'app.exe', malformedExe)
    expectCode(() => inspectNativeDebugTarget(root, 'app.exe'), 'E-NATIVE-INVALID')
  } finally {
    await service.shutdown()
  }
}, 120_000)
