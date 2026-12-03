# rc86 Windows extension workspace

Open a trusted general coding project, choose **Extensions → Open VS Code extension workspace**, and install runtime extensions from Open VSX or a VSIX inside that window. The bundled VSCodium workbench opens the same project directory with its own editor buffers and extension registry. Save changes before switching editors. On the first visit, use the workbench's Workspace Trust control for the project. SXCLAW's AI dock remains in the original window.

Microsoft Python 2026.10.0 and Code Runner 0.12.2 were installed in the actual user's workbench profile together with debugpy and Python Environments. The packaged test opened a Python project from SXCLAW, used the interpreter picker, ran a Python script through Code Runner and read the expected value 55 from a file written by the script. The journey took 47.3 seconds. [Packaged test](rc86-extension-run.json)

The Python package defaults its Environments view to disabled. The actual workbench profile now enables python.useEnvironmentsExtension. With this setting a fresh packaged test used the status-bar interpreter picker, executed the script, clicked the Python activity icon and verified the visible Environment Managers panel. The run passed in 42.6 seconds. [Test](rc86-python-panel.json) and [sidebar screenshot](rc86-python-panel-results/full-extension-workbench-P-5160c--on-the-same-SXCLAW-project/python-environments-sidebar.png).

The installed app kept Full motion, Numes DeepSeek, Reasoning Off and the chat layout. The previous installed runtime is available under SXCLAW-before-rc86. [Installed verification](rc86-installed.json)

The corrected unsigned installer is in release/rc86-verified and has SHA-256 E205970830A609A4F9DC059055AE165C223365D03D9EFFB154588D2171D86807. The initial packaging attempt excluded the host's nested dependencies. The packaging hook now extracts the verified distribution into the packaged resources and checks its executable entry point. The original service and workspace trust suites passed 29 checks. The separate package:signed command requires a publisher credential. This environment had no usable current-user signing identity or configured signing CI workflow.

Outstanding qualification includes third-party sign-in, the broader extension catalogue, native and Android visual designers, the Google APIs emulator ANRs and a signed clean-machine release. The AOSP preview qualification is recorded in DELIVERY-rc85.md.
