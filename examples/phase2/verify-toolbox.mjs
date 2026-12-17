// Run with Node 24 from the root of an SXCLAW checkout on Windows.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { formsTools, gunaTools, kryptonTools, insertWinControl } from '../../apps/renderer/src/code/layout-insert.ts'

if (process.platform !== 'win32') throw Error('Requires the .NET 10 Windows Desktop runtime.')
const cwd = mkdtempSync(join(tmpdir(),'SX Toolbox smoke '))
console.log('Sample directory',cwd)
const kinds = [...formsTools, ...gunaTools, ...kryptonTools]
let form = `public partial class ToolboxForm
{
    private void InitializeComponent()
    {
        SuspendLayout();
        ClientSize = new System.Drawing.Size(1040, 640);
        ResumeLayout(false);
    }
}
`
for (const [i,kind] of kinds.entries()) {
  const change = insertWinControl(form,kind,'this',12+(i%5)*202,12+Math.floor(i/5)*130)
  if(!change)throw Error('Could not add '+kind)
  for (const edit of change.edits.reverse()) form=form.slice(0,edit.start)+edit.text+form.slice(edit.end)
}
writeFileSync(join(cwd,'ToolboxForm.Designer.cs'),form)
writeFileSync(join(cwd,'Toolbox.csproj'),`<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0-windows</TargetFramework>
    <UseWindowsForms>true</UseWindowsForms>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Krypton.Toolkit" Version="110.26.11.334" />
    <PackageReference Include="Guna.UI2.WinForms" Version="2.0.5.1" />
  </ItemGroup>
</Project>`)
writeFileSync(join(cwd,'ToolboxForm.cs'),`using System;
using System.Windows.Forms;
using System.Linq;
public partial class ToolboxForm:Form
{
    [STAThread]
    public static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var form = new ToolboxForm();
        form.InitializeComponent();
        form.TopLevel=false;
        form.Visible=true;
        form.PerformLayout();
        var expected = "${kinds.join(',')}".Split(',');
        var actual = form.Controls.Cast<Control>().Select(control => {
            control.CreateControl();
            if (!control.IsHandleCreated) throw new Exception("No handle for "+control.Name);
            return control.GetType().Name;
        }).ToArray();
        Console.WriteLine(String.Join(", ", actual));
        if (expected.Length!=actual.Length || expected.Except(actual).Any()) throw new Exception("Toolbox mismatch");
        Console.WriteLine("Constructed and created handles for "+actual.Length+" controls.");
    }
}`)
const options={cwd,windowsHide:true,timeout:120000,stdio:'inherit'}
execFileSync('dotnet.exe',['build','--disable-build-servers'],options)
execFileSync(join(cwd,'bin','Debug','net10.0-windows','Toolbox.exe'),[],options)
