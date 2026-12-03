# Windows packaging — Session AB

## Established stack and identity

Electron 44.1.1, electron-vite 5.0.0 and electron-builder 26.15.3. The root
`electron-builder.yml` is retained. `electron-builder.rc.yml` selects a local unsigned
Windows x64 candidate with version `0.1.0-rc.ab.5`, appId `com.siddharth.sxclaw`, product
`SXCLAW`, existing internal name `openassist-desktop`, and no publication endpoint.
Windows numeric file/product version is `0.1.0.0`; the prerelease identifier is in the
packaged manifest, application version and artifact name, not a Stable 1.0 claim.

## Safe local build

1. Verify installed prerequisites and free space (at least 6 GiB reserved by the build script).
2. Choose a **new** output path/version in `electron-builder.rc.yml`; prior candidates are
   evidence and must not be overwritten or removed casually.
3. Run `node scripts/build-windows-candidate.mjs <new-evidence-directory>`.
4. It runs the production build, then the installed electron-builder with `--dir --publish never`.
   It uses `node_modules/electron/dist` rather than downloading Electron. Native rebuilds remain
   disabled as in the established configuration; actual native loading is separately tested.
5. Hosted sign-in build variables are explicitly empty for this local-only candidate. Provider
   BYOK configuration remains available through the normal secure provider settings. This does
   not certify hosted account authentication.
6. Signing credential environment variables are omitted; `win.signExecutable: false` prevents
   signing hooks. No publisher certificate is fabricated. Verify the produced files using
   Windows `Get-AuthenticodeSignature`, not a builder log message.

The script records exact command arrays, exits, timestamps and durations. It refuses an existing
output directory. No npm install, license acceptance, global PATH change or SDK provisioning is
part of this build.

## Windows managed task owner

The build compiles `build/windows/task-job.cs` with the existing Windows .NET Framework C# compiler.
It ships `resources/task-job.exe` and a source/compiler/binary hash receipt. The helper requires the
.NET Framework runtime on Windows; no runtime is installed automatically. Clean-machine coverage
must verify this prerequisite. Missing helper refuses managed tasks rather than dropping containment.

A task is created suspended, assigned to a kill-on-close Job Object, then resumed. Stop closes the
launcher's control pipe; all job members are terminated, including descendants spawned during Stop.
This repairs the reproduced taskkill snapshot/pipe-close race. POSIX is unchanged; no service,
elevation or global configuration is added. This is process lifetime ownership, not a security sandbox.

## Resources

- `out/main/index.js`, gateway utility, extension host and their chunks.
- `out/preload/index.cjs` and production `out/renderer` assets, including Monaco workers and
  inline TextMate WASM.
- Runtime npm dependencies resolved by electron-builder; internal workspace packages may be
  present as dependencies even though the main bundles inline their implementation.
- Native addons plus node-pty helpers and ripgrep are unpacked. ONNX Windows x64 DLLs are
  unpacked beside the addon; real SQLite/PTY/ONNX module loads are checked in the executable.
- Maps, dependency test directories, `*.test.*`/`*.spec.*` and non-target native builds are excluded.
- The existing hash-verified Node archive is copied to `resources/bundled`; first-run hydration
  writes only into the selected user profile, without network or global PATH changes.

## Launch boundaries

Packaged startup always loads the packaged renderer. Development URL/test renderer overrides
cannot redirect it. Windows protocol registration is installer-owned: opening an unpacked
candidate cannot replace the existing `axiom://` handler. Normal app storage remains under
Electron userData, not the installation or ASAR directory.

## Separate packaged acceptance

Set `SXCLAW_PACKAGED_EXECUTABLE` to the generated `SXCLAW.exe`, then run:

`node node_modules/playwright/cli.js test --config playwright.packaged.config.ts`

The dedicated configuration starts **no Vite server**. The harness passes no source-tree app
argument, uses a disposable profile as cwd, and asserts isPackaged/executable/userData/ASAR URL.
Controlled provider and VSIX fixtures are still fixtures, not live hosted-provider or arbitrary
Marketplace compatibility. A separate startup test removes development/E2E variables entirely.

## Installer creation is not installation

`node node_modules/electron-builder/cli.js --config electron-builder.rc.yml --win nsis --x64 --prepackaged <candidate>/win-unpacked --publish never`

Use the documented credential-free environment. The assisted installer is per-user, elevation
is disabled, and it does not auto-launch on finish. Existing user-data preservation settings
remain. **Do not execute it on the user's working machine without separate authorization.**
Installation/upgrade/uninstall and clean-machine acceptance are separate blocked gates.

## Reproducibility and supply chain

- `scripts/release-source-manifest.mjs` hashes all source/test/script files, root build/test/package
  configuration, branding, and bundled runtime inputs; `--verify` detects changes.
- `scripts/audit-package-contents.mjs` lists the actual ASAR, not inferred source contents.
- `scripts/audit-windows-candidate.mjs` inventories shipped package manifests, lockfile inputs,
  upstream notices, bundled runtime hashes and credential-shaped values. It generates a bounded
  CycloneDX inventory, not a complete transitive binary SBOM or legal clearance.
- ONNX package license text is absent from the installed packages; MIT metadata alone does not
  satisfy a full notice review. See the supply-chain report. No dependency updates are automatic.
- Keep source gates, packaged tests, installer generation and installed-app tests as separate
  receipts. A build or file hash cannot stand in for runtime acceptance.
