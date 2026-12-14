using System;
using System.Threading;
public class StartupHook {
 public static void Initialize() {
    var name=Environment.GetEnvironmentVariable("SXCLAW_GATE");
    Environment.SetEnvironmentVariable("SXCLAW_GATE",null);
    Environment.SetEnvironmentVariable("DOTNET_STARTUP_HOOKS",null);
    using (var gate=EventWaitHandle.OpenExisting(name)) {
       using(var signal=EventWaitHandle.OpenExisting(name+"-ready"))signal.Set();
       if(!gate.WaitOne(90000)) throw new TimeoutException();
    }
 }
}
