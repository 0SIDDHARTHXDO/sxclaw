import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

/**
 * E4 release configuration — WHERE the app learns its catalog URL and the pinned
 * public key. This is deliberately a local JSON file, never a network default:
 * the pinned key is the trust anchor, so it must travel with the install (or the
 * developer's machine), exactly like the keyring rule in E8.3 ("never fetched at
 * install time").
 *
 * Lookup order (first existing file wins):
 *   1. `<userData>/catalog-config.json`        the designed location for users
 *   2. `<repoRoot>/catalog-config.json`        development convenience
 *
 * A file that exists but does not match the schema is reported as a REASON, not
 * silently ignored — a broken config must not look like an unconfigured one.
 */

export const catalogConfigSchema = z.object({
  /** Where the signed envelope (the publisher's catalog.json) is hosted. */
  url: z.string().min(1).max(2_048).regex(/^https?:\/\//i),
  /** The PINNED Ed25519 public key (SPKI PEM). This is the trust anchor. */
  publicKeyPem: z.string().min(64).max(4_096).regex(/-----BEGIN PUBLIC KEY-----/),
  /** A human label for the key, stored with the activity so rotation is visible. */
  keyId: z.string().min(1).max(120)
}).strict()
export type CatalogConfig = z.infer<typeof catalogConfigSchema>

export interface CatalogConfigLoad {
  readonly config: CatalogConfig | null
  /** The file that was read (whether or not it parsed), for honest copy. */
  readonly path: string | null
  /** Why there is no usable config; null when `config` is set. */
  readonly reason: string | null
}

export function loadCatalogConfig(paths: {
  readonly userData: string
  readonly appRoot: string
}): CatalogConfigLoad {
  const candidates = [
    join(paths.userData, 'catalog-config.json'),
    join(paths.appRoot, 'catalog-config.json')
  ]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(candidate, 'utf8'))
    } catch {
      return { config: null, path: candidate, reason: `${candidate} is not valid JSON.` }
    }
    const parsed = catalogConfigSchema.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const where = issue === undefined ? '' : ` (${issue.path.join('.')}: ${issue.message})`
      return {
        config: null,
        path: candidate,
        reason: `${candidate} does not match the catalog config schema${where}.`
      }
    }
    return { config: parsed.data, path: candidate, reason: null }
  }
  return {
    config: null,
    path: null,
    reason: 'No catalog-config.json was found. The toolchain catalog is a release artifact: place the file the publisher generated next to the app data.'
  }
}
