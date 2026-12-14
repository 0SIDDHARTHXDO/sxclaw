// Compiled outside the workspace against a pinned Mono.Cecil. Only writes a
// temporary copy of the user's build output. No project sources are touched.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using Mono.Cecil;
using Mono.Cecil.Cil;
class SourceMap {
    static IEnumerable<TypeDefinition> Types(IEnumerable<TypeDefinition> input){
        foreach(var t in input){
            yield return t;
            foreach(var nested in Types(t.NestedTypes))yield return nested;
        }
    }
    static readonly Dictionary<Code,OpCode> longOp=typeof(OpCodes).GetFields()
        .Select(p=>(OpCode)p.GetValue(null)).Where(op=>op.OperandType==OperandType.InlineBrTarget)
        .ToDictionary(op=>(Code)Enum.Parse(typeof(Code),op.Code.ToString()+"_S"),op=>op);
    // Never invoke a user-defined ToString or property getter.
    static bool Scalar(TypeReference type){
        return type.IsPrimitive && type.MetadataType!=MetadataType.Char &&
            type.MetadataType!=MetadataType.IntPtr && type.MetadataType!=MetadataType.UIntPtr;
    }
    // Sample a bounded prefix of zero-based primitive vectors. Null and short
    // arrays must not throw, even at the first statement of a variable's scope.
    static void Vector(ILProcessor il,ArrayType type,string prefix,Instruction load,List<Instruction> values,List<string> names,MethodReference concat){
        if(!type.IsVector || !Scalar(type.ElementType) || prefix.Length>110 || names.Contains(prefix+".Length"))return;
        for(int index=-1;index<8 && names.Count<32;index++){
            names.Add(prefix+(index<0?".Length":"["+index+"]"));
            values.Add(il.Create(OpCodes.Ldstr,"|"));
            values.Add(il.Create(OpCodes.Call,concat));
            var missing=il.Create(OpCodes.Pop);
            var append=il.Create(OpCodes.Nop);
            var copy=il.Create(OpCodes.Nop);
            copy.OpCode=load.OpCode;copy.Operand=load.Operand;
            if(load.OpCode==OpCodes.Ldfld)values.Add(il.Create(OpCodes.Ldarg_0));
            values.Add(copy);
            values.Add(il.Create(OpCodes.Dup));
            values.Add(il.Create(OpCodes.Brfalse,missing));
            if(index<0){
                values.Add(il.Create(OpCodes.Ldlen));
                values.Add(il.Create(OpCodes.Conv_I4));
                values.Add(il.Create(OpCodes.Box,type.Module.TypeSystem.Int32));
            }else{
                values.Add(il.Create(OpCodes.Dup));
                values.Add(il.Create(OpCodes.Ldlen));
                values.Add(il.Create(OpCodes.Conv_I4));
                values.Add(il.Create(OpCodes.Ldc_I4,index));
                values.Add(il.Create(OpCodes.Ble_Un,missing));
                values.Add(il.Create(OpCodes.Ldc_I4,index));
                values.Add(il.Create(OpCodes.Ldelem_Any,type.ElementType));
                values.Add(il.Create(OpCodes.Box,type.ElementType));
            }
            values.Add(il.Create(OpCodes.Br,append));
            values.Add(missing);
            values.Add(il.Create(OpCodes.Ldstr,index<0?"null":""));
            values.Add(append);
            values.Add(il.Create(OpCodes.Call,concat));
        }
    }
    // One level of public scalar fields on application-owned objects.
    // No property getters, dynamic dispatch or user-defined formatters.
    static void Fields(ILProcessor il,TypeReference type,string prefix,Instruction load,List<Instruction> values,List<string> names,MethodReference concat){
        if(type is ArrayType && !String.IsNullOrEmpty(prefix) && prefix.IndexOfAny(new char[]{'|','\r','\n'})<0){
            Vector(il,(ArrayType)type,prefix,load,values,names,concat);
            return;
        }
        var definition=type as TypeDefinition;
        if(definition==null || !definition.IsClass || definition.IsValueType || definition.HasGenericParameters ||
           String.IsNullOrEmpty(prefix) || prefix.IndexOfAny(new char[]{'|','\r','\n'})>=0)return;
        foreach(var field in definition.Fields){
            if(names.Count>=32)break;
            string name=prefix+"."+field.Name;
            if(field.IsStatic||!field.IsPublic||!Scalar(field.FieldType)||name.Length>120||names.Contains(name)||
               field.Name.IndexOfAny(new char[]{'|','\r','\n'})>=0)continue;
            names.Add(name);
            values.Add(il.Create(OpCodes.Ldstr,"|"));
            values.Add(il.Create(OpCodes.Call,concat));
            var absent=il.Create(OpCodes.Pop);
            var append=il.Create(OpCodes.Nop);
            var copy=il.Create(OpCodes.Nop);
            copy.OpCode=load.OpCode;copy.Operand=load.Operand;
            if(load.OpCode==OpCodes.Ldfld)values.Add(il.Create(OpCodes.Ldarg_0));
            values.Add(copy);
            values.Add(il.Create(OpCodes.Dup));
            values.Add(il.Create(OpCodes.Brfalse,absent));
            values.Add(il.Create(OpCodes.Ldfld,field));
            values.Add(il.Create(OpCodes.Box,field.FieldType));
            values.Add(il.Create(OpCodes.Br,append));
            values.Add(absent);
            values.Add(il.Create(OpCodes.Ldstr,"null"));
            values.Add(append);
            values.Add(il.Create(OpCodes.Call,concat));
        }
    }
    static void AppendCondition(ILProcessor il,List<Instruction> instructions,Instruction load,string[] filter,Instruction skip){
        var copy=il.Create(OpCodes.Nop);
        copy.OpCode=load.OpCode;copy.Operand=load.Operand;
        if(load.OpCode==OpCodes.Ldfld)instructions.Add(il.Create(OpCodes.Ldarg_0));
        instructions.Add(copy);
        instructions.Add(il.Create(OpCodes.Conv_I8));
        instructions.Add(il.Create(OpCodes.Ldc_I8,Int64.Parse(filter[2],System.Globalization.CultureInfo.InvariantCulture)));
        var branch=new Dictionary<string,OpCode>{
            {"==",OpCodes.Bne_Un},{"!=",OpCodes.Beq},{"<",OpCodes.Bge},{">",OpCodes.Ble},
            {"<=",OpCodes.Bgt},{">=",OpCodes.Blt}
        };
        instructions.Add(il.Create(branch[filter[1]],skip));
    }
    // Roslyn Debug builds store captured arguments and locals on a class.
    // Skip infrastructure, generic containers and ambiguous shadowed slots.
    // A field in MoveNext<T> must use a MemberRef bound to the current
    // constructed state machine. A raw field token can be invalid at JIT time.
    static FieldReference BindField(FieldDefinition field){
        var owner=field.DeclaringType;
        if(!owner.HasGenericParameters)return field;
        var self=new GenericInstanceType(owner);
        foreach(var parameter in owner.GenericParameters)self.GenericArguments.Add(parameter);
        return new FieldReference(field.Name,field.FieldType,self);
    }

