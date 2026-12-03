# Designer framework — implemented adapter and candidate feasibility

**Status:** Session I (2026-11-02). Only the **web HTML/CSS round-trip adapter is implemented**.
WinForms, WPF, Qt and Android are **detection candidates with named blockers**, not shipped
designers. This document is the authoritative feasibility record for those candidates; it does
not claim a preview, a design-time host or a source writer for any of them.

## 1. What exists

| Component | State | Evidence |
|---|---|---|
| Adapter registry with a model-erased contract | Implemented | `apps/desktop/src/main/designer-adapters.ts` |
| `web-html` round-trip adapter | Implemented and verified | `designer-html.ts`, parser/registry unit tests, `designer.spec.ts` |
| Framework marker detection + honest blockers | Implemented | `designer-adapters.test.ts`; Designer panel blocker list |
| Central per-window designer service | Implemented | `designer-service.ts`, `index.ts` sender-scoped IPC |
| WinForms / WPF / Qt / Android designer | **Not implemented** | Blocker text is shown in the UI; no simulated canvas |

`DesignerAdapter` owns one format end to end: `accepts(path)`, `parse(source)`,
`apply(source, model, operation)`, `describe(model, source)` and
`render(model, options)`. `defineDesignerAdapter<Model>` preserves a concrete model type inside
the adapter while the service stores `unknown`, so adding a framework does not change the service,
IPC contract or renderer store shape. `designerExtensions()` and `designerAdapterForPath()` are
derived from the registered adapters; the document scan does not hardcode `.html`.

A new adapter is only "implemented" after all of these exist:

1. a source model with exact spans (not a regex rewrite);
2. a constrained operation set that refuses unsupported markup;
3. a preview/render host with a documented security boundary;
4. a capability row and a blocker-free detection result;
5. unit tests for source preservation/refusal and a real E2E journey that saves and reopens disk.

The shared contract currently enumerates `framework: 'web-html'`. Registering another adapter
requires widening that enum, adding the adapter id to the Designer surface, and extending the
acceptance tests. Until then the UI shows only detection blockers.

## 2. Implemented web adapter — exact scope

- `.html` / `.htm` only, at most 1 MB and 500 elements; workspace scan depth 4, 20 documents,
  600 visited paths, ignored dependency/output directories.
- Source-spanned parser for well-formed HTML: exact open-tag, attribute-value, text and close-tag
  offsets. Malformed/unclosed markup makes the document **read-only** (`sourceMode`), never
  guessed.
- Editable operations: leaf text, allow-listed attributes, inline-style declarations and insertion
  of `h1/h2/p/button/div/span/section`. Script/style raw text, event attributes, mixed-content text
  and unsupported attributes are refused with a named reason.
- Save writes one file through `CodeWorkspaceService.writeWorkspaceFile` with `expectedHash`; a stale
  external edit is refused (`E-DESIGNER-CONFLICT`) and an unsaved Monaco buffer for the same path is
  refused (`E-DESIGNER-DIRTY`). Undo/redo keeps up to 100 source snapshots.
- Preview is a reconstructed, script-free document on a loopback origin: scripts, iframes, objects,
  embeds, noscript, event handlers and unsafe URLs are removed; CSP disallows connections, frames
  and objects. The project's page is **not executed**. Selection is bridged with
  `data-sxclaw-id` and `postMessage`; the iframe is sandboxed with `allow-scripts` only.
- The designer document is separate from the Monaco model. Saving reloads the clean file into the
  editor; visual and source modes do not silently overwrite each other.
- Preview ownership is per native window (`PreviewSession`). Two project windows can run two
  designers simultaneously on separate loopback ports; closing one stops only its server/preview.

Not claimed: React/JSX/Vue/Svelte component editing, external CSS rule editing, arbitrary CSS,
drag-and-drop layout, multi-file component graphs, browser-accurate rendering, WebView-based
execution of project code, or live Monaco-cursor↔canvas selection synchronization. Source edits
made in Monaco require saving and reopening the designer; the designer's Source/Split view is
read-only and `Open in editor` hands off to Monaco.

