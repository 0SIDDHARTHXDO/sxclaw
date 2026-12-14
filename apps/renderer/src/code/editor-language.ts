/**
 * Pure path→language mapping for the Monaco host.
 *
 * Deliberately dependency-free so it is unit-testable in the node test
 * environment. Monaco bundles grammars for all of these ids; when an id is
 * absent from the grammar set the editor falls back to plaintext, which is
 * the honest default.
 */

const EXTENSION_LANGUAGE: Readonly<Record<string, string>> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  ipynb: 'json',
  jsonc: 'json',
  json5: 'json',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  html: 'html',
  htm: 'html',
  md: 'markdown',
  markdown: 'markdown',
  py: 'python',
  pyi: 'python',
  rb: 'ruby',
  rs: 'rust',
  go: 'go',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  rc: 'cpp', rc2: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  cs: 'csharp',
  fs: 'fsharp',
  swift: 'swift',
  kt: 'kotlin',
  kts: 'kotlin',
  php: 'php',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  bat: 'bat',
  cmd: 'bat',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  cfg: 'ini',
  xml: 'xml', manifest: 'xml', config: 'xml', vcxproj: 'xml', filters: 'xml', user: 'xml',
  nuspec: 'xml', publishproj: 'xml', appxmanifest: 'xml', gradle: 'groovy',
  sql: 'sql',
  graphql: 'graphql',
  gql: 'graphql',
  dart: 'dart',
  lua: 'lua',
  proto: 'proto',
  cmake: 'cmake',
  mk: 'makefile',
  csproj: 'xml', fsproj: 'xml', vbproj: 'xml', props: 'xml', targets: 'xml', slnx: 'xml',
  axaml: 'xml', xaml: 'xml', resx: 'xml', plist: 'xml', svg: 'xml',
  hxx: 'cpp', inl: 'cpp', ipp: 'cpp', csx: 'csharp', fsx: 'fsharp', fsi: 'fsharp',
  mdx: 'mdx', r: 'r', scala: 'scala', sc: 'scala', pl: 'perl', pm: 'perl',
  jl: 'julia', ex: 'elixir', exs: 'elixir', sol: 'sol', tf: 'hcl', tfvars: 'hcl',
  psd1: 'powershell', psm1: 'powershell', wgsl: 'wgsl', vb: 'vb', razor: 'razor',
  cshtml: 'razor', twig: 'twig', pug: 'pug', hbs: 'handlebars'
}

const SECRET_SUFFIXES = ['.pem', '.key', '.p12', '.pfx', '.keystore']

/** Key material is never content-sniffed; it always renders plaintext. */
export function isSecretPath(path: string): boolean {
  const name = path.split('/').pop()?.toLowerCase() ?? ''
  return SECRET_SUFFIXES.some((suffix) => name.endsWith(suffix))
}


/**
 * A25: file associations contributed by enabled Tier 2 extensions. Kept in a mutable
 * layer over the static table so a language pack's `.foo` association is detected
 * immediately, and disabling the extension removes it again without a restart.
 */
const CONTRIBUTED_EXTENSION_LANGUAGE = new Map<string, string>()

export function setContributedLanguageExtensions(
  entries: ReadonlyArray<{ readonly languageId: string; readonly extensions: readonly string[] }>
): void {
  CONTRIBUTED_EXTENSION_LANGUAGE.clear()
  for (const entry of entries) {
    const languageId = entry.languageId.trim().toLowerCase()
    if (!/^[a-z0-9][a-z0-9._-]*$/u.test(languageId)) continue
    for (const raw of entry.extensions) {
      const extension = raw.replace(/^\./u, '').trim().toLowerCase()
      if (/^[a-z0-9][a-z0-9._+-]*$/u.test(extension)) CONTRIBUTED_EXTENSION_LANGUAGE.set(extension, languageId)
    }
  }
}

/** The ids Monaco ships itself; extension configurations never overwrite these. */
export const BUILTIN_LANGUAGE_IDS: ReadonlySet<string> = new Set([
  ...Object.values(EXTENSION_LANGUAGE),
  'dockerfile',
  'makefile'
])

/** Workspace-relative POSIX path → Monaco language id (or 'plaintext'). */
export function languageIdForPath(path: string): string {
  const name = path.split('/').pop()?.toLowerCase() ?? ''
  if (name === 'dockerfile') return 'dockerfile'
  if (name === 'makefile' || name === 'gnumakefile') return 'makefile'
  if (name === 'cmakelists.txt') return 'cmake'
  if (isSecretPath(path)) return 'plaintext'
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return 'plaintext'
  const extension = name.slice(dot + 1)
  return CONTRIBUTED_EXTENSION_LANGUAGE.get(extension) ?? EXTENSION_LANGUAGE[extension] ?? 'plaintext'
}
