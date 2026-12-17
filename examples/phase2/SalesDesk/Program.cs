using System;
using System.Collections.Generic;
using System.Globalization;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using SXCLAW.UI;
namespace SalesDesk {
    internal sealed class Dashboard : Form {
        private readonly SxReportGrid report=new SxReportGrid {PageSize=50,AccessibleName="Order detail"};
        private readonly SxBanner heading=new SxBanner {Text="Northline    /    Sales ledger"};
        private readonly SxButton export=new SxButton {Text="Export CSV"};
        private readonly SxRange range=new SxRange {AccessibleName="Order amount"};
        private readonly SxBars groups=new SxBars {AccessibleName="Amounts by region"};
        private readonly Label threshold=new Label(), total=new Label(),region=new Label();
        private readonly SxMarquee busy=new SxMarquee();
        private readonly SxTimeline steps=new SxTimeline {Text="Load orders|Calculate|Ready to export|Exported"};
        private readonly List<string[]> orders=new List<string[]>();
        private readonly string[] regions={"North","South","East","West"};
        private readonly string[] columns={"Order","Region","Customer","Units","Amount"};
        private readonly System.Windows.Forms.Timer debounce=new System.Windows.Forms.Timer {Interval=150};
        private void Add(Control c,int x,int y,int w,int h){c.SetBounds(x,y,w,h);Controls.Add(c);}
        internal Dashboard(){
            Text="SXCLAW   /   Sales Desk";
            Font=new Font("Segoe UI",10);
            ForeColor=Color.FromArgb(25,38,59);
            BackColor=Color.FromArgb(244,246,251);
            AutoScaleMode=AutoScaleMode.None;
            ClientSize=new Size(1016,632);
            MinimumSize=Size;
            heading.Font=new Font("Segoe UI",15,FontStyle.Bold);
            Add(heading,0,0,1016,66);
            heading.Anchor=AnchorStyles.Left|AnchorStyles.Right|AnchorStyles.Top;
            Add(report,20,86,692,524);
            report.Anchor=AnchorStyles.Top|AnchorStyles.Bottom|AnchorStyles.Left|AnchorStyles.Right;
            Add(total,738,92,260,42);
            total.Font=new Font("Segoe UI",16,FontStyle.Bold);
            Add(threshold,738,150,250,24);
            Add(range,738,177,250,38);
            Add(groups,738,238,250,110);
            groups.BackColor=BackColor;
            Add(region,738,354,260,24);
            Add(steps,738,390,250,136);
            Add(busy,738,532,250,8);
            Add(export,738,562,250,46);
            foreach(Control item in new Control[]{total,threshold,range,groups,region,steps,busy,export})
                item.Anchor=AnchorStyles.Top|AnchorStyles.Right;
            range.Motion=false;
            range.SetRange(0,100);
            range.Motion=true;
            report.ResultsChanged+=delegate {Summarize();};
            groups.SelectionChanged+=delegate {
                int i=groups.SelectedIndex;
                if(i>=0)region.Text=regions[i]+"   /   $"+groups.Samples[i].ToString("N0");
            };
            range.RangeChanged+=delegate {
                busy.Visible=true;
                export.Enabled=false;
                threshold.Text="Amount    $"+range.Lower+" to $"+range.Upper;
                debounce.Stop();debounce.Start();
            };
            debounce.Tick+=delegate {debounce.Stop();ApplyRange();};
            export.Click+=delegate {
                using(var picker=new SaveFileDialog {Filter="CSV files|*.csv",FileName="Orders.csv",OverwritePrompt=true}){
                    if(picker.ShowDialog(this)!=DialogResult.OK)return;
                    try{
                        using(var file=new StreamWriter(picker.FileName,false,new System.Text.UTF8Encoding(true)))report.WriteCsv(file);
                        steps.Value=100;
                    }catch(Exception ex)when(ex is IOException || ex is UnauthorizedAccessException){
                        MessageBox.Show(this,ex.Message,"Could not export",MessageBoxButtons.OK,MessageBoxIcon.Warning);
                    }
                }
            };
            for(int i=0;i<25000;i++){
                orders.Add(new[]{"ORD-"+(100000+i),regions[i%4],"Account "+(1+i%97),(1+i%7).ToString(),(1+i%97).ToString()});
            }
            ApplyRange();
        }
        private void ApplyRange(){
            threshold.Text="Amount    $"+range.Lower+" to $"+range.Upper;
            report.SetRows(columns,orders.FindAll(row=>{
                int n=int.Parse(row[4],CultureInfo.InvariantCulture);
                return n>=range.Lower && n<=range.Upper;
            }));
            busy.Visible=false;
            export.Enabled=true;
        }
        private void Summarize(){
            var sums=report.TotalsBy(1,4);
            var values=new int[4];
            decimal amount=0;
            for(int i=0;i<regions.Length;i++){
                decimal n;
                if(sums.TryGetValue(regions[i],out n)){amount+=n;values[i]=(int)n;}
            }
            total.Text="$"+amount.ToString("N0")+" total";
            groups.Samples=values;
            region.Text="North     South     East     West";
            steps.Value=67;
        }
        private static void Assert(bool ok,string text){if(!ok)throw new InvalidOperationException(text);}
        internal void Verify(string output){
            Show();Application.DoEvents();
            Assert(report.MatchCount==25000 && report.Pager.PageCount==500,"Data set");
            report.Pager.PageIndex=499;
            Assert(Convert.ToString(report.Grid.Rows[0].Cells[0].Value)=="ORD-124950","Last page");
            report.SortBy(4,true);
            Assert(Convert.ToString(report.Grid.Rows[0].Cells[4].Value)=="97","Numeric sort");
            report.FilterText="north";
            Assert(report.MatchCount==6250 && report.TotalsBy(1,4).Count==1,"Filter and grouping");
            decimal sum=0;
            for(int i=0;i<orders.Count;i+=4)sum+=1+i%97;
            Assert(report.TotalsBy(1,4)["North"]==sum,"Aggregates across every page");
            using(var outputCsv=new StringWriter()){
                report.WriteCsv(outputCsv);
                Assert(outputCsv.ToString().Split('\n').Length==6252,"All filtered rows");
            }
            report.FilterText="";
            range.SetRange(25,75);
            var clock=System.Diagnostics.Stopwatch.StartNew();
            while(clock.ElapsedMilliseconds<600){Application.DoEvents();System.Threading.Thread.Sleep(10);}
            Assert(report.MatchCount==orders.FindAll(row=>int.Parse(row[4])>=25&&int.Parse(row[4])<=75).Count,"Range");
            using(var bitmap=new Bitmap(ClientSize.Width,ClientSize.Height)){
                using(var graphics=Graphics.FromImage(bitmap))graphics.Clear(BackColor);
                foreach(Control c in Controls)if(c.Visible)c.DrawToBitmap(bitmap,c.Bounds);
                bitmap.Save(output,System.Drawing.Imaging.ImageFormat.Png);
            }
            using(var extra=new SxReportGrid())
            using(var writer=new StringWriter()){
                extra.SetRows(new[]{"Name","Value"},new[]{new[]{"  =A1","-12.2"},new[]{"A,\"B\"","10.3"}});
                extra.WriteCsv(writer);
                Assert(writer.ToString().Contains("'  =A1") && writer.ToString().Contains("A,\"\"B\"\""),"CSV escaping");
                extra.FilterText="no result";
                Assert(extra.MatchCount==0 && extra.Pager.PageCount==1,"Empty page");
            }
            using(var mask=new SxMask())
            using(var props=new SxInspector())
            using(var cal=new SxCalendar())
            using(var choice=new SxChoice()){
                mask.Text="29022024";DateTime date;
                Assert(mask.TryReadDate(out date),"Leap date");
                cal.HighlightDates(new[]{date,date});
                Assert(cal.BoldedDates.Length==1,"Deduplicate dates");
                mask.Text="29022025";
                Assert(!mask.TryReadDate(out date),"Invalid date");
                props.Inspect(choice);
                Assert(props.SelectedObject==choice,"Inspect");
            }
            File.WriteAllText(output+".txt","PASS CLR "+Environment.Version+" | 25000 orders, 500 pages, 6250 filtered rows, numeric sort, aggregate, CSV, range, date, inspector");
        }
        protected override void Dispose(bool disposing){if(disposing)debounce.Dispose();base.Dispose(disposing);}
        [STAThread]private static int Main(string[] args){
            Application.EnableVisualStyles();
            bool test=args.Length==2 && args[0]=="--verify";
            if(test)Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            try{
                using(var app=new Dashboard()){
                    if(test)app.Verify(args[1]);
                    else Application.Run(app);
                }
                return 0;
            }catch(Exception e){
                if(!test)throw;
                File.WriteAllText(args[1]+".txt",e.ToString());return 1;
            }
        }
    }
}
