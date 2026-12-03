using System;
using System.IO;
using System.Windows.Forms;

public static class TitanFixture {
  [STAThread]
  public static void Main(string[] args) {
    if (args.Length != 2) throw new ArgumentException("Expected receipt path and unique label");
    var form = new Form { Text = args[1], Width = 480, Height = 220 };
    var button = new Button { Text = args[1], AccessibleName = args[1], Width = 380, Height = 60, Left = 35, Top = 45 };
    button.Click += (sender, eventArgs) => {
      File.WriteAllText(args[0], "authorized-fixture-button-invoked");
      button.Text = "Verified fixture action";
    };
    form.Controls.Add(button);
    Application.Run(form);
  }
}
