# SXCLAW UI Toolkit 1.4

Free Windows Forms controls for C#. The MIT licence allows use in personal and commercial software. Keep the copyright and licence notice when distributing copies. No account, subscription, activation service or usage tracking is part of this toolkit.

## Start in SXCLAW

Open your WinForms project's .Designer.cs file and choose **Form layout → Add control → Add toolkit to project**. Select the .csproj for that form and confirm the new SXCLAW.UI.cs file. SDK-style projects normally include new C# files automatically. In older projects with explicit compile items, include the file in the project as a Compile item.

Search the toolbox for Sx, then drag a control onto the form or double-click to insert it. Drop inside an SxCard to create a nested control. Shift snaps to an 8 px grid. Select a control and apply layout, caption or available styles. Save and run the project to see native painting, binding, chart data and animations. The canvas is a design preview. It reads literal properties and never executes your form.

## Designer shortcuts

- Select a form control to reveal the Toolkit palette. Click a swatch to update explicit accent colours in the form. Ctrl+click siblings to scope the operation to your selection. Undo in the editor reverts the entire batch.
- The motion button toggles explicit Motion assignments in the same scope. With a mix of states it first turns everything off. Use the individual Motion checkbox for one control.
- For segments use the caption field, for example `Queued|Assigned|Done`. For charts use Samples, enter comma-separated numbers and click Apply style. Leave blank to clear. The designer reads simple literal arrays with up to 128 values. Runtime data and computed expressions stay in code.
- Existing 1.0 and 1.1 source projects should back up their SXCLAW.UI.cs file and replace it with this release's copy after reviewing any edits. Add toolkit never overwrites a different file.

## Use the local package instead

Use either the bundled source or the NuGet assembly in a given project. Adding both creates duplicate types. For a clean WinForms project with a compatible SDK and targeting packs, put the supplied .nupkg in a local package directory and run:

```powershell
dotnet add package SXCLAW.UI --version 1.4.0 --source "D:\LocalPackages"
```

## Business controls and appearance

- SxSheet provides 26 columns and 100 rows. Double-click a cell or edit its formula bar and press Enter. Use SetCell("C1", "=A1*B1") and Display("C1") in code. Supports decimal arithmetic, parentheses and SUM, AVERAGE, MIN and MAX over rectangular ranges. Blank references count as zero. Use the decimal point. Formula length, references and evaluation work are bounded. No VBA, macros or XLSX import.
- SxPivot.SetRows accepts tuples of row key, column key and decimal measure. Change aggregation, swap axes, filter or page through the result. The overall value uses the original facts. Up to 126 distinct column keys.
- SxScheduler supports single-day appointments in local time. Book, Reschedule and Cancel reject overlaps and Entries returns a snapshot for your storage layer. Edits live in memory.
- SxReportDesigner.SetRows accepts the same column and row arrays as SxReportGrid. Pick, reorder and filter columns and save a printable HTML table. Only selected fields are exported. Use a browser to print or save to PDF.
- SxGradientPanel accepts nested controls and animates its gradient on hover. Set Motion to false to disable the transition. SxColorPicker opens the Windows palette. Subscribe to ColorChanged and read SelectedColor.

## Controls

| Class | Purpose |
| --- | --- |
| SxButton | Native button interaction with pressed and animated hover feedback |
| SxSwitch | Checked state and CheckedChanged with a sliding thumb |
| SxBadge | Status label with custom background and text colours |
| SxCard | Panel for grouped controls with padding and rounded background |
| SxMeter | Animated linear percentage |
| SxRing | Circular percentage with a numeric label |
| SxSlider | Pointer and keyboard input. Arrows change by 1, Shift by 10, Home and End jump to limits |
| SxSteps | Two to 24 milestones along a progress line |
| SxTrend | Line and area plot for 2 to 10,000 numeric samples, including negative and constant values |
| SxGrid | Styled Windows Forms DataGridView. Supports native data binding, editing and virtual mode |

```csharp
using SXCLAW.UI;

// After InitializeComponent(), on the UI thread
sxTrend1.Samples = new double[] { 12, 18, 14, 21, 30 };
sxSlider1.ValueChanged += (sender, args) => sxRing1.Value = sxSlider1.Value;
sxButton1.Click += (sender, args) => sxMeter1.Value += 10;
```

Value is clamped to 0–100. DisplayFraction is the current visual state in the 0–1 range. The default animation preference follows the Windows menu animation setting. Set ToolkitMotion.Preference to MotionPreference.Full, System or Off to follow an explicit app preference. Each animated control also has a Motion switch.

Set BackColor on SxButton and SxSwitch to change the accent. Gauges and SxTrend use ForeColor. Use high contrast colours and set an AccessibleName for controls without visible text.

## Editors and visual controls

