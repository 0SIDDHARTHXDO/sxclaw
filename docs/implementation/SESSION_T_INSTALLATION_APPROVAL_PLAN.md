# Session T — focused installation approval plan

**No download, extraction, installer, license acceptance, system PATH edit or elevation is authorized.**
This is a decision record, not an instruction to install. MSVC, CMake and Ninja already exist and are not
part of this request. Actual native debugging and clangd semantic acceptance remain blocked.

## Smallest useful next dependency

For C++ language intelligence, the standalone **clangd Windows x64 ZIP** is much smaller than the full
LLVM archive. For native MSVC/PDB debugging, choose a distribution with packaging evidence for
**`bin/lldb-dap.exe`**, not an arbitrary LLVM Windows installer. These are separate optional approvals;
clangd alone does not unlock debugging, and LLDB-DAP alone does not prove PDB support on this host.

## Exact candidates and evidence

Official release metadata was read, not downloaded. Its LLVM tag was `llvmorg-23.1.5` with publication
2026-11-03. This is later than the supplied 2026-10-30 session-date context, although the request
attachment is dated 2026-11-04. Treat the following as API-observed candidates and **revalidate the
release/tag/assets before an approval**, not a date-consistent claim about “latest”.

| Candidate | Target | API-reported download size | Required binary |
|---|---|---:|---|
| `clangd-windows-23.1.0.zip` | Windows x64 | 29,690,805 B (28.32 MiB) | `bin/clangd.exe` |
| `clang+llvm-23.1.5-x86_64-pc-windows-msvc.tar.xz` | Windows x64 | 901,309,624 B (859.56 MiB) | `bin/lldb-dap.exe` |
| Same LLVM archive, `.tar.zst` | Windows x64 | 276,368,249 B (263.57 MiB) | `bin/lldb-dap.exe` |

Publisher: LLVM Project / clangd maintainers through their official GitHub organizations.
The smaller zstd archive requires an already available, compatible decompressor; no decompressor
installation is implicitly approved. MSI candidate `LLVM-23.1.5-win64.msi` (639,706,865 bytes) is **not
recommended on the evidence here**, because its installed debugger contents were not established.

### Standalone clangd content evidence

