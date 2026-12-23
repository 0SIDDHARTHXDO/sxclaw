import { constants } from 'node:fs'
import { mkdir, mkdtemp, writeFile, readFile, copyFile, chmod, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { canonicalAndroidPath, validateAndroidGradleWrapper, verifyAndroidGradleDistribution } from './android-gradle'
import { readJdkRelease } from './android-toolchain'
import { outputTail, spawnTool } from './android-process'

// Generation uses a new GRADLE_USER_HOME on every attempt. A first JVM and
// daemon startup can exceed two minutes on a clean Windows VM.
const WRAPPER_TIMEOUT_MS = 10 * 60_000

/**
 * Windows keeps file handles open briefly after a JVM exits (Gradle's daemon
 * marker/lock files under gradle-home). A single immediate `rm` then fails with
 * EBUSY and the whole reviewed wrapper repair reports failure even though the
 * wrapper files were generated fine. Bounded retries turn that transient into
 * nothing; exhaustion still surfaces the real error.
 */
async function rmWithRetry(path: string, attempts = 8, delayMs = 250): Promise<void> {
  let lastError: unknown = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await rm(path, { recursive: true, force: true })
      return
    } catch (error) {
      lastError = error
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') throw error
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
  throw lastError ?? new Error('The scratch directory could not be removed.')
}

/** Generate missing wrapper files in an app-authored empty project, not the user's build scripts. */
export async function generateAndroidWrapperFiles(input: {
  projectRoot: string; gradleHome: string; archive: string; javaHome: string; scratchRoot: string
  assertApproved(): Promise<void>; signal: AbortSignal
}): Promise<void> {
  await input.assertApproved(); input.signal.throwIfAborted()
  const root = canonicalAndroidPath(input.projectRoot, 'directory')
  const jdk = readJdkRelease(input.javaHome)
  if (!root || !jdk) throw new Error('Wrapper generation requires canonical project and approved JDK paths.')
  const propertiesPath = join(root, 'gradle/wrapper/gradle-wrapper.properties')
  if (canonicalAndroidPath(propertiesPath, 'file', root) === null) throw new Error('Review pinned wrapper properties first.')
  const properties = await readFile(propertiesPath, 'utf8')
  const wrapper = validateAndroidGradleWrapper(properties).wrapper
  if (!wrapper) throw new Error('Review valid pinned wrapper properties before generating scripts.')
  const files = ['gradlew', 'gradlew.bat', 'gradle/wrapper/gradle-wrapper.jar']
  const missing = files.filter(path => !existsSync(join(root, path)))
  if (!missing.length) return
  const verified = await verifyAndroidGradleDistribution(input.gradleHome, input.archive, wrapper)
  const scratch = await mkdtemp(join(input.scratchRoot, 'sxclaw-wrapper-'))
  const published: string[] = []
  try {
    const project = join(scratch, 'project')
    await mkdir(project)
    await writeFile(join(project, 'settings.gradle'), "rootProject.name = 'sxclaw-wrapper-generator'\n", { flag: 'wx' })
    await writeFile(join(project, 'build.gradle'), '', { flag: 'wx' })
    const environment = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, JAVA_HOME: jdk.home, PATH: join(jdk.home, 'bin'), GRADLE_USER_HOME: join(scratch, 'gradle-home'), HOME: scratch, USERPROFILE: scratch, TEMP: scratch, TMP: scratch }
    await input.assertApproved(); input.signal.throwIfAborted()
    const result = await spawnTool(jdk.javaPath, [
      '-cp', verified.launcher, 'org.gradle.launcher.GradleMain',
      '--offline', '--no-daemon', '--max-workers=2', '-p', project, 'wrapper',
      '--gradle-version', wrapper.version, '--distribution-type', wrapper.archiveName.endsWith('-all.zip') ? 'all' : 'bin',
      '--gradle-distribution-sha256-sum', wrapper.sha256, '--no-validate-url'
    ], WRAPPER_TIMEOUT_MS, environment, input.signal, scratch)
    input.signal.throwIfAborted()
    if (result.exitCode !== 0) {
      const reason = result.exitCode === null
        ? 'did not finish within 10 minutes or was interrupted'
        : `failed with exit code ${result.exitCode}`
      const detail = outputTail(result, 500)
      throw new Error(`Gradle wrapper generation ${reason}. Existing files were preserved. Check free disk space and retry Project setup.${detail ? `\n${detail}` : ''}`)
    }
    const generated = await readFile(join(project, 'gradle/wrapper/gradle-wrapper.properties'), 'utf8')
    // --no-validate-url avoids a network request in the scratch project. Its
    // generated properties are discarded; the workspace keeps its reviewed file.
    const checked = validateAndroidGradleWrapper(generated.replace(/^validateDistributionUrl=false\r?$/mu, 'validateDistributionUrl=true'))
    if (checked.wrapper?.archiveName !== wrapper.archiveName || checked.wrapper.sha256 !== wrapper.sha256) {
      throw new Error('Generated wrapper metadata does not match the approved distribution.')
    }
    const jar = await readFile(join(project, 'gradle/wrapper/gradle-wrapper.jar'))
    if (jar.length < 4 || jar.length > 2 * 1024 * 1024 || jar.readUInt32LE(0) !== 0x04034b50) throw new Error('Gradle did not produce a valid bounded wrapper JAR.')
    for (const path of missing) {
      await input.assertApproved(); input.signal.throwIfAborted()
      const parent = dirname(join(root, path))
      if (canonicalAndroidPath(parent, 'directory', root) === null || await readFile(propertiesPath, 'utf8') !== properties || existsSync(join(root, path))) throw new Error('Wrapper files changed after review; no overwrite was allowed.')
      await copyFile(join(project, path), join(root, path), constants.COPYFILE_EXCL)
      published.push(path)
      if (path === 'gradlew' && process.platform !== 'win32') await chmod(join(root, path), 0o755)
    }
  } catch (error) {
    for (const path of published) {
      const current = await readFile(join(root, path)).catch(() => null)
      const generated = await readFile(join(scratch, 'project', path)).catch(() => null)
      if (current && generated && current.equals(generated)) await rm(join(root, path))
    }
    throw error
  } finally { await rmWithRetry(scratch) }
}
