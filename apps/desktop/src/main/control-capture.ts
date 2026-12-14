import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

// Compile a fixed helper outside the application and the selected project.
// The helper runs under the project's runtime only on explicit task execution.
export async function prepareCapture(forms:boolean) {
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-controls-'))
  const framework=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319')
  const cleanup=()=>rm(dir,{recursive:true,force:true,maxRetries:4}).catch(()=>undefined)
  try {
    await writeFile(join(dir,'Capture.cs'),source,{flag:'wx'})
    const refs=forms?['/define:FORMS','/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Design.dll']
      :['/lib:'+join(framework,'WPF'),'/r:WindowsBase.dll','/r:PresentationFramework.dll','/r:PresentationCore.dll','/r:System.Xaml.dll']
    await promisify(execFile)(join(framework,'csc.exe'),['/nologo','/out:Capture.exe',...refs,'Capture.cs'],
      {cwd:dir,windowsHide:true,timeout:30000})
    return {path:join(dir,'Capture.exe'),cleanup}
  }catch {
    await cleanup()
    throw Error('Cannot build the preview host. Check the Windows .NET Framework installation.')
  }
}
const source=String.raw`using System;
using System.IO;
using System.Reflection;
using System.ComponentModel.Design;
using System.Text;
using System.Threading;
using System.Linq;
using System.Collections.Generic;
#if FORMS
using System.Windows.Forms;
using System.Drawing;
using System.Drawing.Imaging;
#else
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
#endif

internal static class Capture {
    // Trusted projects can supply dependencies and sample data without a public default constructor.
    static MethodInfo Factory(Type type) {
        return type.GetMethods(BindingFlags.Public | BindingFlags.Static | BindingFlags.DeclaredOnly)
            .FirstOrDefault(m=>m.Name=="CreateDesignPreview" && !m.ContainsGenericParameters &&
                m.GetParameters().Length==0 && type.IsAssignableFrom(m.ReturnType));
    }
    static object Create(Type type) {
        var factory=Factory(type);
        var item=factory==null ? Activator.CreateInstance(type) : factory.Invoke(null,null);
        if(item==null)throw new InvalidOperationException("Preview factory returned null.");
        return item;
    }
    static byte[] Render(Type type) {
        var item=Create(type);
        try { return RenderInstance(item); }
        finally {
            var cleanup=item as IDisposable;
            if(cleanup!=null)cleanup.Dispose();
        }
    }
    static byte[] RenderInstance(object item) {
#if FORMS
        var control=(Control)item;
        {
            // A hidden top-level form skips painting some owner's drawn children.
            // Use an unparented, non-top-level surface without opening a window.
            var form=control as Form;
            if(form!=null && !form.Visible){form.TopLevel=false; form.Visible=true;}
            if(control.Width<1 || control.Height<1)control.Size=new Size(320,180);
            int w=Math.Min(control.Width,1280),h=Math.Min(control.Height,960);
            control.CreateControl();
            control.PerformLayout(); control.Refresh();
            using(var bitmap=new Bitmap(w,h))
            using(var output=new MemoryStream()){
                control.DrawToBitmap(bitmap,new Rectangle(0,0,w,h));
                bitmap.Save(output,ImageFormat.Png);
                return output.ToArray();
            }
        }
#else
        var control=(FrameworkElement)item;
        {
            var window=control as Window;
            if(window!=null)control=window.Content as FrameworkElement;
            if(control==null)return null;
            control.InvalidateVisual();
            control.Measure(new Size(1280,960));
            int w=(int)Math.Max(1,Math.Min(1280,Math.Ceiling(control.DesiredSize.Width)));
            int h=(int)Math.Max(1,Math.Min(960,Math.Ceiling(control.DesiredSize.Height)));
            control.Arrange(new Rect(0,0,w,h));
            control.UpdateLayout();
            var image=new RenderTargetBitmap(w,h,96,96,PixelFormats.Pbgra32);
            image.Render(control);
            var encoder=new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(image));
            using(var output=new MemoryStream()){encoder.Save(output);return output.ToArray();}
        }
#endif
    }


    // One instance per interactive session. The desktop app owns its lifetime.
    static void Live(Assembly assembly,Type parent,string className) {
        var t=assembly.GetType(className,true);
        if(t.IsAbstract || !parent.IsAssignableFrom(t))throw new Exception("Not a desktop control.");
        var instance=Create(t);
        var component = instance as System.ComponentModel.IComponent;
        var available = component!=null && t.IsDefined(typeof(System.ComponentModel.DesignerAttribute),false);
        bool actionsLoaded=false;
#if !FORMS
        // Enumerate metadata only. Read command instances after the user loads this designer.
        var commands=t.GetProperties(System.Reflection.BindingFlags.Public|System.Reflection.BindingFlags.Instance)
            .Where(p=>p.GetGetMethod()!=null && p.GetIndexParameters().Length==0 && p.Name.Length<=100 &&
              typeof(System.Windows.Input.ICommand).IsAssignableFrom(p.PropertyType) &&
              !p.GetCustomAttributesData().Any(a=>a.AttributeType==typeof(System.ComponentModel.BrowsableAttribute) &&
                  a.ConstructorArguments.Count==1 && Object.Equals(a.ConstructorArguments[0].Value,false)))
            .OrderBy(p=>p.Name).Take(32).ToArray();
        available=available||commands.Length>0;
#endif
        IDesigner designer=null;
#if !FORMS
        IDesigner rootDesigner=null;
        bool rootLoaded=false,rootAvailable=available;
#else
        available=instance is Control && !(instance is Form);
#endif
#if FORMS
        // A distinct surface per chosen component keeps the plugin site and
        // action lists valid while the user inspects sibling controls.
        var surfaces=new Dictionary<string,DesignSurface>();
        var loaded=new Dictionary<string,IDesigner>();
        var propertiesOnly=new HashSet<string>();
        string partName="";
        var inspected=instance;
        Func<object,IEnumerable<System.ComponentModel.PropertyDescriptor>> groups=obj=>
            System.ComponentModel.TypeDescriptor.GetProperties(obj).Cast<System.ComponentModel.PropertyDescriptor>()
            .Where(p=>p.IsBrowsable && !p.PropertyType.IsValueType && p.PropertyType!=typeof(string) &&
                !typeof(System.ComponentModel.IComponent).IsAssignableFrom(p.PropertyType) &&
                !typeof(System.Collections.IEnumerable).IsAssignableFrom(p.PropertyType) &&
                System.Text.RegularExpressions.Regex.IsMatch(p.Name,@"^[A-Za-z_]\w{0,62}$") &&
                (p.SerializationVisibility==System.ComponentModel.DesignerSerializationVisibility.Content ||
                 p.Converter is System.ComponentModel.ExpandableObjectConverter))
            .OrderBy(p=>p.Name).Take(64);
#endif
        // Framework LoadFrom uses a different binding context from the
        // host. TypeDescriptor looks up assembly-qualified designer names
        // through the default context, even for an already loaded control.
        // Reuse an exact, unique runtime assembly. Never search other folders.
        ResolveEventHandler resolveLoaded=delegate(object sender,ResolveEventArgs request) {
            // Some DesignerAttribute strings specify just the assembly name.
            // Do not drop a version, culture or public key from a qualified request.
            bool simple=request.Name.IndexOf(',')<0;
            var matches=AppDomain.CurrentDomain.GetAssemblies()
                .Where(a=>!a.IsDynamic && String.Equals(simple?a.GetName().Name:a.FullName,request.Name,StringComparison.OrdinalIgnoreCase))
                .Take(2).ToArray();
            return matches.Length==1?matches[0]:null;
        };
        bool framework=typeof(object).Assembly.GetName().Name=="mscorlib";
        var actions=new List<DesignerVerb>();
        try {
        if(framework)AppDomain.CurrentDomain.AssemblyResolve+=resolveLoaded;
        var selected=instance;
        var parts=new Dictionary<string,object>();
#if FORMS
        var walk=new Queue<Control>();
        walk.Enqueue((Control)instance);
        var duplicates=new HashSet<string>();
        for(int count=0;walk.Count>0 && count<512;count++){
            var control=walk.Dequeue();
            foreach(Control child in control.Controls){
                if(walk.Count>=512)break;
                walk.Enqueue(child);
                string key=child.Name;
                if(String.IsNullOrWhiteSpace(key) || key.Length>100 || duplicates.Contains(key))continue;
                if(parts.ContainsKey(key)){parts.Remove(key);duplicates.Add(key);}
                else if(parts.Count<128)parts.Add(key,child);
            }
        }
#else
        var walk=new Queue<DependencyObject>();
        walk.Enqueue((DependencyObject)instance);
        var visited=new HashSet<DependencyObject>();
        var duplicates=new HashSet<string>();
        for(int count=0;walk.Count>0 && count<512;count++){
            var node=walk.Dequeue();
            if(!visited.Add(node))continue;
            foreach(var raw in LogicalTreeHelper.GetChildren(node)){
                var child=raw as FrameworkElement;
                if(child==null)continue;
                if(walk.Count>=512)break;
                walk.Enqueue(child);
                string key=child.Name;
                if(String.IsNullOrWhiteSpace(key) || key.Length>100 || duplicates.Contains(key))continue;
                if(parts.ContainsKey(key)){parts.Remove(key);duplicates.Add(key);}
                else if(parts.Count<128)parts.Add(key,child);
            }
        }
#endif
        var targets=String.Join(":",parts.Keys.OrderBy(n=>n).Select(n=>Text(n)).ToArray());
        Func<object,Dictionary<string,System.ComponentModel.PropertyDescriptor>> inspect = obj =>
            System.ComponentModel.TypeDescriptor.GetProperties(obj)
            .Cast<System.ComponentModel.PropertyDescriptor>()
            .Where(p=>p.IsBrowsable && !p.IsReadOnly && (p.PropertyType==typeof(string)||
                p.PropertyType==typeof(bool)||p.PropertyType==typeof(int)||p.PropertyType==typeof(double)||
                p.PropertyType==typeof(float)||p.PropertyType.IsEnum||
                (p.Converter.CanConvertFrom(typeof(string)) && p.Converter.CanConvertTo(typeof(string)) &&
                 p.PropertyType.IsValueType && !p.PropertyType.IsPointer)))
            .OrderByDescending(p=>p.ComponentType==obj.GetType()).ThenBy(p=>p.Name)
            .Take(120).ToDictionary(p=>p.Name);
        var baseProps=inspect(instance);
        var input=Console.In;
        var output=Console.Out;
        Console.SetOut(Console.Error);
        while(true){
            string error="";
            var values=new List<string>();
            var owners=new Dictionary<string,object>();
            var props=new Dictionary<string,System.ComponentModel.PropertyDescriptor>(baseProps);
            actions.Clear();
            if(designer!=null && designer.Verbs!=null){
                foreach(DesignerVerb verb in designer.Verbs){
                    if(verb.Enabled && verb.Visible && verb.Supported && !String.IsNullOrWhiteSpace(verb.Text) && verb.Text.Length<=128)
                        actions.Add(verb);
                    if(actions.Count>=32)break;
                }
            }
#if FORMS
            var rich=designer as ComponentDesigner;
            // Plugins can override ActionLists, register dynamic lists with
            // DesignerActionService, or do both. Re-read at each refresh.
            var lists=new List<DesignerActionList>();
            if(rich!=null){
                try {
                    var declared=rich.ActionLists;
                    if(declared!=null)lists.AddRange(declared.Cast<DesignerActionList>().Take(32));
                }catch(Exception){ /* Some plugins need a separate design server. */ }
            }
            if(designer!=null && designer.Component!=null && designer.Component.Site!=null){
                var registry=designer.Component.Site.GetService(typeof(DesignerActionService)) as DesignerActionService;
                if(registry!=null && registry.Contains(designer.Component)){
                    var dynamicLists=registry.GetComponentActions(designer.Component);
                    if(dynamicLists!=null)lists.AddRange(dynamicLists.Cast<DesignerActionList>().Take(32));
                }
            }
            if(lists.Count>0){
                foreach(var list in lists){
                    if(list==null)continue;
                    DesignerActionItemCollection items;
                    try { items=list.GetSortedActionItems(); }
                    catch(Exception){ continue; }
                    if(items==null)continue;
                    foreach(DesignerActionItem item in items){
                        var field=item as DesignerActionPropertyItem;
                        if(field!=null && !String.IsNullOrWhiteSpace(field.DisplayName) && field.DisplayName.Length<=96 && owners.Count<24){
                            var desc=System.ComponentModel.TypeDescriptor.GetProperties(list)[field.MemberName];
                            var label="Designer / "+field.DisplayName;
                            if(desc!=null && !desc.IsReadOnly && desc.Converter.CanConvertFrom(typeof(string)) &&
                               desc.Converter.CanConvertTo(typeof(string)) && !props.ContainsKey(label)){
                                props.Add(label,desc);
                                owners.Add(label,list);
                            }
                        }
                        var cmd=item as DesignerActionMethodItem;
                        if(cmd==null || String.IsNullOrWhiteSpace(cmd.DisplayName) || cmd.DisplayName.Length>128 ||
                            actions.Any(a=>a.Text==cmd.DisplayName))continue;
                        if(actions.Count>=32)break;
                        actions.Add(new DesignerVerb(cmd.DisplayName,delegate{cmd.Invoke();}));
                    }
                    if(actions.Count>=32)break;
                }
            }
#else
            if(actionsLoaded && selected==instance)foreach(var property in commands) {
                if(actions.Count>=32)break;
                try {
                    var command=property.GetValue(instance,null) as System.Windows.Input.ICommand;
                    if(command==null || !command.CanExecute(null) || actions.Any(a=>a.Text==property.Name))continue;
                    actions.Add(new DesignerVerb(property.Name,delegate {
                        if(!command.CanExecute(null))throw new Exception("Command unavailable.");
                        command.Execute(null);
                    }));
                }catch(Exception){ /* Ignore commands requiring a parameter. */ }
            }
#endif
            foreach(var entry in props.OrderByDescending(k=>owners.ContainsKey(k.Key)).Take(120)){
                var p=entry.Value;
                var owner=owners.ContainsKey(entry.Key)?owners[entry.Key]:selected;
#if FORMS
                if(!owners.ContainsKey(entry.Key))owner=inspected;
#endif
                try {
                    var value=p.Converter.ConvertToInvariantString(p.GetValue(owner))??"";
                    if(value.Length>1024)continue;
                    var choices=p.PropertyType==typeof(bool)?"True,False":p.PropertyType.IsEnum &&
                        !p.PropertyType.IsDefined(typeof(FlagsAttribute),false)?String.Join(",",Enum.GetNames(p.PropertyType)):"";
                    if(choices=="" && p.Converter.GetStandardValuesSupported() && p.Converter.GetStandardValuesExclusive()){
                        var options=p.Converter.GetStandardValues();
                        if(options!=null && options.Count<=64){
                            var labels=options.Cast<object>().Select(v=>p.Converter.ConvertToInvariantString(v)).ToArray();
                            if(labels.All(v=>!String.IsNullOrEmpty(v)&&v.Length<128&&!v.Contains(","))&&labels.Contains(value))
                                choices=String.Join(",",labels);
                        }
                    }
                    values.Add(Text(entry.Key)+":"+Text(value)+":"+Text(choices));
                }catch(Exception){}
            }
#if FORMS
            string groupNames=String.Join(":",groups(inspected).Select(p=>Text(p.Name)).ToArray());
#else
            string groupNames="";
#endif
            var image=RenderInstance(instance);
            if(image==null||image.Length>1200000)throw new Exception("Live preview cannot draw this control.");
            var menu=actionsLoaded?"loaded:"+String.Join(":",actions.Select(v=>Text(v.Text)).ToArray()):available?"available":"";
#if FORMS
            if(propertiesOnly.Contains(partName) && inspected==selected)menu="properties";
#endif
            output.WriteLine("SXVIEW|"+Convert.ToBase64String(image)+"|"+String.Join(";",values.ToArray())+"|"+menu+"|"+targets+"|"+groupNames);
            output.Flush();
            while(true){
                string line=input.ReadLine();
                if(line==null || line=="close")return;
                try {
                    var args=line.Split('|');
                    if(args[0]=="target"){
                        string name=Encoding.UTF8.GetString(Convert.FromBase64String(args[1]));
                        var next=name==""?instance:parts[name];
                        var descriptors=inspect(next);
                        selected=next;
                        baseProps=descriptors;
#if FORMS
                        inspected=next;
                        partName=name;
                        actionsLoaded=loaded.TryGetValue(partName,out designer);
                        available=selected is Control && !(selected is Form);
                    }else if(args[0]=="group"){
                        var path=Encoding.UTF8.GetString(Convert.FromBase64String(args[1]));
                        object next=selected;
                        if(path.Length>0){
                            var segments=path.Split('.');
                            if(segments.Length>5)throw new Exception("Too many nested levels.");
                            foreach(var key in segments){
                                var desc=groups(next).FirstOrDefault(p=>p.Name==key);
                                if(desc==null)throw new Exception("This property group is no longer available.");
                                next=desc.GetValue(next);
                                if(next==null)throw new Exception("The selected group is empty.");
                            }
                        }
                        var descriptors=inspect(next);
                        inspected=next;
                        baseProps=descriptors;
                        designer=null;
                        available=false;
                        actionsLoaded=false;
                        if(path.Length==0){
                            actionsLoaded=loaded.TryGetValue(partName,out designer);
                            available=selected is Control && !(selected is Form);
                        }
#else
                        designer=selected==instance?rootDesigner:null;
                        actionsLoaded=selected==instance&&rootLoaded;
                        available=selected==instance&&rootAvailable;
#endif
                    }else if(args[0]=="designer" && available && !actionsLoaded){
#if FORMS
                        var active=(Control)selected;
                        if(active.Site!=null)throw new Exception("This component already belongs to a design site.");
                        var next=new DesignSurface(typeof(UserControl));
                        try {
                            var host=(IDesignerHost)next.GetService(typeof(IDesignerHost));
                            if(!next.IsLoaded || host==null)throw new Exception("Could not start the WinForms design surface.");
                            // Register before initialization. Many third-party designers
                            // publish commands only from their Initialize override.
                            if(host.GetService(typeof(DesignerActionService))==null){
                                var registry=new DesignerActionService(host);
                                if(host.GetService(typeof(DesignerActionService))==null)
                                    host.AddService(typeof(DesignerActionService),registry);
                            }
                            host.Container.Add(active,"PreviewControl");
                            var plugin=host.GetDesigner(active);
                            if(plugin==null){
                                // This library may ship only a Visual Studio design server.
                                // Keep the real runtime descriptors editable on the live control.
                                if(active.Site!=null)host.Container.Remove(active);
                                next.Dispose();
                                propertiesOnly.Add(partName);
                                available=false;
                                break;
                            }
                            var selection=(ISelectionService)next.GetService(typeof(ISelectionService));
                            if(selection!=null)selection.SetSelectedComponents(new object[]{active});
                            surfaces.Add(partName,next);
                            loaded.Add(partName,plugin);
                            designer=plugin;
                        }catch{
                            if(active.Site!=null)active.Site.Container.Remove(active);
                            next.Dispose();
                            throw;
                        }
#else
                        if(component!=null && t.IsDefined(typeof(System.ComponentModel.DesignerAttribute),false)){
                        var candidate=System.ComponentModel.TypeDescriptor.CreateDesigner(component,typeof(IDesigner));
                        if(candidate==null)throw new Exception("No compatible IDesigner was found in this project.");
                        try { candidate.Initialize(component); designer=candidate; }
                        catch { candidate.Dispose(); throw; }
                        }
#endif
#if !FORMS
                        rootLoaded=true;
                        rootDesigner=designer;
#endif
                        actionsLoaded=true;
                    }else if(args[0]=="verb" && actionsLoaded){
                        var verb=actions[Int32.Parse(args[1])];
                        if(!verb.Enabled || !verb.Visible || !verb.Supported)throw new Exception("This command is no longer available.");
                        verb.Invoke();
                    }else if(args[0]=="set"){
                        var name=Encoding.UTF8.GetString(Convert.FromBase64String(args[1]));
                        var property=props[name];
                        var targetObject=owners.ContainsKey(name)?owners[name]:selected;
#if FORMS
                        if(!owners.ContainsKey(name))targetObject=inspected;
#endif
                        var value=Encoding.UTF8.GetString(Convert.FromBase64String(args[2]));
                        if(property.Name=="Width"||property.Name=="Height"){
                            #if !FORMS
                            if(value=="Auto"||value=="NaN"){
                                property.SetValue(targetObject,Double.NaN);
                                break;
                            }
#endif
                            double size=Double.Parse(value,System.Globalization.CultureInfo.InvariantCulture);
                            if(!(size>=1 && size<=4096))throw new Exception("Size must be between 1 and 4096.");
                        }
                        property.SetValue(targetObject,property.Converter.ConvertFromInvariantString(value));
                    }else if(args[0]=="key"){
#if FORMS
                        var target=(Control)instance;
                        var key=(Keys)Enum.Parse(typeof(Keys),args[1]);
                        var events=BindingFlags.Instance|BindingFlags.NonPublic;
                        typeof(Control).GetMethod("OnKeyDown",events).Invoke(target,new object[]{new KeyEventArgs(key)});
                        typeof(Control).GetMethod("OnKeyUp",events).Invoke(target,new object[]{new KeyEventArgs(key)});
#else
                        var target=(FrameworkElement)instance;
                        var key=(System.Windows.Input.Key)Enum.Parse(typeof(System.Windows.Input.Key),args[1]);
                        using(var src=new System.Windows.Interop.HwndSource(new System.Windows.Interop.HwndSourceParameters("Design input"){
                            WindowStyle=0,Width=1,Height=1})){
                            foreach(var routed in new[]{UIElement.KeyDownEvent,UIElement.KeyUpEvent}){
                                target.RaiseEvent(new System.Windows.Input.KeyEventArgs(
                                  System.Windows.Input.Keyboard.PrimaryDevice,src,Environment.TickCount,key){RoutedEvent=routed});
                            }
                        }
#endif
                    }else if(args[0]=="click"){
                        int x=int.Parse(args[1]),y=int.Parse(args[2]);
#if FORMS
                        Control target=(Control)instance;
                        var point=new Point(x,y);
                        for(int i=0;i<32;i++){
                            var child=target.GetChildAtPoint(point);
                            if(child==null)break;
                            point.Offset(-child.Left,-child.Top);
                            target=child;
                        }
                        if(!target.Enabled)throw new Exception("Disabled control.");
                        var events=BindingFlags.Instance|BindingFlags.NonPublic;
                        var mouse=new MouseEventArgs(MouseButtons.Left,1,point.X,point.Y,0);
                        typeof(Control).GetMethod("OnMouseDown",events).Invoke(target,new object[]{mouse});
                        typeof(Control).GetMethod("OnMouseUp",events).Invoke(target,new object[]{mouse});
                        typeof(Control).GetMethod("OnClick",events).Invoke(target,new object[]{EventArgs.Empty});
#else
                        var root=(FrameworkElement)instance;
                        if(root is Window)root=((Window)root).Content as FrameworkElement;
                        var hit=root.InputHitTest(new Point(x,y)) as DependencyObject;
                        var el=hit as UIElement??root;
                        while(hit!=null && !(hit is System.Windows.Controls.Primitives.ButtonBase))hit=VisualTreeHelper.GetParent(hit);
                        var button=hit as System.Windows.Controls.Primitives.ButtonBase;
                        if(!el.IsEnabled || (button!=null&&!button.IsEnabled))throw new Exception("Disabled control.");
                        if(button!=null)
                            typeof(System.Windows.Controls.Primitives.ButtonBase).GetMethod("OnClick",BindingFlags.Instance|BindingFlags.NonPublic).Invoke(button,null);
                        else el.RaiseEvent(new System.Windows.Input.MouseButtonEventArgs(System.Windows.Input.Mouse.PrimaryDevice,Environment.TickCount,System.Windows.Input.MouseButton.Left){RoutedEvent=UIElement.MouseDownEvent});
#endif
                    } else if(args[0]!="refresh")throw new Exception("Invalid action.");
                    break;
                }catch(Exception ex){
                    error=ex.GetBaseException().Message;
                    output.WriteLine("SXERROR|"+Text(error.Substring(0,Math.Min(error.Length,512))));
                    output.Flush();
                }
            }
        }
        }finally{
            if(framework)AppDomain.CurrentDomain.AssemblyResolve-=resolveLoaded;
#if FORMS
            try { foreach(var site in surfaces.Values)site.Dispose(); }
            finally { if(!surfaces.ContainsKey("") && component!=null)component.Dispose(); }
#else
            try { if(rootDesigner!=null)rootDesigner.Dispose(); }
            finally { if(component!=null)component.Dispose(); }
#endif
        }
    }
    static string Text(string text) {
        return Convert.ToBase64String(Encoding.UTF8.GetBytes(text));
    }
    [STAThread]
    static int Main(string[] args) {
        try { return Run(args); }
        catch(Exception e) {
            Console.Error.WriteLine("Cannot start the control preview. Rebuild the Windows desktop project and check its runtime dependencies. "+e.GetBaseException().Message);
            return 1;
        }
    }
    static int Run(string[] args) {
        // Untrusted control code is never run inside Electron. This process is
        // a normal trusted project task, with the same permissions as Run.
        var deadline=new Thread(()=>{Thread.Sleep(30000);Console.Error.WriteLine("Preview timed out after 30 seconds. Check constructors for blocking operations.");Environment.Exit(124);});
        deadline.IsBackground=true;
        if(args.Length!=3)deadline.Start();
        var directory=Environment.CurrentDirectory;
        var path=Path.GetFullPath(args[0]);
#if FORMS
        // Mirror WinForms startup before creating any window handles. Without
        // themed drawing, nested native edit boxes may print as empty fields.
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
#endif
        var assembly=Assembly.LoadFrom(path);
#if FORMS
        var parent=typeof(Control);
#else
        var parent=typeof(FrameworkElement);
        var app=new Application();
        app.ShutdownMode=ShutdownMode.OnExplicitShutdown;
#endif
        if(args.Length==3){Live(assembly,parent,args[2]);return 0;}
        var items=new List<string>();
        int remaining=1200000;
        int count=0;
        bool partial=false;
        Type[] types;
        try {types=assembly.GetTypes();}
        catch(ReflectionTypeLoadException ex){types=ex.Types;partial=true;}
        foreach(var t in types){
            if(t==null || t.IsAbstract || t.ContainsGenericParameters || !parent.IsAssignableFrom(t))continue;
            if(t.FullName==null || t.FullName.Length>512){partial=true;continue;}
            if(items.Count>=32){partial=true;break;}
            string data="",error="";
            try {
                if(t.GetConstructor(Type.EmptyTypes)==null && Factory(t)==null)error="Requires a public parameterless constructor or a public static CreateDesignPreview() returning this control.";
                else {
                    var bytes=Render(t);
                    if(bytes==null || bytes.Length==0)error="No drawable content.";
                    else if(bytes.Length>remaining)error="Preview size limit reached.";
                    else {data=Convert.ToBase64String(bytes);remaining-=bytes.Length;count++;}
                }
            }catch(Exception e){error="Cannot draw this control ("+e.GetBaseException().GetType().Name+").";}
            items.Add("[\""+Text(t.FullName)+"\",\""+data+"\",\""+Text(error)+"\"]");
        }
        if(items.Count==0){Console.Error.WriteLine("No desktop controls found in the built assembly.");return 2;}
        var output=Path.Combine(directory,"preview-"+Guid.NewGuid().ToString("N")+".controls.json");
        using(var file=new FileStream(output,FileMode.CreateNew,FileAccess.Write))
        using(var writer=new StreamWriter(file,new UTF8Encoding(false))) {
            writer.Write("{\"task\":\""+(args.Length>1?args[1]:"")+"\",\"partial\":"+(partial?"true":"false")+",\"controls\":["+String.Join(",",items)+"]}");
        }
        Console.WriteLine("Captured "+count+" of "+items.Count+" controls. Open "+Path.GetFileName(output)+" in the IDE.");
        return count>0?0:3;
    }
}
`
