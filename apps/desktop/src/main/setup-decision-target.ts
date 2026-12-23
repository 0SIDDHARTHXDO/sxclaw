import { createHash } from 'node:crypto'

type Scope = { workspace: string; ownerId: string | number; userId: string | null; planId: string }
type Decision =
  | (Scope & { entryIds: readonly string[]; licenseIds: readonly string[] })
  | (Scope & { packages: readonly string[]; acceptedLicenseIds: readonly string[] | undefined })
  | { project: string; module: string; variant: string; action: string; allowNetwork: true; identity: string }

/** Permission targets are bounded audit summaries, never authorization grants.
 * Bind the summary to the entire reviewed input, including scope and licences. */
export function setupDecisionTarget(input: Decision): string {
  const json = JSON.stringify(input)
  if (json.length <= 400) return json
  const sha256 = createHash('sha256').update(json).digest('hex')
  if ('allowNetwork' in input) {
    return JSON.stringify({ allowNetwork: true, action: input.action, variant: input.variant, sha256 })
  }
  const counts = 'entryIds' in input
    ? { tools: input.entryIds.length, licences: input.licenseIds.length }
    : { packages: input.packages.length, licences: input.acceptedLicenseIds?.length ?? 0 }
  return JSON.stringify({ planId: input.planId, ...counts, sha256 })
}
