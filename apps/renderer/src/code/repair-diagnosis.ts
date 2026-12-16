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

/** Explanations for failures that reinstalling a toolchain would not resolve. */
const buildAdvice: readonly [RegExp, string][] = [
  [/System\.DllNotFoundException\b|Unable to load shared library/i, 'Check the native DLL beside the running app and its own dependencies. Match the process architecture, copy the native output into the active build directory and inspect the DLL with dumpbin /DEPENDENTS in a Visual Studio developer terminal.'],
  [/System\.EntryPointNotFoundException\b/i, 'The native library loaded. Compare the exact C# EntryPoint with dumpbin /EXPORTS for that DLL. Check case, C++ name decoration and the deployed library version. Rebuild and copy the matching DLL.'],
  [/System\.BadImageFormatException\b|0x8007000b\b/i, 'Check the managed process and native DLL architectures (x86, x64 or ARM64) and the file format. Inspect the binary with dumpbin /HEADERS. Rebuild both targets for the same platform and replace stale build outputs.'],
  [/System\.(?:MarshalDirectiveException|AccessViolationException)\b/i, 'Inspect the managed and native call boundary. Compare parameter widths, struct layout, calling convention and buffer lifetime. Reproduce with matching Debug binaries and symbols before continuing.'],
  [/ENOSPC|no space left on device|not enough (?:space|disk space)/i, 'Free disk space on the drive used for build output and temporary files, then retry the same build.'],
  [/heap out of memory|Java heap space|GC overhead limit exceeded|fatal error C1060|running out of heap space/i, 'Close other build processes and reduce parallel workers. For a JVM or Node build, check its heap limit against the available RAM before retrying.'],
  [/\bNU1004\b/i, 'The package lock no longer matches this project. Restore the approved project and packages.lock.json together, or review the dependency change and regenerate the lock file before retrying locked restore.'],
  [/\bNU1605\b/i, 'A dependency would be downgraded. Check the two version paths in the NuGet output and align the direct and transitive package references before restoring.'],
  [/NU1301|PKIX path building failed|certificate verify failed|EAI_AGAIN|ETIMEDOUT|Could not resolve host/i, 'Check network access to the package source named in the output. Verify its URL, proxy and certificate settings, then retry the restore.'],
  [/LNK1168|MSB3027|EBUSY|being used by another process/i, 'Close the running copy of the app or the process holding the output file. Retry the build after the file is released.'],
  [/CS5001|LNK1561|undefined reference to .?(?:WinMain|main)\b/i, 'Check the startup project and its entry point. Build a library on its own, or select the executable project that uses it to run the app.'],
  [/LNK2019|LNK2001|undefined reference to|unresolved external symbol/i, 'Find the first unresolved symbol in the linker output. Check that its implementation or library is linked for the selected target and architecture.'],
  [/unsupported class file major version|invalid source release|release version .+ not supported/i, 'Compare the project Java version with the JDK selected for the compiler and Gradle. Select a compatible JDK in Project setup and rerun the build.'],
  [/TS2307|Cannot find (?:module|package) ['"]\.{1,2}[/\\]/i, 'Check the import path, filename casing and project configuration at the reported source line. For a package import, check the dependency in this project’s manifest.'],
  [/\berror (?:CS\d{4}|TS\d{4}|C\d{4}|E\d{4})\b|SyntaxError:|: error:|^e: file:/im, 'Open the first source error in Problems or the compiler output. Fix the reported line, save the file and rebuild to check the remaining errors.']
]

export function buildFailureAdvice(output: string): string | undefined {
  const missingSource = /Cannot find source file:\s*([^\r\n]+)/iu.exec(output)?.[1]?.trim()
  if (missingSource) return `CMake could not find ${missingSource}. Restore or create that source file, run its generator if it is generated, or correct the path in CMakeLists.txt. Configure again after saving.`
  const missingHeader = /(?:fatal error:\s*([^:\r\n]+): No such file or directory|Cannot open include file:\s*'([^']+)')/iu.exec(output)
  if (missingHeader) return `The compiler could not find ${(missingHeader[1] ?? missingHeader[2])?.trim()}. Check the project headers, dependency restore and include directories, then rebuild.`
  return buildAdvice.find(([pattern]) => pattern.test(output))?.[1]
}

export function restoreCandidates(tasks: readonly CodeTask[], root: string, taskId?: string): CodeTask[] {
  const failed = tasks.find(task => task.id === taskId && task.source === 'dotnet' && !task.shell && (task.cwd ?? '') === root)
  if (failed && /^dotnet:(?:publish|focus):/u.test(failed.id)) {
    // A sibling executable may depend on a different package graph. Never
    // fall back to the whole directory when a specific project was selected.
    return tasks.filter(task => task.source === 'dotnet' && !task.shell && (task.cwd ?? '') === root &&
      /^(?:nuget:restore|dotnet:focus-restore):/u.test(task.id) && task.argv[0] === 'dotnet' &&
      task.argv[1] === 'restore' && task.argv[2] !== undefined && task.argv[2] === failed.argv[2])
  }
  return tasks.filter(task => {
    if ((task.cwd ?? '') !== root || task.shell) return false
    if (/^msbuild:restore:/.test(task.id)) return taskId?.startsWith('msbuild:') === true &&
      taskId.slice('msbuild:'.length).replace(/:(?:Debug|Release)$/i,'') === task.id.slice('msbuild:restore:'.length)
    return /^(?:deps:install(?:-python)?|deps:venv|composer:install|bundle:install|dotnet:restore|cargo:fetch|go:download|flutter:pub)(?:$|@)/.test(task.id)
  })
}
