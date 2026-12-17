using System;
using System.Windows.Forms;
using Krypton.Toolkit;

public sealed class Orders : Form {
    public Orders() {
        Text = "Order desk";
        ClientSize = new System.Drawing.Size(340,195);
        Controls.Add(new KryptonLabel { Name="heading", Text="Order reference", Left=18, Top=14 });
        Controls.Add(new KryptonTextBox { Name="reference", Text="Customer 42", Left=20, Top=40, Width=300 });
        Controls.Add(new KryptonCheckBox { Name="pickup", Text="Pickup in store", Left=20, Top=85 });
        Controls.Add(new KryptonButton { Name="confirm", Text="Place order", Left=180, Top=130, Width=140 });
    }
    [STAThread] static int Main(string[] args) {
        using(var form=new Orders()) {
            if(args.Length==1 && args[0]=="--check") return form.Controls.Count==4 ? 0 : 1;
            Application.Run(form);
        }
        return 0;
    }
}
