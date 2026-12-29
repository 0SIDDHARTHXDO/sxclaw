// SXCLAW's Windows DAP bridge. A private Visual Studio automation instance
// attaches only to the managed program created here. No attach-by-PID API.
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using System.Collections;
using System.Collections.Generic;
using EnvDTE;
using EnvDTE80;
using EnvDTE90a;
using Process = System.Diagnostics.Process;
using Thread = System.Threading.Thread;
using Map = System.Collections.Generic.Dictionary<string,object>;

internal sealed class MixedAdapter {
    static readonly Stream input=Console.OpenStandardInput(), output=Console.OpenStandardOutput();
    static readonly object sendLock=new object();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static int seq;
    DTE ide;
    Debugger2 debugger;
    Process child;
    EventWaitHandle gate;
    bool stopped, closing;
    string root;
    readonly Dictionary<string,List<Breakpoint>> points=new Dictionary<string,List<Breakpoint>>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<int,StackFrame2> frames=new Dictionary<int,StackFrame2>();
    readonly Dictionary<int,Expressions> variables=new Dictionary<int,Expressions>();
    int handle;

    static void Send(Map data) {
        lock(sendLock){
            data["seq"]=++seq;
            byte[] body=Encoding.UTF8.GetBytes(json.Serialize(data));
            byte[] header=Encoding.ASCII.GetBytes("Content-Length: "+body.Length+"\r\n\r\n");
            output.Write(header,0,header.Length); output.Write(body,0,body.Length); output.Flush();
        }
    }
    static void Event(string name,object body){
        Send(new Map{{"type","event"},{"event",name},{"body",body}});
    }
    static void Log(string category,string text){
        if (text!=null) Event("output",new {category,output=text.Substring(0,Math.Min(32768,text.Length))+"\n"});
    }

    static void Read(System.Collections.Concurrent.BlockingCollection<Map> queue){
        var parser=new JavaScriptSerializer();
        try {
            for(;;){
                string header="";
                while(!header.EndsWith("\r\n\r\n",StringComparison.Ordinal)){
                    int b=input.ReadByte(); if(b<0 || header.Length>=256)return;
                    header+=(char)b;
                }
                int n;
                if(!header.StartsWith("Content-Length: ",StringComparison.OrdinalIgnoreCase) ||
                    !int.TryParse(header.Substring(16).Trim(),out n) || n<1 || n>1048576)return;
                var data=new byte[n];
                for(int i=0;i<n;){
                    int len=input.Read(data,i,n-i); if(len<=0)return; i+=len;
                }
                queue.Add(parser.Deserialize<Map>(Encoding.UTF8.GetString(data)));
            }
        }catch(Exception e){Console.Error.WriteLine(e.ToString());}
        finally{queue.CompleteAdding();}
    }

    // VS rejects calls briefly when transitioning between run and break modes.
    // Retry only COM calls that were explicitly rejected before execution.
    static bool Rejected(COMException error){
        return error.ErrorCode==unchecked((int)0x80010001) || error.ErrorCode==unchecked((int)0x8001010a);
    }
    static T Call<T>(Func<T> f, string operation=null, int budgetMs=6000){
        var clock=System.Diagnostics.Stopwatch.StartNew();
        int delay=100;
        for(;;){
            try{return f();}
            catch(COMException e){
                if(!Rejected(e))throw;
                long remaining=budgetMs-clock.ElapsedMilliseconds;
                if(remaining<=0){
                    if(operation==null)throw;
                    throw new TimeoutException("Visual Studio stayed busy while "+operation+
                        ". Close any startup or sign-in prompt, then retry. "+e.Message,e);
                }
                if(delay==100 && operation!=null)Log("console","Waiting for Visual Studio while "+operation+".");
                Thread.Sleep((int)Math.Min(remaining,delay));
                delay=Math.Min(delay+50,400);
            }
        }
    }
    static void Call(Action f){Call(()=>{f();return true;});}
    // A cold automation host may reject requests while loading packages. Share
    // one startup budget, before creating a target or invoking Attach2.
    readonly System.Diagnostics.Stopwatch startup=new System.Diagnostics.Stopwatch();
    T Ready<T>(string operation,Func<T> action){
        return Call(action,operation,(int)Math.Max(0,30000-startup.ElapsedMilliseconds));
    }
    static string EngineName(Transport transport,string id){
        foreach(Engine engine in transport.Engines)
            if(String.Equals(engine.ID,id,StringComparison.OrdinalIgnoreCase))return engine.Name;
        throw new InvalidOperationException("Install the Visual Studio .NET desktop and C++ debugger workloads.");
    }

