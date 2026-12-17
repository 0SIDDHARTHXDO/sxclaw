using System;
using System.Drawing;
using System.Windows.Forms;

partial class Desk : Form
{
    public Desk()
    {
        InitializeComponent();
        Text = "Inventory  /  Stock entry";
        BackColor = Color.White;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        guna2HtmlLabel1.Text = "<b>Warehouse</b> &nbsp; / &nbsp; Stock entry";
        guna2HtmlLabel1.Font = new Font("Segoe UI", 15);
        guna2PictureBox1.Image = SystemIcons.Application.ToBitmap();
        guna2PictureBox1.SizeMode = PictureBoxSizeMode.CenterImage;
        guna2Panel1.FillColor = Color.FromArgb(232, 235, 240);
        guna2TextBox1.PlaceholderText = "Item name";
        guna2NumericUpDown1.Minimum = 1;
        guna2NumericUpDown1.Maximum = 10000;
        guna2ComboBox1.Items.AddRange(new object[] { "Main", "Store" });
        guna2ComboBox1.SelectedIndex = 0;
        guna2DateTimePicker1.Value = DateTime.Today;
        guna2DateTimePicker1.FillColor = Color.FromArgb(232, 240, 255);
        guna2DateTimePicker1.BorderRadius = 6;
        guna2DateTimePicker1.Format = DateTimePickerFormat.Short;
        guna2RadioButton1.Text = "Received";
        guna2RadioButton1.Checked = true;
        guna2CheckBox1.Text = "Quality checked";
        guna2GroupBox1.Text = "Capacity alert";
        var threshold = new Label { Location = new Point(14, 146), AutoSize = true };
        guna2GroupBox1.Controls.Add(threshold);
        void RefreshAlert() {
            threshold.Text = guna2ToggleSwitch1.Checked ? $"Alert at {guna2TrackBar1.Value} units" : "Alerts off";
            guna2ProgressBar1.ProgressColor = guna2ToggleSwitch1.Checked && guna2ProgressBar1.Value >= guna2TrackBar1.Value
                ? Color.DarkOrange : Color.RoyalBlue;
        }
        guna2TrackBar1.ValueChanged += (s,e) => RefreshAlert();
        guna2ToggleSwitch1.CheckedChanged += (s,e) => RefreshAlert();
        RefreshAlert();
        var grid = guna2DataGridView1;
        grid.AllowUserToAddRows = false;
        grid.ReadOnly = true;
        grid.ColumnHeadersHeight = 32;
        grid.AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill;
        foreach(var label in new[]{"Item","Units","Site","Date","QA"})grid.Columns.Add(label,label);
        guna2Button1.Text = "Receive stock";
        guna2Button1.Click += (s,e) => {
            if (string.IsNullOrWhiteSpace(guna2TextBox1.Text)) { guna2TextBox1.Focus(); return; }
            int count = (int)guna2NumericUpDown1.Value;
            grid.Rows.Add(guna2TextBox1.Text.Trim(), count, guna2ComboBox1.Text,
                guna2DateTimePicker1.Value.ToShortDateString(), guna2CheckBox1.Checked ? "Pass" : "Pending");
            guna2ProgressBar1.Value = Math.Min(100, guna2ProgressBar1.Value + count);
            guna2TextBox1.Clear();
            RefreshAlert();
        };
    }

    [STAThread] static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        using var form = new Desk();
        if (args.Length == 1 && args[0] == "--check")
        {
            form.TopLevel = false;
            form.Visible = true;
            form.guna2TextBox1.Text = "USB cable";
            form.guna2NumericUpDown1.Value = 24;
            form.guna2ToggleSwitch1.Checked = true;
            form.guna2Button1.PerformClick();
            form.guna2Button1.PerformClick(); // Empty entry must not duplicate the row.
            if (form.guna2DataGridView1.Rows.Count != 1 || form.guna2ProgressBar1.Value != 24) return 1;
            using var image = new Bitmap(form.Width,form.Height);
            form.DrawToBitmap(image,new Rectangle(Point.Empty,form.Size));
            image.Save("GunaDesk.png",System.Drawing.Imaging.ImageFormat.Png);
        }
        else Application.Run(form);
        return 0;
    }
}
