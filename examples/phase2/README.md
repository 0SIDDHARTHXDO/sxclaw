# SXCLAW desktop diagnostics

These examples target x64 Windows. Use the production build containing the
Phase 2 changes. Existing installers do not acquire the new tasks when a
source checkout changes.

## C++ memory snapshots

Create a CMake C++ project. Under Tasks run **Profile native scopes**.
The target sets SXCLAW_PROFILE=1 for the executable. Open the generated
native-*.counters.json and choose **Runtime counters**. Filter by heap. Each
snapshot records occupied bytes, number of busy blocks, largest allocation
and byte totals for three size ranges.

The default template samples the process heap twice. To profile a different
region, move the calls around the work. To monitor an app-owned synchronized
Windows heap, call `metrics.heap(h, "inventory")` at each checkpoint. Keep the
same label for a series. Call it outside allocator callbacks and locks. Avoid
sampling every frame. Enumeration temporarily stops other access to that heap.

Captured bytes cover the selected Windows heap. A program may also use
other heaps, virtual allocations, mapped files and GPU memory. The reader
does not infer a leak or a source line from two samples.

## Direct3D 11

For an existing CMake target, copy sxclaw_windows.hpp from the template.
Define SXCLAW_D3D11 before the include and link the target with d3d11.
Use an immediate device context on its owning thread.

```cpp
#define SXCLAW_D3D11
#include "sxclaw_windows.hpp"

void frame(sxclaw::WindowsProfile& metrics, ID3D11DeviceContext* ctx) {
    bool measured = metrics.gpu(ctx, "Main view", [&] {
        draw_main_view(ctx);
    });
    if (metrics.enabled() && !measured) {
        std::fputs("GPU timing unavailable for Main view.\n", stderr);
    }
}
```

Keep the WindowsProfile instance outside the frame loop. The callback
runs once, even when profiling is disabled. The profiling call waits for
the device to return timestamp data. This can stall the CPU and change
throughput. Timings are in milliseconds. A failed or disjoint query
does not add a timing. The session writes up to 10,000 readings on normal
destruction. This measures the submitted region, not system GPU load.

## Custom desktop controls

1. Open a trusted Windows desktop executable project targeting modern .NET.
   Its project file should explicitly set UseWindowsForms or UseWPF to true.
2. Build Debug. Refresh Tasks, then choose **Render WinForms controls** or
   **Render WPF controls**. This runs project constructors and paint code with
   your Windows user permissions in a separate process. Only do this with
   code you trust. Merely opening the designer does not execute constructors.
3. Open the generated preview-*.controls.json and select **Compiled preview**.
   Choose the class and zoom level. Save, rebuild and rerun after edits.

The preview captures up to 32 nonabstract controls in the executable assembly.
A public parameterless constructor is needed. The host has a 30-second
deadline. Individual images are bounded to 1280 by 960 pixels and the capture
has a combined PNG budget of 1,200,000 bytes. A window shows its content.
Controls needing application-specific startup, services, native surfaces or
an active render loop may produce incomplete output. These snapshots are
separate from the editable source layout.

## Mixed debugging

Build the Windows C++ DLL and the .NET Debug app host with matching symbols.
Choose Mixed C# + C++ debugging and add breakpoints before launch. For a
combined runtime stack, choose the optional Visual Studio engine with both
desktop workloads. See JitLedger below for the independent LLDB engine.
A paused session retries a missing stack for the same stop only. It never
replays a step to obtain a stack. If symbols remain missing, check the exact
DLL and PDB pair, application architecture and current Debug build.

## AotLedger

Open the AotLedger directory on x64 Windows with .NET 10, CMake, MSVC x64
build tools, Windows SDK and lldb-dap on PATH. Set up the native project
from that directory in PowerShell.

```powershell
cmake -S . -B build -A x64
cmake --build build --config Debug
New-Item -ItemType Directory -Force native
Copy-Item -LiteralPath build/Debug/Prices.dll,build/Debug/Prices.pdb -Destination native
```