| Class | Features |
| --- | --- |
| SxSearch | Text, Clear and QueryChanged after a configurable Delay in milliseconds. Escape clears a query |
| SxDate | Optional SelectedDate, unchecked maps to null |
| SxNumber | Native decimal editor with grouping and press-and-hold acceleration |
| SxSelect | Searchable native drop-down using list items |
| SxList | Owner-drawn rows and native selection and binding |
| SxMemo | Rich text and wrapped FindNext |
| SxTree | Reveal a named node with Reveal(key) |
| SxChecklist | CheckAll(true) or CheckAll(false) |
| SxSegments | Sliding selector with mouse, arrows, Home, End, SelectedLabel and SelectedIndexChanged |
| SxBars, SxHeatmap, SxDonut | Interactive charts with SelectedIndex, SelectionChanged and keyboard navigation. Heatmap Columns defaults to 7 |
| SxRating, SxArc | Fractional five-star input and semicircular gauge. Both use the 0 to 100 Value scale |
| SxPulse, SxSpinner, SxSkeleton | Animated status dot, busy indicator and loading placeholder. Hide or dispose when finished |
| SxAlert, SxAvatar, SxDivider | Inline status, initials from Text and a captioned rule |

```csharp
sxBars1.Samples = new int[] { 12, 8, 19, 23, 15 };
sxBars1.SelectionChanged += (s, e) => {
    int index = sxBars1.SelectedIndex;
    if (index >= 0) sxAlert1.Text = "Orders " + sxBars1.Samples[index];
};
sxSearch1.QueryChanged += (s, e) => sxMemo1.FindNext(sxSearch1.Text);
```

For SxBars, SxHeatmap and SxDonut assign up to 4096 nonnegative integers. Inputs are copied. A new assignment resets selection to -1. Assign data and change motion preferences on the UI thread. Motion defaults to the Windows preference. Use ToolkitMotion.Preference = MotionPreference.Full to explicitly enable animations, or MotionPreference.Off for still graphics.

## Data and navigation

| Class | Features |
| --- | --- |
| SxReportGrid | Debounced filtering, numeric or text sorting, paging, group totals and CSV output |
| SxPager | Previous, next, zero-based PageIndex and PageChanged |
| SxRange | Two independent handles on a 0 to 100 scale. Space chooses the other handle. Use arrow keys or Shift and arrows |
| SxCalendar | Date ranges and HighlightDates |
| SxMask | Date input with TryReadDate for the default ddMMyyyy mask |
| SxInspector | Editable property browser. Pass trusted objects to Inspect |
| SxChoice | Single-choice button. Group related choices in one parent |
| SxTimeline | Pipe-separated labels, progress Value and animated connector |
| SxMarquee | Indeterminate sweep that pauses when hidden |
| SxBanner | Gradient title controlled by BackColor and ForeColor |

```csharp
sxReportGrid1.SetRows(new[] { "Area", "Amount" }, new[] {
    new[] { "East", "84.50" }, new[] { "West", "17.50" }
});
sxReportGrid1.SortBy(1, true);
var totals = sxReportGrid1.TotalsBy(0, 1);
using (var output = new System.IO.StringWriter()) {
    sxReportGrid1.WriteCsv(output);
    string csv = output.ToString();
}
```

ReportGrid copies supplied rows into memory. It pages visible rows and searches, totals and exports every filtered match. Use plain decimal numbers with a dot. Sorting uses text order when any visible value is nonnumeric. Formula-like strings are prefixed with an apostrophe for spreadsheet export. Use SxGrid virtual mode when rows must be loaded on demand.

## Operations Desk

The OperationsDesk example exercises 50,000 sales facts, rotates pivot axes and builds grouped HTML reports.
Call GroupBy with the original column indices for the grouping key and numeric measure. Select both fields in the report.
Totals cover all filtered rows. Use invariant decimal amounts.

SxSheet reads and writes a single plain XLSX worksheet (A1 to Z100, 512 characters per cell).
Use ReadXlsx and WriteXlsx on streams. Export to a new file, since styles, date formats,
charts and workbook metadata are not preserved. Resolve formula errors before exporting.
Import supports numbers, text and local arithmetic with SUM, AVERAGE, MIN and MAX.
It never runs Excel code. For a single-file .NET Framework 4.8 integration, reference
System.IO.Compression and define SXCLAW_XLSX. The NuGet package includes it on all three targets.

SxScheduler.BookSeries adds up to 366 non-overlapping appointments in one operation.
Edit and cancel occurrences separately. ToICalendar exports a snapshot as individual
floating local times using UTF-8 and CRLF. This is not a synchronized calendar.

## Samples

SalesDesk demonstrates filtering 25,000 generated orders, amount ranges, grouped totals, clickable charts and exporting the current selection to a local CSV file.

ServiceDesk demonstrates 120 in-memory support tickets. Filter, search by ticket number or owner, change priorities and dates, save edits for the current session and drill into live charts. Changing the selection discards unsaved edits.

StudioDesk demonstrates a queue dashboard, timer-based processing, a data grid, motion selection and an automatic test mode. All three samples target .NET Framework 4.8, .NET 8 and .NET 10 Windows Forms. Build a single target with its matching SDK and targeting pack, for example `dotnet build -c Release -f net8.0-windows` in a sample folder. Run the built executable with --verify and a writable PNG path to run its self-test.
