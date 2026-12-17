using System;
using System.ComponentModel;
using System.Windows.Forms;

[Designer("System.Windows.Forms.Design.DataGridViewDesigner, System.Design, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a")]
public sealed class Inventory : DataGridView {
    public Inventory() {
        Width = 480;
        Height = 170;
        Columns.Add("item", "Item");
        Columns.Add("quantity", "Count");
        Rows.Add("Bolts", 28);
        Rows.Add("Washers", 84);
    }

    [STAThread]
    static void Main() {
        using var window = new Form { Text = "Inventory", Width = 500, Height = 220 };
        window.Controls.Add(new Inventory { Dock = DockStyle.Fill });
        Application.Run(window);
    }
}
