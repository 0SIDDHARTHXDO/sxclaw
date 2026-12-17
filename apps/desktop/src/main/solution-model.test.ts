import * as fs from 'node:fs'
import * as childProcess from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readProjectSources, readSolutionModels, SOLUTION_MODEL_LIMITS as LIMIT } from './solution-model'

// A passive scan must not execute anything, even when projects contain executable
// targets, SDK resolvers, property functions, imports or malicious XML declarations.
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const blocked = Object.fromEntries(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'].map((name) => [name, vi.fn(() => { throw new Error(`Unexpected command execution: ${name}`) })]))
  return { ...actual, ...blocked, default: { ...actual, ...blocked } }
})

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    openSync: vi.fn(actual.openSync),
    opendirSync: vi.fn(actual.opendirSync),
    realpathSync: Object.assign(vi.fn(actual.realpathSync), { native: vi.fn(actual.realpathSync.native) }),
    writeFileSync: vi.fn(actual.writeFileSync),
    writeSync: vi.fn(actual.writeSync),
    readSync: vi.fn(actual.readSync),
    mkdirSync: vi.fn(actual.mkdirSync),
    rmSync: vi.fn(actual.rmSync),
    renameSync: vi.fn(actual.renameSync),
    unlinkSync: vi.fn(actual.unlinkSync),
    appendFileSync: vi.fn(actual.appendFileSync)
  }
})

const roots: string[] = []
const root = (): string => {
  const path = fs.mkdtempSync(join(tmpdir(), 'sxclaw-solution-'))
  roots.push(path)
  return path
}
const write = (workspace: string, path: string, content: string | Buffer = ''): string => {
  const absolute = join(workspace, ...path.split('/'))
  fs.mkdirSync(dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, content)
  return absolute
}
const guid = (value: number): string => `00000000-0000-0000-0000-${value.toString(16).padStart(12, '0')}`
const CSHARP = 'FAE04EC0-301F-11D3-BF4B-00C04F79EFBC'
const CPP = 'BC8A1FFA-BEE3-4634-8014-F334798102B3'
const FOLDER = '2150E333-8FDC-42A3-9474-1A3956D46DE8'
const record = (name: string, path: string, id: number, type = CSHARP): string => `Project("{${type}}") = "${name}", "${path}", "{${guid(id)}}"\nEndProject`
const sln = (...records: string[]): string => `Microsoft Visual Studio Solution File, Format Version 12.00\n# Visual Studio Version 17\n${records.join('\n')}\nGlobal\nEndGlobal\n`
const csproj = (body = '', sdk = true): string => `<Project${sdk ? ' Sdk="Microsoft.NET.Sdk"' : ''}>${body}</Project>`
const projectIn = (workspace: string, path = 'App/App.csproj', xml = csproj()): void => {
  write(workspace, path, xml)
  write(workspace, 'Workspace.sln', sln(record('App', path, 1)))
}
const notes = (workspace: string): string => readSolutionModels(workspace).flatMap((model) => [...model.notes, ...model.projects.flatMap((project) => project.notes)]).join('\n')
const opened = (): string[] => vi.mocked(fs.openSync).mock.calls.map(([path]) => String(path))

function assertNoExecution(): void {
  for (const method of [childProcess.spawn, childProcess.spawnSync, childProcess.exec, childProcess.execSync, childProcess.execFile, childProcess.execFileSync, childProcess.fork]) expect(method).not.toHaveBeenCalled()
}

afterEach(() => {
  try { assertNoExecution() } finally {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    for (const workspace of roots.splice(0).reverse()) fs.rmSync(workspace, { recursive: true, force: true })
    vi.clearAllMocks()
  }
})

