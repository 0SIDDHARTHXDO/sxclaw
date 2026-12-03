# Session AB — architecture review brief

## Packaged startup authorization

`packaged-startup.ts` and `index.ts` now resolve the packaged renderer independently of inherited
development/test URL and file overrides. The development recovery seam remains in source builds.
Windows protocol registration belongs to NSIS, preventing an unpacked launch from replacing an
installed app's `axiom://` handler. Unit coverage: `packaged-startup.test.ts`; actual executable
coverage: `tests/e2e/packaged-startup.spec.ts` (no E2E variables, registry before/after).

Review: should non-Windows registration also become installer-only in a future platform release?
No macOS/Linux distribution acceptance is claimed here.

## Package provenance and content

`electron-builder.rc.yml` extends rather than replaces the existing stack. It keeps identity/storage
stable, uses the installed Electron distribution, unpacks native load dependencies, excludes maps
and tests, disables signing/publication, and creates a least-privilege local installer artifact.
The package scan found credential canaries in internal workspace tests; those files were removed
from packaging, not exempted from scanning. Native SQLite/ONNX/PTY loading was actually exercised.

Review: internal workspace source packages are still carried by the dependency resolver despite
being bundled into main. Removing them requires an explicit bundled dependency graph, not blind
file deletion. The current candidate prioritizes correctness; further size reduction is optional.

## User data, installer and update trust

Packaged tests run with fresh userData outside installation and with a cwd outside the source tree.
Normal startup is tested with no development variables. NSIS creation is verified, but no installer,
upgrade or uninstaller was executed. No signing credential or update server exists in this release
path; the artifacts are unsigned. Never infer installed-app safety from configuration inspection.

Review: clean-machine install/upgrade/uninstall, Start Menu and uninstall metadata, protocol association
and retained user-data behavior require an authorized disposable Windows environment.

## AI and extension safety

The existing source approval, source hash/dirty-buffer conflict, review-first Marketplace and
per-window ownership paths are exercised in the actual executable via controlled local fixtures.
Those fixtures do not prove live hosted AI or arbitrary VS Code API compatibility. Final results
are in the Session AB acceptance matrix and raw package test receipts.

Review: cryptographic extension signature verification remains a separate unimplemented trust-chain
project. No “verified publisher” claim should be derived from checksum or permission review.

## Windows managed task containment — highest-risk AB change

The packaged 100-cycle soak reproduced a taskkill snapshot race: correct Stop request, taskkill exit0,
cmd parent exit1, but no pipe close because a late descendant survived. Raw process/IPC evidence:
`stop-process-failure.json`. This was not a UI stale-state issue or an acceptable flaky test.

`build/windows/task-job.cs` now creates a kill-on-close Job Object, creates the task suspended,
assigns it before resuming, and terminates the owned job on parent control-pipe EOF or root exit.
`code-task-service.ts` preserves real close-event completion and sanitized environment; no failed
kill is projected as stopped. Missing helper refuses task launch. POSIX is unchanged. Helper source,
compiler and binary SHA-256 provenance is packaged. No installed service/elevation required.

Evidence:83/83 task/helper unit tests, including inherited-pipe child cleanup and literal argv;
rc5 packaged timing-sweep soak10/10 (1,000 mixed cycles). Full frozen gate controls final acceptance.

Review questions: validate P/Invoke structure/handle lifetime, suspended assignment failure path,
job nesting restrictions, parent crash/EOF behavior, cmd argv/verbatim compatibility and .NET
Framework availability on supported clean Windows versions. This is process lifetime containment,
not filesystem/network sandboxing. The .NET Framework runtime prerequisite must be documented.

## Unresolved evidence limits

- ONNX license texts absent from installed distributions; version-pinned upstream lookup timed out.
- SBOM is npm-manifest-oriented, not exhaustive vendored native/binary component inventory.
- No current remote advisory database scan or independent penetration test.
- No installed-app/upgrade/uninstall evidence, signed release or verified update channel.
- AA IPC benchmark used wrong units and overclaimed memory protection; see
  `session-ab-evidence/baseline-corrections.md` before relying on that earlier audit.

These limits must survive the release verdict; a green source or packaged suite does not erase them.