Run **Publish NativeAOT Debug** from Tasks. Allow the SDK restore if needed.
The project includes the native DLL and debug symbols in the published output.
Set breakpoints on Program.cs line 7 and prices.cpp line 2. Select the .NET
project in Debug, enable mixed debugging, then choose **NativeAOT + C++ · LLDB**.
The executable is bin/SXCLAW-AOT/Interop/Interop.exe. Continue at both stops.
The final total should be 1050. Republish after edits. AOT debugging uses
native symbols. For JIT code see JitLedger below. For advanced managed
expressions choose the Visual Studio engine.

## GraphicsLab

Use the GraphicsLab directory with the Windows SDK and Vulkan SDK on a
machine with D3D12 and Vulkan support. Configure the CMake project and run
**Profile native scopes** in Tasks. The optional CMake VULKAN_INCLUDE
directory accepts Vulkan headers from an existing SDK with MSVC x64.
In that configuration loader.def imports only the commands used by this
sample from the system Vulkan loader. Driver files are never included.

Open the generated .allocations.json in **Allocations**. Look for one live
4096-byte buffer and one released 16384-byte buffer. Debug containers can
also allocate bookkeeping blocks. The tracked PMR resource must outlive all
containers that refer to it. The report includes only its first 30,000
allocations. Compare live blocks over time before calling them leaks.

Open .counters.json in **Runtime counters**. Expect six timing samples per
API. D3D12 clears a render target and Vulkan fills a buffer. They measure
different workloads. Collect only after the matching submission completes.
Keep the query objects and commands alive until then.

## Interactive .NET controls

Build a trusted WinForms or WPF project in Debug and run its control capture
task. Open the .controls.json in Compiled preview. Select a control and use
**Start live designer**. This runs project code on the local computer.
Click the control, filter by property, edit a value and press Enter. Inspect
the rendered image after each change. Export edits before switching classes
or stopping. C# assignments expect a variable named control. WPF also offers
XAML attributes. Review generated text before adding it to your project.

## AllocationStress

Keep this folder beside GraphicsLab. The stress test includes its header
and uses only the PMR memory resource. Run from the AllocationStress folder.

```powershell
cmake -S . -B build -A x64
cmake --build build --config Debug --target sxclaw_profile
```

Eight concurrent threads allocate and free 4,096 blocks each. Both files
under build should show a truncated capture with 30,000 recorded blocks.
The first keeps one 65,536-byte allocation live. The second releases it.

To check the latest reports from a clean sample run with Python 3, use
`python verify-captures.py GraphicsLab` or
`python verify-captures.py AllocationStress/build` from the phase2 folder.

## Replay a Windows GPU workload

GraphicsLab has a separate **Replay GPU workload** task. Run it after
configuring the CMake project. The last of six original command streams
is resubmitted five times on each API. Choose the new counters file in the
editor and filter for Replay. The extra five samples are tagged separately
from the original six. These are timings of actual GPU submissions.

To opt in for another project, add an sxclaw_replay target as shown in
GraphicsLab and explicitly record a reusable command buffer. Keep its
allocator, descriptors, resources, query pool, device and queue alive.
Use a dedicated fence and wait for each submission to complete before
collecting, resetting or replaying it. The buffer must restore its resource
states or use operations safe to repeat. Replaying can repeat writes.
Do not replay a swapchain present, a one-time command buffer, a submission
requiring external waits or a destructive operation. If submission or
signaling fails, stop and recover the queue before releasing resources.
Replay is in-process and does not deserialize third-party captures.

## NewTrace

For ordinary C++ allocations, open NewTrace next to GraphicsLab and build
from PowerShell with MSVC x64.

    cmake -S . -B build -A x64
    cmake --build build --config Debug --target sxclaw_profile

