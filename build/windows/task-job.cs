using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

// Managed task ownership on Windows. The suspended child joins a kill-on-close
// job before any task code runs; stdin EOF is the parent's cancellation signal.
internal static class TaskJob
{
    private const uint CREATE_SUSPENDED = 0x4;
    private const uint CREATE_NO_WINDOW = 0x08000000;
    private const uint STARTF_USESTDHANDLES = 0x100;
    private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    private const uint INFINITE = 0xffffffff;

    [StructLayout(LayoutKind.Sequential)] private struct IO_COUNTERS { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
    [StructLayout(LayoutKind.Sequential)] private struct BASIC_LIMITS {
        public long ProcessTime, JobTime; public uint Flags; public UIntPtr MinWorkingSet, MaxWorkingSet; public uint ActiveProcesses; public UIntPtr Affinity; public uint Priority, Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)] private struct EXTENDED_LIMITS {
        public BASIC_LIMITS Basic; public IO_COUNTERS Io; public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct STARTUPINFO {
        public int cb; public string reserved, desktop, title; public uint x, y, xSize, ySize, xChars, yChars, fill, flags; public short show, reservedSize; public IntPtr reservedBytes, stdin, stdout, stderr;
    }
    [StructLayout(LayoutKind.Sequential)] private struct PROCESS_INFORMATION { public IntPtr process, thread; public uint pid, tid; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref EXTENDED_LIMITS limits, uint size);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool CreateProcess(string application, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string directory, ref STARTUPINFO startup, out PROCESS_INFORMATION process);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll")] private static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool CreatePipe(out IntPtr read, out IntPtr write, IntPtr attributes, uint size);

    private static string Quote(string value) {
        if (value.Length > 0 && value.IndexOfAny(new char[] { ' ', '\t', '\n', '\r', '"' }) < 0) return value;
        StringBuilder result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in value) {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') { result.Append('\\', slashes * 2 + 1); result.Append(c); slashes = 0; continue; }
            result.Append('\\', slashes); slashes = 0; result.Append(c);
        }
        result.Append('\\', slashes * 2); result.Append('"'); return result.ToString();
    }
    private static void Check(bool success) { if (!success) throw new Win32Exception(Marshal.GetLastWin32Error()); }

    public static int Main(string[] args) {
        if (args.Length < 2 || (args[0] != "--argv" && args[0] != "--verbatim" && args[0] != "--stdio-argv" && args[0] != "--stdio-verbatim")) return 125;
        bool forwardInput = args[0].StartsWith("--stdio-");
        bool verbatim = args[0].EndsWith("verbatim");
        IntPtr job = IntPtr.Zero;
        IntPtr nullInput = IntPtr.Zero;
        IntPtr inputWrite = IntPtr.Zero;
        PROCESS_INFORMATION child = new PROCESS_INFORMATION();
        try {
            job = CreateJobObject(IntPtr.Zero, null);
            Check(job != IntPtr.Zero);
            EXTENDED_LIMITS limits = new EXTENDED_LIMITS();
            limits.Basic.Flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            Check(SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(EXTENDED_LIMITS))));
            StringBuilder command = new StringBuilder(Quote(args[1]));
            for (int i = 2; i < args.Length; i++) command.Append(' ').Append(verbatim ? args[i] : Quote(args[i]));
            if (forwardInput) Check(CreatePipe(out nullInput, out inputWrite, IntPtr.Zero, 0));
            else {
                nullInput = CreateFile("NUL", 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
                Check(nullInput != new IntPtr(-1));
            }
            {
                STARTUPINFO startup = new STARTUPINFO();
                startup.cb = Marshal.SizeOf(typeof(STARTUPINFO));
                startup.flags = STARTF_USESTDHANDLES;
                startup.stdin = nullInput;
                startup.stdout = GetStdHandle(-11); startup.stderr = GetStdHandle(-12);
                Check(SetHandleInformation(startup.stdin, 1, 1));
                Check(SetHandleInformation(startup.stdout, 1, 1));
                Check(SetHandleInformation(startup.stderr, 1, 1));
                Check(CreateProcess(args[1], command, IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED | CREATE_NO_WINDOW, IntPtr.Zero, null, ref startup, out child));
                Check(AssignProcessToJobObject(job, child.process));
                if (ResumeThread(child.thread) == INFINITE) throw new Win32Exception(Marshal.GetLastWin32Error());
                IntPtr ownedJob = job;
                IntPtr ownedInputWrite = inputWrite;
                Thread cancellation = new Thread(() => {
                    try {
                        using (Stream input = Console.OpenStandardInput()) {
                            if (forwardInput) {
                                using (Stream output = new FileStream(new SafeFileHandle(ownedInputWrite, false), FileAccess.Write)) {
                                    byte[] buffer = new byte[8192];
                                    int count;
                                    while ((count = input.Read(buffer, 0, buffer.Length)) > 0) { output.Write(buffer, 0, count); output.Flush(); }
                                }
                            } else { while (input.ReadByte() != -1) {} }
                        }
                    } catch (IOException) {}
                    TerminateJobObject(ownedJob, 1);
                });
                cancellation.IsBackground = true; cancellation.Start();
                if (WaitForSingleObject(child.process, INFINITE) != 0) throw new Win32Exception(Marshal.GetLastWin32Error());
                uint exitCode; Check(GetExitCodeProcess(child.process, out exitCode));
                // A task cannot leave detached descendants holding the parent's pipes.
                Check(TerminateJobObject(job, exitCode));
                return unchecked((int)exitCode);
            }
        } catch (Exception error) {
            Win32Exception native = error as Win32Exception;
            string detail = native == null ? "" : ", Win32 " + native.NativeErrorCode;
            Console.Error.WriteLine("E-TASK-JOB: Windows task containment failed (" + error.GetType().Name + detail + ").");
            if (child.process != IntPtr.Zero) TerminateProcess(child.process, 125);
            return 125;
        } finally {
            if (job != IntPtr.Zero) CloseHandle(job);
            if (nullInput != IntPtr.Zero && nullInput != new IntPtr(-1)) CloseHandle(nullInput);
            if (inputWrite != IntPtr.Zero) CloseHandle(inputWrite);
            if (child.thread != IntPtr.Zero) CloseHandle(child.thread);
            if (child.process != IntPtr.Zero) CloseHandle(child.process);
        }
    }
}
