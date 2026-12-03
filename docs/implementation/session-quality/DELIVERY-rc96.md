# SXCLAW RC96 application review

The Windows x64 build is installed on the review machine. The launch check read version `0.1.0-rc.manual.96`, the saved Numes DeepSeek model and the existing motion preference from the installed executable. The previous runtime is backed up in `%LOCALAPPDATA%\Programs\SXCLAW-before-rc96`. [Installer](../../../release/rc96-round/SXCLAW-0.1.0-rc.manual.96-x64-unsigned.exe) · [Artifact checksum](rc96-artifact.json) · [Installed launch](rc96-installed.json)

## Findings and changes

| Finding | Change |
| --- | --- |
| From Computer or Code, Account → Open settings could close the account dialog while leaving Settings hidden. The global Settings shortcut and several palette destinations had the same ownership issue. | Panel navigation now selects the section that owns the destination. Agent panels expand on navigation. Computer commands select the requested device, schedule, skills, adapters or channels panel. The debug command routes into Code. |
| Computer had no focusable main landmark. The shell's skip button and F6 cycle could bypass the active workspace. | The Computer workspace is now the focusable main landmark while mounted. |
| Agent completion toasts were suppressed when working in another section, while the active chat could receive a redundant toast. | A focused Computer or Code window can show the completion and return the user to Agent. OS notifications, quiet hours and the notification preference retain their existing checks. |
| The scheduler test expected its model picker to use a legacy combobox and exited before testing the schedule. | The test opens the actual listbox button, selects the automatic model policy, validates a cron expression and checks the next five runs. |

## Evidence

The initial RC95 review passed 16 of 17 workflows. The scheduler assertion is recorded in the [initial results](rc95-app-round.json). The final renderer unit suite passed 1,988 tests with zero failures or skips. [Unit results](rc96-renderer.json)

The reviewed environment is one Windows x64 machine. No physical Android device was attached during this round. The installer is unsigned. Third-party account login, external relay operation and compatibility across the entire VSIX registry require separate qualification.