The first capture should retain the 77,777-byte array until recording
ends. The second demonstrates a standard vector with a 2,048-byte buffer.
MSVC may allocate extra bookkeeping blocks. NewTrace replaces global
allocation functions in this executable, including aligned, array and
nothrow variants. Enable it only in a profiling target, in one translation
unit, with no other replacement or incompatible sanitizer. The operator
overrides remain linked even if logging is off. Calls to malloc, custom
heaps and other DLLs may bypass them. They add locking and measurement
overhead. The capture omits addresses. It records up to 30,000 blocks
between beginNewTrace and endNewTrace. Retained blocks can still be
released after the capture ends.

## Controls with constructor arguments

Add a public static CreateDesignPreview method on the control type to
choose the sample data. It takes no arguments and returns that type.
For example, inside an InvoiceView that accepts a decimal subtotal, use

    public static InvoiceView CreateDesignPreview() => new InvoiceView(42m);

The preview process calls the factory before trying a default constructor.
The property grid uses bidirectional .NET type converters for supported
value types and lists exclusive standard choices when available. Send key
raises supported keyboard events on the root instance, independently of
the system keyboard. It does not send input to other applications.

## Mixed debugging without the Visual Studio IDE

Select **Mixed C# + C++ debugging** and **.NET JIT + C++ · LLDB** in the
.NET debug panel. Use a trusted, unsigned Windows x64 .NET Debug build
with the app host enabled, a matching portable PDB and the native DLL and
symbols beside the executable. Set C# line breakpoints before launch.
Keep lldb-dap.exe on the app's PATH or select it in the toolchain settings.
The production bundle includes the locked stack reader and Mono.Cecil.
The debugger checks the SHA-256 of Mono.Cecil before use. A developer
running directly from source may also restore the DebuggerTools project.

From this folder, with the .NET 10 SDK, a Windows LLVM toolchain and
Windows .NET Framework 4.x installed, run the following in PowerShell.

```powershell
Set-Location .\JitLedger
dotnet build -c Debug
clang-cl.exe /nologo /Z7 /Od /GS- /c Counter.cpp /Foobj/Counter.obj
lld-link.exe /dll /noentry /nodefaultlib /debug:full /out:bin/Debug/net10.0/Counter.dll obj/Counter.obj
.\bin\Debug\net10.0\Interop.exe
```

The sample is a dependency-free native arithmetic DLL. The linker flags
apply to this fixture only. With the NDK LLVM distribution, use
`ld.lld.exe -flavor link` in place of `lld-link.exe`. Expect a balance of
42 for one million transactions.

Open the JitLedger folder. Set breakpoints at Program.cs line 11 and
Counter.cpp line 2. Choose Step Over at the managed line. Step Over in
the native function to see total, then Continue to see balance in C#.
The debugger instruments a disposable copy of the output and leaves the
project files alone. Changes to files in the temporary output disappear
when debugging ends. Changes elsewhere made by the application persist.

Managed stops show numeric and Boolean arguments and local slots, including
default values before assignment. At Program.cs line 12, choose Step Into
to enter Audit.Apply. Step Over to Audit.cs line 12 and evaluate
`result.Net + 8`. The expected value is 50. Evaluate
`fees.Length + fees[0] + fees[1]` to obtain 12. The portable engine
samples at most eight elements for a one-dimensional, zero-based primitive
array within the 32-value limit at each stop. An element beyond the captured
range stays unavailable. Step Out returns to Program.cs line 13.
Stepping follows synchronous calls on the same thread. It stops at the next
instrumented sequence point matching the requested call depth. Other threads
can still stop at their own breakpoints. The debugger instruments the
entry assembly and eligible project references (up to 64 libraries, up to
4096 probes per module). References must be unsigned project assemblies
in the same output, listed in the app's .deps.json, with portable PDBs.
Conditions support a signed integer local or argument compared to a decimal
constant, e.g. credits == 174999750000. Watches support arithmetic, hex
literals, bit masks, parentheses, comparison and short-circuit Boolean logic.
The .NET 10 helper reads managed frames using the modules' portable PDBs.
Use captured public scalar fields on supported reference types. The
debugger never evaluates arbitrary getters. Use the optional Visual Studio
engine for debugger features beyond the portable reader.

