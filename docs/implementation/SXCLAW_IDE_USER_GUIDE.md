# SXCLAW — IDE user guide

The production **Code** workspace provides the existing Monaco editor, project Explorer/search, terminal/tasks/tests/build, debugger, AI context/review and compatible extensions. See the main `SXCLAW_USER_GUIDE.md` for candidate restrictions.

## Source-safe AI cycle

1. Open a permitted project and select the intended file/region.
2. Choose the exact configured provider/model and review context.
3. Use `Ctrl+I` or the AI action UI to request a proposal.
4. Inspect inline red/green changes in the central editor.
5. Reject unwanted hunks/files. Preview and reject do not authorize writes.
6. Apply only explicit approvals. Stale disk or dirty-buffer conflicts must be resolved without overwriting newer work.
7. Run the supported build/test using the actual selected toolchain. AH verified this cycle with MSVC/CTest and a loopback model fixture.

## Other controls

Use task/debug Stop for the owned run. Independent project windows keep their workspace services separate; approval requests are bound to the originating native window. Compatible VSIX installation requires review and permissions. Unsupported APIs are not silently emulated.

Missing .NET/native-debug/Android/Flutter prerequisites must be installed only with separate authorization and then genuinely tested. A project template or adapter registration is not proof of runtime support. Voice dictation may populate a draft but does not authorize source writes or arbitrary commands.

Keep backups; do not assume unsaved crash recovery or cross-account data isolation. Do not bypass security warnings or use destructive Git cleanup to repair the app.
