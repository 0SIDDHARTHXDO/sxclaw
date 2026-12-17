using System;
using System.Drawing;
using System.Windows.Forms;
using System.Linq;
using System.IO;
using SXCLAW.UI;

public sealed class OperationsDesk : Form {
    private readonly SxSheet sheet=new SxSheet();
    private readonly SxScheduler planner=new SxScheduler();
    private readonly SxReportDesigner report=new SxReportDesigner{ReportTitle="Quarterly revenue"};
    private readonly SxPivot pivot=new SxPivot();
    private readonly SxColorPicker palette=new SxColorPicker();
    private readonly SxGradientPanel banner=new SxGradientPanel{Dock=DockStyle.Top,Height=78};
    private readonly TabControl tabs=new TabControl{Dock=DockStyle.Fill,Padding=new Point(18,8)};
    public OperationsDesk(){
        Text="SXCLAW   /   Operations Desk";ClientSize=new Size(988,568);MinimumSize=new Size(800,460);
        Font=new Font("Segoe UI",10f);
        var title=new Label{Text="Operations   /   Northwind",ForeColor=Color.White,BackColor=Color.Transparent,
            AutoSize=true,Location=new Point(22,20),Font=new Font(Font.FontFamily,16,FontStyle.Bold)};
        banner.Controls.Add(title);
        banner.Controls.Add(palette);
        Controls.Add(tabs);Controls.Add(banner);
        palette.Location=new Point(banner.Width-160,20);
        palette.Anchor=AnchorStyles.Top|AnchorStyles.Right;
        palette.ColorChanged+=delegate{banner.ForeColor=palette.SelectedColor;};
        foreach(var item in new Control[]{pivot,report,sheet,planner}){
            var tab=new TabPage(new[]{"Revenue","Report builder","Cost model","Schedule"}[tabs.TabCount]){BackColor=Color.White,Padding=new Padding(12)};
            item.Dock=DockStyle.Fill;tab.Controls.Add(item);tabs.TabPages.Add(tab);
        }
        AddFileActions(tabs.TabPages[2],true);
        AddFileActions(tabs.TabPages[3],false);
        pivot.SetRows(Enumerable.Range(0,50000).Select(i=>Tuple.Create("Region "+(i%10+1),"Q"+(i/10%4+1),(decimal)(i%100+1))));
        report.SetRows(new[]{"Team","Quarter","Revenue","Owner"},Enumerable.Range(0,300).Select(i=>
            new[]{"Team "+(i%10+1),"Q"+(i/10%4+1),(100+i).ToString(),"Owner "+i}));
        sheet.SetCell("A1","Units");sheet.SetCell("B1","Unit cost");sheet.SetCell("C1","Cost");
        for(int i=2;i<=12;i++){
            sheet.SetCell("A"+i,i.ToString());sheet.SetCell("B"+i,"12.5");sheet.SetCell("C"+i,"=A"+i+"*B"+i);
        }
        sheet.SetCell("A13","Total");sheet.SetCell("C13","=SUM(C2:C12)");
        DateTime today=DateTime.Today.AddHours(9);
        planner.Book(today,today.AddHours(1),"Review forecast");planner.Book(today.AddHours(3),today.AddHours(4),"Planning");
    }
    private void AddFileActions(TabPage tab,bool workbook){
        var bar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=44,WrapContents=false};
        var save=new Button{Text=workbook?"Export XLSX":"Export calendar",AutoSize=true};
        save.Click+=delegate{
            using(var picker=new SaveFileDialog{Filter=workbook?"Excel workbook|*.xlsx":"iCalendar|*.ics",OverwritePrompt=true}){
                if(picker.ShowDialog(this)!=DialogResult.OK)return;
                try{
                    using(var stream=new MemoryStream()){
                        if(workbook){sheet.WriteXlsx(stream);File.WriteAllBytes(picker.FileName,stream.ToArray());}
                        else File.WriteAllText(picker.FileName,planner.ToICalendar(),new System.Text.UTF8Encoding(false));
                    }
                }catch(Exception e){MessageBox.Show(this,e.Message,"Export failed");}
            }
        };
        bar.Controls.Add(save);
        if(workbook){
            var open=new Button{Text="Import XLSX",AutoSize=true};
            open.Click+=delegate{
                using(var picker=new OpenFileDialog{Filter="Excel workbook|*.xlsx"}){
                    if(picker.ShowDialog(this)!=DialogResult.OK)return;
                    if(MessageBox.Show(this,"Replace this sheet with values and supported formulas? Formatting is discarded.","Import",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                    try{using(var input=File.OpenRead(picker.FileName))sheet.ReadXlsx(input);}
                    catch(Exception e){MessageBox.Show(this,e.Message,"Import failed");}
                }
            };
            bar.Controls.Add(open);
        }
        tab.Controls.Add(bar);
    }
    private static void Require(bool ok,string name){if(!ok)throw new Exception(name);}
    private void Verify(string file){
        Show();Application.DoEvents();
        using(var image=new Bitmap(Width,Height)){DrawToBitmap(image,new Rectangle(Point.Empty,Size));image.Save(file,System.Drawing.Imaging.ImageFormat.Png);}
        Require(pivot.Results.MatchCount==10,"group count");
        Require(pivot.Results.MatchingRows().Sum(r=>decimal.Parse(r[5]))==2525000m,"group totals");
        pivot.SwapAxes();pivot.Aggregate="Count";
        Require(pivot.Results.MatchingRows().All(r=>r[11]=="12500"),"axis counts");
        pivot.Aggregate="Average";
        Require(pivot.Results.MatchingRows().Average(r=>decimal.Parse(r[11],System.Globalization.CultureInfo.InvariantCulture))==50.5m,"average");
        pivot.Aggregate="Max";pivot.Aggregate="Min";
        tabs.SelectedIndex=1;Application.DoEvents();
        report.SetFields(2,0);string html=report.ToHtml();
        Require(html.Contains("<th>Revenue</th><th>Team</th>")&&!html.Contains("Owner")&&html.Contains("<td>399</td>"),"layout and all pages");
        report.GroupBy(0,2);
        string grouped=report.ToHtml();
        Require(grouped.Split(new[]{"Subtotal &middot;"},StringSplitOptions.None).Length==11&&grouped.Contains("Grand total &mdash; 74850"),"grouped sums");
        File.WriteAllText(file+".html",grouped);
        report.SetRows(new[]{"Sale","Notes"},new[]{new[]{"12","<script>hello</script>"}});report.ReportTitle="A & B";
        Require(report.ToHtml().Contains("&lt;script&gt;")&&report.ToHtml().Contains("A &amp; B"),"escaping");
        tabs.SelectedIndex=2;Application.DoEvents();
        Require(sheet.Display("C13")=="962.5","range dependency");
        sheet.SetCell("A2","4");Require(sheet.Display("C13")=="987.5","recalculation");
        sheet.SetCell("D1","=(MAX(A2:A12)-MIN(A2:A12))*2");Require(sheet.Display("D1")=="18","functions");
        sheet.SetCell("A2","=C13");Require(sheet.Display("C13")=="#CYCLE!","cycle");
        sheet.SetCell("A2","=1/0");Require(sheet.Display("C13")=="#DIV/0!","division");
        sheet.SetCell("A2","=AA101");Require(sheet.Display("C13").StartsWith("#"),"bounds");
        sheet.SetCell("A2","2");Require(sheet.Display("C13")=="962.5","repair");
        sheet.SetCell("D4","  Q & <tax>  ");sheet.SetCell("E4","00123");
        using(var output=File.Create(file+".xlsx"))sheet.WriteXlsx(output);
        sheet.SetCell("A2","555");sheet.SetCell("Z100","replace me");
        using(var input=File.OpenRead(file+".xlsx"))sheet.ReadXlsx(input);
        Require(sheet.Display("C13")=="962.5"&&sheet.Formula("C13")=="=SUM(C2:C12)"&&sheet.Display("D4")=="  Q & <tax>  "&&sheet.Display("Z100")==""&&sheet.Display("E4")=="00123","XLSX round trip");
        bool bad=false;
        try{using(var invalid=new MemoryStream(new byte[12]))sheet.ReadXlsx(invalid);}catch(InvalidDataException){bad=true;}
        Require(bad&&sheet.Display("C13")=="962.5","invalid import is atomic");
        tabs.SelectedIndex=3;Application.DoEvents();var t=DateTime.Today.AddHours(9);
        bool overlap=false;
        try{planner.Reschedule(t,t.AddHours(3),t.AddHours(4),"Conflict");}catch(ArgumentException){overlap=true;}
        Require(overlap&&planner.Entries().First().Item1==t,"overlap and atomic edit");
        planner.Reschedule(t,t.AddHours(2),t.AddHours(3),"Meeting");
        Require(planner.Cancel(t.AddHours(2))&&planner.AppointmentCount==1,"back to back and cancel");
        var start=t.AddDays(1);
        planner.Book(start.AddDays(14),start.AddDays(14).AddMinutes(40),"Reserved");
        bool conflict=false;
        try{planner.BookSeries(start,start.AddHours(1),"Team",7,4);}catch(ArgumentException){conflict=true;}
        Require(conflict&&planner.AppointmentCount==2,"series conflict rolls back");
        planner.Cancel(start.AddDays(14));
        planner.BookSeries(start,start.AddHours(1),"Review; Ops, A\\B\n"+new string((char)0x20ac,36),7,4);
        string cal=planner.ToICalendar();
        Require(planner.AppointmentCount==5&&cal.Contains("Review\\; Ops\\, A\\\\B\\n")&&cal.Split(new[]{"\r\n"},StringSplitOptions.None).All(line=>System.Text.Encoding.UTF8.GetByteCount(line)<=75),"calendar");
        File.WriteAllText(file+".ics",cal,new System.Text.UTF8Encoding(false));
        palette.SelectedColor=Color.White;Require(banner.ForeColor==Color.White&&palette.ForeColor==Color.Black,"palette");
        File.WriteAllText(file+".txt","PASS CLR "+Environment.Version+" | 50000 facts, sum, count, transpose, average, field order, 300 rows, HTML escaping, formulas, cycle, recovery, conflict, reschedule, appearance, XLSX, subtotals, weekly appointments, ICS");
    }
    [STAThread] public static int Main(string[] args){
        Application.EnableVisualStyles();
        bool verify=args.Length==2&&args[0]=="--verify";
        if(verify)Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        try{
            using(var form=new OperationsDesk()){
                if(verify)form.Verify(args[1]);else Application.Run(form);
            }
            return 0;
        }catch(Exception error){if(!verify)throw;File.WriteAllText(args[1]+".txt",error.ToString());return 1;}
    }
}
