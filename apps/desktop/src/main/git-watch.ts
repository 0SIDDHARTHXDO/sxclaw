/**
 * Watches a repository root so external changes (an outside edit, an external `git
 * add/commit/checkout`) reach the UI promptly (arreui §826/§1334: "a file watcher on the
 * working tree and `.git`" reflecting external changes within 2s). A single recursive watch
 * on the root covers both the working tree and `.git`; events are debounced so a burst of
 * writes produces one refresh.
 *
 * The `watch` factory and timers are injectable so this is unit-tested without the OS
 * filesystem. If `watch` throws (platforms without recursive support), the watcher degrades
 * to no auto-refresh rather than lying — matching the workspace watcher's behaviour.
 */
import { watch, type FSWatcher } from 'node:fs'

export interface GitWatch {
  /** (Re)targets the watched root; a no-op when unchanged, and `null` stops watching. */
  readonly sync: (root: string | null) => void
  readonly dispose: () => void
}

type WatchFactory = (root: string, listener: () => void) => FSWatcher
type TimerHandle = ReturnType<typeof setTimeout>

const defaultWatch: WatchFactory = (root, listener) => watch(root, { recursive: true }, listener)

export function createGitWatch(
  onChange: () => void,
  delayMs = 400,
  watchFactory: WatchFactory = defaultWatch,
  setTimer: (fn: () => void, ms: number) => TimerHandle = setTimeout,
  clearTimer: (handle: TimerHandle) => void = clearTimeout
): GitWatch {
  let current: string | null = null
  let watcher: FSWatcher | null = null
  let timer: TimerHandle | null = null

  const stop = (): void => {
    if (timer !== null) { clearTimer(timer); timer = null }
    watcher?.close()
    watcher = null
  }

  return {
    sync(root: string | null): void {
      if (root === current) return
      stop()
      current = root
      if (root === null) return
      try {
        watcher = watchFactory(root, () => {
          if (timer !== null) return
          timer = setTimer(() => { timer = null; onChange() }, delayMs)
        })
      } catch {
        watcher = null
      }
    },
    dispose(): void {
      current = null
      stop()
    }
  }
}
