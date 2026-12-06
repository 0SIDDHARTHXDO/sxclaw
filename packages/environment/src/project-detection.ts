/**
 * Adaptive-IDE foundation: multi-language PROJECT DETECTION.
 *
 * Scans a workspace (root + up to two nested project directories) for the manifests
 * that identify a project type, and returns descriptors with the build systems and
 * the capabilities that project type can genuinely offer in SXCLAW. It reads files
 * only — nothing is executed — and the result is honest: a C++ folder with a
 * CMakeLists.txt is detected as a CMake project even when no compiler is installed;
 * whether it can BUILD is decided later by probe-backed toolchain health, not here.
 */

import { existsSync, readFileSync, readdirSync, statSync, lstatSync } from 'node:fs'
import { join } from 'node:path'

export type ProjectKind =
  | 'node'
  | 'python'
  | 'csharp'
  | 'java'
  | 'android'
  | 'flutter'
  | 'dart'
  | 'cpp'
  | 'c'
  | 'go'
  | 'rust'
  | 'php'
  | 'ruby'
  | 'web'

export type BuildSystem =
  | 'npm'
  | 'yarn'
  | 'pnpm'
  | 'bun'
  | 'pip'
  | 'poetry'
  | 'uv'
  | 'pipenv'
  | 'dotnet'
  | 'gradle'
  | 'maven'
  | 'cmake'
  | 'make'
  | 'cargo'
  | 'go'
  | 'composer'
  | 'bundler'
  | 'pub'
  | 'csc'
  | 'msbuild'

export interface ProjectCapabilities {
  readonly build: boolean
  readonly run: boolean
  readonly test: boolean
  /** Only where a supported debug adapter exists (Node, Python today). */
  readonly debug: boolean
}

export interface ProjectDescriptor {
  readonly kind: ProjectKind
  /** Workspace-relative directory ('' = the workspace root itself). */
  readonly root: string
  readonly name: string
  /** Workspace-relative manifest paths that identified this project. */
  readonly manifests: readonly string[]
  readonly buildSystems: readonly BuildSystem[]
  readonly capabilities: ProjectCapabilities
}

export interface ProjectDetectionResult {
  readonly projects: readonly ProjectDescriptor[]
  /** Monaco-style language ids this workspace contains. */
  readonly languages: readonly string[]
}

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', 'out', 'bin', 'obj',
  '.venv', 'venv', 'vendor', '.next', '.nuxt', 'coverage', '__pycache__'
])
const MAX_PROJECTS = 24
const MAX_SCAN_DEPTH = 2
const MAX_TEXT_READ = 128 * 1024

const kindLanguages: Record<ProjectKind, readonly string[]> = {
  node: ['javascript', 'typescript', 'json', 'css', 'html'],
  python: ['python'],
  csharp: ['csharp'],
  java: ['java'],
  android: ['java', 'kotlin', 'xml'],
  flutter: ['dart'],
  dart: ['dart'],
  cpp: ['cpp', 'c'],
  c: ['c'],
  go: ['go'],
  rust: ['rust'],
  php: ['php'],
  ruby: ['ruby'],
  web: ['html', 'css', 'javascript']
}

/** Static capability ceiling per project type (probe health decides actual use). */
const kindCapabilities: Record<ProjectKind, ProjectCapabilities> = {
  node: { build: true, run: true, test: true, debug: true },
  python: { build: false, run: true, test: true, debug: true },
  csharp: { build: true, run: true, test: true, debug: false },
  java: { build: true, run: true, test: true, debug: false },
  android: { build: true, run: true, test: true, debug: false },
  flutter: { build: true, run: true, test: true, debug: false },
  dart: { build: false, run: false, test: false, debug: false },
  cpp: { build: true, run: true, test: true, debug: false },
  c: { build: true, run: true, test: false, debug: false },
  go: { build: true, run: true, test: true, debug: false },
  rust: { build: true, run: true, test: true, debug: false },
  php: { build: false, run: true, test: false, debug: false },
  ruby: { build: false, run: true, test: false, debug: false },
  web: { build: false, run: false, test: false, debug: false }
}

