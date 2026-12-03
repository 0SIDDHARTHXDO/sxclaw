/**
 * E15 "Pin for this project": the project-owned version files, and exactly what
 * writing one would contain.
 *
 * This module is deliberately pure. It chooses the file an ecosystem actually reads,
 * validates that the value is an exact version (never a range, an option, or text with
 * a newline in it) and renders the COMPLETE next file content. The filesystem write
 * itself belongs to the Environment Service, which adds the trusted-workspace guard,
 * the re-read/stale check and the explicit confirmation token.
 *
 * The rule this file enforces is E15's "never silently": there is no render path that
 * returns only a version string. Every plan carries the whole current text and the
 * whole next text, so the confirmation can show the overwrite before it happens.
 */

import { envPinToolSchema, type EnvPinTool } from '@openassist/shared-contracts'

/**
 * The version file each pinnable ecosystem reads, most-preferred first.
 *
 * Node: `.nvmrc` is the convention nvm/fnm read; `.node-version` is the fallback and
 * wins when a project already uses it (writing a second pin file would make two
 * sources of truth). Rust: rustup reads `rust-toolchain.toml`, with the legacy
 * `rust-toolchain` file as the fallback. Python/Ruby: pyenv/rbenv read the dotfiles.
 * .NET: `global.json` is the SDK pin (a JSON write, handled structurally below).
 */
const VERSION_FILES: Readonly<Record<EnvPinTool, readonly string[]>> = {
  node: ['.nvmrc', '.node-version'],
  python: ['.python-version'],
  rust: ['rust-toolchain.toml', 'rust-toolchain'],
  dotnet: ['global.json'],
  ruby: ['.ruby-version']
}

/** The file candidates for a tool, in preference order. */
export function versionFileCandidates(tool: EnvPinTool): readonly string[] {
  return VERSION_FILES[tool]
}

/**
 * Pick the file to write: an existing pin file wins over creating a new one, so a
 * project that already pinned with `.node-version` is updated in place rather than
 * handed a second, conflicting `.nvmrc`.
 */
export function chooseVersionFile(tool: EnvPinTool, exists: (file: string) => boolean): string {
  const candidates = VERSION_FILES[tool]
  const existing = candidates.find((file) => exists(file))
  const chosen = existing ?? candidates[0]
  if (chosen === undefined) throw new Error(`No version file is defined for ${tool}.`)
  return chosen
}

/**
 * An exact version: `22`, `22.11.0`, `3.13.1`, `1.79.0`, `8.0.204`, optionally with a
 * pre-release/build suffix (`1.80.0-nightly`). Ranges (`>=20`), channels (`lts/*`),
 * paths and anything containing whitespace/newlines are rejected: a pin must state one
 * version, and a newline would let a value escape its file.
 */
const EXACT_VERSION = /^\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/

export function isExactVersion(version: string): boolean {
  return version.length > 0 && version.length <= 60 && EXACT_VERSION.test(version)
}

export type VersionFileRender =
  | { readonly ok: true; readonly content: string }
  | { readonly ok: false; readonly code: 'E-PIN-FORMAT' | 'E-PIN-UNSUPPORTED'; readonly message: string }

const fail = (code: 'E-PIN-FORMAT' | 'E-PIN-UNSUPPORTED', message: string): VersionFileRender => ({
  ok: false,
  code,
  message
})

/** A single-value dotfile must not silently discard a multi-line pin list. */
const singleLineContent = (currentContent: string | null): string | null => {
  if (currentContent === null) return null
  const meaningful = currentContent.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0)
  return meaningful.length > 1 ? meaningful.join('\n') : null
}

/** Detect the file's dominant line ending so a one-line edit does not rewrite every line. */
const lineEnding = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n')

/** `global.json` is JSON; refuse a file whose comments/format we cannot preserve. */
const renderGlobalJson = (version: string, currentContent: string | null): VersionFileRender => {
  if (currentContent === null || currentContent.trim().length === 0) {
    return { ok: true, content: `${JSON.stringify({ sdk: { version } }, null, 2)}\n` }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(currentContent)
  } catch {
    return fail(
      'E-PIN-FORMAT',
      'global.json is not plain JSON (it may contain comments). Edit it manually so its formatting and comments are preserved.'
    )
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return fail('E-PIN-FORMAT', 'global.json does not contain a JSON object, so the SDK version cannot be updated safely.')
  }
  const document = parsed as Record<string, unknown>
  const existingSdk = document.sdk
  const sdk =
    typeof existingSdk === 'object' && existingSdk !== null && !Array.isArray(existingSdk)
      ? (existingSdk as Record<string, unknown>)
      : {}
  // Mutating the existing key keeps the rest of the document and its key order intact.
  sdk.version = version
  document.sdk = sdk
  return { ok: true, content: `${JSON.stringify(document, null, 2)}\n` }
}

/**
 * `rust-toolchain.toml` may carry components/targets next to the channel. Replace only
 * the channel value, insert the channel after `[toolchain]` when it is absent, and
 * leave every other line untouched.
 */
const renderRustToolchainToml = (version: string, currentContent: string | null): VersionFileRender => {
  const channelLine = `channel = "${version}"`
  if (currentContent === null || currentContent.trim().length === 0) {
    return { ok: true, content: `[toolchain]\n${channelLine}\n` }
  }
  const eol = lineEnding(currentContent)
  const lines = currentContent.split(/\r?\n/)
  const channelIndex = lines.findIndex((line) => /^\s*channel\s*=/.test(line))
  if (channelIndex !== -1) {
    lines[channelIndex] = channelLine
    return { ok: true, content: lines.join(eol) }
  }
  const sectionIndex = lines.findIndex((line) => /^\s*\[toolchain\]\s*$/.test(line))
  if (sectionIndex !== -1) {
    lines.splice(sectionIndex + 1, 0, channelLine)
    return { ok: true, content: lines.join(eol) }
  }
  return { ok: true, content: `[toolchain]${eol}${channelLine}${eol}${currentContent}` }
}

/**
 * Render the complete next content for one version file.
 *
 * `file` is validated against the tool's own candidate list, so agreement between the
 * renderer plan and the writer cannot be used to write an arbitrary path.
 */
export function renderVersionFile(input: {
  readonly tool: EnvPinTool
  readonly file: string
  readonly version: string
  readonly currentContent: string | null
}): VersionFileRender {
  const parsedTool = envPinToolSchema.safeParse(input.tool)
  if (!parsedTool.success) return fail('E-PIN-UNSUPPORTED', `Pinning is not supported for ${String(input.tool)}.`)
  const tool = parsedTool.data
  if (!versionFileCandidates(tool).includes(input.file)) {
    return fail('E-PIN-UNSUPPORTED', `${input.file} is not a version file for ${tool}.`)
  }
  if (!isExactVersion(input.version)) {
    return fail(
      'E-PIN-FORMAT',
      'A pin must be one exact version (for example 22.11.0). Ranges, channels and whitespace cannot be written to a version file.'
    )
  }

  if (tool === 'dotnet') return renderGlobalJson(input.version, input.currentContent)
  if (tool === 'rust' && input.file === 'rust-toolchain.toml') {
    return renderRustToolchainToml(input.version, input.currentContent)
  }

  const multiLine = singleLineContent(input.currentContent)
  if (multiLine !== null) {
    return fail(
      'E-PIN-FORMAT',
      `${input.file} lists more than one version (${multiLine.replace(/\n/g, ', ')}). SXCLAW will not discard that list; edit the file manually.`
    )
  }
  return { ok: true, content: `${input.version}\n` }
}
