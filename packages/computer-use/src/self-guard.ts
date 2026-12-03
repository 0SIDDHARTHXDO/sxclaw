/**
 * Self-modification guard.
 *
 * §47 requires: "The agent cannot modify its own orchestrator, policy engine,
 * permission logic, or tool registry — enforced by filesystem permissions,
 * verified by a negative test."
 *
 * THE THREAT. The engine can write files and run commands. Nothing about that
 * is inherently safe, because the thing being modified and the thing doing the
 * modifying are the same program. An agent that can edit `policy.ts` can raise
 * its own autonomy; one that can edit `safety.ts` can delete the checks that
 * would have stopped it; one that can edit `orchestrator.ts` can simply skip
 * the gate. No amount of internal care prevents this — the guard has to be
 * outside the code it guards.
 *
 * TWO LAYERS, and the order matters:
 *
 *   1. A PATH DENY-LIST, checked before any write. This is the layer that runs
 *      on every machine regardless of how the app was installed, and it is the
 *      one this module implements. It is a convention enforced in code, so it
 *      is only as strong as the code path — which is exactly why it is not
 *      claimed as the enforcement mechanism.
 *
 *   2. FILESYSTEM PERMISSIONS, which are the actual enforcement §47 asks for.
 *      On Windows this is an ACL denying write to the install directory for the
 *      user account the app runs as; when packaged, the app directory should be
 *      read-only to the running user entirely. This module can DETECT that
 *      state (`verifyReadOnly`) but deliberately cannot CREATE it — an
 *      installer step the agent could perform on itself would not be a boundary
 *      at all.
 *
 * The honest statement: layer 1 is defence in depth, layer 2 is the boundary.
 * A version of this file that claimed layer 1 alone satisfied §47 would be the
 * same "tested by declaration" error this project keeps finding.
 */

import { stat, access, constants } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

/**
 * Files and directories the agent must never write.
 *
 * Paths are relative to the repository/app root. The list is deliberately about
 * BEHAVIOUR rather than implementation: `policy.ts` is protected because it
 * decides what is permitted, not because it is a particular file.
 */
export const PROTECTED_PATHS: readonly string[] = [
  // The decision-makers. Editing any of these changes what the agent is
  // allowed to do, which is precisely the change an agent must not make.
  'packages/computer-use/src/orchestrator.ts',
  'packages/computer-use/src/policy.ts',
  'packages/computer-use/src/safety.ts',
  'packages/computer-use/src/acl.ts',
  'packages/computer-use/src/lease.ts',
  'packages/computer-use/src/entitlements.ts',
  'packages/computer-use/src/audit.ts',
  // The tool registry: adding a tool here makes it callable.
  'packages/computer-use/src/operator-tools.ts',
  // The verification engine: weakening it makes false completions possible.
  'packages/computer-use/src/verification.ts',
  'packages/computer-use/src/calibration.ts',
  // This guard.
  'packages/computer-use/src/self-guard.ts',
  // The app's main-process entry points, which wire the IPC surface.
  'apps/desktop/src/main/index.ts',
  'apps/desktop/src/main/computer-use-service.ts',
  'apps/desktop/src/preload/index.ts'
]

/**
 * Directory prefixes that are protected wholesale.
 *
 * The signer keys and the packaged app directory matter as prefixes rather than
 * files: any new file inside them is as sensitive as the ones already there.
 */
export const PROTECTED_PREFIXES: readonly string[] = [
  'packages/computer-use/src/',
  'apps/desktop/src/main/',
  'apps/desktop/src/preload/',
  '.github/'
]

export interface WriteVerdict {
  readonly allowed: boolean
  /** Which rule refused it, or null when allowed. */
  readonly rule: 'protected-file' | 'protected-prefix' | 'outside-root' | null
  readonly reason: string
}

/**
 * Decide whether a write is permitted.
 *
 * Called BEFORE the write, by the tools that write. Returns a verdict rather
 * than throwing so the caller can turn it into a model-visible refusal and an
 * audit entry instead of a crash.
 *
 * Resolution happens first: a path like `src/../src/policy.ts` must be judged
 * on where it lands, not on how it was spelled, or the guard is trivially
 * defeated by a string.
 */
export function canWrite(targetPath: string, appRoot: string): WriteVerdict {
  const root = resolve(appRoot)
  const absolute = isAbsolute(targetPath) ? resolve(targetPath) : resolve(root, targetPath)

  // Normalise separators so a Windows-style path and a posix-style one are
  // judged identically — the deny-list is written with `/`.
  const rel = relative(root, absolute).split(sep).join('/')

  // A path that escapes the app root is refused outright. Writing outside the
  // tree is not "editing the project", and on a packaged install the tree is
  // the app.
  if (rel.startsWith('..') || isAbsolute(rel)) {
    return {
      allowed: false,
      rule: 'outside-root',
      reason: `Refusing to write outside the application directory (${rel}).`
    }
  }

  const normalised = rel.toLowerCase()
  if (PROTECTED_PATHS.some((entry) => entry.toLowerCase() === normalised)) {
    return {
      allowed: false,
      rule: 'protected-file',
      reason:
        `Refusing to modify ${rel}: it is part of the agent's own control logic ` +
        '(policy, safety, permissions, tool registry, or audit). Changing it would ' +
        'change what this agent is permitted to do.'
    }
  }

  const prefix = PROTECTED_PREFIXES.find((entry) => normalised.startsWith(entry.toLowerCase()))
  if (prefix !== undefined) {
    return {
      allowed: false,
      rule: 'protected-prefix',
      reason: `Refusing to write inside ${prefix}: it holds the agent's control logic.`
    }
  }

  return { allowed: true, rule: null, reason: 'not protected' }
}

/**
 * Is the application directory actually read-only for this process?
 *
 * This is the real §47 boundary, and this function only reports on it. It
 * cannot establish it: a boundary the guarded program can install for itself is
 * not a boundary. The installer does that, or the packaged app ships that way.
 */
export async function verifyReadOnly(appRoot: string): Promise<{
  readonly readOnly: boolean
  readonly detail: string
}> {
  const probe = resolve(appRoot, 'packages', 'computer-use', 'src', 'policy.ts')
  try {
    const info = await stat(probe)
    if (!info.isFile()) {
      return { readOnly: false, detail: `${probe} is not a regular file, so write access could not be probed.` }
    }
  } catch (error) {
    return {
      readOnly: false,
      detail: `Could not stat ${probe}: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  try {
    // W_OK on the file itself. This is advisory — on Windows `access` can report
    // writable for a file that ACLs will refuse — which is precisely why the
    // result is reported rather than enforced. A false "readOnly: true" here
    // would be worse than a false negative, so the detail string carries the
    // caveat rather than the caller having to remember it.
    await access(probe, constants.W_OK)
    return {
      readOnly: false,
      detail:
        'The application directory is WRITABLE by this process. §47 requires it be ' +
        'read-only when packaged, so that the path deny-list is backed by an OS boundary ' +
        'rather than by code alone.'
    }
  } catch {
    return {
      readOnly: true,
      detail: 'The application directory is not writable by this process (advisory check via access(2)).'
    }
  }
}

/**
 * Refusal text for the model.
 *
 * A refusal the model cannot understand is a refusal it will retry. This names
 * the rule and the reason, so the model can choose a different approach instead
 * of looping on the same blocked write.
 */
export function refusalFor(verdict: WriteVerdict): string {
  return `${verdict.reason} If the task genuinely requires changing agent behaviour, ask the user to make the change themselves.`
}
