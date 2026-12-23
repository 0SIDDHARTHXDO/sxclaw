/**
 * Self-write echo suppression for the workspace file watcher (FR-CODE-073,
 * the "external file change" notification that FINAL_REPORT deferred as the
 * honest follow-up).
 *
 * node's `fs.watch` fires for OUR OWN writes just as it does for a change made
 * by another process, and the event carries no origin. A truthful
 * external-change toast therefore needs a way to tell a self-write echo from a
 * genuine outside modification — without ever suppressing a real one (RULE B:
 * never a silent lie).
 *
 * The service records the workspace-relative paths it just wrote as markers
 * with a short TTL. A debounced watch burst is classified `self` ONLY when
 * every changed path in it matches an unexpired marker; a single unattributed
 * path makes the whole burst `external`. So the failure direction is always
 * safe: at worst we show an external toast for a change we actually caused
 * (a harmless real event), never hide a change we did not. Matched markers are
 * consumed as their echo is observed, so a later genuine outside edit to the
 * same path is still reported.
 *
 * Pure and side-effect-free so it can be unit-tested without a real watcher;
 * the service owns the marker array and the clock.
 */

// A compiler daemon can log a startup failure and recover in the same build.
// Match only its generated markers and numeric diagnostic names. Other files
// under .kotlin (including configuration) must still invalidate a build.
export function kotlinCompilerOutput(path: string): boolean {
  return /^\.kotlin\/(?:sessions\/[^/]+\.salive|errors\/errors-\d+\.log)$/u.test(path)
}

// A new output directory is reported against its parent (often the project
// root). Keep the real event for Explorer and other consumers. Only Android
// readiness needs this hint, and a single unrelated change defeats it.
export function gradleGeneratedOnly(paths: readonly string[]): boolean {
  return paths.length > 0 && paths.every(path =>
    /(?:^|\/)(?:(?:build|\.gradle)(?:\/.*)?|\.kotlin(?:\/(?:sessions|errors))?)$/u.test(path) ||
    kotlinCompilerOutput(path.split('/').slice(-3).join('/')))
}

export type WatchOrigin = 'self' | 'external'

export interface SelfWriteMarker {
  readonly path: string
  readonly expiresAt: number
}

/**
 * Normalise a path the way both the watcher (`filename` relative to root) and
 * the service (`toWorkspaceRelative`) present it, so a marker and its echo
 * compare equal: forward slashes, no leading `./`, no empty or `.` segments.
 */
export function normaliseWatchPath(path: string): string {
  return path
    .split(/[\\/]/)
    .filter((segment) => segment.length > 0 && segment !== '.')
    .join('/')
}

/** Drop markers whose TTL has passed; returns a new array (input untouched). */
export function pruneExpired(markers: readonly SelfWriteMarker[], now: number): SelfWriteMarker[] {
  return markers.filter((marker) => marker.expiresAt > now)
}

/**
 * Record `paths` as self-writes expiring `ttlMs` from `now`, first pruning any
 * already-expired markers. Empty/`.`-only paths are ignored. Duplicate paths
 * are allowed — each observed echo consumes exactly one marker.
 */
export function markSelfWrites(
  markers: readonly SelfWriteMarker[],
  paths: readonly string[],
  now: number,
  ttlMs: number
): SelfWriteMarker[] {
  const expiresAt = now + ttlMs
  const added = paths
    .map(normaliseWatchPath)
    .filter((path) => path.length > 0)
    .map((path) => ({ path, expiresAt }))
  return [...pruneExpired(markers, now), ...added]
}

/**
 * Classify one debounced burst of changed paths for a single directory.
 * Returns the origin and the markers that survive: expired ones are dropped and
 * every marker matched by a changed path is consumed (one per path), whatever
 * the verdict — so a marked echo can never mask a later external change to the
 * same path. An empty burst is treated as `external` (nothing to attribute).
 */
export function classifyBurst(
  markers: readonly SelfWriteMarker[],
  changedPaths: readonly string[],
  now: number
): { origin: WatchOrigin; remaining: SelfWriteMarker[] } {
  const remaining = pruneExpired(markers, now)
  if (changedPaths.length === 0) return { origin: 'external', remaining }
  let allSelf = true
  for (const raw of changedPaths) {
    const path = normaliseWatchPath(raw)
    const index = remaining.findIndex((marker) => marker.path === path)
    if (index === -1) allSelf = false
    else remaining.splice(index, 1)
  }
  return { origin: allSelf ? 'self' : 'external', remaining }
}
