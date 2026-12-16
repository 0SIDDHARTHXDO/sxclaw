// Generate independent SDK projects so the interactive designers can be tested
// against actual assemblies with no prebuilt user projects or global settings.
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'

if (!process.argv[2]) throw Error('Specify a new destination directory')
const root = resolve(process.argv[2])
mkdirSync(root)
function project(name, body, refs = '', wpf = false) {
  const cwd = join(root, name)
  mkdirSync(cwd)
  const ui = wpf ? 'UseWPF' : 'UseWindowsForms'
  writeFileSync(join(cwd, name + '.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>' +
    '<TargetFramework>net10.0-windows</TargetFramework><' + ui + '>true</' + ui + '>' +
    '<GenerateRuntimeConfigurationFiles>true</GenerateRuntimeConfigurationFiles>' +
    '<CopyLocalLockFileAssemblies>true</CopyLocalLockFileAssemblies>' +
    '</PropertyGroup><ItemGroup>' + refs + '</ItemGroup></Project>')
  writeFileSync(join(cwd, name + '.cs'), body)
  execFileSync('dotnet', ['build', '-p:NuGetAudit=false', '-m:2'], {cwd, windowsHide:true, stdio:'inherit', timeout:120000})
}

project('Plugin', String.raw`using System.ComponentModel;
using System.ComponentModel.Design;
using System.Windows.Forms.Design;
namespace Tools;
public class GaugeDesigner : ControlDesigner {
    public override DesignerActionListCollection ActionLists => new() { new Settings(Component) };
    private sealed class Settings(IComponent target) : DesignerActionList(target) {
        private PropertyDescriptor Prop => TypeDescriptor.GetProperties(Component)["Level"];
        public int Percent {
            get => (int)Prop.GetValue(Component);
            set => Prop.SetValue(Component, value);
        }
        public void Normalize() => Percent = 75;
        public override DesignerActionItemCollection GetSortedActionItems() => new() {
            new DesignerActionPropertyItem(nameof(Percent), "Percent"),
            new DesignerActionMethodItem(this, nameof(Normalize), "Normalize level")
        };
    }
}`)
project('Meter', String.raw`using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;
[Designer(typeof(Tools.GaugeDesigner))]
public class LevelMeter : Control {
    public LevelMeter() { Size = new Size(200, 40); }
    [DefaultValue(20)]
    public int Level { get; set; } = 20;
    protected override void OnPaint(PaintEventArgs e) {
        e.Graphics.Clear(Color.FromArgb(30,35,40));
        using var brush = new SolidBrush(Color.FromArgb(30,179,127));
        e.Graphics.FillRectangle(brush, 0, 0, Width * Level / 100, Height);
    }
}`, '<ProjectReference Include="../Plugin/Plugin.csproj"/>')
project('Grid', String.raw`using System.Windows.Forms;
using System.ComponentModel;
[Designer("System.Windows.Forms.Design.DataGridViewDesigner, System.Design, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a")]
public class Inventory : DataGridView {
    public Inventory() {
        Width=420; Height=180;
        Columns.Add("item","Product"); Columns.Add("count","Units");
        Rows.Add("Cable","20"); Rows.Add("Adapter","42");
    }
}`)
project('Shipping', String.raw`using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using MaterialDesignThemes.Wpf;
using MahApps.Metro.Controls;
public class ShippingCard : UserControl {
    private readonly TextBlock status = new TextBlock {FontSize=22, Text="Standard delivery"};
    public bool Express {get; set;}
    public ICommand ToggleDelivery { get; }
    public ShippingCard() {
        Width=400; Height=160;
        var panel = new StackPanel { Background=System.Windows.Media.Brushes.White };
        panel.Children.Add(new PackIcon { Kind=PackIconKind.Truck, Width=32, Height=32 });
        panel.Children.Add(status);
        panel.Children.Add(new ToggleSwitch { Header="Express" });
        Content=panel;
        ToggleDelivery = new Toggle(this);
    }
    private sealed class Toggle(ShippingCard view) : ICommand {
        public event EventHandler CanExecuteChanged { add {} remove {} }
        public bool CanExecute(object input)=>true;
        public void Execute(object input) {
            view.Express=!view.Express;
            view.status.Text=view.Express?"Next day delivery":"Standard delivery";
        }
    }
}`, '<PackageReference Include="MaterialDesignThemes" Version="5.2.1"/><PackageReference Include="MahApps.Metro" Version="2.4.10"/>', true)
