import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'

if (process.platform === 'win32') {
  const system = process.env.SystemRoot ?? 'C:\\Windows'
  const candidates = ['Framework64', 'Framework'].map(name => join(system, 'Microsoft.NET', name, 'v4.0.30319', 'csc.exe'))
  const compiler = candidates.find(existsSync)
  if (!compiler) throw new Error('The installed .NET Framework C# compiler is required to build the Windows task owner. Nothing was installed.')
  mkdirSync('build/windows', { recursive: true })
  execFileSync(compiler, ['/nologo', '/optimize+', '/target:exe', '/platform:anycpu', `/out:${resolve('build/windows/task-job.exe')}`, resolve('build/windows/task-job.cs')], { stdio: 'inherit' })
  const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex')
  writeFileSync('build/windows/task-job-build.json', JSON.stringify({ recordedAt: new Date().toISOString(), compiler: `${candidates.indexOf(compiler) === 0 ? 'Framework64' : 'Framework'}/v4.0.30319/csc.exe`, compilerSha256: sha256(compiler), source: 'build/windows/task-job.cs', sourceSha256: sha256('build/windows/task-job.cs'), artifactSha256: sha256('build/windows/task-job.exe') }, null, 2) + '\n')
  console.log('Built Windows task job owner from project source.')
}