    // ProcessStartInfo.ArgumentList isn't available in the desktop framework.
    // Quote even empty arguments and double backslashes only before a quote.
    static string Quote(string value){
        if(value.IndexOf('\0')>=0)throw new ArgumentException("Invalid launch argument.");
        var result=new StringBuilder("\"");
        int slashes=0;
        foreach(char ch in value){
            if(ch=='\\'){slashes++;continue;}
            if(ch=='"')result.Append('\\',slashes+1);
            result.Append('\\',slashes).Append(ch);
            slashes=0;
        }
        return result.Append('\\',2*slashes).Append('"').ToString();
    }

    void Start(Map args){
        if(child!=null)throw new InvalidOperationException("A debug target is already running.");
        string program=Path.GetFullPath((string)args["program"]);
        if(!program.StartsWith(root,StringComparison.OrdinalIgnoreCase) || !program.EndsWith(".dll",StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Choose a built managed DLL in this workspace.");
        Log("console","Starting the optional Visual Studio debugger. For independent line debugging choose .NET JIT + C++ with LLDB.");
        Type type=Type.GetTypeFromProgID("VisualStudio.DTE."+Environment.GetCommandLineArgs()[1]+".0",true);
        startup.Restart();
        ide=Ready("starting the debugger host",()=>(DTE)Activator.CreateInstance(type));
        Ready("initializing the host",()=>ide.SuppressUI=true);
        Ready("configuring automation",()=>ide.UserControl=false);
        debugger=Ready("loading the debugger",()=>(Debugger2)ide.Debugger);
        Log("console","Visual Studio is ready. Checking desktop debugger engines.");
        var transport=Ready("loading local transports",()=>debugger.Transports.Item(1));
        string managed=Ready("loading the managed engine",()=>EngineName(transport,"{2E36F1D4-B23C-435D-AB41-18E608940038}"));
        string native=Ready("loading the native engine",()=>EngineName(transport,"{3B476D35-A401-11D2-AAD4-00C04F990171}"));
        startup.Stop();
        string name=@"Local\sxclaw-"+Guid.NewGuid();
        gate=new EventWaitHandle(false,EventResetMode.ManualReset,name);
        var info=new System.Diagnostics.ProcessStartInfo(Path.ChangeExtension(program,".exe"));
        var arguments=new List<string>();
        if(args.ContainsKey("args"))foreach(string item in (IEnumerable)args["args"])arguments.Add(Quote(item));
        info.Arguments=String.Join(" ",arguments);
        info.WorkingDirectory=(string)args["cwd"];
        info.UseShellExecute=false; info.CreateNoWindow=true;
        info.RedirectStandardInput=true; info.RedirectStandardError=true; info.RedirectStandardOutput=true;
        info.EnvironmentVariables["DOTNET_STARTUP_HOOKS"]=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"StartupHook.dll");
        info.EnvironmentVariables["SXCLAW_GATE"]=name;
        child=new Process{StartInfo=info};
        child.OutputDataReceived+=(sender,e)=>Log("stdout",e.Data);
        child.ErrorDataReceived+=(sender,e)=>Log("stderr",e.Data);
        using(var ready=new EventWaitHandle(false,EventResetMode.ManualReset,name+"-ready")){
            child.Start(); child.StandardInput.Close(); child.BeginOutputReadLine(); child.BeginErrorReadLine();
            for(int i=0;!ready.WaitOne(100);i++){
                if(child.HasExited)throw new InvalidOperationException("Target exited before debugger attach. Check the .NET runtime and startup log.");
                if(i>=149)throw new TimeoutException("The .NET startup hook did not signal readiness within 15 seconds. Check the runtime and startup log.");
            }
        }
        Process2 local=Call(()=>{
            foreach(Process2 candidate in debugger.LocalProcesses) if(candidate.ProcessID==child.Id)return candidate;
            throw new InvalidOperationException("The new .NET process is no longer available.");
        },"finding the gated process",10000);
        if(child.HasExited)throw new InvalidOperationException("The application closed.");
        Log("console","Attaching to the new application and loading its symbols.");
        // A stalled COM call must not let the gated program run unobserved.
        int attaching=1;
        var target=child;
        using(var guard=new System.Threading.Timer(delegate(object state){
            if(Interlocked.CompareExchange(ref attaching,-1,1)!=1)return;
            Log("stderr","Visual Studio timed out attaching both engines. Stopping the gated target. Retry with the LLDB debugger.");
            try { if(!target.HasExited)target.Kill(); }catch(Exception e){ Console.Error.WriteLine(e.Message); }
        },null,55000,Timeout.Infinite)){
            try { Call(()=>{local.Attach2(new string[]{managed,native});return true;},"attaching both debugger engines",15000); }
            finally { Interlocked.CompareExchange(ref attaching,0,1); }
            if(attaching<0)throw new TimeoutException("Visual Studio engine attach timed out.");
        }
        for(int i=0;i<150 && Call(()=>debugger.DebuggedProcesses.Count)==0;i++)Thread.Sleep(100);
        if(Call(()=>debugger.DebuggedProcesses.Count)==0)throw new InvalidOperationException("Visual Studio did not attach both engines.");
        // DTE can publish DebuggedProcesses before the engine accepts source locations.
        Thread.Sleep(1200);
        Log("console","Attached "+managed+" and "+native+".");
    }

    object SetPoints(Map args){
        string path=Path.GetFullPath((string)((Map)args["source"])["path"]);
        if(!path.StartsWith(root,StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Breakpoint outside the workspace.");
        List<Breakpoint> previous;
        if(points.TryGetValue(path,out previous))foreach(Breakpoint p in previous)Call(()=>p.Delete());
        var next=new List<Breakpoint>();
        points[path]=next;
        var result=new List<object>();
        foreach(Map b in (IEnumerable)args["breakpoints"]){
            int line=(int)b["line"];
            if(b.ContainsKey("logMessage") || b.ContainsKey("hitCondition")){
                result.Add(new {line,verified=false,message="Mixed breakpoints accept a line and optional condition. Logpoints and hit counts are unavailable."});
                continue;
            }
            string condition=b.ContainsKey("condition")?(string)b["condition"]:"";
            var created=Call(()=>debugger.Breakpoints.Add("",path,line,1,condition));
            foreach(Breakpoint p in created) next.Add(p);
            result.Add(new {line,verified=created.Count>0});
        }
        return new {breakpoints=result};
    }

    int Reference(Expressions list){
        if(list==null || list.Count==0 || variables.Count>=2048)return 0;
        variables[++handle]=list;
        return handle;
    }

    static Expression Lookup(Expressions source,string name){
        if(source!=null)foreach(Expression item in source)if(item.Name==name)return item;
        return null;
    }

    object Watch(Map args){
        StackFrame2 frame;
        if(!stopped || !args.ContainsKey("frameId") || args["frameId"]==null ||
           !frames.TryGetValue((int)args["frameId"],out frame))
            throw new InvalidOperationException("Pause and select a source frame first.");
        string path=((string)args["expression"]).Trim();
        if(path.Length>512 || !System.Text.RegularExpressions.Regex.IsMatch(path,@"^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*){0,15}$"))
            throw new ArgumentException("Use a local, argument or dotted field path in mixed mode.");
        var keys=path.Split('.');
        Expression value=Lookup(frame.Locals,keys[0]) ?? Lookup(frame.Arguments,keys[0]);
        for(int i=1;i<keys.Length && value!=null;i++)value=Lookup(value.DataMembers,keys[i]);
        if(value==null || !value.IsValidValue)throw new ArgumentException("Value is unavailable in this frame.");
        var text=value.Value??"";
        return new {result=text.Substring(0,Math.Min(4096,text.Length)),type=value.Type,variablesReference=Reference(value.DataMembers)};
    }

    object Handle(string command,Map args){
        switch(command){
        case "initialize":return new {supportsConfigurationDoneRequest=true,supportsConditionalBreakpoints=true,supportsEvaluateForHovers=true};
        case "evaluate":return Watch(args);
        case "launch":Start(args);return null;
        case "setBreakpoints":return SetPoints(args);
        case "configurationDone":gate.Set();return null;
        case "threads":{
            var threads=new List<object>();
            if(!stopped || debugger.CurrentProgram==null)return new {threads};
            foreach(EnvDTE.Thread t in debugger.CurrentProgram.Threads){
                if(threads.Count>=256)break;
                threads.Add(new {id=t.ID,name="Thread "+t.ID});
            }
            return new {threads};
        }
        case "stackTrace":{
            int tid=(int)args["threadId"];
            var list=new List<object>();
            foreach(EnvDTE.Thread t in debugger.CurrentProgram.Threads){
                if(t.ID!=tid) continue;
                foreach(StackFrame2 f in t.StackFrames){
                    if(list.Count>=128 || frames.Count>=4096)break;
                    string path="", name="External code", language="";
                    int line=1;
                    try{path=f.FileName; line=Math.Max(1,(int)f.LineNumber);}catch(COMException e){if(Rejected(e))throw;}
                    try{name=f.FunctionName;language=f.Language;}catch(COMException){}
                    frames[++handle]=f;
                    var source=String.IsNullOrEmpty(path)?null:new {path,name=Path.GetFileName(path)};
                    list.Add(new {id=handle,name=String.IsNullOrEmpty(language)?name:"["+language+"] "+name,source,line,column=1});
                }
                break;
            }
            return new {stackFrames=list,totalFrames=list.Count};
        }
        case "scopes":{
            var f=frames[(int)args["frameId"]];
            return new {scopes=new object[]{
               new {name="Locals",variablesReference=Reference(f.Locals),expensive=false},
               new {name="Arguments",variablesReference=Reference(f.Arguments),expensive=false}}};
        }
        case "variables":{
            var items=new List<object>();
            Expressions data;
            if(variables.TryGetValue((int)args["variablesReference"],out data)){
                foreach(Expression e in data){
                    if(items.Count>=128)break;
                    try{
                        var value=e.Value??"";
                        items.Add(new {name=e.Name,type=e.Type,value=value.Substring(0,Math.Min(value.Length,2048)),variablesReference=Reference(e.DataMembers)});
                    }catch(COMException){}
                }
            }
            return new {variables=items};
        }
        case "continue":case "next":case "stepIn":case "stepOut":{
            if(!stopped)throw new InvalidOperationException("Wait for a breakpoint.");
            // DTE may still be busy populating locals when the first Step request arrives.
            // Keep the read separate so a rejected query cannot replay a successful step.
            int threadId=Call(()=>(int)debugger.CurrentThread.ID);
            switch(command){
            case "continue": Call(()=>debugger.Go(false));break;
            case "next": Call(()=>debugger.StepOver(false));break;
            case "stepIn":Call(()=>debugger.StepInto(false));break;
            default: Call(()=>debugger.StepOut(false));break;
            }
            frames.Clear();variables.Clear();stopped=false;
            Event("continued",new {threadId,allThreadsContinued=true});
            return new {allThreadsContinued=true};
        }
        case "pause": Call(()=>debugger.Break(false)); return null;
        case "disconnect":case "terminate":closing=true;Close();return null;
        default:throw new NotSupportedException("Unsupported mixed-mode command: "+command);
        }
    }

    void Run(string workspace){
        root=Path.GetFullPath(workspace).TrimEnd('\\')+"\\";
        var queue=new System.Collections.Concurrent.BlockingCollection<Map>(64);
        new Thread(()=>Read(queue)){IsBackground=true}.Start();
        while(!closing && !queue.IsCompleted){
            Map req;
            if(queue.TryTake(out req,80)){
                string command=(string)req["command"];
                var response=new Map{{"type","response"},{"command",command},{"request_seq",req["seq"]}};
                try{
                    var args=req.ContainsKey("arguments")?req["arguments"] as Map:null;
                    bool inspect=command=="evaluate" || command=="threads" || command=="stackTrace" || command=="scopes" || command=="variables";
                    response["body"]=inspect ? Call(()=>Handle(command,args)) : Handle(command,args);
                    response["success"]=true;
                } catch(Exception e) {
                    response["success"]=false;
                    response["message"]=command+": "+e.Message;
                    if(command=="launch")closing=true;
                }
                Send(response);
                if(command=="launch" && !closing)Event("initialized",new {});
            }
            if(closing || child==null)continue;
            if(child.HasExited){
                child.WaitForExit();
                Close();
                Event("exited",new {exitCode=child.ExitCode});
                Event("terminated",new {});
                break;
            }
            if(!stopped && Call(()=>debugger.CurrentMode)==dbgDebugMode.dbgBreakMode){
                var current=Call(()=>debugger.CurrentThread);
                if(current==null)continue;
                int threadId=Call(()=>(int)current.ID);
                stopped=true;
                Event("stopped",new {reason="breakpoint",threadId,allThreadsStopped=true});
            }
        }
    }

    void Close(){
        try { if(child!=null && !child.HasExited)child.Kill(); }catch(Exception e){ Console.Error.WriteLine(e.Message); }
        if(gate!=null){gate.Dispose();gate=null;}
        if(ide!=null)try{
            var owned=ide;
            ide=null;
            if(debugger!=null){
                for(int i=0;i<40 && Call(()=>debugger.CurrentMode)!=dbgDebugMode.dbgDesignMode;i++)Thread.Sleep(100);
            }
            Call(()=>owned.Quit());
        }catch(Exception e){Console.Error.WriteLine(e.Message);}
    }

    [STAThread]
    public static void Main(string[] argv){
        AppDomain.CurrentDomain.AssemblyResolve+=(sender,args)=>
            args.Name.StartsWith("Microsoft.VisualStudio.Interop,",StringComparison.Ordinal)
            ? System.Reflection.Assembly.LoadFrom(argv[2]):null;
        RunSession(argv);
    }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void RunSession(string[] argv){
        var session=new MixedAdapter();
        try{session.Run(argv[1]);}
        catch(Exception e){Console.Error.WriteLine(e.Message);}
        finally{session.Close();}
    }
}
