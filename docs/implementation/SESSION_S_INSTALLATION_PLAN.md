# Session S — official prerequisite and authorization plan

Date: 2026-11-04. **No installations, licences, system PATH edits, virtualization changes or reboots
are authorized.** This record does not execute an installer or borrow permission from prior sessions.

## Native debugger priority

Bounded discovery found no LLDB-DAP, GDB or clangd in the inspected locations. MSVC/CMake/Ninja already
exist and must not be reinstalled unnecessarily. Visual Studio's msvsmon/vsdebugeng files are not
standalone DAP adapters; no invocation/copy/redistribution is authorized by their presence.

| Component | Official source | Version/compatibility decision | Unlocks |
|---|---|---|---|
| Windows x64 LLDB-DAP | https://github.com/llvm/llvm-project/releases and https://lldb.llvm.org/use/lldbdap.html | Exact asset/patch must be confirmed before approval; choose a distribution explicitly containing lldb-dap, with Windows PE/PDB support. No latest version is invented. Current integration needs TCP --connection support; its availability must be checked for the actual binary. | Real MSVC Debug EXE/PDB breakpoint/locals/step test |
| clangd | https://clangd.llvm.org/installation and https://github.com/clangd/clangd/releases | Exact Windows x64 release and package notices must be verified. Use generated compile_commands from the selected Ninja configuration. | Real C++ completion/hover/definition/diagnostics |
| GDB alternative | https://www.gnu.org/software/gdb/ | GDB 14+ with DAP build support; a GCC/DWARF route is separate from selected MSVC/PDB and cannot silently replace it. | Native DAP only for a compatible real target |
| NetCoreDbg | https://github.com/Samsung/netcoredbg/releases | Compatible release/runtime combination; managed CoreCLR only, not C++ or legacy Framework substitute | Managed .NET debugging after SDK installation |

LLVM/LLDB/clangd current upstream license: Apache-2.0 with LLVM exceptions. GDB: GPLv3-or-later.
NetCoreDbg: MIT with dependency notices. Review exact distribution licences and provenance; stat
fingerprints and PE/PDB identity checks are not publisher authenticity checks.

Required post-install native acceptance: exact binary/version/architecture → compile real selected
MSVC sample with Debug symbols → RSDS/PDB GUID+age preflight → DAP initialize/launch/configuration →
verified source breakpoint → known answer=42/stack/step/continue → stdout and owned cleanup. No static
symbol test or mock DAP response satisfies this requirement.

## Candidate release metadata checked (not downloaded)

Official GitHub release API returned `llvmorg-23.1.5` during Session S. Windows x64 metadata listed:

- `LLVM-23.1.5-win64.msi`: 639,706,865 bytes.
- `clang+llvm-23.1.5-x86_64-pc-windows-msvc.tar.xz`: 901,309,624 bytes.
- `clang+llvm-23.1.5-x86_64-pc-windows-msvc.tar.zst`: 276,368,249 bytes.

Source: https://api.github.com/repos/llvm/llvm-project/releases/latest . These are toolchain assets,
NOT a confirmed standalone LLDB-DAP package; metadata does not prove the archives contain lldb-dap
or support this MSVC/PDB case. No asset downloaded, license accepted or version selected for install.
Archive content, checksums, installed footprint and compatibility must be verified before authorization.

## .NET and mobile dependencies

The Session R plan remains applicable: `SESSION_R_INSTALLATION_PLAN.md`. Existing installation selectors
support .NET/JDK/Android/initialized Flutter paths. The S source work never restores dependencies.

1. **.NET:** official Microsoft SDK matching project TFM/global.json, then compatible NetCoreDbg.
   Runtime 9.0.7 alone cannot compile. Confirm Windows edition/support lifecycle before promising
   vendor-supported deployment; exact package/patch, download footprint and selected path pending.
2. **Android:** actual project AGP dictates JDK/Gradle/SDK set. Official AGP 8.7 compatibility table
   names JDK 17, Gradle 8.9, Build Tools 34.0.0, max API 35. These are a compatibility example, not a
   license to install unrelated versions. Official source: developer.android.com/studio and
   developer.android.com/tools/sdkmanager.
3. **Official virtual device:** platform-tools + emulator + an actual repository-listed compatible
   x86_64 image/profile/AVD. No web phone mockup counts. WHP is disabled in the last real inventory;
   enabling it/reboot requires separate authorization, not inferred BIOS failure from WMI flags.
4. **Flutter:** official stable Windows archive from docs.flutter.dev/install/archive, containing its
   Dart SDK. Exact currently selected asset/version not verified; initialized cached tools required
   before using selector. Then authorized pub resolution and real Android/Flutter run/debug/reload.

## Per-component approval requirements

Before executing any future install, record: exact version/asset URL/checksum, installation path,
license terms/notices, verified download size and installed footprint (unknown now), current free disk,
privilege need, reboot possibility, compatibility with existing toolchains, expected capability,
verification commands and removal/rollback ownership.

Last measured R host: 25.16 GB RAM, C: about 47.95 GB and D: about 628.85 GB free; these are historical
capacity measurements and must be rechecked. Do not invent new capacity or archive sizes. User-local
archive installs may avoid elevation where supported; system installers and hypervisor changes may
not. Preserve existing runtimes/AVDs/data; remove only explicitly owned newly installed components.

M10, VAVD-M5 and Flutter M12 remain **INCOMPLETE**. No native debugger, .NET SDK or mobile real
acceptance is claimed until the actual prerequisite and its journey succeed.
