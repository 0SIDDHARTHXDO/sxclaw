# SXCLAW IDE engineering phases 11–15

This local build adds a focused set of capabilities aimed at large application work. The checks below are evidence from this workspace. They do not certify every third-party toolchain, cloud provider, or commercial extension.

## Phase 11 · project understanding

- A persistent project lens indexes symbols, imports, routes, SQL tables, test files, aliases, and cross-language links.
- `.sxclaw/rules.json` can add domain vocabulary and path hints. It validates paths before the hints influence search.
- A 50,000-file and one-million-line fixture completed a cold index, then reused 49,999 files after a one-file update.
- The SXCLAW source tree wiring test indexed 2,177 files and reused the complete warm index.

## Phase 12 · coordinated implementation

- Team mode accepts two to eight file jobs with roles, dependencies, bounded prerequisite text, isolated Git worktrees, syntax checks, and a fail-closed merge.
- Dependency waves run concurrently within a stage. A cycle, stale HEAD, conflict, invalid file, or worker failure produces no merged files.
- The engineering report now tracks evidence by affected project. A green check in one folder cannot make another folder green.
- A new patch clears stale checks and requires fresh evidence.

## Phase 13 · full-stack web delivery

- The New project wizard includes a Full-stack web app starter with Node 24, SQLite, a responsive board, API routes, tests, CI, Docker files, migrations, local preview, and a build manifest.
- The generated project has server-side account isolation, scrypt password hashes, rate limits, session expiry, optimistic task versions, pagination, and non-destructive delete confirmation.
- The local SXCLAW Preview can run the starter with a separate preview cookie partition. Standalone mode keeps framing disabled.
- Preview has Pick element. It reads only a loopback page element's selector and geometry, then prepares a reviewable Code chat prompt. It does not read field values or credentials.

## Phase 14 · validation and repair

- `browser_verify` reports HTTP, rendered content, responsive geometry, and bot-wall evidence separately.
- Local interaction journeys are restricted to a fresh loopback dev task. They use fixed sample text, named text inputs, named buttons, and a final visible-result assertion.
- External URLs, credential-like inputs, redirects, service workers, and cross-origin requests are blocked in a journey.
- Generated projects run API tests, build twice, checksum runtime files, and run a local smoke check. A deliberately modified CSS file and invalid JavaScript were caught in tests.

## Phase 15 · delivery evidence

- The engineering report includes affected files, project coverage, review findings, skipped checks, failed checks, interruptions, and a release handoff statement.
- The report says when local build and test evidence covers every affected project. It never turns a skipped or failed stage into a passing result.
- Generated projects include a GitHub Actions check workflow and Docker health check. SXCLAW does not publish to GitHub, deploy to Vercel, or claim a trusted Windows signature from this local build.

## Verification run

- Targeted Vitest run passed with 27 files and 312 tests.
- Generated Full-stack starter test passed with 14 tests, including two-account browser isolation, pagination over 1,201 tasks, build reproducibility, runtime checksum verification, tamper detection, and responsive checks at 390, 768, and 1440 pixels.
- Electron Playwright run passed with six agent and preview workflows, including the Orbit starter, Code chat preview, project intelligence, reviewed edits, live dev server, and reload retention.
- Desktop production build and all TypeScript checks completed successfully.

## Release boundary

This is a local engineering build. It still needs a clean-machine installer test, Windows publisher signing, real provider qualification, and a deliberate staging deployment before public distribution. Proprietary Visual Studio, Android Studio, DevExpress, and commercial VSIX behavior remains subject to each vendor's host and license.