- [Official installation documentation](https://clangd.llvm.org/installation).
- [Exact release metadata](https://api.github.com/repos/clangd/clangd/releases/tags/23.1.0).
- [Exact ZIP candidate](https://github.com/clangd/clangd/releases/download/23.1.0/clangd-windows-23.1.0.zip).
- [Official packaging workflow](https://raw.githubusercontent.com/clangd/clangd/master/.github/workflows/autobuild.yaml)
  uses `vcvars64.bat` and packages `bin/clangd.exe`, `LICENSE.TXT` and `lib/clang`.

This is vendor packaging-source evidence. No local archive listing/extraction or binary execution was
performed. Preserve the packaged resource directory, not just the executable.

### LLDB-DAP content evidence

[Official release](https://github.com/llvm/llvm-project/releases/tag/llvmorg-23.1.5).
The versioned source chain is stronger than merely seeing “LLVM” in an asset name:

1. [Release workflow](https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-23.1.5/.github/workflows/release-binaries.yml)
   invokes the Windows release script.
2. [Windows release script](https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-23.1.5/llvm/utils/release/build_llvm_release.bat)
   enables the `lldb` project, sets `LLVM_INSTALL_TOOLCHAIN_ONLY=OFF` for the archive install,
   runs `ninja install`, then archives that prefix. The workflow recompresses the zstd asset.
3. [LLDB tools](https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-23.1.5/lldb/tools/CMakeLists.txt)
   includes `lldb-dap`.
4. [Tool target](https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-23.1.5/lldb/tools/lldb-dap/tool/CMakeLists.txt)
   uses `add_lldb_tool`, whose [installation helper](https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-23.1.5/lldb/cmake/modules/AddLLDB.cmake)
   installs the executable into `bin`.

No debugger-disable/removal step was found in this chain. It supports **intended archive inclusion**
of `lldb-dap.exe`; it is not an inspected manifest of the actual bytes, authenticated publisher identity,
or runtime acceptance. The release did not expose a manifest asset. Before extraction approval, list
archive contents and confirm the executable and required runtime libraries, preserving package layout.
Do not generalize this evidence to historical LLVM installers.

### Metadata digests (not locally calculated)

- LLVM xz SHA-256: `62fdada7f6fa2b73856486dfbbdba3d2c1882991621615bcb55c60207611c6d4`
- LLVM zst SHA-256: `b2be33385ddc86e83511417a060de927ae8b09d1f3017cc3cdce5c73cd5029d7`
- clangd ZIP SHA-256: `23412a240756a162e7b98a282f36aa2a23a88db5ce16a0cbc4fef7253768c810`

Recheck official asset metadata and calculate the actual downloaded file's digest after explicit
permission. A matching digest is content identity, not a substitute for trusted distribution provenance.

## Licensing, footprint, privileges and rollback

LLVM/LLDB/clangd principal license: **Apache-2.0 WITH LLVM-exception**. Retain the distribution's full
license/dependency notices. GDB is GPLv3-or-later and is an alternative GCC/DWARF route, not an MSVC/PDB
substitute. Proprietary Visual Studio debugger files must not be copied or invoked under this plan.

Installed sizes and Windows 10 runtime compatibility are **unmeasured**. Do not derive installed size
from compression ratios. A planning reserve (not a verified requirement) is **250 MiB** for standalone
clangd and its unpack/cache overhead, or **4 GiB** for a full LLVM extraction plus the retained archive;
confirm against the actual file listing/free space before proceeding. Project background indexes add
workload-dependent disk use. Historical R disk/RAM readings are not current capacity guarantees.

A user-owned archive directory, for example a separately approved `D:\DeveloperTools\...`, can normally
avoid administrator access and global PATH edits. The exact destination is a user decision. Confirm
runtime DLL prerequisites rather than silently installing Visual C++ redistributables or other packages.
No reboot or Windows feature change is part of native debugger/clangd configuration.

Rollback: stop the app-owned sessions, reset only the corresponding SXCLAW selection, then remove only
the explicitly approved new extraction directory/archive after checking its ownership and contents.
Never delete existing compilers, SDKs, projects, generated user outputs or shared caches to “clean up”.

## Post-approval verification (not executed here)

### LLDB-DAP

1. List archive entries and verify package identity/digest and preserved runtime layout.
2. Select exact existing `lldb-dap.exe` through Environment. Validate native executable/host architecture.
3. Run bounded `--help`; use `--version` only when supported. LLDB18 lacks a version option.
4. Probe default stdio with DAP initialize only. LLVM18 uses `sourceInitFile:false`; verified newer23
   uses `$__lldb_sourceInitFile:false`. SXCLAW sends both fixed extensions for LLDB, documented as
   nonstandard version contracts, **not universal sandboxing** or proof that an unknown fork honors them.
5. Build an actual MSVC Debug target and validate EXE/PDB GUID and age. Launch, bind a real source
   breakpoint, inspect arguments, step past initialization, verify `answer/total = 42`, retrieve stack,
   continue, disconnect and verify owned process exit. Only this can establish runtime verification.

### clangd

1. Verify `clangd.exe --version` through the existing-file selector; preserve `lib/clang` resources.
2. Configure the selected Ninja Debug project with `CMAKE_EXPORT_COMPILE_COMMANDS=ON` using installed
   MSVC. Keep actual compiler argv, include paths, macros, standard and architecture. No imaginary rewrite.
3. Activate through the existing LSP manager with `--background-index`, `--enable-config=false`, and
   the validated `--compile-commands-dir` snapshot. It contains canonical metadata paths with exact
   recorded argv/commands; mutable workspace command changes cannot bypass revalidation. No
   `--query-driver` or workspace plugin/config loading.
4. Verify real diagnostic creation/removal, completion, hover, definition and references on a known
   multi-file C++ sample. Check Windows SDK/MSVC driver interpretation against actual behavior.
   A connection or a generated database is not semantic acceptance.
5. Switch Debug/Release/workspace and confirm new compilation identity, shutdown and window isolation.

### GDB alternative

GDB14+ must include functional Python/DAP support. `gdb --interpreter=dap -nx -nh --quiet` is native
DAP, not MI; an initialize-only exchange must succeed before launch. Its launch `env` replaces
inheritance and its baseline stop field is `stopAtBeginningOfMainSubprogram`. No MSVC PDB promotion is
allowed; a GCC/DWARF compiler/target route would require its own approval and genuine test.

## Separate later approvals

.NET SDK/NetCoreDbg, JDK/Android SDK/emulator/images/AVDs and Flutter remain governed by
`SESSION_R_INSTALLATION_PLAN.md` and the material S addendum. Native tooling does not require approving
Android Studio, accepting Android licenses, enabling virtualization or downloading mobile images.
**M10, VAVD-M5 and Flutter M12 remain incomplete.**
