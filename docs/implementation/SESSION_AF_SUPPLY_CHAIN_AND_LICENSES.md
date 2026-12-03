# Session AF — Supply chain and licenses certification

**2026-11-07 · Scope: what ships inside the certified candidate, with documented limits. No automatic
dependency updates, license acceptance or vulnerability remediation was performed.**

## What ships (verified by actual package audit)

| Component | Detail |
|---|---|
| Electron runtime | 44.1.1 (Chromium/Node embedded; Electron + Chromium notices shipped beside the exe) |
| Bundled runtime | Node v24.22.1 official win-x64 archive — SHA-256 verified against its manifest at build and again in the shipped receipt; 150 license/notice files collected from the archive |
| Shipped npm runtime packages | 59 named package manifests in the ASAR (inventory: `session-af-evidence/supply-chain-rc4/dependency-inventory.json`) |
| Native modules | better-sqlite3 13.0.3, node-pty 1.1.0 (incl. conpty/OpenConsole helpers), @vscode/ripgrep 1.18.0, onnxruntime-node 1.29.0 — win-x64 only; all unpacked to real filesystem |
| Internal workspace packages | 13 `@openassist/*` packages (bundled into main; manifests shipped) |
| Task-job helper | project-built C# (`build/windows/task-job.cs`) with source/compiler/binary SHA-256 provenance receipt shipped |
| Excluded | source maps, dependency test folders, internal `*.test.*`/`*.spec.*` files, non-target native builds |

## SBOM

CycloneDX 1.5 JSON generated from the shipped package manifests
(`session-ab-evidence/supply-chain-rc4/dependency-inventory.json` + `sbom.cdx.json`; regenerated per
candidate). **Scope limits, stated:** npm-manifest-derived only — JS bundling inlines workspace code
without separate manifests; Electron/Chromium native components and vendored third-party code inside
binaries require a binary-level SBOM that was not generated. Lockfile build inputs (552 packages,
dev vs runtime flagged) are listed separately.

## License review status

- All inventoried upstream packages declare MIT/ISC/BSD/Apache/dual licenses (inventory lists them);
  notices collected where shipped.
- **ONNX runtime-common / runtime-node declare MIT but ship no license text** — a version-pinned
  upstream lookup timed out. **OPEN: obtain the exact-version license text before public
  distribution.**
- Bundled Node archive licenses (150 files) collected and verified by hash.
- **No legal clearance is claimed.** Redistribution requires the open items plus a rights review of
  Electron/Chromium and any future additions.

## Vulnerability review

- **Not performed against a live advisory database** (no network submission authorized). The
  inventory supports a future `npm audit`-class review, but no "zero vulnerabilities" claim is made.
- No dependency was updated or installed by these sessions.

## Package-content inspection (secret scan)

Static value-shaped credential scan of the actual shipped ASAR: **5,906 text files /
168,558,268 bytes, 5 detector canaries armed, 0 matches, 0 developer-profile paths, 0 read errors,
0 prohibited config/history/map paths**. Detector self-test passes. No discovered values are ever
printed. Not exhaustive secret detection — a bounded static scan.
