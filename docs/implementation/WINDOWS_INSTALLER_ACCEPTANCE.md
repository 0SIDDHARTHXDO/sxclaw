# Windows installer acceptance — Session AB

**Artifact generation PASS; installation/upgrade/uninstall BLOCKED.**

A real NSIS installer was generated using electron-builder 26.15.3 from the actual packaged
application. See `session-ab-evidence/installer-build-rc5.log` and
`session-ab-evidence/installer-identity-rc5.json` for exact paths, size, signature status and SHA-256.

No installer or uninstaller was executed. No Windows application registration, shortcut,
file association, PATH, service, startup task, firewall rule or installed-app state was changed
by installer testing. Merely inspecting the configuration cannot prove absence of installer
side effects when executed.

## Reviewed configuration

- Existing appId/product/shortcut names preserved.
- NSIS assisted wizard, per-user default, `allowElevation: false` for this candidate.
- Desktop and Start Menu shortcuts configured, not verified as created.
- `deleteAppDataOnUninstall: false`; source project directories are not installation targets.
- `runAfterFinish: false`.
- Windows `axiom://` protocol registration belongs to NSIS, not unpacked executable launch.
- Signing disabled; unsigned internal use only, no update feed/publication.

## Blocked acceptance procedure

Use a separately authorized disposable Windows VM or clean test account. Snapshot it before
installation, record OS and tool versions, and hash the installer before execution.

1. Install as a standard user; record wizard pages, target path, elevation behavior, logs and exit.
2. Verify Start Menu/desktop entries and uninstall registration, actual executable identity,
   and protocol association. Do not bypass OS trust warnings or disable security controls.
3. Open a disposable project, edit/save and compare disk bytes. Restart and check tabs/settings.
4. Configure a loopback provider fixture and install a compatible locally built test VSIX through
   review/permission UI. Verify source approvals and extension contributions.
5. Close and verify owned process cleanup. Compare unrelated processes and OS settings.
6. Upgrade from a compatible prior installer, if available; verify workspace history, settings,
   extension data, source bytes and secure-store accessibility. A same-version reinstall is not
   proof of cross-version migration.
7. Uninstall; verify program files removed while user project bytes and deliberately retained
   user data remain. Record exactly which caches/settings remain.
8. Restore the disposable snapshot only under the environment's authorization policy.

No execution result for these steps exists in Session AB. The generated artifact is not
installation acceptance, and isolated userData launches are not a clean-machine test.