describe('readSolutionModels', () => {
  it('keeps task metadata fresh without collecting sources or weakening full discovery', () => {
    const workspace = root()
    write(workspace, 'Suite.slnx', '<Solution><Project Path="App/App.csproj"/></Solution>')
    const project = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><ProjectReference Include="../Core.csproj"/></ItemGroup></Project>'
    write(workspace, 'App/App.csproj', project)
    write(workspace, 'Core.csproj', '<Project/>')
    write(workspace, 'App/Program.cs', 'System.Console.WriteLine(42);')
    const tasks = () => readSolutionModels(workspace, ['Suite.slnx'], 'tasks')[0]?.projects[0]
    expect(tasks()).toMatchObject({sourceFiles:[],references:['Core.csproj'],frameworks:['net10.0'],outputType:'Exe'})
    expect(readSolutionModels(workspace)[0]?.projects[0]?.sourceFiles).toEqual(['App/Program.cs'])
    write(workspace, 'App/App.csproj', project.replace('net10.0','net8.0'))
    expect(tasks()?.frameworks).toEqual(['net8.0'])
  })
  it('checks each scanned SDK source once and notices removal on the next refresh', () => {
    const workspace = root()
    write(workspace, 'Suite.slnx', '<Solution><Project Path="App/App.csproj"/></Solution>')
    write(workspace, 'App/App.csproj', '<Project Sdk="Microsoft.NET.Sdk"/>')
    const source = write(workspace, 'App/Program.cs', 'System.Console.WriteLine(42);')
    const scan = () => readSolutionModels(workspace)[0]?.projects[0]?.sourceFiles
    vi.mocked(fs.realpathSync.native).mockClear()
    expect(scan()).toEqual(['App/Program.cs'])
    const checked = vi.mocked(fs.realpathSync.native).mock.calls.filter(([path]) =>
      String(path).toLowerCase() === source.toLowerCase())
    expect(checked).toHaveLength(1)
    fs.unlinkSync(source)
    expect(scan()).toEqual([])
  })

  it('limits task indexing to requested solutions without walking unrelated folders', () => {
    const workspace = root()
    write(workspace, 'Other.sln', sln())
    write(workspace, 'deep/Shop.slnx', '<Solution><Project Path="src/App.vcxproj"/></Solution>')
    write(workspace, 'deep/src/App.vcxproj', '<Project><PropertyGroup><ConfigurationType>Application</ConfigurationType></PropertyGroup></Project>')
    const models = readSolutionModels(workspace, ['../Other.sln', 'deep/Shop.slnx', 'deep/Shop.slnx', 'deep/src/App.vcxproj'])
    expect(models.map(model => model.path)).toEqual(['deep/Shop.slnx'])
    expect(models[0]?.projects[0]).toMatchObject({path: 'deep/src/App.vcxproj', outputType: 'Application'})
    expect(fs.opendirSync).not.toHaveBeenCalled()
    expect(readSolutionModels(workspace, [])).toEqual([])
  })

  it('reads a real multi-project SLN with workspace-relative source, reference and framework metadata', () => {
    const workspace = root()
    write(workspace, 'Workspace.sln', sln(
      record('Application', 'src\\App\\App.csproj', 1),
      record('Library', 'src/Lib/Lib.csproj', 2),
      record('Unavailable', 'Missing/Missing.csproj', 3),
      record('Other language', 'Other/Other.vbproj', 4)
    ))
    write(workspace, 'src/App/App.csproj', csproj(`
      <!-- <TargetFramework>bad-comment</TargetFramework> -->
      <PropertyGroup><TargetFrameworks>net8.0;net9.0;net8.0</TargetFrameworks><OutputType>Exe</OutputType></PropertyGroup>
      <ItemGroup><Compile Include="Program.cs"/><ProjectReference Include="../Lib/Lib.csproj"/></ItemGroup>
    `))
    write(workspace, 'src/App/Program.cs', 'Console.WriteLine("hello");')
    write(workspace, 'src/App/NotAnExplicitInput.cs')
    write(workspace, 'src/Lib/Lib.csproj', csproj('<PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>'))
    write(workspace, 'src/Lib/Library.cs')
    write(workspace, 'Other/Other.vbproj', '<not-read>')
    vi.clearAllMocks()

    const models = readSolutionModels(workspace)
    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({ name: 'Workspace', path: 'Workspace.sln', format: 'sln' })
    expect(models[0]?.projects).toMatchObject([
      { name: 'Application', path: 'src/App/App.csproj', kind: 'csharp', exists: true, sourceFiles: ['src/App/Program.cs'], references: ['src/Lib/Lib.csproj'], frameworks: ['net8.0', 'net9.0'], outputType: 'Exe' },
      { name: 'Library', path: 'src/Lib/Lib.csproj', kind: 'csharp', exists: true, sourceFiles: ['src/Lib/Library.cs'], references: [], frameworks: ['net8.0'], outputType: null },
      { name: 'Unavailable', path: 'Missing/Missing.csproj', kind: 'csharp', exists: false, sourceFiles: [], references: [], frameworks: [], outputType: null },
      { name: 'Other language', path: 'Other/Other.vbproj', kind: 'unknown', exists: true, sourceFiles: [], frameworks: [] }
    ])
    expect(opened().some((path) => path.endsWith('.vbproj') || path.endsWith('.cs'))).toBe(false)
    expect(models[0]?.projects[2]?.notes.join(' ')).toMatch(/missing/i)
    expect(models[0]?.projects[3]?.notes.join(' ')).toMatch(/unsupported project format/i)
  })

  it('keeps SLN solution folders virtual and describes nested membership without inventing filesystem projects', () => {
    const workspace = root()
    write(workspace, 'Workspace.sln', `Microsoft Visual Studio Solution File, Format Version 12.00
${record('Source', 'Source', 1, FOLDER)}
${record('Tests', 'Tests', 2, FOLDER)}
${record('App', 'App/App.csproj', 3)}
Global
  GlobalSection(NestedProjects) = preSolution
    {${guid(2)}} = {${guid(1)}}
    {${guid(3)}} = {${guid(2)}}
  EndGlobalSection
EndGlobal
`)
    write(workspace, 'App/App.csproj', csproj())
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects.map((project) => project.path)).toEqual(['App/App.csproj'])
    expect(model?.projects[0]?.notes.join(' ')).toContain('/Source/Tests/')
    expect(model?.notes.join(' ')).toMatch(/virtual solution folder.*not a filesystem/i)
    expect(fs.existsSync(join(workspace, 'Source'))).toBe(false)
  })

  it('reads documented SLNX slash-delimited folders, never prefixes Project Path with Folder Name', () => {
    const workspace = root()
    write(workspace, 'Workspace.slnx', `<?xml version="1.0" encoding="utf-8"?>
<Solution>
  <Folder Name="/src/"><Project Path="src/App/App.csproj"/><File Path="README.md"/></Folder>
  <Folder Name="/src/tests/"><Project Path="tests/Tests.csproj"/></Folder>
  <Project Path="Lib/Lib.csproj"/>
  <Configurations><BuildType Name="Debug"/></Configurations>
</Solution>`)
    write(workspace, 'src/App/App.csproj', csproj())
    write(workspace, 'tests/Tests.csproj', csproj())
    write(workspace, 'Lib/Lib.csproj', csproj())
    const model = readSolutionModels(workspace)[0]
    expect(model).toMatchObject({ name: 'Workspace', format: 'slnx', path: 'Workspace.slnx' })
    expect(model?.projects.map((project) => project.path)).toEqual(['src/App/App.csproj', 'tests/Tests.csproj', 'Lib/Lib.csproj'])
    expect(model?.projects.every((project) => project.exists)).toBe(true)
    expect(model?.projects[1]?.notes.join(' ')).toContain('/src/tests/')
    expect(model?.notes.join(' ')).toMatch(/subset only/i)
    expect(model?.notes.join(' ')).toContain('Unsupported SLNX Folder child File')
    expect(model?.notes.join(' ')).toContain('Unsupported SLNX Solution child Configurations')
  })

  it('resolves solutions in subdirectories against their own directory and permits confined sibling references', () => {
    const workspace = root()
    write(workspace, 'solutions/Sub.slnx', '<Solution><Folder Name="/virtual/"><Project Path="../src/App/App.csproj"/></Folder></Solution>')
    write(workspace, 'src/App/App.csproj', csproj('<ItemGroup><Compile Include="../../Shared/Common.cs"/><ProjectReference Include="../Lib/Lib.csproj"/></ItemGroup>'))
    write(workspace, 'Shared/Common.cs')
    write(workspace, 'src/Lib/Lib.csproj', '<malformed-reference-is-not-read>')
    vi.clearAllMocks()
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects[0]).toMatchObject({ path: 'src/App/App.csproj', sourceFiles: ['Shared/Common.cs'], references: ['src/Lib/Lib.csproj'] })
    expect(opened().map((path) => relative(workspace, path).replace(/\\/g, '/'))).toEqual(['solutions/Sub.slnx', 'src/App/App.csproj'])
  })

  it('reads mixed C# and VCXPROJ sources/headers and static native ConfigurationType metadata', () => {
    const workspace = root()
    write(workspace, 'Mixed.sln', sln(record('Managed', 'App/App.csproj', 1), record('Native', 'Native/Native.vcxproj', 2, CPP)))
    write(workspace, 'App/App.csproj', csproj('<ItemGroup><Compile Include="Program.cs"/></ItemGroup>'))
    write(workspace, 'App/Program.cs')
    write(workspace, 'Native/Native.vcxproj', `<Project xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
      <PropertyGroup Condition="'$(Configuration)' == 'Debug'"><ConfigurationType>Application</ConfigurationType></PropertyGroup>
      <ItemGroup><ClCompile Include="src\\main.cpp"/><ClCompile Include="src/helper.c"/><ClInclude Include="include/main.hpp"/><ProjectReference Include="../App/App.csproj"/></ItemGroup>
      <ItemDefinitionGroup><ClCompile><PreprocessorDefinitions>FOO</PreprocessorDefinitions></ClCompile></ItemDefinitionGroup>
      <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.targets"/>
    </Project>`)
    write(workspace, 'Native/src/main.cpp')
    write(workspace, 'Native/src/helper.c')
    write(workspace, 'Native/include/main.hpp')
    write(workspace, 'Native/src/Unlisted.cpp')
    const native = readSolutionModels(workspace)[0]?.projects[1]
    expect(native).toMatchObject({ name: 'Native', kind: 'cpp', exists: true, sourceFiles: ['Native/include/main.hpp', 'Native/src/helper.c', 'Native/src/main.cpp'], references: ['App/App.csproj'], frameworks: [], outputType: 'Application' })
    expect(readProjectSources(workspace, 'Native/Native.vcxproj')).toEqual(native?.sourceFiles)
    expect(native?.notes.join(' ')).toMatch(/Condition attributes are not evaluated/)
    expect(native?.notes.join(' ')).toMatch(/Import subtree is not evaluated or followed/)
  })

  it('reports unsupported SLNX constructs explicitly and does not scrape projects from arbitrary subtrees', () => {
    const workspace = root()
    write(workspace, 'Unsupported.slnx', `<Solution Extension="ignored">
      <Folder Name="not-a-documented-folder"><Project Path="Fake1.csproj"/></Folder>
      <Folder Name="/src/"><Folder Name="/src/nested/"><Project Path="Fake2.csproj"/></Folder></Folder>
      <Unknown><Project Path="Fake3.csproj"/></Unknown>
      <Project/>
      <Project xmlns="urn:other" Path="Fake4.csproj"/>
      <Project Path="Actual.csproj" Type="custom"><Build/></Project>
    </Solution>`)
    write(workspace, 'Actual.csproj', csproj())
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects.map((project) => project.path)).toEqual(['Actual.csproj'])
    expect(model?.notes.join(' ')).toMatch(/Folder Name.*Folder child Folder.*Solution child Unknown.*missing Path.*namespace.*attribute Type.*Project child Build/)
  })

  it('reports malformed SLN records, duplicate paths/GUIDs and incomplete Project blocks honestly', () => {
    const workspace = root()
    write(workspace, 'Bad.sln', `${sln(
      'Project("bad") = "Broken", "Broken.csproj", "bad"\nEndProject',
      record('App', 'App.csproj', 1),
      record('Same path', './App.csproj', 2),
      record('Duplicate GUID', 'Duplicate.csproj', 1)
    )}\nProject("{${CSHARP}}") = "Incomplete", "Incomplete.csproj", "{${guid(3)}}"`)
    write(workspace, 'App.csproj', csproj())
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects.map((project) => project.path)).toEqual(['App.csproj'])
    expect(model?.notes.join(' ')).toMatch(/Malformed SLN Project/)
    expect(model?.notes.join(' ')).toMatch(/Duplicate SLN project GUID/)
    expect(model?.notes.join(' ')).toMatch(/Duplicate project path/)
    expect(model?.notes.join(' ')).toMatch(/missing EndProject/)
  })

  it('terminates cyclic solution-folder membership and notes the malformed hierarchy', () => {
    const workspace = root()
    write(workspace, 'Cycle.sln', `Microsoft Visual Studio Solution File, Format Version 12.00
${record('A', 'A', 1, FOLDER)}
${record('B', 'B', 2, FOLDER)}
${record('App', 'App.csproj', 3)}
Global
GlobalSection(NestedProjects) = preSolution
{${guid(1)}} = {${guid(2)}}
{${guid(2)}} = {${guid(1)}}
{${guid(3)}} = {${guid(1)}}
EndGlobalSection
EndGlobal`)
    write(workspace, 'App.csproj', csproj())
    expect(notes(workspace)).toMatch(/cyclic/)
  })

  it('returns independent owned arrays across solutions, helper calls and repeated scans', () => {
    const workspace = root()
    write(workspace, 'A.sln', sln(record('A display', 'App.csproj', 1)))
    write(workspace, 'B.slnx', '<Solution><Project Path="App.csproj"/></Solution>')
    write(workspace, 'App.csproj', csproj('<ItemGroup><Compile Include="Program.cs"/></ItemGroup>'))
    write(workspace, 'Program.cs')
    vi.clearAllMocks()
    const models = readSolutionModels(workspace)
    expect(opened().filter((path) => path.endsWith('App.csproj'))).toHaveLength(1)
    models[0]?.projects[0]?.sourceFiles.push('fabricated.cs')
    models[0]?.projects[0]?.notes.push('mutation')
    expect(models[1]?.projects[0]?.sourceFiles).toEqual(['Program.cs'])
    expect(models[1]?.projects[0]?.notes).not.toContain('mutation')
    expect(readProjectSources(workspace, 'App.csproj')).toEqual(['Program.cs'])
    expect(readSolutionModels(workspace)[0]?.projects[0]?.sourceFiles).toEqual(['Program.cs'])
  })
})

