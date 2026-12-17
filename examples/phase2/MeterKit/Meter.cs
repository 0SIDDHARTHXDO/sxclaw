using System;
using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;

namespace StudioTools;

[Designer(typeof(LevelDesigner))]
public class Meter : Control {
    public Meter() { Size = new Size(180, 32); }
    [DefaultValue(20)]
    public int Level { get; set; } = 20;
    protected override void OnPaint(PaintEventArgs e) {
        e.Graphics.Clear(Color.FromArgb(32, 35, 42));
        e.Graphics.FillRectangle(Brushes.Teal, 0, 0, Width * Level / 100, Height);
    }
}

[ToolboxItem(false)]
public sealed class Hidden : Control { }
public abstract class AbstractMeter : Control { }
public sealed class RequiresOptions(string value) : Control {
    public string Description { get; } = value;
}