    static string AsyncName(FieldDefinition f){
        if(f.IsStatic)return null;
        var match=System.Text.RegularExpressions.Regex.Match(f.Name,@"^(?:<([a-zA-Z_]\w*)>5__\d+|([a-zA-Z_]\w*))$");
        if(!match.Success)return null;
        return match.Groups[1].Success?match.Groups[1].Value:match.Groups[2].Value;
    }

    static void Main(string[] args) {
        var hits=new List<string>();
        var options=new ReaderParameters{ReadSymbols=true,InMemory=true,SymbolReaderProvider=new PortablePdbReaderProvider()};
        using(var main=ModuleDefinition.ReadModule(args[0],options)){
            if(main.Assembly.Name.HasPublicKey || main.EntryPoint==null || !main.Attributes.HasFlag(ModuleAttributes.ILOnly))
                throw new Exception("Use an unsigned managed app with portable symbols.");
            var shared=Instrument(main,args[1],args,null,hits);
            foreach(var file in File.ReadAllLines(args[6])){
                if(file!=Path.GetFileName(file) || !file.EndsWith(".dll",StringComparison.OrdinalIgnoreCase))continue;
                string path=Path.Combine(Path.GetDirectoryName(args[0]),file);
                ModuleDefinition lib;
                try{lib=ModuleDefinition.ReadModule(path,options);}
                catch(SymbolsNotMatchingException){continue;}
                catch(BadImageFormatException){continue;}
                using(lib){
                    if(lib.Assembly==null || lib.Assembly.Name.HasPublicKey || !lib.Attributes.HasFlag(ModuleAttributes.ILOnly))continue;
                    Instrument(lib,Path.Combine(Path.GetDirectoryName(args[1]),file),args,shared,hits);
                }
            }
        }
        File.WriteAllLines(args[4],hits.ToArray());
    }

