# Project creation and workspace behavior

Choose **New project**, filter by **Languages & web**, **C++ & .NET**, or **Android & Flutter**, then select a template. The details show the language, external tools and starting file. Name the project and choose its destination. An existing non-empty folder is never overwritten.

New workspaces receive a first-open layout. Existing workspaces restore the user's saved panel sizes, tabs and layout. Project metadata opens a known template entry file only on first open; arbitrary metadata paths are never executed. Workspaces start with the normal trust policy. Review Project setup before running project code or installing tools.

| Template | Starting file | Initial workspace |
| --- | --- | --- |
| TypeScript / Node | `src/index.ts` | Explorer, editor, tasks and web tools |
| Python | `main.py` | Explorer, editor, terminal/tasks and debugger |
| C++ / CMake | `src/main.cpp` | Right-side Explorer and Build; native project/toolchain controls |
| C# / .NET SDK | `Program.cs` | Right-side Explorer and Build; solution/SDK controls |
| C# / Windows framework compiler | `Program.cs` | Right-side Explorer and Build; compiler tasks |
| Java / Maven | `src/main/java/com/example/App.java` | Explorer, editor and build/test tasks |
| Android / Kotlin | `app/build.gradle.kts` | Android project/device tools and Build |
| Flutter / Dart | `lib/main.dart` | Flutter debug/device workflow and Build |
| Go | `main.go` | Explorer, editor and Go tasks |
| Rust / Cargo | `src/main.rs` | Explorer, editor and Cargo tasks |
| PHP / Composer | `src/index.php` | Explorer, editor and PHP tasks |
| Ruby / Bundler | `lib/app.rb` | Explorer, editor and Ruby tasks |
| Static website | `index.html` | Explorer, editor, Designer and Preview |
| Empty | `README.md` | General editor workspace |

Extensions remain accessible in every workspace family, including Android and Flutter. A C++ / .NET named layout places project tools on the right; sidebar placement and resizing persist per workspace. Legacy saved layouts retain their original left placement.

Mixed repositories retain the tools for all detected project types. Users can override visible tools and choose a named layout. Static Preview is shown for web/Node and unidentified workspaces rather than every compiled/mobile project.

These are native SXCLAW workflows, not embedded copies of Microsoft or Google IDEs. External SDKs, language servers and debug adapters remain prerequisites. C# SDK scaffolding uses the installed SDK. A file extension or template does not establish build/debug readiness. The application does not implement every VS Code extension API or every language-specific IDE feature.

## Verification

Actual-file tests cover generated scaffold detection and strict IPC descriptor compatibility, including the Windows `csc` build system. Store tests cover first-open defaults, validated metadata entry files, saved-state restoration and stale-workspace rejection. Browser fixtures cover chooser filters, selection details, failed-creation recovery and Hindi viewport fit. Packaged tests create Python, C++, C#, Android, Flutter and web projects through the real dialog and check on-disk files and workspace panels.
