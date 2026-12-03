# SXCLAW — User Guide

CURRENT AH: PARTIAL / NO-GO. See final-gates.json: unit5888/6skip; latest source185pass/1fail/9skip (LNK1168 unresolved); rc3 targeted package11/11, full current package not run. Earlier rc1 full gates are historical.


**Current AH engineering candidate: `0.1.0-rc.ah.1`, Windows x64, unsigned, local testing only.** Full-product release is not approved. The old rc5 artifact does not contain AH repairs.

## Safe launch and prerequisites

Use the entire `release/session-ah-rc1/win-unpacked` tree, not only its executable. No AH installer has been executed. Do not bypass Windows security warnings; publisher trust must be resolved through an authorized process. The task owner uses the installed Windows .NET Framework runtime. Additional compilers/debuggers/SDKs are separate dependencies.

The candidate is built without hosted sign-in configuration. Use **Continue offline** for local testing. First-run hydration provisions the bundled runtime inside the disposable profile. Optional installation features exist in the application; nothing should be installed without its own authorization.

## Three work areas

- **AI Agent:** chat, explicit tool approvals, history and context. Configured providers may receive selected content; review context before sending private information.
- **Computer / Automations:** device capability, skills and schedules. Desktop control requires opt-in and task consent. Pause/Stop are visible controls; supported scope must be verified, not assumed universal.
- **Code:** Monaco, Explorer, search, terminal, tasks, tests, debugger, projects and compatible extensions.
- **Meeting Notes:** manual notes, explicit local audio recordings and browser dictation/read-aloud where available.

## Voice and privacy

Microphone access is restricted to the main app document and asks for explicit consent. **Starting microphone** is distinct from **Listening**; either can be cancelled. Stop/navigation releases recording tracks even when saving is delayed. Recorded files wait for transcription—automatic recorded-file transcription is not implemented here.

Browser dictation may send audio to its speech service; offline processing is not guaranteed by selecting a local language model. Hindi/Hinglish recognition and a continuous Jarvis speech loop are not certified. AH tested real recording with synthetic input, not your physical microphone or speech accuracy.

## AI source review

Open a file/selection and use `Ctrl+I`. Review proposals in the central inline red/green view. Generation/preview/reject do not authorize disk writes. Approve the intended hunks/files and apply; stale/dirty conflicts must be resolved rather than overwritten. Multi-file all-or-nothing atomicity is not guaranteed.

## Providers and schedules

Configure a provider and verify its model through settings. Keys belong in the application’s secret UI, never in chat or logs. Schedules offer exact provider/model choices. Legacy model-only/default selections fail if multiple providers make the choice ambiguous; they do not silently switch. Valid cron schedules use the existing timezone evaluator. Scheduled chat currently does not expose arbitrary tools.

## Compilers, debuggers and extensions

Installed Node/Python/MSVC paths have existing targeted acceptance; native C++ DAP, .NET SDK, Android and Flutter runtime acceptance depend on actual authorized installations/devices. A detected project or registered adapter is not proof it builds/debugs. Review VSIX permissions; only compatible extension APIs are supported.

## Accounts and recovery

Do not assume signing out or changing an app account isolates local chats, providers or workspaces in one OS profile; that remains an open audit finding. Use disposable profiles for engineering tests. Preserve original data before recovery. Never delete checkpoint blobs or git-discard data as a cache, and do not downgrade an original profile without a validated version-pair procedure. See `SXCLAW_BACKUP_AND_RECOVERY.md`.

## Testing status

See `SESSION_AH_MASTER_CAPABILITY_MATRIX.json` and current AH receipts. Unit, synthetic audio, real service integration, source Electron and packaged tests are different evidence layers. Passing a subset is not security certification or full three-pillar release readiness.