describe('readProjectSources', () => {
  it('uses bounded SDK defaults and excludes dependency, generated, build and control directories case-insensitively', () => {
    const workspace = root()
    projectIn(workspace)
    write(workspace, 'App/Program.cs')
    write(workspace, 'App/sub/Nested.CS')
    write(workspace, 'App/README.txt')
    for (const directory of ['bin', 'OBJ', '.git', 'node_modules', 'build', '.sxclaw', '.vs', 'packages', '.LOCAL', '.cache', '.turbo', '.next', '.venv']) {
      write(workspace, `App/${directory}/NotSource.cs`)
      write(workspace, `${directory}/Hidden.sln`, sln())
    }
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual(['App/Program.cs', 'App/sub/Nested.CS'])
    expect(readSolutionModels(workspace).map((model) => model.path)).toEqual(['Workspace.sln'])
    expect(notes(workspace)).toMatch(/bounded SDK-style/)
  })

  it('prefers explicit Compile items, decodes only safe XML characters, and filters missing/non-source items', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(`<ItemGroup>
      <Compile Include="./Program.cs;Folder/A&amp;B.cs;Folder/&#67;.cs;Program.cs;Missing.cs;README.txt"/>
    </ItemGroup>`))
    write(workspace, 'App/Program.cs')
    write(workspace, 'App/Folder/A&B.cs')
    write(workspace, 'App/Folder/C.cs')
    write(workspace, 'App/ImplicitOnly.cs')
    write(workspace, 'App/README.txt')
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual(['App/Folder/A&B.cs', 'App/Folder/C.cs', 'App/Program.cs'])
    expect(notes(workspace)).toMatch(/Missing declared source file/)
    expect(notes(workspace)).toMatch(/Unsupported source\/header extension/)
    expect(notes(workspace)).toMatch(/Explicit source Include declarations take precedence/)
  })

  it('honors literal excludes/removes conservatively and never creates files from Update metadata', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(`<ItemGroup>
      <Compile Include="A.cs;B.cs;C.cs" Exclude="B.cs"/>
      <Compile Remove="C.cs"/>
      <Compile Update="UpdatedOnly.cs"><Link>Elsewhere.cs</Link></Compile>
    </ItemGroup>`))
    for (const path of ['A.cs', 'B.cs', 'C.cs', 'UpdatedOnly.cs']) write(workspace, `App/${path}`)
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual(['App/A.cs'])
    expect(notes(workspace)).toMatch(/Update metadata does not declare/)
    write(workspace, 'App/App.csproj', csproj('<ItemGroup><Compile Remove="B.cs;C.cs;UpdatedOnly.cs"/></ItemGroup>'))
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual(['App/A.cs'])
  })

  it.each([
    '<PropertyGroup><EnableDefaultCompileItems>false</EnableDefaultCompileItems></PropertyGroup>',
    '<PropertyGroup><EnableDefaultItems>false</EnableDefaultItems></PropertyGroup>',
    '<PropertyGroup Condition="x"><EnableDefaultCompileItems>true</EnableDefaultCompileItems></PropertyGroup>',
    '<PropertyGroup><EnableDefaultCompileItems>$(Custom)</EnableDefaultCompileItems></PropertyGroup>',
    '<PropertyGroup><DefaultItemExcludes>Secret/**/*.cs</DefaultItemExcludes></PropertyGroup>',
    '<Choose><When Condition="x"><ItemGroup><Compile Include="Hidden.cs"/></ItemGroup></When></Choose>'
  ])('does not guess implicit sources under disabled/unevaluated source controls: %s', (body) => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(body))
    write(workspace, 'App/Hidden.cs')
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual([])
    expect(notes(workspace)).toMatch(/omitted|not guessed/i)
  })

  it('does not fall back to an implicit scan when explicit patterns or expressions are unsupported', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj('<ItemGroup><Compile Include="**/*.cs;$(SourceRoot)/Secret.cs;@(Generated)"/></ItemGroup>'))
    write(workspace, 'App/Secret.cs')
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual([])
    expect(notes(workspace)).toMatch(/wildcard/)
    expect(notes(workspace)).toMatch(/MSBuild expression/)
  })

  it('refuses an uncertain wildcard Remove instead of listing removed implicit inputs', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj('<ItemGroup><Compile Remove="Secret/**/*.cs"/></ItemGroup>'))
    write(workspace, 'App/Secret/Hidden.cs')
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual([])
    expect(notes(workspace)).toMatch(/Unsupported source removal patterns/)
  })

  it('does not invent sources for non-SDK C# or C++ projects without declared includes', () => {
    const workspace = root()
    write(workspace, 'Legacy/Legacy.csproj', csproj('', false))
    write(workspace, 'Legacy/Program.cs')
    write(workspace, 'Native/Native.vcxproj', '<Project/>')
    write(workspace, 'Native/main.cpp')
    expect(readProjectSources(workspace, 'Legacy/Legacy.csproj')).toEqual([])
    expect(readProjectSources(workspace, 'Native/Native.vcxproj')).toEqual([])
    write(workspace, 'Legacy/Legacy.csproj', csproj('<ItemGroup><Compile Include="Program.cs"/></ItemGroup>', false))
    expect(readProjectSources(workspace, 'Legacy/Legacy.csproj')).toEqual(['Legacy/Program.cs'])
  })

  it('supports a literal SDK element and reports ambiguous output types without guessing', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(`<Sdk Name="Microsoft.NET.Sdk"/>
      <PropertyGroup Condition="Debug"><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup>
      <PropertyGroup Condition="Release"><OutputType>Library</OutputType><TargetFramework>$(ChosenFramework)</TargetFramework></PropertyGroup>`, false))
    write(workspace, 'App/Program.cs')
    const project = readSolutionModels(workspace)[0]?.projects[0]
    expect(project).toMatchObject({ outputType: null, frameworks: ['net8.0'], sourceFiles: ['App/Program.cs'] })
    expect(project?.notes.join(' ')).toMatch(/Conflicting declared output types/)
    expect(project?.notes.join(' ')).toMatch(/Unsupported nonliteral TargetFramework/)
  })

  it('returns [] for missing, absolute, unsafe, non-project and invalid workspace helper inputs', () => {
    const workspace = root()
    write(workspace, 'App.csproj', csproj())
    for (const path of ['Missing.csproj', '../App.csproj', '/App.csproj', 'C:\\App.csproj', '\\\\host\\share\\App.csproj', 'App.csproj:stream', '%2e%2e/App.csproj', 'Program.cs', '']) expect(readProjectSources(workspace, path)).toEqual([])
    expect(readProjectSources(join(workspace, 'missing-root'), 'App.csproj')).toEqual([])
    expect(readSolutionModels(join(workspace, 'missing-root'))).toEqual([])
    expect(readSolutionModels(join(workspace, 'App.csproj'))).toEqual([])
  })
})