    // AsyncLocal follows ExecutionContext across Task continuations. Store
    // only ordinals, never user objects or Tasks. Slot 0 arms a stop, slot 1
    // tracks the live position. Snapshot callers once, before a parent can
    // advance to launch another operation or suspend on a different await.
    const int MaxAsyncCallers=8;
    sealed class AsyncContext {
        public FieldReference Current;
        public MethodReference Get,Set;
        public AsyncContext(ModuleDefinition mod,TypeDefinition host,FieldReference shared){
            var types=mod.TypeSystem;
            var threading=mod.AssemblyReferences.FirstOrDefault(r=>r.Name=="System.Threading");
            if(threading==null){
                threading=AssemblyNameReference.Parse("System.Threading, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a");
                mod.AssemblyReferences.Add(threading);
            }
            var open=new TypeReference("System.Threading","AsyncLocal`1",mod,threading);
            var parameter=new GenericParameter("T",open);
            open.GenericParameters.Add(parameter);
            var type=new GenericInstanceType(open);
            type.GenericArguments.Add(new ArrayType(types.Int32));
            Get=new MethodReference("get_Value",parameter,type){HasThis=true};
            Set=new MethodReference("set_Value",types.Void,type){HasThis=true};
            Set.Parameters.Add(new ParameterDefinition(parameter));
            if(shared!=null){
                Current=new FieldReference("CurrentAsync",type,mod.ImportReference(shared.DeclaringType));
                return;
            }
            var field=new FieldDefinition("CurrentAsync",FieldAttributes.Public|FieldAttributes.Static|FieldAttributes.InitOnly,type);
            host.Fields.Add(field);
            Current=field;
            var init=new MethodDefinition(".cctor",MethodAttributes.Private|MethodAttributes.Static|MethodAttributes.SpecialName|MethodAttributes.RTSpecialName,types.Void);
            host.Methods.Add(init);
            var il=init.Body.GetILProcessor();
            il.Emit(OpCodes.Newobj,new MethodReference(".ctor",types.Void,type){HasThis=true});
            il.Emit(OpCodes.Stsfld,field);
            il.Emit(OpCodes.Ret);
        }

        public void Visit(ILProcessor il,List<Instruction> seq,FieldReference slot,FieldReference parent,int ordinal){
            var next=il.Create(OpCodes.Nop);
            seq.Add(il.Create(OpCodes.Ldarg_0));
            seq.Add(il.Create(OpCodes.Ldfld,slot));
            seq.Add(il.Create(OpCodes.Brtrue,next));
            seq.Add(il.Create(OpCodes.Ldarg_0));
            seq.Add(il.Create(OpCodes.Ldsfld,Current));
            seq.Add(il.Create(OpCodes.Callvirt,Get));
            seq.Add(il.Create(OpCodes.Stfld,parent));
            seq.Add(il.Create(OpCodes.Ldarg_0));
            seq.Add(il.Create(OpCodes.Ldc_I4,MaxAsyncCallers+2));
            seq.Add(il.Create(OpCodes.Newarr,slot.FieldType.Module.TypeSystem.Int32));
            seq.Add(il.Create(OpCodes.Stfld,slot));
            var copied=il.Create(OpCodes.Nop);
            seq.Add(il.Create(OpCodes.Ldarg_0));
            seq.Add(il.Create(OpCodes.Ldfld,parent));
            seq.Add(il.Create(OpCodes.Brfalse,copied));
            for(int i=1;i<=MaxAsyncCallers;i++){
                seq.Add(il.Create(OpCodes.Ldarg_0));
                seq.Add(il.Create(OpCodes.Ldfld,slot));
                seq.Add(il.Create(OpCodes.Ldc_I4,i+1));
                seq.Add(il.Create(OpCodes.Ldarg_0));
                seq.Add(il.Create(OpCodes.Ldfld,parent));
                seq.Add(il.Create(OpCodes.Ldc_I4,i));
                seq.Add(il.Create(OpCodes.Ldelem_I4));
                seq.Add(il.Create(OpCodes.Stelem_I4));
            }
            seq.Add(copied);
            seq.Add(il.Create(OpCodes.Ldsfld,Current));
            seq.Add(il.Create(OpCodes.Ldarg_0));
            seq.Add(il.Create(OpCodes.Ldfld,slot));
            seq.Add(il.Create(OpCodes.Callvirt,Set));
            seq.Add(next);
            seq.Add(il.Create(OpCodes.Ldarg_0));
            seq.Add(il.Create(OpCodes.Ldfld,slot));
            seq.Add(il.Create(OpCodes.Ldc_I4_1));
            seq.Add(il.Create(OpCodes.Ldc_I4,ordinal+1));
            seq.Add(il.Create(OpCodes.Stelem_I4));
        }
    }

