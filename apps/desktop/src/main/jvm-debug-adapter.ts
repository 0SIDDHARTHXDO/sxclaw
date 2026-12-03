import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJdkRelease } from './android-toolchain'
import { sanitiseEnv } from './process-utils'

export async function startJvmDebugAdapter(environment: Record<string, string>, cwd: string): Promise<{ child: ChildProcess; cleanup(): Promise<void> }> {
  const home = environment.JAVA_HOME
  const jdk = home ? readJdkRelease(home) : null
  if (!jdk || jdk.major < 17) throw new Error('Select an approved JDK17+ with JDI before JVM debugging.')
  const source = await readFile(fileURLToPath(new URL('./jvm-debug/SxclawJvmDebug.java', import.meta.url)), 'utf8')
  const scratch = await mkdtemp(join(tmpdir(), 'sxclaw-jdi-'))
  try {
    const file = join(scratch, 'SxclawJvmDebug.java')
    await writeFile(file, source, { flag: 'wx' })
    const env = sanitiseEnv(environment)
    for (const key of Object.keys(env)) if (/^(?:JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS|CLASSPATH|JAVA_OPTS)$/iu.test(key)) delete env[key]
    const child = spawn(jdk.javaPath, ['--add-modules', 'jdk.jdi', file], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const cleanup = async (): Promise<void> => { await rm(scratch, { recursive: true, force: true }).catch(() => undefined) }
    child.once('close', () => { void cleanup() })
    return { child, cleanup }
  } catch (error) { await rm(scratch, { recursive: true, force: true }); throw error }
}

/** Source roots are explicit; a class's package must agree with its workspace path. */
export async function jvmSourceLaunch(program: string, workspaceRoot: string): Promise<{ mainClass: string; sourceRoot: string }> {
  const source = await readFile(program, 'utf8')
  if (source.length > 1024 * 1024) throw new Error('Java source exceeds the debugger entrypoint limit.')
  const packageName = /^\s*package\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*;/mu.exec(source)?.[1]
  const name = program.replace(/\\/gu, '/').split('/').at(-1)!.replace(/\.java$/u, '')
  if (!/^[A-Za-z_$][\w$]*$/u.test(name)) throw new Error('The Java source filename is not a class identifier.')
  let sourceRoot = dirname(program)
  if (packageName) for (const part of packageName.split('.').reverse()) {
    if (sourceRoot.replace(/\\/gu, '/').split('/').at(-1) !== part) throw new Error('Java package does not match the selected source path.')
    sourceRoot = dirname(sourceRoot)
  }
  const rel = relative(resolve(workspaceRoot), resolve(sourceRoot))
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Java source root escapes the workspace.')
  return { mainClass: packageName ? `${packageName}.${name}` : name, sourceRoot }
}
