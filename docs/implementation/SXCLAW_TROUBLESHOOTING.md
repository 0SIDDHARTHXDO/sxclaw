# SXCLAW — Troubleshooting

**AH unsigned engineering candidate. Diagnoses below are possibilities, not automatic root-cause claims.**

## Startup and runtime

- Keep the whole unpacked directory. If Windows/antivirus refuses it, do not bypass protection; preserve the error and resolve trust through an approved process.
- A missing offline button can reflect build-time hosted-auth configuration. Do not patch auth enforcement to get into an account.
- First-run failures may involve storage, permissions, verification or missing resources. Read the actual error before retrying. Do not delete unrelated caches/backups or change global security settings.

## Source changes

Save/apply conflicts mean the source or buffer no longer matches the reviewed revision. Preserve both versions and review them. Reloading can discard unsaved edits; do not recommend it without checking. Unsaved crash recovery and every interrupted save are not guaranteed. Never use destructive Git cleanup as a repair shortcut.

## Voice

- Starting microphone is a pending request; cancel it if unwanted.
- Denied microphone requests must stay denied. Do not bypass OS privacy settings.
- Browser dictation may be unavailable even when an API exists, or may require a remote speech service. No bundled offline transcription is promised.
- Recordings stop independently of saving; if save fails, retain the error. Current clips are capped at 24 MB.
- Physical multilingual recognition/speaker/duplex behavior remains unaccepted.

## Schedules

Select an exact verified provider/model. Ambiguous old model-name/global choices fail rather than selecting another provider. Cron uses six fields with `0` seconds and an explicit timezone. Scheduled chat does not provide arbitrary tools. A cancelled scheduler row is not proof that any unrelated external process stopped.

## Build/debug/extensions

Missing tools require explicit installation authorization and genuine validation. A runtime host is not a .NET SDK; PDB presence is not debugger acceptance. Unsupported VSIX APIs remain unsupported. Use review/permission UI rather than direct registry installation. Keep fixture and real runtime acceptance separate.

## Logs and recovery

Use the actual verified profile directory; do not assume its AppData name. Review/redact the minimum relevant log excerpt before sharing and obtain consent for transmission. Never promise logs contain no private values. Preserve original profiles/projects before recovery; do not delete git-discard/checkpoint blobs or reinstall an older version over a newer original profile without a validated procedure.

See `SESSION_AH_CONTINUATION.md`, `SESSION_AH_SECURITY_REPORT.md` and `SXCLAW_KNOWN_LIMITATIONS.md` for open findings.
