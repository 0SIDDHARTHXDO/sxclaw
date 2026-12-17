using System;
using System.Drawing;
using System.Windows.Forms;

public partial class Order : Form
{
    public Order()
    {
        InitializeComponent();
        Text = "Order desk";
        kryptonLabel1.AutoSize = false;
        kryptonLabel1.Width = 350;
        kryptonLabel1.Text = "Draft order";
        kryptonTextBox1.Text = "Northwind";
        kryptonNumericUpDown1.Value = 3;
        kryptonProgressBar1.Value = 55;
        kryptonCheckBox1.Text = "Priority delivery";
        kryptonRadioButton1.Text = "Warehouse";
        kryptonRadioButton1.Checked = true;
        kryptonComboBox1.Items.AddRange(new object[]{"Retail", "Wholesale"});
        kryptonComboBox1.SelectedIndex = 0;
        kryptonMaskedTextBox1.Mask = "00000";
        kryptonMaskedTextBox1.Text = "12345";
        kryptonDataGridView1.Columns.Add("Item", "Item");
        kryptonDataGridView1.Columns.Add("Cost", "Unit price");
        kryptonDataGridView1.Rows.Add("Keyboard", 45);
        kryptonListBox1.Items.Add("Keyboard");
        kryptonRichTextBox1.Text = "Ship in one box";
        kryptonButton1.Text = "Calculate total";
        kryptonButton1.Click += (_, _) =>
        {
            decimal total = 45 * kryptonNumericUpDown1.Value + (kryptonCheckBox1.Checked ? 10 : 0);
            kryptonLabel1.Text = $"{kryptonTextBox1.Text} / Total {total:0}";
            kryptonProgressBar1.Value = 100;
        };
    }

    [STAThread]
    public static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        using var f = new Order();
        if (args.Length == 1 && args[0] == "--check")
        {
            f.TopLevel = false;
            f.Visible = true;
            f.kryptonCheckBox1.Checked = true;
            f.kryptonButton1.PerformClick();
            using var image = new Bitmap(f.Width, f.Height);
            f.DrawToBitmap(image, new Rectangle(Point.Empty, f.Size));
            image.Save("KryptonOrders.png", System.Drawing.Imaging.ImageFormat.Png);
            return f.kryptonLabel1.Text == "Northwind / Total 145" ? 0 : 1;
        }
        Application.Run(f);
        return 0;
    }
}
