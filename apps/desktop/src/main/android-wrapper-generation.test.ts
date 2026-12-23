import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateAndroidWrapperFiles } from './android-wrapper-generation'
import { spawnTool } from './android-process'

vi.mock('./android-process', async importOriginal => ({
  ...await importOriginal<typeof import('./android-process')>(), spawnTool: vi.fn()
}))
vi.mock('./android-gradle', () => ({
  canonicalAndroidPath: (path: string) => path,
  validateAndroidGradleWrapper: () => ({ wrapper: { version: '8.9', sha256: 'a'.repeat(64), archiveName: 'gradle-8.9-bin.zip' } }),
  verifyAndroidGradleDistribution: async () => ({ launcher: '/verified/gradle-launcher.jar' })
}))
vi.mock('./android-toolchain', () => ({ readJdkRelease: (home: string) => ({ home, javaPath: '/approved/java' }) }))
const roots: string[] = []
afterEach(async () => { vi.clearAllMocks(); for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

describe('isolated Gradle wrapper generation orchestration', () => {
  it.each([
    [null, 'did not finish within 10 minutes'],
    [1, 'failed with exit code 1']
  ] as const)('reports generation failures without publishing partial files (exit %s)', async (exitCode, message) => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-wrapper-test-'))
    roots.push(root)
    const projectRoot = join(root, 'project')
    await mkdir(join(projectRoot, 'gradle/wrapper'), { recursive: true })
    const properties = join(projectRoot, 'gradle/wrapper/gradle-wrapper.properties')
    await writeFile(properties, 'approved')
    vi.mocked(spawnTool).mockResolvedValueOnce({ stdout: '', stderr: 'Gradle diagnostic', exitCode })
    const run = generateAndroidWrapperFiles({
      projectRoot, gradleHome: '/verified/gradle', archive: '/verified/archive.zip', javaHome: '/approved/jdk',
      scratchRoot: root, assertApproved: async () => {}, signal: new AbortController().signal
    })
    await expect(run).rejects.toThrow(message)
    await expect(run).rejects.toThrow('Gradle diagnostic')
    expect(vi.mocked(spawnTool).mock.calls[0]?.[2]).toBe(600_000)
    expect(await readFile(properties, 'utf8')).toBe('approved')
    await expect(readFile(join(projectRoot, 'gradlew.bat'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it('runs only the scratch project and preserves existing wrapper scripts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-wrapper-test-')); roots.push(root)
    const projectRoot = join(root, 'user-project'); await mkdir(join(projectRoot, 'gradle/wrapper'), { recursive: true })
    await writeFile(join(projectRoot, 'gradle/wrapper/gradle-wrapper.properties'), 'original properties')
    await writeFile(join(projectRoot, 'gradlew'), 'custom script remains untouched')
    vi.mocked(spawnTool).mockImplementation(async (_file, args, _timeout, _env, _signal, cwd) => {
      const scratchProject = args[args.indexOf('-p') + 1]!
      expect(args).toEqual(expect.arrayContaining(['--offline', '--no-daemon', '--max-workers=2']))
      expect(scratchProject).not.toBe(projectRoot)
      expect(cwd).not.toBe(projectRoot)
      expect(await readFile(join(scratchProject, 'build.gradle'), 'utf8')).toBe('')
      await mkdir(join(scratchProject, 'gradle/wrapper'), { recursive: true })
      await writeFile(join(scratchProject, 'gradle/wrapper/gradle-wrapper.properties'), 'generated properties')
      await writeFile(join(scratchProject, 'gradle/wrapper/gradle-wrapper.jar'), Buffer.from([0x50, 0x4b, 0x03, 0x04]))
      await writeFile(join(scratchProject, 'gradlew.bat'), 'generated batch wrapper')
      return { stdout: 'BUILD SUCCESSFUL', stderr: '', exitCode: 0 }
    })
    await generateAndroidWrapperFiles({ projectRoot, gradleHome: '/verified/gradle', archive: '/verified/archive.zip', javaHome: '/approved/jdk', scratchRoot: root, assertApproved: async () => {}, signal: new AbortController().signal })
    expect(await readFile(join(projectRoot, 'gradlew'), 'utf8')).toBe('custom script remains untouched')
    expect(await readFile(join(projectRoot, 'gradlew.bat'), 'utf8')).toBe('generated batch wrapper')
    expect(await readFile(join(projectRoot, 'gradle/wrapper/gradle-wrapper.properties'), 'utf8')).toBe('original properties')
  })
})
