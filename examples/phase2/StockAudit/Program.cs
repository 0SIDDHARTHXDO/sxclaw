using System;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

[StructLayout(LayoutKind.Sequential)]
struct Summary {
    public long rows, locations, units, negative, errorLine;
    public override string ToString() => $"Rows {rows} | Stock positions {locations} | Units {units} | Negative positions {negative}";
}

static class Program {
    [DllImport("Inventory.dll", ExactSpelling=true, CharSet=CharSet.Unicode)]
    static extern int audit(string path, out Summary result);

    public static (int code, string message) Check(string path) {
        try {
            int code = audit(path, out var totals);
            return (code, code switch {
                0 => totals.ToString(),
                2 => $"Invalid CSV at line {totals.errorLine}. Expected warehouse,sku,change.",
                3 => "Limit reached. Use up to 10 million rows and 1 million positions.",
                _ => "Unable to read the file."
            });
        } catch (DllNotFoundException) {
            return (4, "Build the x64 Inventory target with CMake, then rebuild the C# project.");
        }
    }

    [STAThread]
    static int Main(string[] args) {
        if (args.Length == 1) {
            var result = Check(args[0]);
            Console.WriteLine(result.message);
            return result.code;
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new AuditForm());
        return 0;
    }
}

partial class AuditForm : Form {
    public AuditForm() { InitializeComponent(); }
    private async void LoadLedger(object? sender, EventArgs args) {
        using var dialog = new OpenFileDialog { Filter = "Inventory movements (*.csv)|*.csv" };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        var path = dialog.FileName;
        open.Enabled = false;
        results.Text = "Reading movements…";
        try {
            var result = await Task.Run(() => Program.Check(path));
            if (!IsDisposed) results.Text = result.message;
        } finally {
            if (!IsDisposed) open.Enabled = true;
        }
    }
}
