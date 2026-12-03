# Session AB — security and supply-chain findings

Status is scoped to the local unsigned candidate. No public-release, arbitrary-extension,
complete SBOM, exhaustive secret-detection or penetration-test certification is claimed.

## Packaging findings repaired

1. **Packaged renderer override:** inherited `ELECTRON_RENDERER_URL` and E2E renderer paths could
   redirect packaged startup. `packaged-startup.ts` now resolves only packaged assets in a package;
   development/test behavior remains available only for a source build. Three unit tests pin the
   renderer and Windows protocol policy.
2. **Unpacked launch protocol registration:** merely launching a Windows package previously called
   `setAsDefaultProtocolClient`. Windows registration now belongs to NSIS. The normal packaged
   startup test reads the registry before/after and asserts no change.
3. **Native library placement:** ONNX x64 dependent DLLs now unpack with its native addon. Actual
   packaged SQLite/ONNX/PTY module loading passed; file presence alone was not acceptance.
4. **Unintended package contents:** dependency source maps, test folders, internal `*.test.*` and
   `*.spec.*` files were shipped by default. Actual package scanning found credential canaries in
   five internal test files. They were excluded, not allowlisted or weakened in the detector.
5. **Local authentication build configuration:** inherited hosted Supabase settings prevented normal
   offline entry without E2E flags. The internal-candidate build explicitly clears those two build
   settings; it does not change production authorization or add a login bypass. Hosted sign-in is
   not certified by this candidate.

## Windows cancellation repair

The expanded rc4 soak reproduced taskkill success/root exit without pipe closure. The new project-owned
Windows Job Object launcher assigns the suspended child before execution and owns descendants through
Stop/root exit/parent control-pipe loss. The service still awaits real close. Unit83/83 and packaged
10x100-cycle timing sweeps pass; the final full receipt controls release acceptance. Helper source and
binary provenance are checked separately from ASAR. This adds a documented .NET Framework runtime
prerequisite, no system service, installation or elevated authority. See windows-job-owner-repair.md.

## Actual package inventory and scan

`session-ab-evidence/supply-chain-rc5/` contains a manifest-derived CycloneDX inventory, full inventory
including lockfile build inputs, collected license notices, bundled runtime hashes and scan receipt.
The rc5 scan read **5,906 text files / 168,558,268 bytes**, with five detector canaries, zero
credential-shaped matches, zero developer-profile paths, zero read errors and zero prohibited
config/history/map paths. This is a static value-shaped scan, not proof that every possible secret
format is absent. No discovered values are printed in reports.

The initial rc3 scan did find test canaries, retained in `supply-chain-rc3/`. Earlier generic archive
inventories incorrectly normalized Windows ASAR paths before extraction; their package-name extraction
errors are retained, and `package-contents-attempt2-corrected.json` provides the corrected inventory.
No source fallback was used to pretend missing archive contents existed.

## Licensing and SBOM limits

- 59 named package manifests are present, including the private app/workspace packages. Upstream
  MIT/ISC/BSD/Apache/dual-license declarations are inventoried, not inferred from package popularity.
- The existing Node runtime ZIP SHA-256 matches its manifest and 150 included license/notice files
  were collected. This is an existing bundled artifact, not an installed new SDK.
- Electron and Chromium notices ship beside the executable. Monaco/Playwright/Oniguruma and other
  upstream notices remain in their package resources.
- **ONNX runtime-common and runtime-node declare MIT but their installed distributions omit license
  text.** A version-pinned upstream license lookup timed out. Full notice/redistribution review is
  unresolved; no legal clearance is claimed. Do not fabricate the text or substitute another version.
- The generated SBOM covers named shipped npm manifests. JS bundling, nested vendored code,
  Electron/Chromium/native DLL subcomponents require a broader binary/transitive inventory for public
  release; lockfile inputs and bundled runtime entries are provided separately.
- No remote dependency/advisory submission occurred; no current vulnerability audit is claimed.
  No dependencies were updated or installed by the AB implementation.

## Signing, installer and updates

Windows `Get-AuthenticodeSignature` reports the executable **NotSigned**, no signer. The rc config
now explicitly sets `win.signExecutable: false`; installer logs show signing skipped. Earlier generic
builder messages saying “signing with signtool.exe” are not a signature receipt: its implementation
returns without signing when no credentials/hook are present. Existing legal metadata is retained,
not independently verified as a legal publisher identity.

NSIS artifact generation passed; no installation/uninstallation was executed. The configured
per-user/no-elevation policy is not runtime installer acceptance. No update feed, publication,
new service, firewall exception, global PATH or startup task was configured.

## Preserved boundaries and residual work

AI proposals remain subject to explicit approval, source revision checks, dirty buffers and window
ownership. Review-first Marketplace installation, per-extension permissions, bounded webviews and
exact provider/model routing remain. Packaged journeys, not source tests alone, determine their
acceptance; see the final matrix for actual results.

Extension signature verification remains unimplemented. Hosted AI acceptance is blocked without
credentials. The AA IPC gate is post-deserialization and heuristic, not a transport memory guarantee;
see `session-ab-evidence/baseline-corrections.md`. No blanket “all security defects closed” claim is
supported. Public distribution stays gated on notice/advisory/trust/signing and authorized installation
acceptance in addition to runtime tests.
