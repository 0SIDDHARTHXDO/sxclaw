import fs from 'node:fs'
import path from 'node:path'

const base = 'docs/implementation/session-ab-evidence'
const gate = JSON.parse(fs.readFileSync(path.join(base, 'final-gates.json'), 'utf8'))
const matrix = JSON.parse(fs.readFileSync(path.join(base, 'acceptance-matrix.json'), 'utf8'))
const a = JSON.parse(fs.readFileSync(gate.artifactManifest.path, 'utf8'))
const command = name => gate.commands.find(entry => entry.name === name)
const secs = name => (command(name).durationMs / 1000).toFixed(2)
const minutes = ms => (ms / 60_000).toFixed(2)
const normal = gate.packaged.runtimeEvidence[0]
const allCommandsZero = gate.commands.every(entry => entry.exit === 0)
const verdict = allCommandsZero && gate.packaged.unexpected === 0 && gate.artifactManifest.allComparedBundlesIdentical
  ? 'CONDITIONAL GO — local unsigned limited technical preview only; NO-GO for public distribution/v1.0 Stable.'
  : 'NO-GO — final acceptance has failed checks; see exact receipts.'
const perf = JSON.parse(fs.readFileSync(path.join(base, 'final-packaged-performance/session-p-performance.json'), 'utf8'))
const aiPerf = JSON.parse(fs.readFileSync(path.join(base, 'final-packaged-performance/session-q-ai-typing.json'), 'utf8'))
const extPerf = JSON.parse(fs.readFileSync(path.join(base, 'final-packaged-performance/session-j.json'), 'utf8'))
const matrixSummary = Object.entries(matrix.counts).map(([key, value]) => `${value} ${key}`).join(', ')
const skips = gate.electron.skippedDetails.map(entry => `- \`${entry.file}\`: ${entry.title}`).join('\n')
const text = `# Session AB — Windows desktop candidate engineering report

**Date:** ${gate.recordedAt.slice(0, 10)}  
**Completion:** **PARTIALLY COMPLETE against the full directive; local package/installer generation and the selected acceptance gates are verified.**  
**Release verdict:** **${verdict}**  
**Version:** ${gate.version} · Windows x64 · unsigned · local only.  
**Receipts:** \`session-ab-evidence/final-gates.json\`, \`acceptance-matrix.json\`, and \`${gate.artifactManifest.path}\`.

## A. Executive summary

A real \`SXCLAW.exe\` and NSIS installer were built with the existing electron-builder toolchain.
The executable was launched without a dev server/source app argument and exercised against real
files, native modules, local provider fixtures, compatible VSIX packages and installed developer
tools. The final selected packaged suite passed **${gate.packaged.expected} tests**, with
**${gate.packaged.unexpected} failures, ${gate.packaged.skipped} skips, ${gate.packaged.flaky} flaky**.

The full directive has **100 IDs**: **${matrixSummary}**. Missing installation/upgrade/uninstall,
identity, broader adversarial, legal/advisory and long-duration evidence is not silently marked
complete. Installer generation is not installation; no installer was executed, signed or published.

## B. Session AA baseline

All 1,474 AA source hashes matched before changes. Actual AA raw results: 5,807 unit passes +6
skips, 173 source Electron passes +8 skips, visual23/23. AB baseline review corrected AA's
microbenchmark units (6.7/39.4 **ms**, not µs), its small-payload description, and its implied
transport memory guarantee. IPC admission runs after Electron deserialization. The LSP fixture's
prior disappearance is observed; attribution to OS cleanup/authorization was not independently
established. See \`session-ab-evidence/baseline-corrections.md\`.

## C. Repository integrity

Actual root verified as \`C:/Users/SIDHU/Documents/NEWAP\`. Unborn master, zero refs/tracked files,
32-byte index, pre-existing 1,335 packed objects and 179 Git-classified temporary entries retained.
No Git cleanup, staging, commit, push, reinitialization or backup replacement. No independent backup
was created or certified. Baseline disk observation: 23,810,383,872 bytes free. Old release outputs
were preserved; candidates used distinct rc1–rc5 directories. A truncated ignored-path audit was
explicitly flagged rather than treated as a complete count.

## D. Packaging architecture

Electron ${gate.environment.versions.electron}, electron-vite ${gate.environment.versions['electron-vite']},
electron-builder ${gate.environment.versions['electron-builder']}; existing configuration extended by
\`electron-builder.rc.yml\`. Uses installed Electron distribution and native binaries; no package
installation or native compiler rebuild. Built main/preload/renderer, gateway and extension-host
chunks, Monaco workers/TextMate data and the existing Node runtime archive are packaged.
ONNX Windows x64 DLLs unpack beside the addon; PTY helpers and ripgrep remain real filesystem files.
Maps, dependency test folders, test/spec files and non-target native builds are excluded.

## E. Windows application identity

Existing appId \`com.siddharth.sxclaw\`, product \`SXCLAW\`, internal name \`openassist-desktop\`,
icon and storage identity retained. Packaged version **${gate.version}**; Windows numeric executable
version **${gate.executable.Version}**; installer version **${gate.installer.Version}**. Prerelease
identity is not 1.0 Stable. No legal publisher/certificate was invented. Taskbar/Start Menu/shortcut
and full icon consistency after installation are NOT TESTED, not inferred from file metadata.

## F. Packaged application

- Directory executable: \`release/session-ab-rc5/win-unpacked/SXCLAW.exe\`
- Executable size: **${gate.executable.Size.toLocaleString('en-US')} bytes**
- SHA-256: \`${gate.executable.SHA256.toLowerCase()}\`
- Windows signature status: **${gate.executable.SignatureStatus}**, no signer.

The **whole win-unpacked directory** is required. A standalone copied EXE is not the distribution.
Final acceptance asserts actual executable/isPackaged/userData/cwd and ASAR renderer identity.
All **${a.bundles.length} packaged bundle files match the freshly rebuilt output**; source hash
identity **${gate.source.identity}**, ${gate.source.count} files, unchanged through the final chain.

## G. Installer

- \`release/session-ab-rc5/SXCLAW-${gate.version}-x64-unsigned.exe\`
- **${gate.installer.Size.toLocaleString('en-US')} bytes**, **${gate.installer.SignatureStatus}**
- SHA-256: \`${gate.installer.SHA256.toLowerCase()}\`

Actual NSIS build exit0, assisted per-user/no-elevation/no-auto-launch configuration, no update
publication. **Not executed.** Install/upgrade/uninstall/clean-machine, shortcuts and installed
registry effects remain BLOCKED pending authorized disposable Windows environment. See
\`WINDOWS_INSTALLER_ACCEPTANCE.md\` for the exact procedure.

## H. Startup and first run

Normal-startup test removes OPENASSIST/ELECTRON/SXCLAW development flags, uses a disposable user
profile as cwd, launches the actual executable, loads native SQLite/ONNX/PTY and verifies the
Windows protocol registration is unchanged. The real bundled runtime setup job completes and its
Continue button is used. Local-only candidate builds explicitly clear hosted sign-in configuration;
no auth bypass is added. Hosted account authentication is not accepted by this build.

Final normal-run sample: first window **${normal?.firstWindowMs?.toFixed(2)} ms**, usable editor
**${normal?.usableEditorMs?.toFixed(2)} ms**, including setup and UI navigation. This is fresh-profile
on a warm host, **not cold-OS or clean-machine certification**.

## I. Monaco and source operations

Packaged open/edit/save with exact disk contents, restart/tab/pin/cursor/selection restoration,
external edit refusal and missing-file retry are verified by named journeys. Five worker categories
(editor, JSON, CSS, HTML, TypeScript) complete actual initialization/reply handshakes. Presence of
files alone is not the claim. No renderer UI styling was changed.

## J. AI providers

Controlled loopback BYOK fixtures prove exact endpoint/model routing, real context reads, streaming,
normal secure provider storage and interrupted/Stop behavior in the packaged Agent journey.
The no-fallback policy is retained; no fallback chain was implemented. No live hosted credentials
were supplied or sent; selectors alone are not acceptance. Package scan finds no credential-shaped
values; this is a bounded static detector, not universal secret certification.

## K. Inline AI source editing

Central Monaco red/green preview, no forced fullscreen/split/hijack, per-hunk accept/reject,
multi-file decisions across restart, stale-source/dirty-buffer/path/symlink refusals and cross-window
proposal isolation pass through real packaged production services. Unapproved source stays unchanged.
No source-writing shortcut was introduced for packaging.

## L. Extension Marketplace and host

Real compatible local VSIX packages are installed/activated through the production paths; activity
view, tree, commands, prompts, output, configuration, secure webviews/messages, permission refusal,
crash isolation and uninstall cleanup are tested. Registry fixtures remain distinct from live Open
VSX availability. No arbitrary VS Code API or cryptographic publisher verification is claimed.

## M. Language workflows

Real Node/Python run/debug, MSVC C++ build and CMake/CTest paths execute where installed. Metadata
and refusal journeys preserve .NET runtime-vs-SDK/global.json, Android project/SDK/device and
Flutter/Dart dependency/readiness truth. Real Android/Flutter/.NET/native debugger/device acceptance
remains blocked where prerequisites are absent; M11 also retains POC/implementation scope.

## N. Multi-window reliability

Separate project windows retain source/layout/toolchain/AI/extension/task/debugger state. Closing
Android/Flutter project A leaves B's Node debugger and source alive. Same-project focus policy,
concurrent tasks and cancellation, independent debuggers and dirty-close decisions are exercised.
No claim extends beyond the named scenarios or to multi-hour use without evidence.

The rc4 expanded soak exposed a real Windows cancellation race: taskkill completed and the cmd
parent exited, but a late descendant retained output pipes. The project-owned Windows Job Object
launcher now assigns a suspended task before resuming it, owns all descendants, and terminates the
job on control-pipe EOF. The service still waits for real process close. Task/helper unit tests
passed83/83 and the repaired rc5 passed10 consecutive100-cycle timing-sweep soaks (1,000 cycles).
This introduces an explicit Windows .NET Framework runtime prerequisite, not a general sandbox.
See windows-job-owner-repair.md and retained process traces. Earlier green rc4 subsets did not
certify the later failing lifecycle scenario.

## O. Persistence and migration

UserData is outside immutable application files. Packaged profile restarts restore workspace/tabs,
layouts, extension and fixture state. Missing projects/files remain recoverable rather than being
deleted. No prior installed-version migration, cross-machine secret recovery or installer upgrade
was executed; those remain BLOCKED/NOT TESTED.

## P. Security and supply chain

Renderer override and Windows protocol ownership hardened; native resource placement verified;
internal test credential canaries removed from package, not detector-allowlisted. rc5 package scan:
${gate.packageScan.scannedFiles} files / ${gate.packageScan.scannedBytes.toLocaleString('en-US')} bytes /
${gate.packageScan.canaries} canaries, zero matches/profile paths/read errors/unwanted config paths.
Manifest SBOM, lockfile input inventory, upstream notices and bundled Node hash/license evidence
are archived. **ONNX license text and broader binary/advisory review remain incomplete.**
No remote audit upload, auto-update feed, signing or public distribution occurred. Explicit packaged
malformed raw IPC/forged-sender matrix still has untested coverage; source-unit results do not erase it.

## Q. Performance

Final packaged renderer samples: file open median **${perf.coldOpenMs.median} ms**, p95 **${perf.coldOpenMs.p95} ms**;
30-tab switch median **${perf.warmSwitchMs.median} ms**, p95 **${perf.warmSwitchMs.p95} ms**;
per-key typing median **${perf.perKeyTypingMs.median} ms**, p95 **${perf.perKeyTypingMs.p95} ms**;
typing during streaming median **${aiPerf.medianMs} ms**, p95 **${aiPerf.p95Ms} ms**.
Extension install **${extPerf.installVsixMs} ms**, activation **${extPerf.treeActivationMs} ms**,
webview **${extPerf.webviewStartupMs} ms**; processes **${extPerf.metricsWithHosts}→${extPerf.metricsAfterStop}**
after Stop. See \`final-packaged-performance/\` for actual samples and limits. Bounded/100-cycle soak
is not multi-hour leak certification; RSS is observation, not proof.

## R. Accessibility and UX

Five packaged core accessibility checks cover keyboard/focus/reduced motion, computed contrast,
125/150/200% scaling, forced colors and semantics. Full screen-reader/WCAG certification is not
claimed. Visual23/23 uses the existing baseline; Marketplace hover capture was made explicit to
match its approved interaction state. No baseline update or tolerance increase occurred.

## S. Full quality gates

| Gate | Command result / exact counts |
|---|---|
| Typecheck | exit ${command('typecheck').exit}, ${secs('typecheck')} s |
| Unit | exit ${command('unit').exit}; **${gate.unit.passed} passed +${gate.unit.skipped} skipped**, ${gate.unit.total}; ${gate.unit.filesPassed} files +${gate.unit.filesSkipped} skipped; Vitest ${gate.unit.durationSeconds} s |
| Build | exit ${command('build').exit}, ${secs('build')} s |
| Redaction | exit ${command('redaction').exit}; ${gate.redaction.files} files / ${gate.redaction.bytes} reported bytes |
| Source Electron | exit ${command('electron').exit}; **${gate.electron.expected} passed / ${gate.electron.unexpected} failed / ${gate.electron.skipped} skipped**, ${minutes(gate.electron.duration)} min, flaky${gate.electron.flaky} |
| Visual | exit ${command('visual').exit}; 23/23, zero baseline approvals |
| Calibration | exit ${command('calibration').exit}; INSUFFICIENT-EVIDENCE19/60, gates not earned |
| PRD | exit ${command('prd').exit}; 115 groups/30 backlog, structure only |
| Packaged executable | exit ${command('packaged').exit}; **${gate.packaged.expected} passed / ${gate.packaged.unexpected} failed / ${gate.packaged.skipped} skipped**, ${minutes(gate.packaged.duration)} min, flaky${gate.packaged.flaky} |
| Bundle/artifact/freeze | exits ${command('artifact-manifest').exit}/${command('verify-freeze').exit}; ${a.bundles.length} bundle matches; ${a.artifacts.length} artifacts; ${gate.source.count} frozen inputs |

Raw command arrays, logs, timestamps/durations, test failures/skips and identity are in final-gates.json.
Unit skips are the six external real-tool cases. Source Electron skips:
${skips}

Failed attempts are retained: first core setup-modal race, native-test dynamic import mismatch,
inherited hosted auth configuration, test canaries in archive, final-attempt1 visual hover mismatch
and language-worker test bootstrap, plus final-attempt2's reproduced taskkill/descendant-pipe race.
The latter required a production Windows Job Object owner and new rc5 artifacts. Focused repairs
and repeated packaged timing sweeps passed; the complete chain was rerun. No
assertions were weakened and no skipped external test is counted as a pass.

## T. Artifact manifest

\`${gate.artifactManifest.path}\` lists all **${a.artifacts.length}** candidate/installer files,
size and SHA-256, package config hash, source identity and per-bundle comparison. Windows signature
receipts independently verify unsigned status. A hash records integrity, not publisher authenticity.

## U. Known limitations

The ${matrix.total}-ID matrix contains ${matrixSummary}. Missing full installer acceptance,
notice/advisory review, signed updates, installed identity/icon checks, expanded packaged adversarial
cases, cold-machine/multi-hour tests and live external providers/toolchains remain explicit.
Neither the source nor packaged green suite is a complete product/release certification.

## V. Release verdict

**${verdict}**

The selected package workflows are usable and evidence-backed, but the full directive is **partially
complete**. Public/stable release remains blocked; do not describe outstanding engineering as merely
“one user decision away.” See \`SXCLAW_V1_RELEASE_READINESS.md\`.

## W. Remaining product roadmap

Complete packaged adversarial/recovery/identity and extended-duration evidence; resolve exact-version
notices/binary inventory/advisories; obtain authorized isolated install/upgrade/uninstall environment;
then legitimate signing/update trust and chosen external toolchain/device/provider acceptance.
Preserve review-first install, no implicit AI fallback, source approval/revision/ownership guards,
no unauthorized system/Git changes, and honest calibration. Detailed list: remaining-acceptance.md.

## X. Repository and system integrity

No project source deletion, Git cleanup/reinitialization/staging/commit/push, backup replacement,
system-wide PATH/virtualization/firewall/service/startup mutation, SDK installation, signing,
installer execution, update publication or external artifact upload. New tests create and remove
only their disposable fixture/profile data. Source/input hash verification passed after all accepted
gates; old candidates and failed evidence remain retained.
`
fs.writeFileSync('docs/implementation/SESSION_AB_FINAL_REPORT.md', text, { flag: 'wx' })
console.log(JSON.stringify({ verdict, counts: matrix.counts, sourceIdentity: gate.source.identity }))
