// Inspect only the LLDB-owned Debug copy while it is already stopped.
// The PDB is the instrumented one, so its offsets match the live JIT code.
using Microsoft.Diagnostics.Runtime;
using System.Diagnostics;
using System.Text.Json;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
var pid=int.Parse(args[0]);
var thread=uint.Parse(args[1]);
if(!String.Equals(Process.GetProcessById(pid).MainModule!.FileName,Path.GetFullPath(args[2]),StringComparison.OrdinalIgnoreCase))return 2;
using var target=DataTarget.AttachToProcess(pid,false);
using var runtime=target.ClrVersions.Single().CreateRuntime();
var result=new List<object>();
// Read portable symbols only for the exact assemblies instrumented in
// this launch. Never follow symbol paths supplied by a remote debug target.
var directory=Path.GetDirectoryName(Path.GetFullPath(args[2]))!;
var permitted=new HashSet<string>(StringComparer.OrdinalIgnoreCase){Path.ChangeExtension(args[2],".dll")};
foreach(var file in args.Skip(3).Take(64)){
    if(file!=Path.GetFileName(file)||!file.EndsWith(".dll",StringComparison.OrdinalIgnoreCase))return 4;
    permitted.Add(Path.Combine(directory,file));
}
var matched=runtime.Threads.FirstOrDefault(t=>t.OSThreadId==thread);
if(matched==null)return 3;
foreach(var frame in matched.EnumerateStackTrace().Take(100)){
    var method=frame.Method;
    var module=method?.Type?.Module?.Name;
    if(method==null || module==null || !permitted.Contains(module))continue;
    var symbolsPath=Path.ChangeExtension(module,".pdb");
    if(!File.Exists(symbolsPath) || (File.GetAttributes(symbolsPath)&FileAttributes.ReparsePoint)!=0)continue;
    using var symbols=MetadataReaderProvider.FromPortablePdbStream(File.OpenRead(symbolsPath));
    var pdb=symbols.GetMetadataReader();
    if((method.MetadataToken & 0xff000000)!=0x06000000 || (method.MetadataToken & 0xffffff)==0 || (method.MetadataToken & 0xffffff)>pdb.MethodDebugInformation.Count)continue;
    var methodId=MetadataTokens.MethodDefinitionHandle(method.MetadataToken & 0xffffff);
    var offset=method.GetILOffset(frame.InstructionPointer>0?frame.InstructionPointer-1:0);
    var point=pdb.GetMethodDebugInformation(methodId).GetSequencePoints().LastOrDefault(s=>!s.IsHidden && s.Offset<=offset);
    var path=point.Document.IsNil ? null : pdb.GetString(pdb.GetDocument(point.Document).Name);
    if(path!=null && point.StartLine>0)result.Add(new {name=method.Type!.Name+"."+method.Name,path,line=point.StartLine,offset});
}
Console.WriteLine(JsonSerializer.Serialize(result));
return 0;