### Follow an async order across threads

Build AsyncOrders with `dotnet build AsyncOrders -c Debug`. Open the AsyncOrders
folder in SXCLAW. Choose the .NET JIT + C++ LLDB engine and set a conditional
breakpoint on Program.cs line 11 with `customer == 2`. Run Debug. The two
orders start on the same thread and wait for one shared price adjustment.
Use Step Over to reach line 12, then line 13 and line 14. On line 14 the
watch `subtotal - discount + fees[0] == total` should return true. The total
should be 42 for the second order and the before and after thread IDs differ.
Step Out should return to OrderAsync line 20. Continue to see Grand total 64.

The portable debugger recognizes ordinary non-generic C# Debug class state
machines with a portable PDB kickoff method. It captures unambiguous primitive
fields and bounded arrays stored on that invocation. Before assignment, a
slot can contain its default value. AsyncLocal tracks a calling flow across
direct nested calls. A logical parent is a call site, not necessarily the
task that awaits a result. Suppressed ExecutionContext, detached tasks,
optimized struct state machines, async iterators and arbitrary continuation
graphs are outside this test. For crossing an await, use Step Over.

### Follow a call across projects

In BranchLedger, use Windows x64, .NET 10, clang-cl and ld.lld on PATH.
Run the following from the BranchLedger folder in PowerShell.

```powershell
dotnet build Interop.csproj -c Debug
clang-cl.exe --target=x86_64-pc-windows-msvc /nologo /Z7 /Od /c Counter.cpp /Foobj/Counter.obj
ld.lld.exe -flavor link /dll /noentry /nodefaultlib /debug:full /out:bin/Debug/net10.0/Counter.dll obj/Counter.obj
.\bin\Debug\net10.0\Interop.exe
```

Expect a balance of 42 after a million transactions. Use the LLDB JIT
workflow above. Step into Program.cs line 12 to enter Rules/Audit.cs
in the referenced assembly. At Audit.cs line 12 the following returns true.

```csharp
result.Verified && (result.Net & 0xff) == 42 && (fees.Length < 3 || fees[2] > 0)
```

Step Out returns to Program.cs line 13.

## Commands from a WinForms designer

For a trusted project, build Debug, capture the control and start the live
designer. Select **Load project designer** if the component explicitly
declares a DesignerAttribute. The host initializes its IDesigner and displays
up to 32 visible, supported and enabled DesignerVerb commands. The commands
run on the live instance. After a command the preview refreshes the property
grid and image. Property undo history resets because a verb can change more
than one value. Save any edits you need before closing the preview.

