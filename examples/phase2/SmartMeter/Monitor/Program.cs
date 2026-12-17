using System;
using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;

[Designer("StudioTools.LevelDesigner, StudioTools")]
public sealed class LevelMeter : Control {
    public LevelMeter() { Size = new Size(200, 40); }
    [DefaultValue(20)]
    public int Level { get; set; } = 20;
    protected override void OnPaint(PaintEventArgs e) {
        e.Graphics.Clear(Color.FromArgb(32, 35, 42));
        e.Graphics.FillRectangle(Brushes.MediumSeaGreen, 0, 0, Width * Level / 100, Height);
    }
}

internal static class Program {
    [STAThread]
    static void Main() {
        using var window = new Form { Text = "Output level", ClientSize = new Size(248, 88) };
        window.Controls.Add(new LevelMeter { Location = new Point(24, 24) });
        Application.Run(window);
    }
}
