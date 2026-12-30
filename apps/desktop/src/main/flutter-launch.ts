import { isAbsolute, join, normalize, delimiter } from 'node:path'

// The Windows SDK includes a compiled Flutter tool. Its batch bootstrap can
// run an unrelated pub upgrade before even --version or an offline request.
// Only use the snapshot for a managed SDK with its own preloaded cache.
export function flutterInvocation(file: string, args: readonly string[], env: NodeJS.ProcessEnv): { file: string; args: string[] } {
  // The public CLI checks for a new SDK before handling even "pub get
  // --offline". Avoid that network round trip for project-local checks too.
  const offlineCheck = (args[0] === 'pub' && args[1] === 'get' && args.includes('--offline')) ||
    ((args[0] === 'test' || args[0] === 'analyze') && args.includes('--no-pub'))
  const fallback = { file, args: offlineCheck && !args.includes('--no-version-check')
    ? ['--no-version-check', '--suppress-analytics', ...args] : [...args] }
  const home = env.FLUTTER_ROOT
  if (process.platform !== 'win32' || !home || !isAbsolute(home) || env.PUB_CACHE !== join(home, '.sxclaw-pub')) return fallback
  const bin = join(home, 'bin')
  if (file === 'flutter') {
    if ((env.PATH ?? '').split(delimiter)[0]?.toLowerCase() !== bin.toLowerCase()) return fallback
  } else if (normalize(file).toLowerCase() !== join(bin, 'flutter.bat').toLowerCase()) return fallback
  return {
    file: join(bin, 'cache', 'dart-sdk', 'bin', 'dart.exe'),
    // A version freshness check can run "git fetch --tags" even during pub
    // get --offline. Keep SDK updates separate from approved project tasks.
    args: [join(bin, 'cache', 'flutter_tools.snapshot'), '--no-version-check', '--suppress-analytics', ...args]
  }
}