## 3. Candidate requirements (machine probe 2026-11-02)

Probe on this host: `dotnet` is present with **Desktop runtime 9.0.7**, but `dotnet --list-sdks`
is empty; `qmake`, `qtpaths`, `java`, `gradle`, `emulator` and `adb` are absent. Those are the
actual blockers behind the refusal text; nothing below was executed.

### WinForms

| Item | Requirement |
|---|---|
| SDK/toolchain | .NET SDK with the Windows Desktop workload; Windows 10/11; MSBuild |
| Source format | C# partial class + `*.Designer.cs` with `InitializeComponent()`; `.resx` resources |
| Rendering options | No supported standalone .NET (Core) WinForms designer-host API. Visual Studio's designer is an out-of-process VS component. `System.ComponentModel.Design.DesignSurface` is a .NET Framework-era API and does not represent modern .NET WinForms design-time services. A surrogate HTML renderer would be approximate, not WinForms layout. |
| Edit model | Roslyn syntax tree (`Microsoft.CodeAnalysis.CSharp`, MIT) over `InitializeComponent`, preserving trivia; refuse event wiring, data binding, custom controls and non-literal expressions |
| Licensing/runtime | .NET/WinForms are MIT; Windows Desktop Runtime required. Roslyn is MIT/NuGet (installation needs authorization). |
| Smallest honest POC | Parse a single `*.Designer.cs`; support `Panel`, `Label`, `Button`, `TextBox` with literal bounds/text; render an explicitly approximate surrogate; edit only those literals using Roslyn spans; save with base hash. |
| Blockers | No .NET SDK on this host; no sanctioned design-time host; arbitrary `InitializeComponent` code is not safely round-trippable; no visual-fidelity claim without a real WinForms host. |

### WPF

| Item | Requirement |
|---|---|
| SDK/toolchain | .NET SDK + Windows Desktop workload; Windows; STA process for WPF |
| Source format | XAML (`Window`/`UserControl`/`Page`) plus code-behind `.xaml.cs`; resource dictionaries |
| Rendering options | Load a constrained XAML subset with `XamlReader`/`System.Xaml` in a separate STA process, render with `RenderTargetBitmap`; or a source-only tree. XAML line info is available through `XamlXmlReader`, but loading untrusted XAML can instantiate types/run constructors — it must be a sandboxed, restricted-assembly host, not the main process. |
| Edit model | XML DOM with line/offset spans for the supported subset; refuse markup extensions, bindings, templates, triggers, `x:Class` code-behind and custom types until a compiled host exists |
| Licensing/runtime | WPF is MIT; Windows Desktop Runtime. No Visual Studio designer API is redistributable. |
| Smallest honest POC | Read-only XAML subset preview (`Grid`, `StackPanel`, `Border`, `TextBlock`, `Button`, literal properties) in an isolated STA host, clearly labelled **preview-only**; no source writes. |
| Blockers | No .NET SDK here; Windows-only; XAML loading is code execution if unrestricted; custom controls/resource resolution require the compiled project; round-trip editing needs a compiled design-time host. |

### Qt

| Item | Requirement |
|---|---|
| SDK/toolchain | Qt 6 SDK + matching compiler kit; `uic`/Qt Designer; optional PySide6 for a Python host |
| Source format | `.ui` XML (Qt Designer) or hand-written C++/QML layouts; generated `ui_*.h` |
| Rendering options | `QUiLoader` (Qt Designer module) in an out-of-process Qt host; a Python/PySide6 host is the smallest. Parsing `.ui` XML ourselves and rendering a surrogate is possible but **not** pixel-accurate. |
| Edit model | `.ui` XML DOM with spans for supported widgets/properties; hand-written C++ layout code is not a `.ui` document and is out of scope |
| Licensing/runtime | Qt 6 is LGPLv3/GPLv3/commercial. LGPL requires dynamic linking, relinkability, notices and source/object-file obligations; PySide6 is LGPL, PyQt6 is GPL/commercial. A licence decision and distribution review are mandatory. Runtime includes the Qt libraries and platform plugins (~tens of MB). |
| Smallest honest POC | Read-only `.ui` hierarchy + property inspection for `QWidget`, `QLabel`, `QPushButton`, `QLineEdit`, `QVBoxLayout`, `QHBoxLayout`; if no Qt/PySide runtime is installed, source XML only. No native preview claim without the runtime. |
| Blockers | No Qt/PySide on this host; no licence decision; custom widgets need compiled plugins; Designer is an external tool integration, not an embedded generic canvas. |

