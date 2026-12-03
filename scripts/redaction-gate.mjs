/**
 * Redaction CI gate — §47.9 / §48 "redaction CI test fails the build on any leak".
 *
 * WHAT THIS IS. A build-failing scan of the SHIPPED bundles in `out/` for
 * credential-shaped values. §47.9 requires that "credentials never appear in any
 * log, trace, model prompt, or audit entry", enforced by a CI check that fails
 * the build on a match. The unit tests already prove the redactor redacts; this
 * gate proves the thing that actually ships to a user's machine carries no
 * hardcoded secret — a different property, and the one an installer leaks.
 *
 * PRECISION VS THE RUNTIME REDACTOR — a deliberate, documented difference. The
 * shared `SecretRedactor` also scrubs FIELD-NAME shapes (`?token=…`,
 * `"password":"…"`) whatever their value, which is exactly right when scrubbing
 * a live log: over-redacting a value there costs nothing. A STATIC bundle scan
 * needs the opposite bias. A prod bundle legitimately contains the string
 * `?token=` inside documentation and inside the redactor's own patterns, and a
 * gate that failed the build on `https://api.example/v1?token=abc` in a comment
 * would be dismissed within a week (the "false positives train dismissal"
 * lesson this repo already recorded). So this gate flags only VALUE-SHAPED
 * credentials — `sk-ant-…`, `ghp_…`, `AKIA…`, a long bearer token — the shapes
 * that have no benign reading. A real embedded secret is a real token value;
 * a doc example `?token=example` is not.
 *
 * KEEPING THE TWO ALIGNED. The gate patterns are a precision-narrowed SUBSET of
 * what the redactor catches, and the self-test enforces that relationship: every
 * canary must be flagged by the gate AND redacted by the shared redactor. If a
 * future token family is added to the redactor, adding its canary here fails the
 * self-test until the gate learns it too — so drift surfaces loudly, never
 * silently.
 *
 * WHY IT SELF-TESTS FIRST. This project has been bitten repeatedly by a control
 * that looked present and could not fire (the dead `\b` regex, the unreachable
 * password guard, the advertised-but-undispatchable tools). A redaction gate
 * that silently detected nothing would be the same failure. So before it trusts
 * a clean scan, it feeds the detector a planted canary and ABORTS if the
 * detector fails to flag it. A green result then means "scanned and clean",
 * never "the detector was broken".
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { createJiti } from 'jiti'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..')
const jiti = createJiti(import.meta.url, { interopDefault: true })

const { SecretRedactor } = await jiti.import('../packages/sentinel/src/secret-redactor.ts')
const redactor = new SecretRedactor()

/**
 * Value-shaped credential patterns — the "no benign reading" set. Mirrors the
 * value-shaped half of SecretRedactor (API-key prefixes + a bearer token with a
 * long value); deliberately omits the field-name patterns for the precision
 * reason above. Kept aligned by the self-test, not by import, because the
 * redactor exposes redaction (`redactText`) rather than detection.
 */
const VALUE_SHAPED = [
  /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-proj-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[A-Z0-9]{12,}|AIza[A-Za-z0-9_-]{20,})\b/,
  /\bbearer\s+[A-Za-z0-9\-._~+/=]{16,}/i
]

/** True when the line carries a credential-shaped VALUE (not just a field name). */
const hasValueShapedSecret = (line) => VALUE_SHAPED.some((re) => re.test(line))

/** Files worth scanning: the executable/markup bundles that reach the user. */
const SCANNED_EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.html', '.css'])

/**
 * Directories to scan. `out/` is the shipped build. It is the meaningful target:
 * a secret embedded in source that never bundles cannot leak to a user, but one
 * that survives into `out/` ships in the installer.
 */
const SCAN_ROOTS = ['out']

/**
 * Canaries the gate MUST flag. Each is credential-SHAPED but not a real secret —
 * the point is to prove the detector fires, not to test a specific key. Every
 * canary is checked against BOTH the gate's value-shaped detector AND the shared
 * redactor: if either stops catching one, the gate refuses to run rather than
 * pass a scan it can no longer trust. All canaries are value-shaped (the gate
 * deliberately does not flag bare field names — see the header).
 */
const CANARIES = [
  'sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'ghp_BBBBBBBBBBBBBBBBBBBBBBBB',
  'AKIAIOSFODNN7EXAMPLE',
  'Authorization: Bearer cccccccccccccccccccc'
]

function selfTest() {
  const failures = []
  for (const canary of CANARIES) {
    const gateFlags = hasValueShapedSecret(canary)
    const redactorFlags = redactor.redactText(canary) !== canary
    if (!gateFlags || !redactorFlags) {
      failures.push(`${canary.slice(0, 16)}… (gate=${gateFlags}, redactor=${redactorFlags})`)
    }
  }
  if (failures.length > 0) {
    console.error('REDACTION GATE ABORTED — the detector failed to flag its own canaries.')
    console.error('This means the gate cannot be trusted to catch a real leak. Fix the')
    console.error('gate patterns and/or SecretRedactor before relying on this scan.')
    console.error('Missed canaries:')
    for (const canary of failures) console.error(`  - ${canary}`)
    process.exit(2)
  }
}

async function* walk(dir) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(full)
    } else if (entry.isFile() && SCANNED_EXTENSIONS.has(extname(entry.name))) {
      yield full
    }
  }
}

/**
 * Find the leaking lines in a file. A line "leaks" when the redactor changes it.
 * Reporting the LINE (not the whole file) keeps the failure actionable, and the
 * printed preview is itself redacted so the CI log never becomes the leak.
 */
function leakingLines(content) {
  const hits = []
  const lines = content.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    // Leak condition: a credential-shaped VALUE is present. The redactor is used
    // only to produce a preview that is itself scrubbed, so the CI log never
    // becomes the leak.
    if (hasValueShapedSecret(line)) {
      hits.push({ line: i + 1, preview: redactor.redactText(line).trim().slice(0, 160) })
    }
  }
  return hits
}

async function main() {
  selfTest()

  const leaks = []
  let filesScanned = 0
  let bytesScanned = 0

  for (const rootName of SCAN_ROOTS) {
    const root = resolve(repoRoot, rootName)
    let exists = false
    try {
      exists = (await stat(root)).isDirectory()
    } catch {
      exists = false
    }
    if (!exists) {
      console.error(`Redaction gate: "${rootName}/" not found. Run "npm run build" first.`)
      process.exit(2)
    }

    for await (const file of walk(root)) {
      const content = await readFile(file, 'utf8')
      filesScanned += 1
      bytesScanned += content.length
      const hits = leakingLines(content)
      if (hits.length > 0) {
        leaks.push({ file: relative(repoRoot, file), hits })
      }
    }
  }

  if (leaks.length > 0) {
    console.error('REDACTION GATE FAILED — credential-shaped values found in shipped bundles:')
    console.error('')
    for (const leak of leaks) {
      console.error(`  ${leak.file}`)
      for (const hit of leak.hits.slice(0, 10)) {
        console.error(`    line ${hit.line}: ${hit.preview}`)
      }
      if (leak.hits.length > 10) {
        console.error(`    …and ${leak.hits.length - 10} more line(s)`)
      }
    }
    console.error('')
    console.error('The preview above is already redacted. A real secret must never be')
    console.error('hardcoded into the app; move it into the encrypted secret store.')
    process.exit(1)
  }

  console.log(
    `Redaction gate: OK — scanned ${filesScanned} shipped file(s) (${bytesScanned} bytes), ` +
      `no credential-shaped values found. Detector self-test passed (${CANARIES.length} canaries).`
  )
}

await main()