const readText = (path: string): string => {
  try {
    if (lstatSync(path).isSymbolicLink() || statSync(path).size > MAX_TEXT_READ) return ''
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

const entriesOf = (dir: string): string[] => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

const isFile = (path: string): boolean => {
  try {
    return !lstatSync(path).isSymbolicLink() && statSync(path).isFile()
  } catch {
    return false
  }
}

const countSources = (dir: string, extensions: readonly string[], depth = 1): number => {
  if (depth < 0) return 0
  let count = 0
  for (const entry of entriesOf(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const path = join(dir, entry)
    let stat
    try {
      if (lstatSync(path).isSymbolicLink()) continue
      stat = statSync(path)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      count += countSources(path, extensions, depth - 1)
    } else if (extensions.some((extension) => entry.toLowerCase().endsWith(extension))) {
      count += 1
    }
  }
  return count
}

const nodeBuildSystem = (dir: string, entries: readonly string[]): BuildSystem => {
  if (entries.includes('pnpm-lock.yaml')) return 'pnpm'
  if (entries.includes('pnpm-workspace.yaml')) return 'pnpm'
  if (entries.includes('yarn.lock')) return 'yarn'
  if (entries.includes('bun.lockb') || entries.includes('bun.lock')) return 'bun'
  const pkg = readText(join(dir, 'package.json'))
  if (pkg.includes('"packageManager": "pnpm')) return 'pnpm'
  if (pkg.includes('"packageManager": "yarn')) return 'yarn'
  if (pkg.includes('"packageManager": "bun')) return 'bun'
  return 'npm'
}

const pythonBuildSystem = (dir: string, entries: readonly string[]): BuildSystem => {
  if (entries.includes('uv.lock')) return 'uv'
  if (entries.includes('poetry.lock')) return 'poetry'
  if (entries.includes('Pipfile')) return 'pipenv'
  const pyproject = entries.includes('pyproject.toml') ? readText(join(dir, 'pyproject.toml')) : ''
  if (pyproject.includes('[tool.poetry]')) return 'poetry'
  return 'pip'
}

const detectInDirectory = (dir: string, relative: string): ProjectDescriptor[] => {
  const entries = entriesOf(dir)
  if (entries.length === 0) return []
  const files = entries.filter((entry) => isFile(join(dir, entry)))
  const projects: ProjectDescriptor[] = []
  const push = (kind: ProjectKind, manifests: string[], buildSystems: BuildSystem[]): void => {
    projects.push({
      kind,
      root: relative,
      name: relative.length === 0 ? 'workspace' : relative.split('/').pop() ?? relative,
      manifests: manifests.slice(0, 40),
      buildSystems,
      capabilities: kindCapabilities[kind]
    })
  }

  const settingsGradle = ['settings.gradle', 'settings.gradle.kts'].find(file => files.includes(file))
  const gradleFiles = ['build.gradle', 'build.gradle.kts'].filter(file => files.includes(file))
  const gradleText = [settingsGradle, ...gradleFiles].filter((file): file is string => file !== undefined).map(file => readText(join(dir, file))).join('\n')
  const hasAndroidManifest = files.includes('AndroidManifest.xml') || isFile(join(dir, 'app', 'src', 'main', 'AndroidManifest.xml')) || isFile(join(dir, 'src', 'main', 'AndroidManifest.xml'))
  const androidPlugin = /com\.android\.(?:application|library)|libs\.plugins\.android\.(?:application|library)/u
  const android = (settingsGradle !== undefined || gradleFiles.length > 0) && (androidPlugin.test(gradleText) || hasAndroidManifest ||
    entries.some(entry => !SKIP_DIRS.has(entry) && !entry.startsWith('.') && (() => {
      try { if (!lstatSync(join(dir, entry)).isDirectory()) return false } catch { return false }
      return ['build.gradle', 'build.gradle.kts'].some(name => androidPlugin.test(readText(join(dir, entry, name))))
    })()))
  if (android) push('android', [...(settingsGradle ? [settingsGradle] : []), ...gradleFiles], ['gradle'])
  else {
    if (files.includes('pom.xml')) push('java', ['pom.xml'], ['maven'])
    if (gradleFiles.length > 0) push('java', gradleFiles, ['gradle'])
  }
  if (files.includes('pubspec.yaml')) {
    push(/(^|\n)\s*flutter\s*:/u.test(readText(join(dir, 'pubspec.yaml'))) ? 'flutter' : 'dart', ['pubspec.yaml'], ['pub'])
  }
  const solutions = files.filter(file => /\.slnx?$/iu.test(file))
  const csharp = files.filter(file => /\.csproj$/iu.test(file))
  const native = files.filter(file => /\.vcxproj$/iu.test(file))
  const solutionText = solutions.map(file => readText(join(dir, file))).join('\n')
  const nativeSolution = /\.vcxproj["']/iu.test(solutionText)
  const managedSolution = /\.(cs|fs|vb)proj["']/iu.test(solutionText)
  const legacy = csharp.some(file => /<TargetFrameworkVersion>\s*v[1-4]\./iu.test(readText(join(dir, file))))
  if (native.length || nativeSolution) push('cpp', nativeSolution ? [...solutions, ...native] : native, ['msbuild'])
  if (csharp.length || (solutions.length && (!nativeSolution || managedSolution))) {
    push('csharp', solutions.length && (legacy || nativeSolution) ? [...solutions, ...csharp] : solutions.length ? solutions : csharp, [legacy || nativeSolution ? 'msbuild' : 'dotnet'])
  } else if (files.some(file => file.endsWith('.cs'))) push('csharp', [], ['csc'])
  if (files.includes('CMakeLists.txt')) {
    const cOnly = countSources(dir, ['.c']) > 0 && countSources(dir, ['.cpp', '.cc', '.cxx', '.hpp']) === 0
    push(cOnly ? 'c' : 'cpp', ['CMakeLists.txt'], ['cmake'])
  } else if (files.some(file => ['Makefile', 'makefile', 'GNUmakefile'].includes(file))) {
    const cpp = countSources(dir, ['.cpp', '.cc', '.cxx', '.hpp', '.h'], 2)
    const c = countSources(dir, ['.c'], 2)
    push(cpp >= c && cpp > 0 ? 'cpp' : c > 0 ? 'c' : 'cpp', files.filter(file => ['Makefile', 'makefile', 'GNUmakefile'].includes(file)), ['make'])
  }
  if (files.includes('Cargo.toml')) push('rust', ['Cargo.toml'], ['cargo'])
  if (files.includes('go.mod')) push('go', ['go.mod'], ['go'])
  if (files.includes('composer.json')) push('php', ['composer.json'], ['composer'])
  if (files.some(file => file === 'Gemfile' || file.endsWith('.gemspec'))) push('ruby', files.filter(file => file === 'Gemfile' || file.endsWith('.gemspec')), ['bundler'])
  if (files.includes('package.json')) push('node', ['package.json'], [nodeBuildSystem(dir, entries)])
  const pythonManifests = ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'].filter(file => files.includes(file))
  if (pythonManifests.length) push('python', pythonManifests, [pythonBuildSystem(dir, files)])
  else if (files.some(file => file.endsWith('.py'))) push('python', [], [])
  if (files.includes('index.html') && !files.includes('package.json')) push('web', ['index.html'], [])
  if (!android && !projects.some(project => project.kind === 'java') && files.some(file => /\.(?:java|kt)$/u.test(file))) push('java', [], [])

  if (projects.length === 0) {
    const sourceKinds: readonly [ProjectKind, RegExp][] = [
      ['cpp', /\.(cpp|cc|cxx)$/iu], ['c', /\.c$/iu], ['node', /\.(?:[cm]?[jt]s|[jt]sx)$/iu],
      ['web', /\.(?:html?|css)$/iu], ['go', /\.go$/iu], ['rust', /\.rs$/iu],
      ['php', /\.php$/iu], ['ruby', /\.rb$/iu], ['dart', /\.dart$/iu]
    ]
    for (const [kind, pattern] of sourceKinds) {
      if (files.some(file => pattern.test(file))) push(kind, [], [])
    }
  }
  return projects
}

/** Detect every project in a workspace. Reads only; never executes anything. */
export function detectProjects(workspaceRoot: string): ProjectDetectionResult {
  const projects: ProjectDescriptor[] = []
  const seen = new Set<string>()

  const visit = (dir: string, relative: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH || projects.length >= MAX_PROJECTS) return
    for (const project of detectInDirectory(dir, relative)) {
      if (!project.manifests.length && projects.some(parent =>
        parent.manifests.length && (parent.root === '' || relative.startsWith(parent.root + '/')) &&
        (parent.kind === project.kind || (parent.kind === 'cpp' && project.kind === 'c') ||
          (parent.kind === 'flutter' && project.kind === 'dart')))) continue
      if (project.kind === 'csharp' && project.buildSystems.includes('csc') &&
          projects.some(parent => parent.kind === 'csharp' && (parent.buildSystems.includes('dotnet') || parent.buildSystems.includes('msbuild')) &&
            (parent.root === '' || relative.startsWith(parent.root + '/')))) continue
      const key = `${project.kind}@${project.root}`
      if (seen.has(key)) continue
      seen.add(key)
      projects.push(project)
    }
    if (depth === MAX_SCAN_DEPTH) return
    for (const entry of entriesOf(dir)) {
      if (SKIP_DIRS.has(entry) || entry.startsWith('.')) continue
      const path = join(dir, entry)
      try {
        if (lstatSync(path).isSymbolicLink() || !statSync(path).isDirectory()) continue
      } catch {
        continue
      }
      visit(path, relative.length === 0 ? entry : `${relative}/${entry}`, depth + 1)
    }
  }

  visit(workspaceRoot, '', 0)

  const languages = new Set<string>()
  for (const project of projects) {
    for (const language of kindLanguages[project.kind]) languages.add(language)
  }
  return {
    projects: projects.slice(0, MAX_PROJECTS),
    languages: [...languages].sort()
  }
}
