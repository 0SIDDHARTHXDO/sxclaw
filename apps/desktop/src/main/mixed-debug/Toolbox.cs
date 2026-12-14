// Read assembly metadata without resolving or loading any user assembly.
using System;
using System.IO;
using System.IO.Compression;
using System.Xml;
using System.Linq;
using System.Collections.Generic;
using Mono.Cecil;

class Toolbox {
    const int Limit=64*1024*1024;
    static byte[] Read(ZipArchiveEntry file,int limit){
        if(file.Length<=0 || file.Length>limit)throw new InvalidDataException("Toolbox entry exceeds the size limit.");
        using(var input=file.Open()){
            byte[] bytes=new byte[(int)file.Length];
            int used=0;
            while(used<bytes.Length){
                int n=input.Read(bytes,used,bytes.Length-used);
                if(n==0)throw new EndOfStreamException();
                used+=n;
            }
            if(input.ReadByte()!=-1)throw new InvalidDataException("Unexpected entry length.");
            return bytes;
        }
    }
    static bool Visible(TypeDefinition type,Dictionary<string,ModuleDefinition> modules){
        if(!type.IsPublic || type.IsAbstract || type.HasGenericParameters || !type.IsClass ||
            !type.Methods.Any(m=>m.IsConstructor && m.IsPublic && !m.IsStatic && m.Parameters.Count==0))return false;
        foreach(var a in type.CustomAttributes){
            if(a.AttributeType.FullName=="System.ComponentModel.ToolboxItemAttribute" &&
               a.ConstructorArguments.Count==1 && Object.Equals(a.ConstructorArguments[0].Value,false))return false;
        }
        TypeReference parent=type.BaseType;
        for(int n=0;parent!=null && n<32;n++){
            if(parent.Namespace=="System.Windows.Forms" && parent.Scope.Name=="System.Windows.Forms")
                return controls.Contains(parent.Name);
            // Only follow type definitions from this explicitly selected framework.
            // Never call Resolve(), which could search the GAC or a user DLL path.
            var generic=parent as GenericInstanceType;
            var element=generic==null ? parent : generic.ElementType;
            var def=element as TypeDefinition;
            var scope=element.Scope as AssemblyNameReference;
            ModuleDefinition related;
            if(def==null && modules!=null && scope!=null && modules.TryGetValue(scope.FullName,out related))
                def=related.GetType(element.FullName);
            if(def==null){
                if(scope!=null && scope.Name!="mscorlib" && scope.Name!="netstandard" &&
                   scope.Name!="System" && !scope.Name.StartsWith("System.",StringComparison.Ordinal) &&
                   System.Text.RegularExpressions.Regex.IsMatch(scope.Name,@"^[a-zA-Z0-9_.-]{1,80}$"))
                    missing.Add(scope.Name);
                return false;
            }
            parent=def.BaseType;
        }
        return false;
    }
    static readonly HashSet<string> controls=new HashSet<string>(
        ("Control UserControl ScrollableControl ContainerControl ButtonBase Button CheckBox RadioButton Label LinkLabel "+
         "ListControl ComboBox ListBox CheckedListBox UpDownBase NumericUpDown DomainUpDown GroupBox Panel FlowLayoutPanel "+
         "TableLayoutPanel TextBoxBase TextBox MaskedTextBox RichTextBox PictureBox ProgressBar ListView TreeView DateTimePicker "+
         "MonthCalendar DataGridView TrackBar PropertyGrid ToolStrip SplitContainer TabControl WebBrowser").Split(' '));
    static readonly SortedSet<string> missing=new SortedSet<string>(StringComparer.Ordinal);
    static int count;
    // Read the whole declared set before following a base type. Archive order
    // must not determine which controls appear in the toolbox.
    static void Inspect(List<byte[]> assets,bool vsix){
        var modules=new Dictionary<string,ModuleDefinition>(StringComparer.OrdinalIgnoreCase);
        var ordered=new List<ModuleDefinition>();
        var bytes=new Dictionary<ModuleDefinition,byte[]>();
        try{
            foreach(var data in assets){
                ModuleDefinition mod;
                try{mod=ModuleDefinition.ReadModule(new MemoryStream(data,false));}
                catch(BadImageFormatException){continue;}
                if(mod.Assembly==null || !mod.Attributes.HasFlag(ModuleAttributes.ILOnly)){mod.Dispose();continue;}
                ordered.Add(mod);
                string key=mod.Assembly.Name.FullName;
                if(modules.ContainsKey(key))throw new InvalidDataException("Duplicate assembly identity in the chosen framework.");
                modules.Add(key,mod);
                bytes.Add(mod,data);
            }
            int index=0;
            foreach(var mod in ordered){
                if(count>=512)break;
                index++;
                var types=mod.Types.Where(t=>Visible(t,modules)).Take(512-count).ToArray();
                if(types.Length==0)continue;
                if(vsix)File.WriteAllBytes(index+".bin",bytes[mod]);
                foreach(var type in types){
                    Console.WriteLine(index+"|"+Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(mod.Assembly.Name.Name))+"|"+
                        Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(type.FullName)));
                    count++;
                }
            }
            foreach(var name in missing.Take(4))Console.WriteLine("!base "+name);
        }finally{foreach(var mod in ordered)mod.Dispose();}
    }
    static void Package(){
        using(var zip=ZipFile.OpenRead("input.vsix")){
            if(zip.Entries.Count>4096)throw new InvalidDataException("Too many files in VSIX.");
            var entries=zip.Entries.ToDictionary(e=>e.FullName.Replace('\\','/'),StringComparer.OrdinalIgnoreCase);
            ZipArchiveEntry manifest;
            if(!entries.TryGetValue("extension.vsixmanifest",out manifest))throw new InvalidDataException("Missing Visual Studio manifest.");
            var xml=new XmlDocument {XmlResolver=null};
            using(var reader=XmlReader.Create(new MemoryStream(Read(manifest,1024*1024)),
                new XmlReaderSettings {DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=1048576})){
                xml.Load(reader);
            }
            var paths=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var assets=new List<byte[]>();
            int remaining=Limit;
            foreach(XmlElement item in xml.SelectNodes("/*[local-name()='PackageManifest']/*[local-name()='Assets']/*[local-name()='Asset']")){
                if(!String.Equals(item.GetAttribute("Type"),"Microsoft.VisualStudio.ToolboxControl",StringComparison.OrdinalIgnoreCase))continue;
                string path=item.GetAttribute("Path").Replace('\\','/');
                if(!path.EndsWith(".dll",StringComparison.OrdinalIgnoreCase) || path.Contains(":") ||
                    path.Split('/').Any(p=>p=="" || p==".." || p==".") || !paths.Add(path))continue;
                ZipArchiveEntry entry;
                if(!entries.TryGetValue(path,out entry))continue;
                if(paths.Count>16)throw new InvalidDataException("Too many toolbox assets.");
                var bytes=Read(entry,remaining);
                remaining-=bytes.Length;
                assets.Add(bytes);
            }
            Inspect(assets,true);
            if(assets.Count==0)throw new InvalidDataException("No declared WinForms ToolboxControl DLL in this VSIX. Visual Studio shell packages require their own host.");
        }
    }
    // NuGet packages may contain several incompatible builds of the same
    // control. Restrict inspection to one explicit lib/<tfm> folder. Do not
    // execute MSBuild targets or designer servers, or extract package paths.
    static void NuGet(string target){
        // Only the files explicitly selected through the picker are staged here.
        // The size and assembly limits apply across the entire selection.
        int remaining=Limit;
        var assets=new List<byte[]>();
        string[] common=null;
        string dependencies="";
        foreach(string package in Directory.GetFiles(".", "*.nupkg"))
        using(var zip=ZipFile.OpenRead(package)){
            if(zip.Entries.Count>4096)throw new InvalidDataException("Too many package files.");
            var entries=zip.Entries.ToDictionary(e=>e.FullName.Replace('\\','/'),StringComparer.OrdinalIgnoreCase);
            var nuspec=entries.SingleOrDefault(e=>!e.Key.Contains("/") && e.Key.EndsWith(".nuspec",StringComparison.OrdinalIgnoreCase)).Value;
            if(nuspec==null)throw new InvalidDataException("Missing NuGet manifest.");
            var doc=new XmlDocument {XmlResolver=null};
            using(var xml=XmlReader.Create(new MemoryStream(Read(nuspec,1024*1024)),
                 new XmlReaderSettings {DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=1048576}))doc.Load(xml);
            var meta=doc.SelectSingleNode("/*[local-name()='package']/*[local-name()='metadata']");
            if(meta==null)throw new InvalidDataException("Invalid NuGet metadata.");
            var match=new System.Text.RegularExpressions.Regex(@"^lib/([a-zA-Z0-9][a-zA-Z0-9_.-]{0,63})/[^/:]+\.dll$",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            var libraries=entries.Where(e=>match.IsMatch(e.Key) && !e.Key.EndsWith(".resources.dll",StringComparison.OrdinalIgnoreCase)).ToArray();
            if(target==null){
                var frameworks=libraries.Select(e=>match.Match(e.Key).Groups[1].Value.ToLowerInvariant()).Distinct().ToArray();
                if(frameworks.Length>24)throw new InvalidDataException("Too many target frameworks.");
                if(frameworks.Length>0)
                    common=common==null?frameworks:common.Intersect(frameworks).ToArray();
                if(frameworks.Length==0){
                    var dep=meta.SelectNodes("*[local-name()='dependencies']//*[local-name()='dependency']").Cast<XmlElement>()
                        .Select(e=>e.GetAttribute("id")).Where(n=>System.Text.RegularExpressions.Regex.IsMatch(n,@"^[a-zA-Z0-9_.-]{1,75}$")).Distinct().Take(3);
                    dependencies=String.Join(", ",dep);
                }
                continue;
            }
            string prefix="lib/"+target+"/";
            if(entries.Keys.Any(n=>n.StartsWith(prefix+"Design/WinForms/",StringComparison.OrdinalIgnoreCase)))
                Console.WriteLine("!designer");
            var requiring=meta.SelectSingleNode("*[local-name()='requireLicenseAcceptance']");
            if(requiring!=null && requiring.InnerText.Trim().Equals("true",StringComparison.OrdinalIgnoreCase))Console.WriteLine("!license");
            foreach(var entry in libraries.Where(e=>e.Key.StartsWith(prefix,StringComparison.OrdinalIgnoreCase))){
                if(assets.Count>=16)throw new InvalidDataException("Too many assemblies for the chosen framework.");
                var bytes=Read(entry.Value,remaining);
                remaining-=bytes.Length;
                assets.Add(bytes);
            }
        }
        if(target==null){
            if(common==null)throw new InvalidDataException("No runtime control assembly in lib/. Select the runtime packages too. Dependencies: "+dependencies);
            if(common.Length==0)throw new InvalidDataException("Select packages with a common target framework.");
            foreach(var name in common)Console.WriteLine(name);
        }else Inspect(assets,false);
    }
    static int Main(string[] args){
        try{
            if(File.Exists("input.nupkg"))NuGet(args.Length==0?null:args[0]);
            else if(File.Exists("input.vsix"))Package();
            else Inspect(new List<byte[]>{File.ReadAllBytes("input.dll")},false);
            return 0;
        }catch(InvalidDataException ex){Console.Error.WriteLine(ex.Message);return 1;}
        catch(Exception){Console.Error.WriteLine("Unsupported or invalid .NET assembly or VSIX package.");return 1;}
    }
}
