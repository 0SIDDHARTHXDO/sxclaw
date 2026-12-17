partial class AuditForm
{
    private System.Windows.Forms.Button open;
    private System.Windows.Forms.Label results;

    private void InitializeComponent()
    {
        this.SuspendLayout();
        this.open = new System.Windows.Forms.Button();
        this.open.Name = "open";
        this.open.Location = new System.Drawing.Point(20, 18);
        this.open.Size = new System.Drawing.Size(140, 36);
        this.open.Text = "Check inventory…";
        this.open.Click += LoadLedger;
        this.results = new System.Windows.Forms.Label();
        this.results.Name = "results";
        this.results.Location = new System.Drawing.Point(20, 72);
        this.results.Size = new System.Drawing.Size(610, 60);
        this.results.Text = "Choose a CSV with warehouse, sku and change columns.";
        this.ClientSize = new System.Drawing.Size(650, 148);
        this.Text = "Stock audit";
        this.Controls.Add(this.open);
        this.Controls.Add(this.results);
        this.ResumeLayout(false);
    }
}
