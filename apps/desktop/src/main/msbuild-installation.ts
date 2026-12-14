import { msvcInstallation } from './toolchain-selections'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

function visualStudioLocator(): string | null {
  const base = process.env['ProgramFiles(x86)'] ?? process.env.ProgramFiles
  if (process.platform !== 'win32' || !base || !isAbsolute(base)) return null
  const locator = join(base, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  return existsSync(locator) ? locator : null
}

/** Query installed instances in preference order and use a formatter for this host CPU. */
export async function findVisualStudioClangFormat(): Promise<string | null> {
  const locator = visualStudioLocator()
  if (!locator) return null
  const architecture = process.arch === 'arm64' ? 'ARM64' : process.arch === 'x64' ? 'x64' : ''
  try {
    const { stdout } = await run(locator, ['-products', '*', '-prerelease', '-sort', '-property', 'installationPath', '-utf8'], { windowsHide: true, timeout: 5000 })
    for (const root of stdout.split(/\r?\n/u).map(line => line.trim()).filter(isAbsolute)) {
      for (const bin of [join('VC/Tools/Llvm', architecture, 'bin'), 'VC/Tools/Llvm/bin']) {
        const candidate = join(root, bin, 'clang-format.exe')
        if (existsSync(candidate)) return candidate
      }
    }
  } catch { return null }
  return null
}

/** Ask the installed Microsoft locator, including custom installation directories. */
export async function findMSBuild(native: boolean): Promise<string | null> {
  const locator = visualStudioLocator()
  if (!locator) return null
  const components = ['Microsoft.Component.MSBuild']
  if (native) components.push('Microsoft.VisualStudio.Component.VC.Tools.x86.x64')
  try {
    const { stdout } = await run(locator, ['-latest', '-products', '*', '-requires', ...components,
      '-find', 'MSBuild\\Current\\Bin\\MSBuild.exe', '-utf8'], { windowsHide: true, timeout: 5000 })
    const candidate = stdout.trim()
    return isAbsolute(candidate) && existsSync(candidate) ? candidate : null
  } catch { return null }
}

export interface BuildToolsSetup {
  executable: string
  args: string[]
  destination: string
}

/** Only system-managed Microsoft entry points and fixed workload IDs are eligible. */
export async function planBuildTools(native: boolean): Promise<BuildToolsSetup | null> {
  const base = process.env['ProgramFiles(x86)']
  if (process.platform !== 'win32' || !base || !isAbsolute(base)) return null
  const workload = native ? 'Microsoft.VisualStudio.Workload.VCTools' : 'Microsoft.VisualStudio.Workload.ManagedDesktopBuildTools'
  const setup = join(base, 'Microsoft Visual Studio', 'Installer', 'setup.exe')
  const locator = join(dirname(setup), 'vswhere.exe')
  if (existsSync(setup) && existsSync(locator)) {
    try {
      const { stdout } = await run(locator, ['-latest', '-products', 'Microsoft.VisualStudio.Product.BuildTools', '-property', 'installationPath', '-utf8'], { timeout: 5000, windowsHide: true })
      const destination = stdout.trim()
      if (isAbsolute(destination) && existsSync(destination)) return {
        executable: setup, destination,
        args: ['modify', '--installPath', destination, '--add', workload, '--includeRecommended', '--passive', '--norestart']
      }
    } catch { /* A new Build Tools installation can still be offered through WinGet. */ }
  }
  const local = process.env.LOCALAPPDATA
  if (!local || !isAbsolute(local)) return null
  const winget = join(local, 'Microsoft/WindowsApps/winget.exe')
  if (!existsSync(winget)) return null
  return { executable: winget, destination: 'Microsoft Visual Studio 2022 Build Tools (machine-wide)',
    args: ['install', '--exact', '--source', 'winget', '--id', 'Microsoft.VisualStudio.2022.BuildTools',
      '--accept-source-agreements', '--accept-package-agreements', '--override', '--wait --passive --norestart --add ' + workload + ' --includeRecommended'] }
}

export async function installBuildTools(plan: BuildToolsSetup, native: boolean, signal: AbortSignal): Promise<void> {
  await run(plan.executable, plan.args, { cwd: dirname(plan.executable), signal, windowsHide: false,
    timeout: 60 * 60_000, maxBuffer: 4 * 1024 * 1024 }).catch((error: Error & { code?: number | string }) => {
    if (error.code === 3010) throw new Error('Microsoft installed the workload and requested a Windows restart. Restart and open Project setup again.')
    if (signal.aborted) throw error
    throw new Error('Microsoft Build Tools setup returned ' + (error.code ?? 'an error') + '. Open Visual Studio Installer to check the workload or administrator approval.')
  })
  if (!await findMSBuild(native)) throw new Error('Setup finished but the requested MSBuild components are still missing. Check Visual Studio Installer and retry.')
}

/** A newer managed-only IDE and a separate C++ Build Tools instance can coexist. */
export async function findNativeCompilerEnvironment(base:Record<string,string>) {
  const locator = visualStudioLocator()
  if (!locator || process.arch!=='x64') return null
  try {
    const {stdout} = await run(locator,['-products','*','-sort','-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
      '-property','installationPath','-utf8'],{windowsHide:true,timeout:8000})
    for (const root of stdout.split(/\r?\n/u).map(value=>value.trim()).filter(isAbsolute)) {
      try {
        const tools=msvcInstallation(root,base)
        const compiler=tools.executables.cl!
        const env={...base,...tools.variables}
        for (const key of Object.keys(env)) if (['PATH','CL','_CL_','LINK','_LINK_'].includes(key.toUpperCase())) delete env[key]
        env.PATH=[dirname(compiler),...(tools.executables.rc?[dirname(tools.executables.rc)]:[]),base.PATH??base.Path].filter(Boolean).join(';')
        return {compiler,env}
      } catch { /* Try another installation if this one lacks an SDK. */ }
    }
  } catch { /* No compatible local Visual Studio toolchain. */ }
  return null
}
