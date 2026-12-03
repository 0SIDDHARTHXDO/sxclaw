/**
 * Project-scoped toolchains.
 *
 * A C# workspace does not need Rust, PHP or Flutter on screen, and an Android
 * project needs the JDK *and* its own SDK/Gradle row while a Dart project needs
 * the Flutter SDK. Showing all eleven ecosystems in every project was noise:
 * the list answered "what can this app install" instead of "what does THIS
 * folder need to build".
 *
 * The mapping is deliberately mechanical — a project kind from the real
 * `detectProjects` scan to the toolchain ids the Environments surface owns — so
 * a new project kind cannot silently lose its toolchain, and a language is
 * never claimed to be needed by a folder that cannot use it.
 */

import type { CodeProjectDescriptor, LanguageId } from '@openassist/shared-contracts'

export type ProjectKind = CodeProjectDescriptor['kind']

/**
 * Build tools each project kind genuinely needs. `cmake` rides along with C/C++
 * because the single-file runner and the build tasks both use it; Android and
 * Flutter need the JDK even though neither is a plain Java project.
 */
export const KIND_LANGUAGES: Readonly<Record<ProjectKind, readonly LanguageId[]>> = {
  node: ['node'],
  python: ['python'],
  csharp: ['dotnet'],
  cpp: ['cpp', 'cmake'],
  c: ['cpp', 'cmake'],
  java: ['java'],
  android: ['java'],
  flutter: ['flutter', 'java'],
  dart: ['flutter'],
  go: ['go'],
  rust: ['rust'],
  php: ['php'],
  ruby: ['ruby'],
  web: ['node']
}

const ORDER: readonly LanguageId[] = [
  'node', 'python', 'dotnet', 'cpp', 'cmake', 'java', 'flutter', 'go', 'rust', 'php', 'ruby'
]

/** The toolchains these project kinds need, in a stable display order. */
export function languagesForKinds(kinds: readonly ProjectKind[]): readonly LanguageId[] {
  const needed = new Set<LanguageId>()
  for (const kind of kinds) {
    for (const id of KIND_LANGUAGES[kind] ?? []) needed.add(id)
  }
  return ORDER.filter((id) => needed.has(id))
}

export interface ScopedLanguages<T> {
  /** Rows that belong to the active project. */
  readonly needed: readonly T[]
  /** Everything else — shown only when the user asks for the full catalogue. */
  readonly other: readonly T[]
  /** True when a workspace exists, so "this project" is a real scope. */
  readonly scoped: boolean
}

/**
 * Split a full language list into "this project" and "everything else".
 * With no detected project (empty folder, or no workspace open) nothing is
 * hidden: the full catalogue is still the honest answer.
 */
export function scopeLanguages<T extends { readonly id: LanguageId }>(
  languages: readonly T[],
  kinds: readonly ProjectKind[],
  hasWorkspace: boolean
): ScopedLanguages<T> {
  const neededIds = new Set(languagesForKinds(kinds))
  if (!hasWorkspace || neededIds.size === 0) {
    return { needed: languages, other: [], scoped: false }
  }
  return {
    needed: languages.filter((language) => neededIds.has(language.id)),
    other: languages.filter((language) => !neededIds.has(language.id)),
    scoped: true
  }
}