### Android XML layouts

| Item | Requirement |
|---|---|
| SDK/toolchain | JDK 17+, Android SDK (platform + build-tools), Gradle; emulator + hardware virtualization for a device-accurate preview |
| Source format | `res/layout/*.xml` (View/ViewGroup, ConstraintLayout, Material components) plus resources (`values/`, drawables, themes) |
| Rendering options | Android Studio's layout preview uses **layoutlib**, which is not a supported standalone public API and is tied to Studio/platform versions. The honest alternatives are (a) a source-only XML hierarchy, (b) an approximate surrogate renderer, or (c) a real emulator/device screenshot — not a lightweight embedded designer. |
| Edit model | XML DOM spans for supported view/attribute subsets; resource references and custom views require `aapt2`/compiled classes; ConstraintLayout constraints are a graph, not flat properties |
| Licensing/runtime | AOSP/layoutlib are Apache-2.0, but the Android SDK is governed by Google's SDK licence and is not redistributable as a bundled designer runtime without review. Emulator system images add size and hardware requirements. |
| Smallest honest POC | Detect `AndroidManifest.xml` + `res/layout`; show a **source-only** hierarchy for common views with attribute editing and base-hash save; label it "source layout, not rendered". |
| Blockers | No JDK/Android SDK/Gradle/emulator here; layoutlib is not an embeddable stable API; no pixel-faithful preview without the official toolchain; custom views need compiled bytecode. |

## 4. Architecture if a candidate is promoted

1. **One adapter, one process boundary.** A WinForms/WPF/Qt adapter must render in a separate
   process with its own restricted environment. It never runs in the Electron main process, and
   project code never runs in the renderer.
2. **Native preview before editing.** A preview-only adapter is promoted only after a native host
   renders a real fixture. A surrogate preview must carry an "approximate" label in the UI and in
   the document result.
3. **Structured edits only.** Use the framework's own syntax/XML model with source spans. A
   `ChangeSet` carries a base revision; saving re-hashes the file and refuses stale/dirty state.
4. **Unsupported constructs are read-only.** Event wiring, data binding, custom controls, resource
   references, markup extensions and generated files get a named reason, not a silent mutation.
5. **Lifecycle stays per window.** The adapter receives the window's workspace, preview session and
   save callback; closing the window disposes its host and preview. No process is reattached after
   restart.
6. **Acceptance evidence.** Required before promotion: source-preservation unit tests, a refusal
   test for unsupported constructs, a real save/reopen journey, and a toolchain probe that proves
   the native host actually rendered. Without those the row stays "Blocked".

## 5. Decision gates

| Gate | Required input | Current result |
|---|---|---|
| WinForms | .NET SDK + Windows design-time host spike | **Blocked** — no SDK, no supported host |
| WPF | .NET SDK + sandboxed XAML rendering spike | **Blocked** — no SDK |
| Qt | Qt/PySide runtime + licence decision | **Blocked** — no runtime, no licence decision |
| Android | JDK + Android SDK + real layout preview spike | **Blocked** — no JDK/SDK |

The Designer panel therefore lists these as blockers only when their real project markers are
present (`*.Designer.cs`/`*.resx`, `*.xaml`, `*.ui`, `AndroidManifest.xml` + `*.xml`). It never
shows a fake design surface for them.
