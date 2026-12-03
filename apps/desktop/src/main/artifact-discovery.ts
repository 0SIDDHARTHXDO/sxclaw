/**
 * Provider-aware build artifact discovery (Master PRD PKG-001).
 *
 * Discovery is deliberately narrow: each supported provider declares its output ROOTS (or a
 * named output file). Nothing walks the workspace looking for likely binaries. Every path is
 * resolved inside the approved workspace, symlinks are never followed, only regular files
 * are reported, and a root that cannot be read is `inaccessible` — never "empty".
 *
 * States:
 *  - `expected`     the root exists but no completed build time is known (nothing to age it);
 *  - `discovered`   at least one file is at least as new as the build that produced it;
 *  - `stale`        files exist but all predate that build;
 *  - `missing`      the declared root does not exist;
 *  - `inaccessible` the root could not be read, or resolves outside the workspace.
 */

import { lstatSync, readdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { BuildSystem, ProjectKind } from '@openassist/environment'
import type { BuildConfiguration } from './build-plan'

export type ArtifactRootState = 'expected' | 'discovered' | 'stale' | 'missing' | 'inaccessible'

export interface ArtifactFile {
  /** Workspace-relative path with `/` separators. */
  readonly path: string
  readonly bytes: number
  readonly modifiedAt: number
}

export interface ArtifactRoot {
  /** Workspace-relative declared root. */
  readonly root: string
  readonly state: ArtifactRootState
  readonly files: readonly ArtifactFile[]
  readonly error: string | null
}

export interface ArtifactProjectResult {
  readonly projectId: string
  readonly projectLabel: string
  readonly roots: readonly ArtifactRoot[]
}

const MAX_FILES_PER_ROOT = 100
const MAX_DEPTH = 2

interface RootSpec {
  readonly path: string
  readonly kind: 'dir' | 'file'
}

const config = (configuration: BuildConfiguration): 'debug' | 'release' => configuration

const dir = (path: string): RootSpec => ({ path, kind: 'dir' })
const file = (path: string): RootSpec => ({ path, kind: 'file' })

/** Output roots declared per provider kind/build system. No wildcard, no recursion. */
export function artifactRootsFor(
  kind: ProjectKind,
  buildSystems: readonly BuildSystem[],
  configuration: BuildConfiguration
): RootSpec[] {
  const cfg = config(configuration)
  switch (kind) {
    case 'node':
      return [dir('dist'), dir('build')]
    case 'rust':
      return [dir(`target/${cfg}`)]
    case 'csharp':
      return buildSystems.includes('csc')
        ? [file('app.exe'), dir('bin')]
        : [dir(`bin/${cfg === 'release' ? 'Release' : 'Debug'}`)]
    case 'cpp':
    case 'c':
    case 'android':
      return [dir('build')]
    case 'java':
      return [dir('target'), dir('build')]
    case 'flutter':
      return [dir('build')]
    case 'go':
      return [dir('bin')]
    default:
      return []
  }
}

const normalize = (value: string): string => value.replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, '')

const isInside = (root: string, candidate: string): boolean => {
  const rel = relative(root, candidate)
  return rel.length > 0 && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)
}

interface WalkResult {
  readonly files: ArtifactFile[]
  readonly inaccessible: boolean
}

const walk = (workspaceRoot: string, realRoot: string, absolute: string, display: string, depth: number, files: ArtifactFile[]): boolean => {
  if (files.length >= MAX_FILES_PER_ROOT) return false
  let entries: string[]
  try {
    entries = readdirSync(absolute)
  } catch {
    return true
  }
  for (const entry of entries) {
    if (files.length >= MAX_FILES_PER_ROOT) break
    const child = join(absolute, entry)
    const childDisplay = `${display}/${entry}`
    let info
    try {
      info = lstatSync(child)
    } catch {
      continue
    }
    // Symlinks are never followed: a link could point outside the workspace.
    if (info.isSymbolicLink()) continue
    if (info.isDirectory() && depth < MAX_DEPTH) {
      walk(workspaceRoot, realRoot, child, childDisplay, depth + 1, files)
    } else if (info.isFile()) {
      let real: string
      try {
        real = realpathSync(child)
      } catch {
        continue
      }
      if (!isInside(realRoot, real)) continue
      files.push({ path: normalize(relative(workspaceRoot, child)), bytes: info.size, modifiedAt: info.mtimeMs })
    }
  }
  return false
}

const rootResult = (workspaceRoot: string, projectAbsolute: string, realWorkspace: string, spec: RootSpec, producedAt: number | null): ArtifactRoot => {
  const absolute = resolve(projectAbsolute, ...spec.path.split('/'))
  const rel = normalize(relative(workspaceRoot, absolute))
  if (rel.startsWith('..') || rel.length === 0) {
    return { root: spec.path, state: 'inaccessible', files: [], error: 'The declared output root is outside the workspace.' }
  }
  let info
  try {
    info = lstatSync(absolute)
  } catch {
    return { root: spec.path, state: 'missing', files: [], error: null }
  }
  if (info.isSymbolicLink()) {
    return { root: spec.path, state: 'inaccessible', files: [], error: 'The output root is a symlink and was not followed.' }
  }
  if (spec.kind === 'file') {
    if (!info.isFile()) return { root: spec.path, state: 'missing', files: [], error: null }
    let realFile: string
    try {
      realFile = realpathSync(absolute)
    } catch {
      return { root: spec.path, state: 'inaccessible', files: [], error: 'The artifact could not be resolved.' }
    }
    if (!isInside(realWorkspace, realFile)) {
      return { root: spec.path, state: 'inaccessible', files: [], error: 'The artifact resolves outside the workspace.' }
    }
    return {
      root: spec.path,
      state: producedAt === null ? 'expected' : info.mtimeMs >= producedAt ? 'discovered' : 'stale',
      files: [{ path: rel, bytes: info.size, modifiedAt: info.mtimeMs }],
      error: null
    }
  }
  if (!info.isDirectory()) return { root: spec.path, state: 'missing', files: [], error: null }
  const files: ArtifactFile[] = []
  const inaccessible = walk(workspaceRoot, realWorkspace, absolute, rel, 0, files)
  if (inaccessible) {
    return { root: spec.path, state: 'inaccessible', files, error: 'The output root could not be read.' }
  }
  if (files.length === 0) return { root: spec.path, state: 'stale', files: [], error: null }
  if (producedAt === null) return { root: spec.path, state: 'expected', files, error: null }
  const newest = Math.max(...files.map((entry) => entry.modifiedAt))
  return { root: spec.path, state: newest >= producedAt ? 'discovered' : 'stale', files, error: null }
}

/** Discover the declared outputs of one build node; `producedAt` is that node's finish time. */
export function discoverProjectArtifacts(
  workspaceRoot: string,
  project: { readonly id: string; readonly label: string; readonly root: string; readonly kind: ProjectKind; readonly buildSystems: readonly BuildSystem[] },
  configuration: BuildConfiguration,
  producedAt: number | null
): ArtifactProjectResult {
  let realWorkspace: string
  try {
    realWorkspace = realpathSync(workspaceRoot)
  } catch {
    return { projectId: project.id, projectLabel: project.label, roots: [] }
  }
  const projectAbsolute = project.root.length === 0 ? workspaceRoot : resolve(workspaceRoot, ...project.root.split('/'))
  const specs = artifactRootsFor(project.kind, project.buildSystems, configuration)
  return {
    projectId: project.id,
    projectLabel: project.label,
    roots: specs.map((spec) => rootResult(workspaceRoot, projectAbsolute, realWorkspace, spec, producedAt))
  }
}