    // One per-thread stepping state in the temporary entry assembly. Library
    // probes read the same field, so stepping across a ProjectReference works
    // without a second debugger process or a per-instruction filesystem lookup.
    static FieldReference Instrument(ModuleDefinition mod,string output,string[] args,FieldReference shared,List<string> hits){
            int start=hits.Count;
            var types=mod.TypeSystem;
            var host=new TypeDefinition("SXCLAW","LineProbe",TypeAttributes.Public|TypeAttributes.Abstract|TypeAttributes.Sealed,types.Object);
            // Zero disables single stepping. A positive limit traps at the next
            // sequence point at that stack depth or shallower on this thread.
            FieldReference depth;
            if(shared==null){
                var field=new FieldDefinition("StepLimit",FieldAttributes.Public|FieldAttributes.Static,types.Int32);
                var threadStatic=new TypeReference("System","ThreadStaticAttribute",mod,types.CoreLibrary);
                field.CustomAttributes.Add(new CustomAttribute(new MethodReference(".ctor",types.Void,threadStatic){HasThis=true}));
                host.Fields.Add(field);
                depth=field;
            }else depth=mod.ImportReference(shared);
            var context=new AsyncContext(mod,host,shared);
            var traceRef=mod.AssemblyReferences.FirstOrDefault(r=>r.Name=="System.Diagnostics.StackTrace");
            if(traceRef==null){
                traceRef=AssemblyNameReference.Parse("System.Diagnostics.StackTrace, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a");
                mod.AssemblyReferences.Add(traceRef);
            }
            var trace=new TypeReference("System.Diagnostics","StackTrace",mod,traceRef);
            var ctor=new MethodReference(".ctor",types.Void,trace){HasThis=true};
            var count=new MethodReference("get_FrameCount",types.Int32,trace){HasThis=true};
            // Keep one symbol-backed caller at the stop itself. An out-of-process
            // CLR walk can be unavailable while the native adapter is paused.
            var frame=new TypeReference("System.Diagnostics","StackFrame",mod,traceRef);
            var callerCtor=new MethodReference(".ctor",types.Void,frame){HasThis=true};
            callerCtor.Parameters.Add(new ParameterDefinition(types.Int32));
            callerCtor.Parameters.Add(new ParameterDefinition(types.Boolean));
            var filename=new MethodReference("GetFileName",types.String,frame){HasThis=true};
            var lineno=new MethodReference("GetFileLineNumber",types.Int32,frame){HasThis=true};
            var kernel=new ModuleReference("kernel32.dll");
            mod.ModuleReferences.Add(kernel);
            var stop=new MethodDefinition("DebugBreak",MethodAttributes.Static|MethodAttributes.Public|MethodAttributes.PInvokeImpl,types.Void);
            stop.PInvokeInfo=new PInvokeInfo(PInvokeAttributes.CallConvWinapi,"DebugBreak",kernel);
            stop.ImplAttributes=MethodImplAttributes.PreserveSig;
            host.Methods.Add(stop);
            var tid=new MethodDefinition("GetCurrentThreadId",MethodAttributes.Static|MethodAttributes.Public|MethodAttributes.PInvokeImpl,types.Int32);
            tid.PInvokeInfo=new PInvokeInfo(PInvokeAttributes.CallConvWinapi,"GetCurrentThreadId",kernel);
            tid.ImplAttributes=MethodImplAttributes.PreserveSig;
            host.Methods.Add(tid);
            var concat=new MethodReference("Concat",types.String,types.String);
            concat.Parameters.Add(new ParameterDefinition(types.Object));
            concat.Parameters.Add(new ParameterDefinition(types.Object));
            var io=new TypeReference("System.IO","File",mod,types.CoreLibrary);
            var write=new MethodReference("WriteAllText",types.Void,io);
            write.Parameters.Add(new ParameterDefinition(types.String));
            write.Parameters.Add(new ParameterDefinition(types.String));
            var exists=new MethodReference("Exists",types.Boolean,io);
            exists.Parameters.Add(new ParameterDefinition(types.String));
            var delete=new MethodReference("Delete",types.Void,io);
            delete.Parameters.Add(new ParameterDefinition(types.String));
            var points=new Dictionary<string,string[]>(StringComparer.OrdinalIgnoreCase);
            foreach(var entry in File.ReadAllLines(args[2])){
                var parts=entry.Split('|');
                points.Add(parts[0]+"|"+parts[1],parts.Skip(2).ToArray());
            }
            var root=Path.GetFullPath(args[5]).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
            // Reserve probe capacity for explicit breakpoint methods first.
            var methods=Types(mod.Types).SelectMany(t=>t.Methods)
                .Where(m=>m.HasBody && m.DebugInformation.HasSequencePoints)
                .OrderByDescending(m=>m.DebugInformation.SequencePoints.Any(s=>!s.IsHidden && points.ContainsKey(s.Document.Url+"|"+s.StartLine)));
            foreach(var m in methods){
                var t=m.DeclaringType;
                {
                    var body=m.Body;
                    VariableDefinition caller=null;
                    var il=body.GetILProcessor();
                    var map=m.DebugInformation.GetSequencePointMapping();
                    var explicitMethod=map.Values.Any(s=>!s.IsHidden && points.ContainsKey(s.Document.Url+"|"+s.StartLine));
                    if(!explicitMethod && (points.Count==0 || hits.Count-start+map.Count>4096))continue;
                    var kickoff=m.DebugInformation.StateMachineKickOffMethod;
                    // The compiler may use a class (including async streams) or a
                    // struct. ldarg.0 supplies the managed address for struct MoveNext.
                    // The builder copies our per-invocation references when boxing it.
                    var asynchronous=kickoff!=null && m.Name=="MoveNext" && m.HasThis &&
                        !t.IsExplicitLayout &&
                        t.Interfaces.Any(i=>i.InterfaceType.FullName=="System.Runtime.CompilerServices.IAsyncStateMachine");
                    var display=asynchronous?kickoff.DeclaringType.FullName+"."+kickoff.Name:t.FullName+"."+m.Name;
                    FieldReference asyncStep=null,asyncParent=null;
                    var hoisted=new List<FieldDefinition>();
                    if(asynchronous){
                        hoisted.AddRange(t.Fields.Where(f=>AsyncName(f)!=null)
                            .GroupBy(f=>AsyncName(f)).Where(g=>g.Count()==1).Select(g=>g.Single()));
                        var stepField=new FieldDefinition("<>sxStep_"+Guid.NewGuid().ToString("N"),FieldAttributes.Private,new ArrayType(types.Int32));
                        var parentField=new FieldDefinition("<>sxParent_"+Guid.NewGuid().ToString("N"),FieldAttributes.Private,new ArrayType(types.Int32));
                        t.Fields.Add(stepField);
                        t.Fields.Add(parentField);
                        asyncStep=BindField(stepField);
                        asyncParent=BindField(parentField);
                    }
                    var done=new HashSet<string>();
                    foreach(var ins in body.Instructions.ToArray()){
                        SequencePoint sp;
                        if(!map.TryGetValue(ins,out sp)||sp.IsHidden)continue;
                        var key=sp.Document.Url+"|"+sp.StartLine;
                        string[] filter;
                        var requested=points.TryGetValue(key,out filter);
                        var compare=requested && filter.Length==3;
                        Instruction loadCondition=null;
                        if(!done.Add(key)||(!requested && (!sp.Document.Url.StartsWith(root,StringComparison.OrdinalIgnoreCase) ||
                          sp.Document.Url.IndexOfAny(new char[]{'|','\r','\n'})>=0 || !File.Exists(sp.Document.Url))))continue;
                        if(hits.Count-start>=4096)throw new Exception("Too many debug probes.");
                        var ordinal=hits.Count;
                        var values=new List<Instruction>();
                        var names=new List<string>();
                        Action<string,TypeReference,Instruction> capture=(name,type,load)=>{
                            if(!Scalar(type) || names.Count>=32 || String.IsNullOrEmpty(name) || name.Length>120 ||
                               name.IndexOfAny(new char[]{'|','\r','\n'})>=0 || names.Contains(name))return;
                            if(compare && filter[0]==name){
                                if(type.MetadataType!=MetadataType.Int32 && type.MetadataType!=MetadataType.Int64 &&
                                  type.MetadataType!=MetadataType.Int16 && type.MetadataType!=MetadataType.SByte)
                                    throw new Exception("Use a signed integer for the conditional breakpoint on line "+sp.StartLine);
                                if(loadCondition!=null)throw new Exception("Ambiguous conditional breakpoint variable.");
                                loadCondition=load;
                            }
                            names.Add(name);
                            values.Add(il.Create(OpCodes.Ldstr,"|"));
                            values.Add(il.Create(OpCodes.Call,concat));
                            if(load.OpCode==OpCodes.Ldfld)values.Add(il.Create(OpCodes.Ldarg_0));
                            values.Add(load);
                            values.Add(il.Create(OpCodes.Box,type));
                            values.Add(il.Create(OpCodes.Call,concat));
                        };
                        foreach(var arg in m.Parameters)capture(arg.Name,arg.ParameterType,il.Create(OpCodes.Ldarg,arg));
                        if(body.InitLocals){
                            foreach(var scope in m.DebugInformation.GetScopes()){
                                if(scope.Start.Offset>ins.Offset || (!scope.End.IsEndOfMethod && ins.Offset>=scope.End.Offset))continue;
                                foreach(var v in scope.Variables){
                                    if(v.Index<0 || v.Index>=body.Variables.Count || v.IsDebuggerHidden)continue;
                                    var local=body.Variables[v.Index];
                                    capture(v.Name,local.VariableType,il.Create(OpCodes.Ldloc,local));
                                }
                            }
                        }
                        foreach(var field in hoisted)capture(AsyncName(field),field.FieldType,il.Create(OpCodes.Ldfld,BindField(field)));
                        foreach(var field in hoisted)Fields(il,field.FieldType,AsyncName(field),il.Create(OpCodes.Ldfld,BindField(field)),values,names,concat);
                        foreach(var arg in m.Parameters)Fields(il,arg.ParameterType,arg.Name,il.Create(OpCodes.Ldarg,arg),values,names,concat);
                        if(body.InitLocals){
                            foreach(var scope in m.DebugInformation.GetScopes()){
                                if(scope.Start.Offset>ins.Offset || (!scope.End.IsEndOfMethod && ins.Offset>=scope.End.Offset))continue;
                                foreach(var v in scope.Variables){
                                    if(v.Index<0 || v.Index>=body.Variables.Count || v.IsDebuggerHidden)continue;
                                    var local=body.Variables[v.Index];
                                    Fields(il,local.VariableType,v.Name,il.Create(OpCodes.Ldloc,local),values,names,concat);
                                }
                            }
                        }
                        hits.Add(key+"|"+display+"|"+(requested?"1":"0")+"|"+String.Join("|",names.ToArray()));
                        // Keep branches and try boundaries on the original instruction.
                        var saved=Instruction.Create(OpCodes.Nop);
                        saved.OpCode=ins.OpCode;saved.Operand=ins.Operand;
                        ins.OpCode=OpCodes.Nop;ins.Operand=null;
                        var seq=new List<Instruction>();
                        var trap=il.Create(OpCodes.Nop);
                        if(asyncStep!=null)context.Visit(il,seq,asyncStep,asyncParent,ordinal);
                        if(!requested || compare){
                            if(asyncStep!=null){
                                seq.Add(il.Create(OpCodes.Ldarg_0));
                                seq.Add(il.Create(OpCodes.Ldfld,asyncStep));
                                seq.Add(il.Create(OpCodes.Ldc_I4_0));
                                seq.Add(il.Create(OpCodes.Ldelem_I4));
                                seq.Add(il.Create(OpCodes.Brtrue,trap));
                            }
                            var ordinary=il.Create(OpCodes.Nop);
                            seq.Add(il.Create(OpCodes.Ldsfld,depth));
                            seq.Add(il.Create(OpCodes.Brfalse,ordinary));
                            seq.Add(il.Create(OpCodes.Newobj,ctor));
                            seq.Add(il.Create(OpCodes.Call,count));
                            seq.Add(il.Create(OpCodes.Ldsfld,depth));
                            seq.Add(il.Create(OpCodes.Ble,trap));
                            seq.Add(ordinary);
                            if(!requested)seq.Add(il.Create(OpCodes.Br,saved));
                        }
                        Action<string> marker=prefix=>{
                            seq.Add(il.Create(OpCodes.Ldstr,args[3]+prefix));
                            seq.Add(il.Create(OpCodes.Call,tid));
                            seq.Add(il.Create(OpCodes.Box,types.Int32));
                            seq.Add(il.Create(OpCodes.Call,concat));
                        };
                        // Compare in the debug copy. Non-matching iterations never pause
                        // or call the runtime, even in a hot loop.
                        if(compare){
                            if(loadCondition==null)throw new Exception("No matching signed local at line "+sp.StartLine);
                            AppendCondition(il,seq,loadCondition,filter,saved);
                        }
                        seq.Add(trap);
                        if(asyncStep!=null){
                            seq.Add(il.Create(OpCodes.Ldarg_0));
                            seq.Add(il.Create(OpCodes.Ldfld,asyncStep));
                            seq.Add(il.Create(OpCodes.Ldc_I4_0));
                            seq.Add(il.Create(OpCodes.Ldc_I4_0));
                            seq.Add(il.Create(OpCodes.Stelem_I4));
                        }
                        seq.Add(il.Create(OpCodes.Ldc_I4_0));
                        seq.Add(il.Create(OpCodes.Stsfld,depth));
                        marker("");
                        seq.Add(il.Create(OpCodes.Ldstr,ordinal.ToString()));
                        seq.AddRange(values);
                        if(caller==null){
                            caller=new VariableDefinition(frame);
                            body.Variables.Add(caller);
                        }
                        // StackFrame(1,true) skips this method. Its source position is
                        // accepted only if the adapter also finds it in the probe map.
                        seq.Add(il.Create(OpCodes.Ldc_I4_1));
                        seq.Add(il.Create(OpCodes.Ldc_I4_1));
                        seq.Add(il.Create(OpCodes.Newobj,callerCtor));
                        seq.Add(il.Create(OpCodes.Stloc,caller));
                        seq.Add(il.Create(OpCodes.Ldstr,"|"));
                        seq.Add(il.Create(OpCodes.Call,concat));
                        seq.Add(il.Create(OpCodes.Ldloc,caller));
                        seq.Add(il.Create(OpCodes.Callvirt,filename));
                        seq.Add(il.Create(OpCodes.Call,concat));
                        seq.Add(il.Create(OpCodes.Ldstr,"|"));
                        seq.Add(il.Create(OpCodes.Call,concat));
                        seq.Add(il.Create(OpCodes.Ldloc,caller));
                        seq.Add(il.Create(OpCodes.Callvirt,lineno));
                        seq.Add(il.Create(OpCodes.Box,types.Int32));
                        seq.Add(il.Create(OpCodes.Call,concat));
                        if(asyncParent!=null){
                            var noParent=il.Create(OpCodes.Nop);
                            for(int i=2;i<MaxAsyncCallers+2;i++){
                                seq.Add(il.Create(OpCodes.Ldarg_0));
                                seq.Add(il.Create(OpCodes.Ldfld,asyncStep));
                                seq.Add(il.Create(OpCodes.Ldc_I4,i));
                                seq.Add(il.Create(OpCodes.Ldelem_I4));
                                seq.Add(il.Create(OpCodes.Brfalse,noParent));
                                seq.Add(il.Create(OpCodes.Ldstr,i==2?"|":","));
                                seq.Add(il.Create(OpCodes.Call,concat));
                                seq.Add(il.Create(OpCodes.Ldarg_0));
                                seq.Add(il.Create(OpCodes.Ldfld,asyncStep));
                                seq.Add(il.Create(OpCodes.Ldc_I4,i));
                                seq.Add(il.Create(OpCodes.Ldelem_I4));
                                seq.Add(il.Create(OpCodes.Box,types.Int32));
                                seq.Add(il.Create(OpCodes.Call,concat));
                            }
                            seq.Add(noParent);
                        }
                        seq.Add(il.Create(OpCodes.Call,write));
                        seq.Add(il.Create(OpCodes.Call,stop));
                        // The adapter creates just one marker while stopped.
                        foreach(var mode in new[]{"into-","out-","step-"}){
                            var skip=il.Create(OpCodes.Nop);
                            marker(mode);
                            seq.Add(il.Create(OpCodes.Call,exists));
                            seq.Add(il.Create(OpCodes.Brfalse,skip));
                            marker(mode);
                            seq.Add(il.Create(OpCodes.Call,delete));
                            // An await can resume on any pool thread. Arm only
                            // this invocation, never an unrelated worker.
                            if(asyncStep!=null && mode=="step-"){
                                seq.Add(il.Create(OpCodes.Ldarg_0));
                                seq.Add(il.Create(OpCodes.Ldfld,asyncStep));
                                seq.Add(il.Create(OpCodes.Ldc_I4_0));
                                seq.Add(il.Create(OpCodes.Ldc_I4_1));
                                seq.Add(il.Create(OpCodes.Stelem_I4));
                                seq.Add(il.Create(OpCodes.Br,saved));
                                seq.Add(skip);
                                continue;
                            }
                            if(asyncParent!=null && mode=="out-"){
                                var synchronous=il.Create(OpCodes.Nop);
                                seq.Add(il.Create(OpCodes.Ldarg_0));
                                seq.Add(il.Create(OpCodes.Ldfld,asyncParent));
                                seq.Add(il.Create(OpCodes.Brfalse,synchronous));
                                seq.Add(il.Create(OpCodes.Ldarg_0));
                                seq.Add(il.Create(OpCodes.Ldfld,asyncParent));
                                seq.Add(il.Create(OpCodes.Ldc_I4_0));
                                seq.Add(il.Create(OpCodes.Ldc_I4_1));
                                seq.Add(il.Create(OpCodes.Stelem_I4));
                                seq.Add(il.Create(OpCodes.Br,saved));
                                seq.Add(synchronous);
                            }
                            if(mode=="into-")seq.Add(il.Create(OpCodes.Ldc_I4,Int32.MaxValue));
                            else {
                                seq.Add(il.Create(OpCodes.Newobj,ctor));
                                seq.Add(il.Create(OpCodes.Call,count));
                                if(mode=="out-"){
                                    seq.Add(il.Create(OpCodes.Ldc_I4_1));
                                    seq.Add(il.Create(OpCodes.Sub));
                                }
                            }
                            seq.Add(il.Create(OpCodes.Stsfld,depth));
                            seq.Add(il.Create(OpCodes.Br,saved));
                            seq.Add(skip);
                        }
                        seq.Add(saved);
                        foreach(var item in seq.AsEnumerable().Reverse())il.InsertAfter(ins,item);
                    }
                    if(done.Count>0){
                        foreach(var ins in body.Instructions){
                            OpCode wide;
                            if(longOp.TryGetValue(ins.OpCode.Code,out wide))ins.OpCode=wide;
                        }
                    }
                }
            }
            if(shared==null || hits.Count!=start){
                mod.Types.Add(host);
                mod.Write(output,new WriterParameters{WriteSymbols=true,SymbolWriterProvider=new PortablePdbWriterProvider()});
            }
            return depth;
    }
}