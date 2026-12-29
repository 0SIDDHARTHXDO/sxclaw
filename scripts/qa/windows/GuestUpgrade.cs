// Build for .NET Framework 4.8 and run from the versioned optical test media.
// No host installation path. Only the dedicated QA guest and per-user NSIS
// registration are accepted. Results leave the guest on its virtual serial port.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Ports;
using System.Management;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

class GuestUpgrade : Form {
    readonly TextBox progress = new TextBox {
        ReadOnly = true, Multiline = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill };
    readonly SerialPort output = new SerialPort("COM1",115200) { WriteTimeout = 5000 };
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    string profile = Path.Combine(Path.GetTempPath(),"SXCLAW-QA-"+Guid.NewGuid().ToString("N"));
    readonly string shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"SXCLAW.lnk");
    const string shell = @"HKEY_CURRENT_USER\Software\Classes\Directory\shell\SXCLAW\command";
    string command { get { return Registry.GetValue(shell,"",null) as string; } }

    static void Check(bool success,string detail) {
        if(!success) throw new InvalidOperationException(detail);
    }
    void Record(string text) {
        var line = DateTime.UtcNow.ToString("o")+" "+text;
        output.WriteLine(line);
        BeginInvoke((Action)(()=>progress.AppendText(line+Environment.NewLine)));
    }
    void Setup(string path) {
        using(var p=Process.Start(new ProcessStartInfo(path,"/S") {
            WorkingDirectory=Path.GetDirectoryName(path),UseShellExecute=false,CreateNoWindow=true
        })) {
            // Guest disk IO can be slow on a linked clone. Preserve a heartbeat
            // while waiting rather than assuming success after a fixed delay.
            for(int minute=1;!p.WaitForExit(60000);minute++) {
                Record("Waiting for "+Path.GetFileName(path)+" ("+minute+" min)");
                Check(minute<75,"Setup timed out");
            }
            Check(p.ExitCode==0,"Installer exit "+p.ExitCode);
        }
    }
    string Install(string version) {
        var name="SXCLAW-Setup-"+version+"-x64.exe";
        var installer=Path.Combine(root,name);
        using(var hash=SHA256.Create())
        using(var file=File.OpenRead(installer)) {
            var actual=BitConverter.ToString(hash.ComputeHash(file)).Replace("-","");
            Check(actual==File.ReadAllText(installer+".sha256").Trim().ToUpperInvariant(),"Media digest mismatch");
            Record("Installing "+name+" "+actual);
        }
        Setup(installer);
        return Inspect(version);
    }
    string Inspect(string version) {
        const string tail="\" --open-folder \"%1\"";
        var registered=command;
        Check(registered!=null && registered.StartsWith("\"") && registered.EndsWith(tail),"Shell integration missing");
        var exe=registered.Substring(1,registered.Length-tail.Length-1);
        var programs=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs")+"\\";
        Check(Path.GetFullPath(exe).StartsWith(programs,StringComparison.OrdinalIgnoreCase)
            && Path.GetFileName(exe)=="SXCLAW.exe","Unexpected application path");
        Check(FileVersionInfo.GetVersionInfo(exe).FileVersion==version,"Version mismatch");
        Check(File.Exists(shortcut),"Desktop shortcut missing");
        foreach(var file in new[]{"app.asar","app-update.yml","task-job.exe",@"code-workbench\node.exe"})
            Check(File.Exists(Path.Combine(Path.GetDirectoryName(exe),"resources",file)),"Missing "+file);
        Record("Installed "+version+" with shell command, desktop shortcut and update config");
        return exe;
    }
    int LoadedCount(bool report) {
        var log=Path.Combine(profile,"logs","startup.jsonl");
        if(!File.Exists(log)) return 0;
        int count=0;
        foreach(var entry in File.ReadLines(log)) {
            if(entry.Contains("\"event\":\"renderer_loaded\"")) count++;
            if(!report) continue;
            var name=System.Text.RegularExpressions.Regex.Match(entry,"\"event\":\"([a-z_]{1,80})\"");
            if(name.Success && (entry.Contains("\"level\":\"error\"") || entry.Contains("\"level\":\"warn\"") ||
               name.Groups[1].Value=="renderer_loaded" || name.Groups[1].Value=="app_ready")) {
                var time=System.Text.RegularExpressions.Regex.Match(entry,"\"timestamp\":\"([0-9TZ:.-]{20,30})\"");
                Record("Startup event "+time.Groups[1].Value+" "+name.Groups[1].Value);
            }
        }
        return count;
    }
    void Launch(string exe,string tag) {
        var previousLoads=LoadedCount(false);
        using(var p=Process.Start(new ProcessStartInfo(exe,"\"--user-data-dir="+profile+"\""){UseShellExecute=false})) {
            var timer=Stopwatch.StartNew();
            do {
                Thread.Sleep(500);
                p.Refresh();
                if(p.HasExited) throw new Exception(tag+" exited during launch, code 0x"+p.ExitCode.ToString("X8"));
            } while((p.MainWindowHandle==IntPtr.Zero || p.MainWindowTitle!="SXCLAW" || LoadedCount(false)<=previousLoads)
                    && timer.Elapsed.TotalSeconds<180);
            Thread.Sleep(7500);
            p.Refresh();
            Check(p.MainWindowTitle=="SXCLAW" && LoadedCount(false)>previousLoads,tag+" renderer did not load");
            Check(p.MainWindowHandle!=IntPtr.Zero && p.Responding,tag+" window is not responsive");
            Record(tag+" responsive");
            Check(p.CloseMainWindow(),tag+" close request rejected");
            Check(p.WaitForExit(30000),tag+" did not exit within 30 seconds");
            Check(p.ExitCode==0,tag+" closed with code 0x"+p.ExitCode.ToString("X8"));
            Record(tag+" exited normally");
        }
    }
    void Uninstall(string exe) {
        var list=Directory.GetFiles(Path.GetDirectoryName(exe),"Uninstall*.exe");
        Check(list.Length==1,"Expected a single per-user uninstaller");
        Setup(list[0]);
        for(int i=0;i<240;i++){
            Thread.Sleep(1000);
            if(!File.Exists(exe) && !File.Exists(shortcut) && command==null){
                Record("Removed application, shell command and shortcut");
                return;
            }
        }
        throw new Exception("Uninstall incomplete");
    }
    void Run() {
        Check(new DriveInfo(Path.GetPathRoot(root)).VolumeLabel=="SXCLAW_QA","QA DVD required");
        Check(Environment.UserName.Equals("SxLab",StringComparison.OrdinalIgnoreCase) && Environment.Is64BitOperatingSystem,"QA account required");
        using(var query=new ManagementObjectSearcher("SELECT UUID FROM Win32_ComputerSystemProduct")) {
            bool valid=false;
            var ids=File.ReadAllLines(Path.Combine(root,"guest.id"));
            foreach(var obj in query.Get()) {
                var uuid=Guid.Parse((string)obj["UUID"]);
                valid=uuid!=Guid.Empty && Array.Exists(ids,id=>Guid.Parse(id)==uuid);
            }
            Check(valid,"Wrong QA guest");
        }
        output.Open();
        string build=(string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion","CurrentBuildNumber","0");
        Record("Windows x64 build "+build);
        Check(int.Parse(build)>=22000,"Windows 11 required");
        var appData=Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        Record("Preflight shell="+(command!=null)+" shortcut="+File.Exists(shortcut)
            +" legacyData="+Directory.Exists(Path.Combine(appData,"openassist-desktop"))
            +" appData="+Directory.Exists(Path.Combine(appData,"SXCLAW")));
        Check(!Directory.Exists(profile),"Expected fresh profile");
        Record("Using an isolated profile across installations");
        var versions=File.ReadAllLines(Path.Combine(root,"versions.txt"));
        var old=Version.Parse(versions[0]).ToString();
        var next=Version.Parse(versions[1]).ToString();
        Check(Version.Parse(next)>Version.Parse(old),"Upgrade versions out of order");
        var resumeUpgrade=File.Exists(Path.Combine(root,"resume.txt"));
        if(resumeUpgrade || File.Exists(Path.Combine(root,"rollback.txt"))) {
            var dirs=Directory.GetDirectories(Path.GetTempPath(),"SXCLAW-QA-*");
            Check(dirs.Length==1 && (File.GetAttributes(dirs[0]) & FileAttributes.ReparsePoint)==0,"Expected one existing QA profile");
            var files=Directory.GetFiles(dirs[0],"qa-*.txt");
            Check(files.Length==1,"Expected the previous profile sentinel");
            var value=Guid.Parse(File.ReadAllText(files[0])).ToString();
            Check(Path.GetFileName(files[0])=="qa-"+value+".txt","Invalid previous profile sentinel");
            profile=dirs[0];
            Record(resumeUpgrade ? "Checking upgraded installation with original profile" : "Retrying interrupted rollback with original profile");
            Check(Process.GetProcessesByName("SXCLAW").Length==0,"App still running");
            if(resumeUpgrade) {
                LoadedCount(true);
                // Keep the original failure separate from recovery. Read only
                // application fault names and codes, never dump profile data.
                using(var log=new EventLog("Application")) {
                    for(int i=log.Entries.Count-1,seen=0;i>=0 && seen<250;i--,seen++) {
                        var ev=log.Entries[i];
                        if(ev.Source!="Application Error") continue;
                        var parts=ev.ReplacementStrings;
                        if(parts.Length<7 || !parts[0].Equals("SXCLAW.exe",StringComparison.OrdinalIgnoreCase)) continue;
                        Record("Application fault "+ev.TimeGenerated.ToUniversalTime().ToString("o")+" module="+Path.GetFileName(parts[3])+" code="+parts[6]);
                    }
                }
                var installed=Inspect(next);
                Check(File.ReadAllText(files[0])==value,"Upgrade lost original sentinel");
                Record("Upgrade retained original profile sentinel");
                Launch(installed,"Upgrade retry");
                Launch(installed,"Upgrade repeat");
                Check(File.ReadAllText(files[0])==value,"Relaunch lost original sentinel");
                Uninstall(installed);
            }
            var restored=Install(old);
            Launch(restored,"Rollback");
            Check(File.ReadAllText(files[0])==value,"Reinstall lost original sentinel");
            Record("Rollback retained original profile sentinel");
            Uninstall(restored);
            Record(resumeUpgrade ? "RELAUNCH AND ROLLBACK PASSED" : "ROLLBACK RETRY PASSED");
            return;
        }
        Check(command==null && !File.Exists(shortcut),"Expected uninstalled guest");
        var upgradeOnly=File.Exists(Path.Combine(root,"upgrade.txt"));
        if(!upgradeOnly) {
            var first=Install(next);
            Launch(first,"Fresh");
            Uninstall(first);
        }
        var before=Install(old);
        Launch(before,"Previous");
        Check(Directory.Exists(profile),"Missing application profile");
        var sent=Guid.NewGuid().ToString();
        var marker=Path.Combine(profile,"qa-"+sent+".txt");
        File.WriteAllText(marker,sent);
        var after=Install(next);
        Check(after==before,"Upgrade moved application");
        Launch(after,"Upgraded");
        if(upgradeOnly) {
            Launch(after,"Reopened");
            LoadedCount(true);
        }
        Check(File.ReadAllText(marker)==sent,"Upgrade lost sentinel");
        Record("Upgrade retained profile sentinel");
        Uninstall(after);
        if(upgradeOnly) {
            Record("UPGRADE TEST PASSED");
            return;
        }
        var rollback=Install(old);
        Launch(rollback,"Rollback");
        Check(File.ReadAllText(marker)==sent,"Reinstall lost sentinel");
        Record("Rollback retained profile sentinel");
        Uninstall(rollback);
        Record("INSTALLER TEST PASSED");
    }
    [STAThread] static void Main() {
        Application.EnableVisualStyles();
        var f=new GuestUpgrade{Text="SXCLAW    Windows release check",Width=810,Height=530};
        f.Controls.Add(f.progress);
        f.Shown+=(o,e)=>Task.Run(()=>{
            try{ f.Run(); }
            catch(Exception ex) {
                if(f.output.IsOpen) f.Record("FAILED "+ex.Message);
                else f.BeginInvoke((Action)(()=>f.progress.AppendText(ex.Message)));
            }
            finally { f.output.Dispose(); }
        });
        Application.Run(f);
    }
}
