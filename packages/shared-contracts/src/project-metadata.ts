/**
 * Portable project metadata — `.sxclaw/project.json` (Master PRD §7 PRJ-009, §9.1).
 *
 * The file is committed with the project and therefore contains ONLY nonsecret,
 * machine-independent facts: the schema revision, which template produced the project,
 * its name, and provider HINTS. Absolute tool paths, trust grants, terminals and secret
 * references stay in local user state and must never appear here.
 *
 * Provider hints are prefixes the app uses to preselect a build/run/debug adapter; they
 * are not evidence that the adapter is installed. Detection and probes remain the source
 * of truth, and `null` means "no hint — decide from the project files".
 */

import { z } from 'zod'

export const SXCLAW_PROJECT_METADATA_SCHEMA_VERSION = 1

const providerHint = z.string().min(1).max(80).nullable()

export const sxclawProjectMetadataSchema = z.object({
  schemaVersion: z.literal(SXCLAW_PROJECT_METADATA_SCHEMA_VERSION),
  template: z.object({
    id: z.string().min(1).max(80),
    version: z.number().int().positive().max(1_000)
  }).strict(),
  project: z.object({
    /** The folder-derived display name the user chose at creation time. */
    name: z.string().min(1).max(214)
  }).strict(),
  providers: z.object({
    build: providerHint,
    run: providerHint,
    debug: providerHint
  }).strict()
}).strict()

export type SxclawProjectMetadata = z.infer<typeof sxclawProjectMetadataSchema>

/** Parse `.sxclaw/project.json`; malformed or newer-schema files are rejected, not guessed. */
export function parseSxclawProjectMetadata(value: unknown): SxclawProjectMetadata | null {
  const parsed = sxclawProjectMetadataSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
