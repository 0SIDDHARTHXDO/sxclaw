/**
 * Shared process helpers for the Code section's main-process services.
 *
 * Both the terminal service (interactive PTYs) and the task service
 * (managed runs) must never hand provider secrets to a child, and must be
 * able to kill a process tree — not just the shell — or a timed-out run
 * leaves its children holding pipes forever. One implementation, two users.
 */

import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { stripSensitiveEnvKeys } from '@openassist/shared-contracts'

/**
 * Provider-key-shaped variables never enter a spawned shell's environment.
 *
 * The rule itself lives in `@openassist/shared-contracts`, so the desktop spawn helper, the
 * Env Composer and the probe engine enforce the SAME list. A private copy of a security
 * rule is a rule that eventually disagrees with the others.
 */
export const sanitiseEnv = (env: NodeJS.ProcessEnv): Record<string, string> => {
  const cleaned: Record<string, string> = stripSensitiveEnvKeys(env)
  cleaned.TERM = 'xterm-256color'
  cleaned.COLORTERM = 'truecolor'
  return cleaned
}

/**
 * Kills a process AND its children. On Windows `child.kill()` only ends the
 * shell, leaving grandchildren (a nested powershell, a dev server) alive and
 * holding the pipes — which would keep `close` from ever firing. taskkill
 * /T /F terminates the whole tree, as an argv vector (never a shell string).
 */
export const killProcessTree = (pid: number): void => {
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true })
      killer.on('error', () => undefined)
      killer.unref()
    } catch {
      // The process is already gone; that is the goal state.
    }
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
  }
}

/** Awaitable task-runner cleanup. Existing PTY callers retain the force-kill
 * helper above. POSIX callers MUST spawn detached to own a process group.
 * A resolved request is not itself evidence of child exit: callers must also
 * await the child's close event before publishing a terminal lifecycle state. */
export const terminateProcessTree = async (pid: number): Promise<void> => {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('A positive child PID is required.')
  if (process.platform === 'win32') {
    await new Promise<void>((resolve, reject) => {
      const killer = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true, env: sanitiseEnv(process.env), stdio: 'ignore'
        })
      killer.once('error', reject)
      killer.once('close', (code) => {
        if (code === 0) { resolve(); return }
        // taskkill may race a natural exit. Do not assume all nonzero results
        // mean success while the original process is demonstrably still alive.
        try { process.kill(pid, 0) } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') { resolve(); return }
        }
        reject(new Error('Process tree termination could not be confirmed.'))
      })
    })
    return
  }
  const signalGroup = (signal: NodeJS.Signals | 0): boolean => {
    try { process.kill(-pid, signal); return true } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
      throw error
    }
  }
  if (!signalGroup('SIGTERM')) return
  const deadline = Date.now() + 3_000
  while (Date.now() < deadline) {
    if (!signalGroup(0)) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  signalGroup('SIGKILL')
}
