# Session Y — staged Flutter/Dart installation approval plan

**2026-11-05 · PLAN ONLY. NOT AUTHORIZED, NOT EXECUTED.** No Flutter/Dart SDK, package artifact, browser
tool, Android component, license acceptance, PATH change, virtualization change or reboot is authorized
by this document. Official links are information, not permission. Session Y source-level gates are
separate; runtime acceptance remains blocked until a verified, separately authorized installation exists.

## 0. Backup and disk gate precedes provisioning

[SESSION_X_GIT_RECOVERY.md](SESSION_X_GIT_RECOVERY.md) remains the recovery authority. The Session Y
read-only recheck observed **28,431,478,784 bytes / 26.47 GiB available** on the source volume, down from
Session X's earlier 34.19 GiB observation. Remeasure immediately before any approved stage. A preferred
full source+`.git` backup needs **at least 21 GiB on an independently approved destination**, plus
restore/verification space. No backup, cleanup, prune, staging or commit occurred. Do not delete Git
objects or user files to make room.

## 1. Choose one project tuple before any package

| Project target | SDK requirement | Notes |
|---|---|---|
| Standalone Dart package/console | An existing official Dart SDK, exact version matching `environment.sdk` | Prefer not installing a second Dart next to Flutter; Flutter normally bundles Dart. |
| Flutter application | One initialized official Flutter SDK (stable channel preferred unless the project requires another), matching `environment.flutter` | Its bundled Dart must satisfy the project Dart constraint. |
| Android target | Existing Android JDK/SDK/platform-tools/Build Tools plus one emulator/image/device, per [SESSION_X_INSTALLATION_APPROVAL.md](SESSION_X_INSTALLATION_APPROVAL.md) | No duplicate Android ownership or ADB server takeover. |
| Windows desktop target | Visual Studio C++ desktop workload and Windows SDK, separately authorized | Do not assume the existing VS installation has the C++ workload. |
| Web target | Installed supported browser and web build tools | Browser automation is a separate capability. |

For the current fixtures, exact Flutter version/revision, Dart version, Windows x64 archive URL, SHA-256
and license terms are **TBD**. Approving “latest Flutter” is insufficient.

## 2. Component record — unresolved facts block execution

| Component / publisher | Candidate | Official source | License / permissions | Size, verification and rollback |
|---|---|---|---|---|
| Flutter SDK / Google+Flutter contributors | Exact stable release/revision TBD; Windows x64 zip containing `bin/flutter.bat`, bundled Dart, `bin/cache/flutter_tools.stamp` | [Flutter Windows install](https://docs.flutter.dev/get-started/install/windows) | Review Flutter SDK terms and bundled components. User-owned directory; no machine PATH, elevation or reboot expected. | Download/expanded/cache bytes **unknown**. Verify official release digest where published, version/revision, executables and cache identity; rollback restores the prior SDK directory. |
| Dart SDK (standalone only) | Exact version TBD; Windows x64 archive with `dart.exe` | [Dart SDK archive](https://dart.dev/get-dart/archive) | Review Dart license. User-owned directory; no PATH change. | Bytes **unknown**. Verify version against `environment.sdk`; avoid duplicate SDK when Flutter is selected. |
| Pub packages / project dependencies | Exact resolved set TBD after reviewed `pub get` | [pub.dev](https://pub.dev) | Each package's license is a separate review. Package fetch may contact registries and execute build hooks during later builds/tests. | Download/cache bytes **unknown**. Capture command output, lockfile diff and cache growth; rollback restores prior lockfile/package config/cache snapshot, never `rm -rf` blindly. |
| Android mobile target | Existing components per Session X plan; exact image/device TBD | Session X plan | Android SDK/device terms and device authorization are separate. | Do not duplicate Android ownership. Verify JDK/SDK/ADB/image before emulator boot. |
| Windows desktop target | VS C++ workload + Windows SDK; exact workload/package versions TBD | [Flutter Windows desktop setup](https://docs.flutter.dev/platform-integration/windows/building) | Visual Studio license/workload consent and possible elevation/reboot are separate. | Bytes **unknown**. Verify `cl.exe`, Windows SDK and Flutter doctor output; rollback uninstalls only newly approved workload components. |
| Web target | Supported browser/tool versions TBD | [Flutter web](https://docs.flutter.dev/platform-integration/web/building) | Browser terms separate. | Bytes **unknown**. Verify installed browser/tool identity; no silent driver/browser install. |
| DevTools/VM service | Included with a compatible SDK/runtime session; no separate install planned | [Dart/Flutter DevTools](https://docs.flutter.dev/tools/devtools) | Covered by SDK terms. | Verify loopback VM service and DevTools version; never expose a VM endpoint publicly. |

## 3. Minimal staged sequence — each stage separately approved

0. **P0 backup:** independently approved destination ≥21 GiB, full source plus `.git`, sensitive files
   protected, counts/hashes/readability verified. Remeasure source and destination.
1. **Standalone Dart or Flutter SDK:** select one exact SDK/archive, verify digest/version/executables and
   cache identity, install side-by-side, select it in Environment; no global PATH change.
2. **Dependency resolution:** review `pubspec.yaml`, sources and lockfile diff; explicitly approve
   network Pub resolution; capture command/output/cache growth and license/review notes. SXCLAW's
   consent dialog must be used; no automatic restore.
3. **Static analysis/LSP acceptance:** with resolved packages, start a real Dart analysis session and
   verify diagnostics/completion/definition/reference before any runtime claim.
4. **Tests:** run real `dart test`/`flutter test` suites (and selected per-file tasks) through the
   managed runner; record genuine pass/fail/skip output.
5. **Target-specific provisioning:** authorize Android, Windows desktop or web separately. Do not install
   all platform artifacts by default.
6. **Runtime acceptance:** real run, breakpoint/stack/variables, hot reload followed by hot restart and
   cleanup on one exact device. Only then may M12 be considered, with its full acceptance journey.

## 4. Disk calculation and stop conditions

Before every approved stage record compressed download bytes, expanded SDK bytes, SDK cache growth, Pub
cache/package growth, build artifacts, device/AVD writable data and backup/verification space. Apply the
Master PRD headroom policy (**15% or 2 GiB, whichever is larger**, above modeled peak) in addition to the
source volume's current free space.

Stop and request revised approval if any source/version/hash/license/capacity fact is unknown, the
independent backup is unverified, checksum verification fails, the project SDK constraint changes, or a
package/build hook needs additional authorization. Do not substitute versions, accept licenses, elevate,
disable security software, enable virtualization features, change PATH or delete Git/user data.