describe('read-only confinement and malformed input', () => {
  it.each([
    ['mismatched closing tags', '<Solution><Project Path="App.csproj"></Solution>'],
    ['duplicate attributes', '<Solution><Project Path="App.csproj" Path="Other.csproj"/></Solution>'],
    ['unquoted attributes', '<Solution><Project Path=App.csproj/></Solution>'],
    ['multiple roots', '<Solution/><Solution/>'],
    ['unclosed comment', '<Solution><!-- never closed'],
    ['invalid comment terminator', '<Solution><!-- invalid ---></Solution>'],
    ['DTD and external entities', '<!DOCTYPE Solution [<!ENTITY external SYSTEM "file:///secret">]><Solution><Project Path="&external;"/></Solution>'],
    ['entity expansion', '<!DOCTYPE Solution [<!ENTITY a "xxx"><!ENTITY b "&a;&a;">]><Solution>&b;</Solution>'],
    ['custom entity', '<Solution><Project Path="&custom;"/></Solution>'],
    ['bare ampersand', '<Solution><Project Path="A&B.csproj"/></Solution>'],
    ['invalid numeric character', '<Solution><Project Path="&#0;.csproj"/></Solution>'],
    ['CDATA', '<Solution><![CDATA[<Project Path="App.csproj"/>]]></Solution>'],
    ['processing instruction', '<?xml-stylesheet href="https://example.invalid/evil"?><Solution/>']
  ])('refuses %s without recovering fabricated XML project records', (_name, xml) => {
    const workspace = root()
    write(workspace, 'Unsafe.slnx', xml)
    write(workspace, 'App.csproj', csproj())
    vi.clearAllMocks()
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects).toEqual([])
    expect(model?.notes.join(' ')).toMatch(/malformed|unsupported/i)
    expect(opened().every((path) => path.endsWith('Unsafe.slnx'))).toBe(true)
  })

  it('refuses malformed project XML/DTD before interpreting items or falling back to default sources', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', '<!DOCTYPE Project SYSTEM "https://example.invalid/evil.dtd"><Project Sdk="Microsoft.NET.Sdk"><ItemGroup><Compile Include="Program.cs"/></ItemGroup></Project>')
    write(workspace, 'App/Program.cs')
    let project = readSolutionModels(workspace)[0]?.projects[0]
    expect(project).toMatchObject({ exists: true, sourceFiles: [], references: [], frameworks: [], outputType: null })
    expect(project?.notes.join(' ')).toMatch(/DTD.*refused/)
    write(workspace, 'App/App.csproj', '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><Compile Include="Program.cs"/></Project>')
    project = readSolutionModels(workspace)[0]?.projects[0]
    expect(project?.sourceFiles).toEqual([])
    expect(project?.notes.join(' ')).toMatch(/mismatched closing tag/)
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual([])
  })

  it('rejects traversal/absolute declarations and never reads external projects, sources or references', () => {
    const workspace = root()
    const outside = root()
    write(outside, 'Secret.csproj', csproj('<PropertyGroup><TargetFramework>secret</TargetFramework></PropertyGroup>'))
    write(outside, 'Secret.cs')
    const escapedProject = relative(workspace, join(outside, 'Secret.csproj')).replace(/\\/g, '/')
    const escapedSource = relative(join(workspace, 'App'), join(outside, 'Secret.cs')).replace(/\\/g, '/')
    write(workspace, 'Unsafe.sln', sln(record('Outside', escapedProject, 1), record('Absolute', join(outside, 'Secret.csproj'), 2), record('Safe', 'App/App.csproj', 3)))
    write(workspace, 'App/App.csproj', csproj(`<ItemGroup><Compile Include="${escapedSource}"/><ProjectReference Include="../${escapedProject}"/><ProjectReference Include="../Missing.csproj"/></ItemGroup>`))
    vi.clearAllMocks()
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects.map((project) => project.path)).toEqual(['App/App.csproj'])
    expect(model?.projects[0]).toMatchObject({ references: ['Missing.csproj'], sourceFiles: [] })
    expect([...model!.notes, ...model!.projects[0]!.notes].join(' ')).toMatch(/outside the workspace/)
    expect(opened().every((path) => !relative(workspace, path).startsWith('..'))).toBe(true)
    expect(vi.mocked(fs.realpathSync.native).mock.calls.every(([path]) => !relative(workspace, resolve(String(path))).startsWith('..'))).toBe(true)
  })

  it('excludes symlinks/junctions at discovery, explicit project/source/reference paths and missing ancestors', () => {
    const workspace = root()
    const outside = root()
    write(outside, 'Outside.sln', sln(record('Outside', 'Outside.csproj', 1)))
    write(outside, 'Outside.csproj', csproj())
    write(outside, 'Secret.cs')
    fs.symlinkSync(outside, join(workspace, 'escape'), 'junction')
    write(workspace, 'Safe.sln', sln(record('Outside', 'escape/Outside.csproj', 1), record('Safe', 'App/App.csproj', 2)))
    write(workspace, 'App/App.csproj', csproj('<ItemGroup><Compile Include="../escape/Secret.cs"/><ProjectReference Include="../escape/Outside.csproj;../escape/Absent.csproj"/></ItemGroup>'))
    fs.symlinkSync(outside, join(workspace, 'App', 'linked'), 'junction')
    vi.clearAllMocks()
    const models = readSolutionModels(workspace)
    expect(models.map((model) => model.path)).toEqual(['Safe.sln'])
    expect(models[0]?.projects.map((project) => project.path)).toEqual(['App/App.csproj'])
    expect(models[0]?.projects[0]).toMatchObject({ sourceFiles: [], references: [] })
    expect(models[0]?.notes.join(' ')).toMatch(/symlink\/junction|symbolic link\/junction/)
    expect(models[0]?.projects[0]?.notes.join(' ')).toMatch(/symbolic link\/junction/)
    expect(readProjectSources(workspace, 'escape/Outside.csproj')).toEqual([])
    write(workspace, 'App/App.csproj', csproj())
    write(workspace, 'App/Program.cs')
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual(['App/Program.cs'])
    expect(opened().some((path) => path.includes('escape') || path.includes('linked'))).toBe(false)
  })

  it('refuses links at the leaf itself, even when the link points back inside the workspace', () => {
    const workspace = root()
    write(workspace, 'Real/Real.csproj', csproj())
    write(workspace, 'Real/Program.cs')
    fs.symlinkSync(join(workspace, 'Real'), join(workspace, 'Linked.csproj'), 'junction')
    fs.symlinkSync(join(workspace, 'Real'), join(workspace, 'Linked.sln'), 'junction')
    projectIn(workspace, 'App/App.csproj', csproj('<ItemGroup><Compile Include="Linked.cs"/></ItemGroup>'))
    fs.symlinkSync(join(workspace, 'Real'), join(workspace, 'App/Linked.cs'), 'junction')
    expect(readProjectSources(workspace, 'Linked.csproj')).toEqual([])
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual([])
    expect(readSolutionModels(workspace).map((model) => model.path)).toEqual(['Workspace.sln'])
  })

  it('checks canonical realpaths even when a filesystem entry reports itself as a regular file', () => {
    const workspace = root()
    const outside = root()
    const project = write(workspace, 'App/App.csproj', csproj())
    write(workspace, 'Workspace.sln', sln(record('App', 'App/App.csproj', 1)))
    const outsideProject = write(outside, 'Outside.csproj', csproj())
    const original = vi.mocked(fs.realpathSync.native).getMockImplementation()!
    vi.mocked(fs.realpathSync.native).mockImplementation(((path: fs.PathLike, options?: unknown) => resolve(String(path)) === resolve(project) ? outsideProject : original(path, options as never)) as typeof fs.realpathSync.native)
    try {
      const model = readSolutionModels(workspace)[0]
      expect(model?.projects).toEqual([])
      expect(model?.notes.join(' ')).toMatch(/Refused unsafe\/unreadable project path/)
      expect(opened().some((path) => path.endsWith('App.csproj') || path.endsWith('Outside.csproj'))).toBe(false)
    } finally { vi.mocked(fs.realpathSync.native).mockImplementation(original) }
  })

  it('reports source metadata and namespaced attributes without applying link paths or XML base resolution', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(`<ItemGroup>
      <Compile Include="Program.cs" xml:base="https://example.invalid/">
        <Link>Outside/Fake.cs</Link><ExcludedFromBuild Condition="true">true</ExcludedFromBuild>
      </Compile>
    </ItemGroup>`))
    write(workspace, 'App/Program.cs')
    const project = readSolutionModels(workspace)[0]?.projects[0]
    expect(project?.sourceFiles).toEqual(['App/Program.cs'])
    expect(project?.notes.join(' ')).toMatch(/Unsupported namespaced XML attribute xml:base/)
    expect(project?.notes.join(' ')).toMatch(/Source item Link metadata is not evaluated/)
    expect(project?.notes.join(' ')).toMatch(/Source item ExcludedFromBuild metadata is not evaluated/)
  })

  it('does not read a file whose inode/path changes while it is being opened', () => {
    const workspace = root()
    const manifest = write(workspace, 'App.csproj', csproj())
    write(workspace, 'Program.cs')
    const actual = vi.mocked(fs.openSync).getMockImplementation()!
    vi.mocked(fs.openSync).mockImplementation(((path: fs.PathLike, flags: string | number, mode?: fs.Mode) => {
      const descriptor = actual(path, flags, mode)
      if (resolve(String(path)) === resolve(manifest)) {
        fs.renameSync(manifest, join(workspace, 'Original.csproj'))
        fs.writeFileSync(manifest, csproj('<ItemGroup><Compile Include="Program.cs"/></ItemGroup>'))
      }
      return descriptor
    }) as typeof fs.openSync)
    vi.mocked(fs.readSync).mockClear()
    try {
      expect(readProjectSources(workspace, 'App.csproj')).toEqual([])
      expect(fs.readSync).not.toHaveBeenCalled()
    } finally { vi.mocked(fs.openSync).mockImplementation(actual) }
  })

  it('does not resolve imports/packages, run property functions/targets/restore, read sources or write during discovery', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(`
      <PropertyGroup><TargetFramework>net9.0</TargetFramework><OutputType>$([System.IO.File]::WriteAllText('pwned','x'))</OutputType></PropertyGroup>
      <Import Project="../payload.targets"/>
      <UsingTask TaskName="Payload" AssemblyFile="../payload.dll"/>
      <Target Name="Restore" BeforeTargets="Build"><Exec Command="echo unsafe"/><WriteLinesToFile File="pwned" Lines="x"/></Target>
      <ItemGroup><Compile Include="Program.cs"/><ProjectReference Include="../Reference.csproj"/>
      <PackageReference Include="Example.Package" Version="1.0.0"/><Reference Include="Example.Assembly"><HintPath>https://example.invalid/payload.dll</HintPath></Reference></ItemGroup>
    `))
    write(workspace, 'App/Program.cs', 'source content must not be read')
    write(workspace, 'Reference.csproj', '<malformed-but-not-loaded>')
    write(workspace, 'payload.targets', '<Target><Exec Command="unsafe"/></Target>')
    vi.clearAllMocks()
    const models = readSolutionModels(workspace)
    const sources = readProjectSources(workspace, 'App/App.csproj')
    expect(sources).toEqual(['App/Program.cs'])
    expect(models[0]?.projects[0]?.references).toEqual(['Reference.csproj'])
    expect(models[0]?.projects[0]?.notes.join(' ')).toMatch(/PackageReference.*no package\/assembly.*resolved/)
    expect(opened().map((path) => relative(workspace, path).replace(/\\/g, '/'))).toEqual(['Workspace.sln', 'App/App.csproj', 'App/App.csproj'])
    for (const [, flags] of vi.mocked(fs.openSync).mock.calls) {
      expect(typeof flags).toBe('number')
      expect(Number(flags) & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND)).toBe(0)
    }
    for (const method of [fs.writeFileSync, fs.writeSync, fs.mkdirSync, fs.rmSync, fs.renameSync, fs.unlinkSync, fs.appendFileSync]) expect(method).not.toHaveBeenCalled()
    assertNoExecution()
    expect(fs.existsSync(join(workspace, 'pwned'))).toBe(false)
  })

  it('supports UTF-8/BOM UTF-16 and rejects invalid or mismatched encodings', () => {
    const workspace = root()
    write(workspace, 'Workspace.slnx', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<?xml version="1.0" encoding="utf-16"?><Solution><Project Path="App.csproj"/></Solution>', 'utf16le')]))
    write(workspace, 'App.csproj', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csproj('<PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup>'))]))
    expect(readSolutionModels(workspace)[0]?.projects[0]?.frameworks).toEqual(['net9.0'])
    write(workspace, 'Workspace.slnx', '<?xml version="1.0" encoding="iso-8859-1"?><Solution/>')
    expect(notes(workspace)).toMatch(/encoding declaration/)
    write(workspace, 'Workspace.slnx', Buffer.from([0xc0, 0xaf]))
    expect(notes(workspace)).toMatch(/malformed text encoding/)
  })
})