The host is a separate process with your permissions. Only load code that
you trust. A WinForms DesignSurface sites the live component and provides
IDesignerHost, selection and design transactions. ComponentDesigner smart
tag methods are available as commands. Editable smart tag properties appear
under **Designer /** in the live grid when the type converter supports text
in both directions. Project designers must load in the project's runtime.
Visual Studio shell services and custom modal property editors may require
the original host.

To try the two-project example, run `dotnet build SmartMeter/Monitor` from
the phase2 folder. Open **SmartMeter/Monitor** as the workspace and run
the WinForms designer capture task. Open the generated .controls.json file
and choose **Compiled preview**, **LevelMeter**, **Start live designer**,
then **Load project designer**. The designer lives in StudioTools.dll,
separate from the application. **Normalize level** changes 20 to 75.
Set **Designer / Percent** to 90 and press Enter to fill 90% of the bar.

The GridDesigner sample uses the Microsoft WinForms DataGridView designer
from the installed Windows Desktop runtime. Run `dotnet build GridDesigner`,
open that folder and capture **Inventory**. After loading the project
designer, change **Designer / Enable Adding** to False. Check that
**AllowUserToAddRows** changes too. Use **Undo property** to restore it.
These property captions follow the language of your installed runtime.

## Inspect a RenderDoc capture

Open a local .rdc in the explorer. A supported binary header shows the
graphics API, capture version and frame sizes. Inspection does not execute
the capture or decompress its frame. For external replay, install RenderDoc
under Program Files on Windows and use **Open in RenderDoc** in a trusted
workspace. Confirm only captures from a trusted source. The viewer requires
a compatible driver. A successful launch only indicates the viewer started.

Choose **Replay once** to run the frame locally through renderdoccmd.
The confirmation defaults to Cancel. SXCLAW checks that the workspace and
file metadata still match and waits for a successful replay result. Only
one replay can run at a time. A timeout stops the command after 90 seconds.
The capture must be compatible with the installed RenderDoc version, GPU
and driver. The result reports process completion. Pixel equivalence requires a separate image comparison.

## Desktop control libraries

Open a trusted SDK-style C# project on Windows x64. In **Tasks → Control
libraries**, select the package for the intended project. Review the version
and source before approval. This changes the project file and runs a NuGet
restore. Save any pending project edits first. Packages already referenced
in that project are omitted. Review each publisher's terms before distribution.

* WinForms includes Guna.UI2.WinForms 2.0.5.1 and FontAwesome.Sharp 6.6.0.
  Open a conventional .Designer.cs file and choose **Form layout → Add
  control**. Select one of 15 Guna controls, a parent and coordinates. Save,
  build Debug, then run **Render WinForms controls** to see the compiled
  painting. The editable layout shows bounds. Run GunaDesk for stock entry.
* WPF includes MahApps.Metro 2.4.10 and MaterialDesignThemes 5.2.1.
  ShippingCard demonstrates a themed switch inside a card. Open the
  generated .controls.json file, select Compiled preview, start the live
  designer, load the project designer and choose ToggleDelivery. The host
  lists up to 32 browsable public ICommand properties with no required
  argument and rechecks CanExecute before invoking each command.
* Both sample programs accept --check to exercise their primary action.
  GunaDesk writes a local screenshot in the current directory in this mode.
  The quick list contains five package shortcuts.
* KryptonOrders uses Krypton.Toolkit 110.26.11.334. Build Debug with .NET 10
  and run `KryptonOrders.exe --check` in a writable directory to calculate
  an order total of 145 and write KryptonOrders.png. A normal launch opens
  the interactive order form.

### Import a WinForms toolbox library

Run `powershell.exe -NoProfile -File MeterKit/pack.ps1` from the phase2 folder
on Windows with .NET 10. This creates MeterKit/MeterKit.vsix, a local test
fixture for SXCLAW. Open a trusted WinForms project and a .Designer.cs file.
Use **Form layout → Add control → Choose items → Browse DLL, VSIX or NuGet**.
Select the fixture and save the declared DLL beside the application project.
Choose StudioTools.Meter in **Discovered controls** and add it to the toolbox.
The importer reads metadata and never runs the VSIX installer. This sample
requires the following reference inside the application project element.

```xml
<ItemGroup>
  <Reference Include="MeterKit">
    <HintPath>MeterKit.dll</HintPath>
  </Reference>
</ItemGroup>
```

Insert the control, save, build Debug and capture the compiled preview.
Start the live designer, select the meter and load its project designer.
**Normalize level** changes 20 to 75. Use **Focus designer** for more space
and Escape to return. A compatible nested control can have its own commands
and expandable property groups. Check the generated edits before saving.

For a local NuGet .nupkg, choose the same browser and select the runtime
that matches your project. Only direct DLLs under the selected lib folder
are inspected. A design server in Design/WinForms stays disabled. Reading
metadata does not accept licences or install the package. If the package
only points at other packages, use the runtime library from the referenced
package. Controls which inherit from types in an external assembly may be
missing from discovery. A referenced control can also be added by its
fully qualified type name.

For a vendor DLL, install its matching package and dependencies first. Use
the same browser to inspect the actual assembly. Discovery requires a public
concrete control with a public zero-argument constructor and a recognizable
WinForms base. The reader accepts files up to 64 MiB, up to 16 declared
ToolboxControl assets and up to 512 candidates. An installed vendor licence
or Visual Studio shell service may still be necessary. Build and preview
only trusted controls because their code executes with your permissions.

### WinForms toolbox

1. Open a conventional C# .Designer.cs file. Choose **Form layout → Add control**.
2. Filter by name or group. The palette includes 28 Windows Forms entries,
   15 Guna UI2 and 15 Krypton controls. Star a built-in entry to keep it
   in Favorites on this PC. Install the matching NuGet references first.
3. Drag a control onto the form or an existing container. Hold Shift to snap
   to an 8 px grid. Double-click uses the coordinates and parent in the
   toolbox. Flow and table layouts position their children at runtime.
4. For a control from your own project or another referenced library,
   use **Choose items** and enter its qualified C# name, e.g. Shop.BillingTile.
   It must be a public, non-generic WinForms control with a public
   parameterless constructor. This adds the type for the current layout
   session. Inserting it generates a field and constructor in the designer.
   The compiler verifies the reference and type. The editor does not
   execute constructors when you drop a control.
5. Save and build, then run **Render WinForms controls** in a trusted
   project for the runtime rendering. Inspect control and export any live
   property edits you want to keep. The layout editor writes into the
   normal text buffer and supports undo.

To exercise all built-in entries on Windows, run
`node examples/phase2/verify-toolbox.mjs` from the checkout with Node 24
and .NET SDK 10. The script restores Guna and Krypton in a new temporary
project. It prints the location and verifies each Windows handle.

### Packages and Visual Studio extensions

For other libraries select **Tasks → Libraries & extensions → NuGet packages**.
Enter a package name and press Search. The query goes to NuGet.org. Choose
the SDK-style C# project, review the stable version and destination, and
approve the restore. Rebuild to confirm target framework compatibility.
The project must be trusted. A result expires after ten minutes or another
search. Native C++ project dependencies use their own package manager.

For Visual Studio extensions choose **Visual Studio extensions**. Search
queries the Visual Studio Marketplace directly and pages through the
desktop IDE listings. **View listing** opens the publisher page in the
browser. **Browse online** is the fallback if search is unavailable.
Choose Visual Studio VSIX
for a local installer handoff. Installation, licensing and extension hosting
remain with Visual Studio. Scan installed extensions reads up to 250 local
manifests from the detected IDE and user extension folders. This inventory
can include built-in components and disabled extensions.

For a compiled WinForms or WPF preview, select **Inspect control** to edit
a named child. Use unique names. Save or export changes before switching
targets. Edits apply to the running preview instance, with a new undo
history per target. C# export uses this.field for simple field names.
Review generated code before pasting. Children created later at runtime
may require reopening the designer.

## Replay a RenderDoc export

Keep the original frame.zip.xml and frame.zip together. Open frame.zip.xml
in a trusted workspace, save edits and choose **Replay export**. Check both
filenames before approval. SXCLAW converts private copies with RenderDoc
and checks the resulting driver header before replay. The temporary copy
is removed after the operation. XML imports accept up to 64 MiB XML and
1 GiB ZIP subject to editor limits. Only use trusted captures.

GraphicsLab accepts d3d12, vulkan and warp. For capture with RenderDoc,
set RENDERDOC_INCLUDE to the directory containing renderdoc_app.h when
configuring CMake and launch the compiled example through RenderDoc.
The warp option uses the Microsoft software renderer.
