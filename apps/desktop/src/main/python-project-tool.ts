import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { spawnTool } from './android-process'
import { sanitiseEnv } from './process-utils'
import type { PortableToolManifestEntry } from './project-setup-manifest'
import type { ProjectToolInstallation } from './provisioning-service'

/** Official per-user installer, not the embeddable runtime. Never overwrite a registered Python. */
export async function installPythonProjectTool(input: {
  archive: string; destination: string; entry: PortableToolManifestEntry; scratch: string
  signal: AbortSignal; assertApproved(): Promise<void>
}): Promise<ProjectToolInstallation> {
  if (process.platform !== 'win32' || input.entry.format !== 'python-windows-installer') throw new Error('This Python installer is only supported on its reviewed Windows host.')
  await input.assertApproved(); input.signal.throwIfAborted()
  const executable = join(input.destination, 'python.exe')
  const env = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: input.scratch, TMP: input.scratch, PATH: '', PYTHONNOUSERSITE: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1', PIP_NO_INDEX: '1' }
  const probe = async (): Promise<ProjectToolInstallation> => {
    const version = await spawnTool(executable, ['-I', '--version'], 20_000, env, input.signal, input.scratch)
    if (version.exitCode !== 0 || version.stdout.trim() !== `Python ${input.entry.version}`) throw new Error('Python did not report the approved native version.')
    const pip = await spawnTool(executable, ['-I', '-m', 'pip', '--version'], 20_000, env, input.signal, input.scratch)
    if (pip.exitCode !== 0 || !/^pip \d+\.\d+/u.test(pip.stdout.trim())) throw new Error('The installed Python has no working pip module.')
    const venv = await spawnTool(executable, ['-I', '-m', 'venv', '--without-pip', join(input.scratch, 'venv-probe')], 30_000, env, input.signal, input.scratch)
    if (venv.exitCode !== 0 || !existsSync(join(input.scratch, 'venv-probe', 'Scripts', 'python.exe'))) throw new Error('Python could not create a real isolated virtual environment.')
    return { tool: 'python', home: input.destination, executable, version: input.entry.version, archive: input.archive }
  }
  if (existsSync(input.destination)) return probe()
  const band = input.entry.version.split('.').slice(0, 2).join('.')
  const reg = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
  for (const hive of ['HKCU', 'HKLM']) {
    const existing = await spawnTool(reg, ['query', `${hive}\\Software\\Python\\PythonCore\\${band}`, '/s'], 10_000, env, input.signal, input.scratch)
    if (existing.exitCode === 0) throw new Error(`Python ${band} is already registered. Select and probe that installation; this installer will not repair or replace it.`)
    if (existing.exitCode !== 1) throw new Error('Could not safely inspect existing Python registration; installation was not started.')
  }
  await input.assertApproved(); input.signal.throwIfAborted()
  await mkdir(dirname(input.destination), { recursive: true })
  const installed = await spawnTool(input.archive, ['/quiet', 'InstallAllUsers=0', `TargetDir=${input.destination}`, 'PrependPath=0', 'AppendPath=0', 'Include_launcher=0', 'InstallLauncherAllUsers=0', 'AssociateFiles=0', 'Shortcuts=0', 'Include_test=0', 'Include_doc=0', 'Include_pip=1', 'Include_dev=1', 'Include_tcltk=1'], 900_000, { ...sanitiseEnv(process.env), ...env }, input.signal, input.scratch)
  input.signal.throwIfAborted()
  if (installed.exitCode === null) throw new Error('The Python installer could not start or did not finish within 15 minutes. Check Windows Installer and free disk space, then review setup again.')
  if (installed.exitCode === 3010) throw new Error('Python installation needs a Windows restart. Restart Windows and reopen Project setup to verify Python, pip and venv.')
  if (installed.exitCode !== 0) throw new Error(`Python installer did not complete (exit ${installed.exitCode ?? 'cancelled'}). Existing runtimes were not removed; review the installer state before retrying.`)
  await input.assertApproved(); input.signal.throwIfAborted()
  return probe()
}
