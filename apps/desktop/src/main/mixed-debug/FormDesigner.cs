using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Diagnostics;
using EnvDTE;
using Process = System.Diagnostics.Process;

// Only bind to the new, approved IDE process. Never use the global active DTE,
// which might be showing an unrelated solution in a different window.
internal static class FormDesigner {
    [DllImport("ole32.dll", PreserveSig=false)]
    static extern void GetRunningObjectTable(int reserved, out IRunningObjectTable table);
    [DllImport("ole32.dll", PreserveSig=false)]
    static extern void CreateBindCtx(int reserved, out IBindCtx context);

    static DTE Locate(string id) {
        IRunningObjectTable table;
        IBindCtx context;
        IEnumMoniker items;
        GetRunningObjectTable(0, out table);
        CreateBindCtx(0, out context);
        table.EnumRunning(out items);
        var entry = new IMoniker[1];
        while (items.Next(1, entry, IntPtr.Zero) == 0) {
            string name;
            try { entry[0].GetDisplayName(context, null, out name); }
            catch (COMException) { continue; }
            catch (UnauthorizedAccessException) { continue; }
            if (name != id) continue;
            object automation;
            table.GetObject(entry[0], out automation);
            return (DTE)automation;
        }
        return null;
    }

    static bool Same(string a, string b) {
        return !String.IsNullOrEmpty(a) && String.Equals(Path.GetFullPath(a), b, StringComparison.OrdinalIgnoreCase);
    }

    [STAThread]
    static int Main(string[] args) {
        AppDomain.CurrentDomain.AssemblyResolve += (sender, request) =>
            request.Name.StartsWith("Microsoft.VisualStudio.Interop,",StringComparison.Ordinal)
                ? System.Reflection.Assembly.LoadFrom(args[0]) : null;
        try { Activate(args); return 0; }
        catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }

    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void Activate(string[] args) {
        var process = Process.GetProcessById(Int32.Parse(args[1]));
        if (!Same(process.MainModule.FileName, args[2])) throw new Exception("The Visual Studio process changed.");
        string id = "!VisualStudio.DTE." + process.MainModule.FileVersionInfo.FileMajorPart + ".0:" + process.Id;
        string project = args[3], file = args[4];
        process.WaitForInputIdle(15000);
        var timer = Stopwatch.StartNew();
        long readySince = -1;
        string reason = "Waiting for Visual Studio.";
        DTE studio = null;
        while (timer.Elapsed.TotalSeconds < 90 && !process.HasExited) {
            try {
                studio = studio ?? Locate(id);
                if (studio != null && studio.Solution.IsOpen && studio.MainWindow.Visible) {
                    // Wait for the shell to finish loading command handlers and the project.
                    if (readySince < 0) readySince = timer.ElapsedMilliseconds;
                    if (timer.ElapsedMilliseconds - readySince < 2500) {
                        System.Threading.Thread.Sleep(250);
                        continue;
                    }
                    reason = "Make sure the form is included in the selected project.";
                    var item = studio.Solution.FindProjectItem(file);
                    if (item != null && Same(item.ContainingProject.FullName, project) && Same(item.FileNames[1], file)) {
                        reason = "Check the desktop workload, project references and designer licence.";
                        var window = item.Open(Constants.vsViewKindDesigner);
                        if (window != null) {
                            window.Activate();
                            if (item.IsOpen[Constants.vsViewKindDesigner]) return;
                        }
                    }
                }
            } catch (COMException ex) {
                // Project load and modal prompts can temporarily reject automation.
                if (ex.ErrorCode == unchecked((int)0x800706BA)) throw new Exception("Visual Studio stopped responding. Reopen the saved project and check its startup logs.");
                if (ex.ErrorCode != unchecked((int)0x80010001) && ex.ErrorCode != unchecked((int)0x8001010A)
                    && ex.ErrorCode != unchecked((int)0x80004005)) throw;
            }
            System.Threading.Thread.Sleep(500);
        }
        throw new Exception(process.HasExited ? "Visual Studio closed before the form opened." : reason);
    }
}
