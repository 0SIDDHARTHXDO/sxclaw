import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'

const exec = promisify(execFile)
export async function localGit(root: string, args: string[], signal?: AbortSignal): Promise<string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)))
  // check-ignore expects pathnames and rejects pathspec magic, including "literal".
  // Team validates each pathname and supplies it after --.
  const pathspecFlags = args[0] === 'check-ignore' ? [] : ['--literal-pathspecs']
  const { stdout } = await exec('git', ['-C', root, '--no-pager', '--no-optional-locks', '--no-replace-objects',
    ...pathspecFlags, '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
    '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], {
    windowsHide: true, timeout: 15_000, maxBuffer: 512_000, signal, encoding: 'utf8',
    env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' }
  })
  return stdout
}

export async function ensureRepository(root: string, signal: AbortSignal) {
  const top = (await localGit(root, ['rev-parse', '--show-toplevel'], signal)).trim()
  if (!top || resolve(await realpath(top)) !== resolve(await realpath(root))) throw new Error('Open the Git repository root to use worktrees.')
}

export async function recentChanges(root: string, path: string, signal: AbortSignal) {
  try {
    await ensureRepository(root, signal)
    const result = await localGit(root, ['log', '-5', '--no-show-signature', '--no-ext-diff', '--no-textconv', '--no-renames', '--format=%h %cs', '--', path], signal)
    return result.split(/\r?\n/).filter(line => /^[a-f0-9]{4,64} \d{4}-\d\d-\d\d$/.test(line))
  } catch { signal.throwIfAborted(); return [] }
}
