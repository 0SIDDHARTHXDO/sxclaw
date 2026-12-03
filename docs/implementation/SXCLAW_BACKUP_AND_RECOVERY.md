# SXCLAW — Backup and Recovery

**AH correction, 2026-11-07.** Earlier guarantees about uninstall, downgrade and caches were broader than the evidence. Installer execution and version-pair rollback remain untested.

## Protect your data

- Keep source and independent backups outside application install/output directories.
- Git history is useful but is not an independent backup. Do not run destructive Git maintenance on this repository without explicit authorization.
- Determine the actual profile directory from the running application's `app.getPath('userData')` or verified diagnostics. Do not assume it is `%APPDATA%\SXCLAW`; product/package identity and `--user-data-dir` affect it.
- With the app fully closed, back up the complete profile and project directories to a separately authorized destination. For SQLite, preserve the complete closed profile rather than copying only a live database file.
- Do not delete `git-discards`, checkpoint blobs, database files, secrets, history or old backups as “regenerable caches.” They may contain the only recovery copy.
- Review logs before sharing. Redaction is defense in depth, not a guarantee that every private value is removed.

## What the evidence does and does not show

| Scenario | Evidence boundary |
|---|---|
| Saved source after controlled termination | Existing tests assert selected saved bytes remain. This does not prove every interrupted write is recoverable. |
| Unsaved editor buffers | Do not rely on crash recovery unless a dedicated persistence test proves it. Save and back up important changes. |
| Renderer crash | Historical tests observed a reload request, not necessarily a usable recovered renderer. |
| Profile restart | Historical crash test removed singleton files in a disposable fixture. Do not apply that procedure blindly to a real profile or running process. |
| Fresh profile diagnosis | May isolate a profile issue; retain the original profile untouched. No automatic recovery or credential transfer is implied. |
| Encrypted credentials | Do not export real secrets to plaintext. OS encryption may bind them to machine/user; copying files does not guarantee decryption elsewhere. |
| Installer/upgrade/downgrade | Configuration requests retention but execution and schema compatibility are unverified. No preserve-all guarantee. |
| Extension issue | Disable through the supported UI first. Preserve data before uninstall; deletion/retention semantics need explicit review. |

## Recovery procedure

Stop further writes, record the actual error, preserve the original files/profile, and work on a disposable copy. Use a documented, reviewed restore operation only after checking its preview and newer-file conflicts. Do not replace a real profile with an older schema or run an older installer over it without a validated version-pair recovery procedure and authorization.

The unpacked Windows candidate requires the entire directory tree, not only its executable. Hashes check byte identity, not publisher trust. No backup, restore, installation or deletion is performed by following this document alone.
