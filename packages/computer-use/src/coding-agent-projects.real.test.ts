import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectProjectKind, runOracle, selectOracle, withOracleEnv, type CodingOracle } from './coding-agent'

// No user workspace, dependencies or provider calls. Exercise the selected
// runtime on incorrect code first, then prove the corrected output is observed.
const projects = [
  {
    name:'python', source:'seats.py',
    files:{
      'pyproject.toml':'[tool.pytest.ini_options]\naddopts="-p no:cacheprovider"\n',
      'test_seats.py':'from seats import remaining\ndef test_capacity():\n    assert remaining(9, 4) == 5\n'
    },
    body:'def remaining(capacity, used):\n    return capacity - used\n'
  },
  {
    name:'go', source:'seats.go',
    files:{
      'go.mod':'module example.test/seats\n\ngo 1.21\n',
      'seats_test.go':'package seats\nimport "testing"\nfunc TestCapacity(t *testing.T) { if Remaining(9,4)!=5 { t.Fatal("wrong seats") } }\n'
    },
    body:'package seats\nfunc Remaining(capacity, used int) int { return capacity - used }\n'
  },
  {
    name:'rust', source:'seats.rs',
    files:{
      'Cargo.toml':'[package]\nname="seats"\nversion="0.1.0"\nedition="2021"\n[lib]\npath="seats.rs"\n'
    },
    body:'pub fn remaining(capacity:i32, used:i32)->i32 { capacity - used }\n#[test] fn check(){assert_eq!(remaining(9,4),5);}\n'
  },
  {
    name:'dotnet', source:'Program.cs',
    files:{
      'NuGet.Config':'<configuration><packageSources><clear /></packageSources></configuration>',
      'Seats.csproj':'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net11.0</TargetFramework></PropertyGroup></Project>'
    },
    body:'static int Remaining(int capacity, int used) => capacity - used;\nreturn Remaining(9,4) == 5 ? 0 : 1;\n'
  }
]

it.runIf(process.platform === 'win32')('releases descendants and the project directory on cancellation', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'sxclaw-check-stop-'))
  const controller = new AbortController()
  const script = `
    const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], {stdio:'ignore', windowsHide:true})
    require('node:fs').writeFileSync('child.pid', String(child.pid))
    setTimeout(()=>{},30000)
  `
  const running = runOracle({command:process.execPath, args:['-e', script], cwd}, controller.signal)
  const stopped = expect(running).rejects.toMatchObject({name:'AbortError'})
  try {
    let pid = 0
    await expect.poll(async () => {
      pid = Number(await readFile(join(cwd,'child.pid'),'utf8').catch(() => '0'))
      return pid
    }, {timeout: 8_000}).toBeGreaterThan(0)
    controller.abort()
    await stopped
    await expect.poll(() => {
      try { process.kill(pid, 0); return true } catch { return false }
    }).toBe(false)
  } finally {
    controller.abort()
    await running.catch(() => {})
    await rm(cwd, {recursive:true, force:true, maxRetries:6})
  }
}, 15_000)

describe.runIf(process.env.SXCLAW_LANGUAGE_CHECKS === '1')('Offline project checks', () => {
  for (const project of projects) {
    it(project.name + ' verifies both a regression and the repair', async () => {
      const root = await mkdtemp(join(tmpdir(),'sxclaw-verify-'))
      try {
        for (const [name, content] of Object.entries(project.files)) await writeFile(join(root,name),content)
        const kind = detectProjectKind(root)
        expect(kind).toBe(project.name)
        const input = selectOracle(kind, root)
        if (!input) throw Error('The test project has no check')
        const run = async (cmd: CodingOracle) => {
          const env = {PYTEST_DISABLE_PLUGIN_AUTOLOAD:'1', PYTHONDONTWRITEBYTECODE:'1',
            GOPROXY:'off', GOWORK:'off', GOTOOLCHAIN:'local', CARGO_NET_OFFLINE:'true',
            DOTNET_CLI_TELEMETRY_OPTOUT:'1', DOTNET_NOLOGO:'1'}
          return runOracle(withOracleEnv(cmd,env)!,AbortSignal.timeout(120_000))
        }
        if (kind === 'dotnet') {
          const result = await run({...input,args:['restore','Seats.csproj','--configfile','NuGet.Config']})
          expect(result.code,result.stdout+result.stderr).toBe(0)
        }
        for (const working of [false,true]) {
          await writeFile(join(root,project.source), working ? project.body : project.body.replace(' - ',' + '))
          let result = await run(input)
          if (kind === 'dotnet') {
            expect(result.code,result.stdout + result.stderr).toBe(0)
            result = await run({...input,args:['./bin/Debug/net11.0/Seats.dll']})
          }
          expect(result.code, result.stdout + result.stderr).toBe(working ? 0 : kind === 'rust' ? 101 : 1)
        }
      } finally {
        await rm(root,{recursive:true,force:true,maxRetries:6})
      }
    }, 300_000)
  }
})
