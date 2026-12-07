import type { CodeTask } from '@openassist/shared-contracts'

const packageErrors = [
  /NETSDK1004|project\.assets\.json.*not found|NU110[12]|packages? .+ (?:is|are) missing/i,
  /MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND|Cannot find (?:module|package) ['"](?![./]|[A-Z]:)/i,
  /ModuleNotFoundError|missing go\.sum entry|no required module provides package|no matching package named|Bundler::GemNotFound|Could not find gem|vendor[/\\]autoload\.php|package_config\.json.*(?:missing|not found)/i
]
const toolErrors = /MSB3644|MSB8020|MSB8036|NETSDK1045|No matching (?:SDK|toolchain)|Could not find.*(?:compiler|JDK|SDK)|no CMAKE_\w+_COMPILER|no single-file runner|toolchain|JAVA_HOME|SDK location not found|is not recognized as an internal|(?:missing|not found|not installed).{0,35}(?:SDK|compiler|runtime)|(?:SDK|compiler|runtime|executable).{0,45}(?:missing|not found|not installed)|spawn .+ ENOENT|E-(?:TOOL|ENV|SDK|DEPENDENCY|COMPATIBILITY)/i

export function diagnoseRepair(output: string): { kind: 'packages' | 'tools'; detail: string } | null {
  if (/Cannot find (?:module|package) ['"](?:\.{1,2}[/\\]|[/\\]|[A-Z]:)/i.test(output)) return null
  for (const line of output.split(/\r?\n/)) {
    const detail = line.trim().slice(0, 700)
    if (packageErrors.some(pattern => pattern.test(line))) return {kind:'packages', detail}
    if (toolErrors.test(line)) return {kind:'tools', detail}
  }
  return null
}

export function restoreCandidates(tasks: readonly CodeTask[], root: string, taskId?: string): CodeTask[] {
  return tasks.filter(task => {
    if ((task.cwd ?? '') !== root || task.shell) return false
    if (/^msbuild:restore:/.test(task.id)) return taskId?.startsWith('msbuild:') === true &&
      taskId.slice('msbuild:'.length).replace(/:(?:Debug|Release)$/i,'') === task.id.slice('msbuild:restore:'.length)
    return /^(?:deps:install(?:-python)?|deps:venv|composer:install|bundle:install|dotnet:restore|cargo:fetch|go:download|flutter:pub)(?:$|@)/.test(task.id)
  })
}
