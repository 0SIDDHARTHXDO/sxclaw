# CMake presets — verified subset and execution

Session U adds first-class CMake preset support to the existing project tools. Reading is passive and
never runs CMake, a build script, package restore or a shell. Configure/build/test are executed by the
installed CMake/CTest CLI; SXCLAW does not reimplement the preset evaluator.

## Files and schema

Read from the selected project root:

- `CMakePresets.json`
- `CMakeUserPresets.json`

Supported schema versions: **1–6**. Files are bounded to 512 KiB and 100 presets per kind. Unknown
top-level fields are noted; an unknown field inside a preset makes that preset non-selectable because
it may affect build behaviour. `include` files are not read locally: execution is still delegated to
CMake, but a preset whose inheritance depends on an include is not selectable here.

Recognized configure fields include name, hidden, displayName, description, generator, binaryDir,
cacheVariables, environment, inherits, architecture, toolset, toolchainFile, installDir, condition,
warnings/errors. Build presets add configurePreset, configuration, targets, jobs, nativeToolOptions
and verbose. Test presets add configurePreset, configuration, output, execution and filter.

## Selection rules

- Hidden presets cannot be selected directly; a non-hidden preset may inherit a hidden base.
- Names are unique per kind. Duplicate project/user names are ambiguous and disabled; no file is
  modified.
- Missing parents, cycles and inheritance deeper than 32 are refused.
- The verified `binaryDir` macros are `${sourceDir}`, `${sourceParentDir}`, `${sourceDirName}`,
  `${presetName}`, `${generator}`, `${dollar}` and `${pathListSep}`. `$env{}`/`$penv{}`, `${fileDir}`
  and unknown macros are refused. The resolved directory must stay inside the workspace.
- A `binaryDir` is required in this subset so File API/artifact association is never guessed.
- A configure preset that does not establish Debug/Release on a single-config generator is accepted
  for configure but post-configure verification refuses to trust its metadata/configuration.
- A build/test preset must resolve to the selected configure preset.

## Execution

| Action | Command (cwd = project source) |
|---|---|
| Configure | `cmake --preset <configure>` |
| Build | `cmake --build --preset <build>` |
| Rebuild | `cmake --build --preset <build> --clean-first` |
| Test (preset) | `ctest --preset <test> --no-tests=error` |
| Test (configure only) | `ctest --test-dir <resolved build> -C <config> --output-on-failure --no-tests=error` |
| Run | selected target artifact from the File API in the resolved build directory |
| Clean | `cmake --build <resolved build> --target clean` |

A build preset's declared targets are respected; selecting a different target is refused. Presets are
executed only in a trusted workspace through `CodeTaskService` and its composed environment. Configure
is awaited to completion, then `CMakeCache.txt` is verified for source, generator, compiler and
configuration before its metadata is trusted. A failed configure cannot populate target metadata.

Installed CMake 3.31 rejects `--format=json` for `--list-presets`; **Refresh presets** uses the
supported plain listing and parses its quoted names. The refresh itself requires workspace trust.

## Compiler kit and build directory

- Preset generator is authoritative; the manual generator selector is disabled while a preset is
  selected and a stale manual value is normalized to `auto`.
- If a preset pins `CMAKE_C_COMPILER`/`CMAKE_CXX_COMPILER` (or a toolchain file), an explicit
  Environment kit must match or the action is refused. Windows short/long paths are normalized via
  `realpath` before comparison. No compiler is substituted.
- A preset configuration different from the saved Debug/Release selection is refused.
- File API targets, artifacts, compile commands and native readiness use the resolved preset build
  directory, never the legacy explicit build path. Changing presets invalidates the owning clangd
  session and its compilation-database snapshot.

## CTest Explorer and presets

The Tests panel's C++ section uses the same resolved configure/test presets. Discovery is
`ctest --preset <test> --show-only=json-v1` (or the resolved `--test-dir`/`-C` form when no test preset
is selected). Execution uses exact CTest test numbers via `-I`, writes JUnit to a temporary file, and
projects real per-test results. If the configure/test preset or build directory changes after discovery,
the run is refused until the explorer is refreshed. See `CTEST_EXPLORER.md`.

## Persistence

Per canonical workspace + project + kind, the existing settings record stores configure/build/test
preset names alongside configuration/generator/kit/target. The user can continue an explicit workflow
by clearing the presets. Workspace A and B are independent.

## Limitations

- Included preset files, conditions, environment macros, package/workflow presets and Visual Studio
  generator compilation databases are outside the verified/selectable metadata subset.
- CMake may support schema versions newer than 6; SXCLAW reports them as unsupported rather than
  claiming semantics it has not verified.
- The build directory must remain within the workspace.
- A preset is not proof that CMake configured successfully; only real command exit status and cache
  verification are.
