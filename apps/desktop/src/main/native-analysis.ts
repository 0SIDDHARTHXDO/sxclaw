import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { CodeTask } from '@openassist/shared-contracts'

const run = promisify(execFile)
interface Tools { instance: string; generator: string; runtime: string; tidy: boolean }
export async function findNativeAnalysisTools(): Promise<Tools | null> {
  const base = process.env['ProgramFiles(x86)']
  if (process.platform !== 'win32' || process.arch !== 'x64' || !base || !isAbsolute(base)) return null
  try {
    const { stdout } = await run(join(base,'Microsoft Visual Studio','Installer','vswhere.exe'), [
      '-latest','-products','*','-requires','Microsoft.VisualStudio.Component.VC.ASAN',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64','-format','json','-utf8'
    ], { windowsHide: true, timeout: 4000 })
    const info = JSON.parse(stdout)[0]
    const instance = info?.installationPath
    const major = Number(info?.installationVersion?.split('.')[0])
    if (typeof instance !== 'string' || !isAbsolute(instance) || ![17,18].includes(major)) return null
    const version = readFileSync(join(instance, 'VC/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt'), 'utf8').trim()
    if (!/^\d+\.\d+\.\d+$/u.test(version)) return null
    const runtime = join(instance,'VC/Tools/MSVC',version,'bin/Hostx64/x64')
    if (!existsSync(join(runtime,'clang_rt.asan_dynamic-x86_64.dll'))) return null
    return { instance, generator: major === 17 ? 'Visual Studio 17 2022' : 'Visual Studio 18 2026',
      runtime, tidy: existsSync(join(instance,'VC/Tools/Llvm/x64/bin/clang-tidy.exe')) }
  } catch { return null }
}

// Separate caches leave ordinary build flags untouched.
export function analysisTasks(tools: Tools, suffix: string, configure: string[], network: boolean): CodeTask[] {
  const tasks: CodeTask[] = []
  function add(id: string, label: string, argv: string[], dependency?: string): void {
    tasks.push({ id: id + suffix, label, argv, source:'cmake',
      commandPreview: argv.map(arg => arg.includes(' ') ? JSON.stringify(arg) : arg).join(' ').slice(0,400),
      ...(network ? {network:true} : {}), ...(dependency ? { dependsOn:[dependency + suffix] } : {}) })
  }
  for (const mode of tools.tidy ? ['asan','tidy'] : ['asan']) {
    const asan = mode === 'asan'
    const label = asan ? 'AddressSanitizer' : 'Clang-Tidy'
    const folder = 'build/sxclaw-' + mode
    const prefix = 'analysis:' + mode
    const args = ['cmake','-S','.','-B',folder,'-G',tools.generator,'-A','x64',
      '-DCMAKE_GENERATOR_INSTANCE=' + tools.instance, ...configure.slice(5)]
    if (asan) args.push('-DCMAKE_VS_GLOBALS=EnableASAN=true','-DCMAKE_EXE_LINKER_FLAGS_RELWITHDEBINFO=/DEBUG /INCREMENTAL:NO')
    else args.push('-DCMAKE_VS_GLOBALS=EnableClangTidyCodeAnalysis=true;EnableMicrosoftCodeAnalysis=false;RunCodeAnalysis=true')
    add(prefix + ':configure', 'Configure ' + label, args)
    add(prefix + ':build', asan ? 'Build with AddressSanitizer' : 'Analyze C++ with Clang-Tidy',
      ['cmake','--build',folder,'--config','RelWithDebInfo',...(!asan ? ['--clean-first'] : [])], prefix + ':configure')
    if (asan) add(prefix + ':test','Check memory with AddressSanitizer + CTest',
      ['cmake','-E','env','--modify','PATH=path_list_prepend:' + tools.runtime,'--','ctest','--test-dir',folder,
        '-C','RelWithDebInfo','--output-on-failure','--no-tests=error'], prefix + ':build')
  }
  return tasks
}
