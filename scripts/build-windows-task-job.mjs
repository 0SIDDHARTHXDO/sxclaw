import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

if (process.platform === 'win32') {
  const system = process.env.SystemRoot ?? 'C:\\Windows'
  const candidates = ['Framework64', 'Framework'].map(name => join(system, 'Microsoft.NET', name, 'v4.0.30319', 'csc.exe'))
  const compiler = candidates.find(existsSync)
  if (!compiler) throw new Error('The installed .NET Framework C# compiler is required to build the Windows task owner. Nothing was installed.')
  mkdirSync('build/windows', { recursive: true })
  // An active project check may still own the current EXE. Compile separately
  // and replace it only after the compiler succeeds and Windows releases it.
  const stage = mkdtempSync(resolve('build/windows/.task-job-'))
  const candidate = join(stage, 'task-job.exe')
  try {
    execFileSync(compiler, ['/nologo', '/optimize+', '/target:exe', '/platform:anycpu', `/out:${candidate}`, resolve('build/windows/task-job.cs')], { stdio: 'inherit' })
    const deadline = Date.now() + 30_000
    for (;;) {
      try {
        renameSync(candidate, resolve('build/windows/task-job.exe'))
        break
      } catch (error) {
        if (!['EBUSY','EPERM','EACCES'].includes(error.code)) throw error
        if (Date.now() >= deadline) throw new Error('Windows could not replace the task owner. Wait for local project tasks to finish and check write access before rebuilding.', { cause: error })
        await delay(250)
      }
    }
  } finally {
    if (existsSync(candidate)) unlinkSync(candidate)
    rmdirSync(stage)
  }
  const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex')
  writeFileSync('build/windows/task-job-build.json', JSON.stringify({ recordedAt: new Date().toISOString(), compiler: `${candidates.indexOf(compiler) === 0 ? 'Framework64' : 'Framework'}/v4.0.30319/csc.exe`, compilerSha256: sha256(compiler), source: 'build/windows/task-job.cs', sourceSha256: sha256('build/windows/task-job.cs'), artifactSha256: sha256('build/windows/task-job.exe') }, null, 2) + '\n')
  console.log('Built Windows task job owner from project source.')
}