describe('strict discovery budgets', () => {
  it('refuses oversized solutions/projects before opening or allocating their contents', () => {
    const workspace = root()
    write(workspace, 'Huge.slnx', 'x'.repeat(LIMIT.manifestBytes + 1))
    projectIn(workspace, 'App/App.csproj', 'x'.repeat(LIMIT.manifestBytes + 1))
    vi.clearAllMocks()
    const models = readSolutionModels(workspace)
    expect(models.find((model) => model.path === 'Huge.slnx')?.notes.join(' ')).toMatch(/Manifest byte limit/)
    expect(models.find((model) => model.path === 'Workspace.sln')?.projects[0]).toMatchObject({ exists: true, sourceFiles: [] })
    expect(models.find((model) => model.path === 'Workspace.sln')?.projects[0]?.notes.join(' ')).toMatch(/Manifest byte limit/)
    expect(opened().map((path) => relative(workspace, path))).toEqual(['Workspace.sln'])
  })

  it.each([
    ['node', `<Solution>${'<Ignored/>'.repeat(LIMIT.xmlNodes + 1)}</Solution>`],
    ['depth', `<Solution>${'<Ignored>'.repeat(LIMIT.xmlDepth)}${'</Ignored>'.repeat(LIMIT.xmlDepth)}</Solution>`],
    ['attribute', `<Solution ${Array.from({ length: LIMIT.xmlAttributes + 1 }, (_, index) => `a${index}="x"`).join(' ')}/>`],
    ['token', `<Solution><Project Path="${'a'.repeat(LIMIT.tokenCharacters)}"/></Solution>`]
  ])('refuses XML exceeding the %s limit without partial project extraction', (_kind, xml) => {
    const workspace = root()
    write(workspace, 'Limited.slnx', xml)
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects).toEqual([])
    expect(model?.notes.join(' ')).toMatch(/limit exceeded/)
    expect(model?.notes.length).toBeLessThanOrEqual(LIMIT.notes)
  })

  it('caps total manifest bytes across projects and reports partial metadata', () => {
    const workspace = root()
    const padding = '<!--' + 'x'.repeat(4_000) + '-->'
    const project = csproj(padding.repeat(125))
    const declarations: string[] = []
    for (let index = 0; index < 10; index += 1) {
      write(workspace, `Project${index}.csproj`, project)
      declarations.push(record(`Project${index}`, `Project${index}.csproj`, index))
    }
    write(workspace, 'Budget.sln', sln(...declarations))
    const models = readSolutionModels(workspace)
    expect(models[0]?.projects).toHaveLength(10)
    expect(models[0]?.projects.flatMap((entry) => entry.notes).join(' ')).toMatch(/Total manifest byte limit/)
  })

  it('caps project results independently of XML/SLN size', () => {
    const workspace = root()
    write(workspace, 'Many.slnx', `<Solution>${Array.from({ length: LIMIT.projectsPerSolution + 4 }, (_, index) => `<Project Path="Missing${index}.csproj"/>`).join('')}</Solution>`)
    const model = readSolutionModels(workspace)[0]
    expect(model?.projects).toHaveLength(LIMIT.projectsPerSolution)
    expect(model?.notes.join(' ')).toMatch(/Project result limit/)
  })

  it('caps total parse nodes across many otherwise valid solution manifests', () => {
    const workspace = root()
    const count = Math.ceil(LIMIT.totalParseNodes / (LIMIT.xmlNodes - 1)) + 1
    const xml = `<Solution>${'<Ignored/>'.repeat(LIMIT.xmlNodes - 3)}</Solution>`
    for (let index = 0; index < count; index += 1) write(workspace, `${index.toString().padStart(2, '0')}.slnx`, xml)
    const models = readSolutionModels(workspace)
    expect(models).toHaveLength(count)
    expect(models.flatMap((model) => model.notes).join(' ')).toMatch(/total parse node limit exceeded/)
  })

  it('caps returned references even when many solutions reuse the same cached project', () => {
    const workspace = root()
    write(workspace, 'App.csproj', csproj(`<ItemGroup>${Array.from({ length: LIMIT.referencesPerProject }, (_, index) => `<ProjectReference Include="Missing${index}.csproj"/>`).join('')}</ItemGroup>`))
    const count = Math.floor(LIMIT.totalReferences / LIMIT.referencesPerProject) + 2
    for (let index = 0; index < count; index += 1) write(workspace, `${index.toString().padStart(2, '0')}.slnx`, '<Solution><Project Path="App.csproj"/></Solution>')
    const models = readSolutionModels(workspace)
    const projects = models.flatMap((model) => model.projects)
    expect(projects.reduce((sum, project) => sum + project.references.length, 0)).toBe(LIMIT.totalReferences)
    expect(projects.at(-1)?.references).toEqual([])
  })

  it('caps frameworks, references and diagnostics on one project', () => {
    const workspace = root()
    projectIn(workspace, 'App/App.csproj', csproj(`<PropertyGroup><TargetFrameworks>${Array.from({ length: LIMIT.frameworksPerProject + 1 }, (_, index) => `net${index}.0`).join(';')}</TargetFrameworks></PropertyGroup>
      <ItemGroup>${Array.from({ length: LIMIT.referencesPerProject + 1 }, (_, index) => `<ProjectReference Include="../Missing${index}.csproj"/>`).join('')}</ItemGroup>`))
    const project = readSolutionModels(workspace)[0]?.projects[0]
    expect(project?.frameworks).toHaveLength(LIMIT.frameworksPerProject)
    expect(project?.references).toHaveLength(LIMIT.referencesPerProject)
    expect(project?.notes.length).toBeLessThanOrEqual(LIMIT.notes)
    expect(project?.notes.join(' ')).toMatch(/framework limit/)
    expect(project?.notes.join(' ')).toMatch(/Note limit reached/)
  })

  it('caps solution results and SLN line scanning independently', () => {
    const workspace = root()
    write(workspace, '00-Lines.sln', `Microsoft Visual Studio Solution File, Format Version 12.00\n${'\n'.repeat(LIMIT.slnLines + 1)}${record('Unreached', 'Unreached.csproj', 1)}`)
    for (let index = 0; index < LIMIT.solutions + 1; index += 1) write(workspace, `Solution${index}.slnx`, '<Solution/>')
    const models = readSolutionModels(workspace)
    expect(models).toHaveLength(LIMIT.solutions)
    expect(models[0]?.projects).toEqual([])
    expect(models[0]?.notes.join(' ')).toMatch(/SLN line\/total parse node limit/)
    expect(models[0]?.notes.join(' ')).toMatch(/Source\/file result limit/)
  })

  it('bounds implicit directory depth and records why deeper sources are absent', () => {
    const workspace = root()
    projectIn(workspace)
    write(workspace, 'App/Shallow.cs')
    write(workspace, `App/${Array.from({ length: LIMIT.directoryDepth + 1 }, (_, index) => `d${index}`).join('/')}/TooDeep.cs`)
    expect(readProjectSources(workspace, 'App/App.csproj')).toEqual(['App/Shallow.cs'])
    expect(notes(workspace)).toMatch(/Directory depth limit/)
  })

  it('streams a bounded number of directory entries instead of allocating a whole huge directory', () => {
    const workspace = root()
    projectIn(workspace)
    write(workspace, 'App/Program.cs')
    const actual = vi.mocked(fs.opendirSync).getMockImplementation()!
    let consumed = 0
    let closed = false
    const appDirectory = resolve(workspace, 'App')
    const realEntry = fs.readdirSync(join(workspace, 'App'), { withFileTypes: true }).find((entry) => entry.name === 'Program.cs')!
    vi.mocked(fs.opendirSync).mockImplementation(((path: fs.PathLike, options?: fs.OpenDirOptions) => {
      if (resolve(String(path)) !== appDirectory) return actual(path, options)
      return { readSync: () => { consumed += 1; return realEntry }, closeSync: () => { closed = true } } as fs.Dir
    }) as typeof fs.opendirSync)
    try {
      const model = readSolutionModels(workspace)[0]
      expect(consumed).toBe(LIMIT.entriesPerDirectory)
      expect(closed).toBe(true)
      expect(model?.projects[0]?.sourceFiles).toEqual(['App/Program.cs'])
      expect(model?.notes.join(' ')).toMatch(/Directory entry limit/)
    } finally { vi.mocked(fs.opendirSync).mockImplementation(actual) }
  })
})
