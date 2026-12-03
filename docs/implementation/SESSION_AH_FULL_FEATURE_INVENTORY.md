# Session AH — full-product feature inventory

87 source-backed feature rows. Current candidate rc4; 13/13 final-chain stages green; overall mission PARTIAL / NO-GO.

| ID | Pillar | Feature | Status | Priority |
|---|---|---|---|---|
| AUTO-01 | Automation | Natural-language agent execution | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-02 | Automation | Authorized file read/write/edit tools | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-03 | Automation | Approved shell commands | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-04 | Automation | Browser opening and actions | INTEGRATION VERIFIED | P2 |
| AUTO-05 | Automation | Visible desktop operator and controls | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-06 | Automation | Windows UI automation and capture | EXTERNAL-RUNTIME VERIFIED | P2 |
| AUTO-07 | Automation | Planning and task graph | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-08 | Automation | Grounding and verified completion | UNIT VERIFIED | P1 |
| AUTO-09 | Automation | Bounded recovery and checkpoint resumption | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-10 | Automation | Schedules and heartbeat | PARTIAL | P2 |
| AUTO-11 | Automation | Task history and review | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-12 | Automation | Checkpoint preview and revert | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-13 | Automation | Skills installation and execution | IMPLEMENTED / UNVERIFIED | P2 |
| VOICE-01 | Voice | Microphone admission and consent | INTEGRATION VERIFIED | P0 |
| VOICE-02 | Voice | Meeting microphone recording | INTEGRATION VERIFIED | P0 |
| VOICE-03 | Voice | Speech recognition and dictation | PARTIAL | P1 |
| VOICE-04 | Voice | Speech synthesis and stop | IMPLEMENTED / UNVERIFIED | P2 |
| VOICE-05 | Voice | Voice preferences | IMPLEMENTED / UNVERIFIED | P2 |
| VOICE-06 | Voice | Continuous conversational loop and barge-in | PARTIAL | P1 |
| VOICE-07 | Voice | English Hindi and Hinglish speech | IMPLEMENTED / UNVERIFIED | P1 |
| CROSS-01 | Cross-pillar | Voice to agent draft | IMPLEMENTED / UNVERIFIED | P2 |
| CROSS-02 | Cross-pillar | Voice to IDE chat | IMPLEMENTED / UNVERIFIED | P2 |
| CROSS-03 | Cross-pillar | Voice to approved IDE source proposal | IMPLEMENTED / UNVERIFIED | P2 |
| CROSS-04 | Cross-pillar | Approved AI edit to build and test | E2E VERIFIED | P2 |
| AI-01 | Shared | Provider and exact model selection | IMPLEMENTED / UNVERIFIED | P2 |
| AI-02 | Shared | Anthropic and Gemini routing | IMPLEMENTED / UNVERIFIED | P2 |
| AI-03 | Shared | Agent state and tool execution | IMPLEMENTED / UNVERIFIED | P2 |
| AI-04 | Shared | Memory search daily notes and undo | IMPLEMENTED / UNVERIFIED | P2 |
| AI-05 | Shared | Chat sessions branching retry and export | IMPLEMENTED / UNVERIFIED | P2 |
| AUTH-01 | Shared | Login signup recovery and logout | PARTIAL | P0 |
| AUTH-02 | Shared | Profile and account settings | IMPLEMENTED / UNVERIFIED | P2 |
| AUTH-03 | Shared | External authentication return website | IMPLEMENTED / UNVERIFIED | P2 |
| DATA-01 | Shared | Preferences and application settings | IMPLEMENTED / UNVERIFIED | P2 |
| DATA-02 | Shared | Encrypted secrets | IMPLEMENTED / UNVERIFIED | P2 |
| DATA-03 | Shared | Database migrations and preservation | IMPLEMENTED / UNVERIFIED | P2 |
| DATA-04 | Shared | Workspace state persistence | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-01 | IDE | Monaco editing tabs and splits | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-02 | IDE | Explorer source operations and search | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-03 | IDE | Project creation and project library | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-04 | IDE | Project-aware AI context | IMPLEMENTED / UNVERIFIED | P2 |
| EDIT-01 | IDE | Inline red/green proposals and approval | IMPLEMENTED / UNVERIFIED | P2 |
| EDIT-02 | IDE | Multi-file proposal and undo | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-05 | IDE | Coding agent | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-06 | IDE | Inline completions | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-07 | IDE | Terminal and process lifetime | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-08 | IDE | Tasks run-file and saved configurations | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-09 | IDE | Build plans profiles and artifacts | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-10 | IDE | Test discovery and execution | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-11 | IDE | Git status diff clone and operations | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-01 | IDE | Language servers hover rename completion | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-02 | IDE | Debug launch attach and breakpoints | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-03 | IDE | Formatting lint syntax and EditorConfig | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-04 | IDE | C++ CMake CTest and native debug | FAILED | P1 |
| LANG-05 | IDE | .NET projects and debugging | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-06 | IDE | Android build and artifacts | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-07 | IDE | Android devices and emulator | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-08 | IDE | Flutter Dart run debug hot reload | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-09 | IDE | Python run and debugging | IMPLEMENTED / UNVERIFIED | P2 |
| LANG-10 | IDE | Node TypeScript run and attach | IMPLEMENTED / UNVERIFIED | P2 |
| EXT-01 | IDE | Marketplace and VSIX review/install | IMPLEMENTED / UNVERIFIED | P2 |
| EXT-02 | IDE | Extension activation commands and views | E2E VERIFIED | P2 |
| EXT-03 | IDE | Extension sandbox webviews and auth | IMPLEMENTED / UNVERIFIED | P2 |
| WIN-01 | Shared | Multiple windows and ownership | E2E VERIFIED | P0 |
| WIN-02 | Shared | Close handshake and dirty source protection | IMPLEMENTED / UNVERIFIED | P2 |
| SEC-01 | Shared | Privileged IPC admission | E2E VERIFIED | P0 |
| SEC-02 | Shared | Tool permissions and approval history | E2E VERIFIED | P2 |
| SEC-03 | Shared | Prompt injection and desktop ACL | IMPLEMENTED / UNVERIFIED | P2 |
| SEC-04 | Shared | Redacted logs and diagnostic export | IMPLEMENTED / UNVERIFIED | P2 |
| REC-01 | Shared | Renderer crash and profile restart | PARTIAL | P1 |
| REC-02 | Shared | Backup migration and rollback guidance | PARTIAL | P1 |
| PERF-01 | Shared | Performance diagnostics and soak | IMPLEMENTED / UNVERIFIED | P2 |
| A11Y-01 | Shared | Keyboard focus announcements and localization | IMPLEMENTED / UNVERIFIED | P2 |
| PKG-01 | Shared | Production Windows launch and native assets | PACKAGED VERIFIED | P2 |
| PKG-02 | Shared | Installer upgrade and uninstall | BLOCKED | P1 |
| REL-01 | Shared | Update check and signing | IMPLEMENTED / UNVERIFIED | P2 |
| REL-02 | Shared | Dependency and license compliance | IMPLEMENTED / UNVERIFIED | P2 |
| REL-03 | Shared | Release guides and pilot readiness | PARTIAL | P1 |
| ENV-01 | Shared | Toolchain discovery and selection | IMPLEMENTED / UNVERIFIED | P2 |
| ENV-02 | Shared | Runtime provisioning repair and first run | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-12 | IDE | HTML visual designer source roundtrip | IMPLEMENTED / UNVERIFIED | P2 |
| IDE-13 | IDE | Web preview isolation | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-14 | Automation | Telegram pairing and channel execution | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-15 | Automation | Remote computer pairing | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-16 | Automation | Document spreadsheet and presentation adapters | IMPLEMENTED / UNVERIFIED | P2 |
| AUTO-17 | Automation | Adobe Resolve and media adapters | IMPLEMENTED / UNVERIFIED | P2 |
| UX-01 | Shared | Tutorials onboarding and task templates | IMPLEMENTED / UNVERIFIED | P2 |
| UX-02 | Shared | Notifications quiet hours and status | IMPLEMENTED / UNVERIFIED | P2 |
