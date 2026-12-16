import type { CodeTask } from '@openassist/shared-contracts'

function manifest(task: CodeTask): string {
  return (task.cwd ? task.cwd + '/' : '') + (task.argv[1] ?? '').replace(/^\.\//u, '')
}

/** Never pick the first unrelated EXE just because the solution shares its folder. */
export function selectStartupTask(tasks: readonly CodeTask[], file: string | null): CodeTask | undefined {
  const runs = tasks.filter(task => task.source === 'compiler' && task.id.startsWith('msbuild:run:'))
  const solution = !!file && /\.slnx?$/iu.test(file)
  if (file && /\.(?:cs|vcx)proj$/iu.test(file)) {
    const exact = runs.find(task => manifest(task) === file)
    if (!exact && /\.vcxproj$/iu.test(file) && tasks.some(task =>
      task.id.startsWith('msbuild:') && manifest(task) === file && task.argv.includes('/t:Build'))) {
      throw new Error('This native project has no startup application. Build it or select the executable project in this solution.')
    }
    return exact
  }
  const candidates = runs.filter(task => {
    if (!file) return true
    if (solution) return task.solutionPaths?.includes(file)
    return task.cwd ? file.startsWith(task.cwd + '/') : !file.includes('/')
  })
  if (candidates.length > 1) throw new Error('Open the .csproj or .vcxproj of the application you want to run.')
  return candidates[0]
}
