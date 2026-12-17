using System;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using SXCLAW.UI;

namespace ServiceDesk {
    internal sealed class Ticket {
        internal int Id, Priority;
        internal string Title="", Owner="", Note="";
        internal DateTime? Due;
        internal bool Closed;
        public override string ToString(){return "#"+Id+"    "+Title;}
    }
    internal sealed class QueueWindow : Form {
        private static readonly Color InkColor=Color.FromArgb(23,34,54);
        private static readonly Color Muted=Color.FromArgb(89,105,126);
        private static readonly Color Accent=Color.FromArgb(0,112,100);
        private readonly List<Ticket> tickets=new List<Ticket>();
        private readonly SxList queue=new SxList { AccessibleName="Tickets" };
        private readonly SxSegments filter=new SxSegments { Text="All|Open|Closed", ForeColor=Accent, AccessibleName="Status" };
        private readonly SxSearch search=new SxSearch { AccessibleName="Search tickets" };
        private readonly SxSelect owner=new SxSelect { AccessibleName="Owner" };
        private readonly SxMemo notes=new SxMemo { AccessibleName="Resolution" };
        private readonly SxDate due=new SxDate { AccessibleName="Due date" };
        private readonly SxNumber priority=new SxNumber { Minimum=1, Maximum=5, AccessibleName="Priority" };
        private readonly SxSwitch closed=new SxSwitch { Text="Resolved", BackColor=Accent };
        private readonly SxButton save=new SxButton { Text="Save changes", BackColor=Accent };
        private readonly SxAlert status=new SxAlert { ForeColor=Accent, Text="Changes stay in this session" };
        private readonly SxPulse pulse=new SxPulse { ForeColor=Accent, Text="Local" };
        private readonly SxBars bars=new SxBars { ForeColor=Accent, AccessibleName="Tickets by priority" };
        private readonly SxDonut split=new SxDonut { ForeColor=Accent, AccessibleName="Open and closed tickets" };
        private readonly SxHeatmap trend=new SxHeatmap { ForeColor=Accent, AccessibleName="Tickets by due date" };
        private readonly Label summary=new Label(), title=new Label(), total=new Label(), barLabel=new Label(), dayLabel=new Label();
        private readonly Panel editor=new Panel { BackColor=Color.White };
        private static T Put<T>(Control parent,T child,int x,int y,int w,int h) where T:Control {
            child.SetBounds(x,y,w,h);
            parent.Controls.Add(child);
            return child;
        }
        private static void Caption(Control parent,string text,int x,int y,int width){
            Put(parent,new Label {Text=text,ForeColor=Muted},x,y,width,24);
        }
        private static void Heading(Control parent,Label label,int x,int y,int width,int size){
            label.Font=new Font("Segoe UI",size,FontStyle.Bold);
            label.AutoEllipsis=true;
            Put(parent,label,x,y,width,2*size+10);
        }
        internal QueueWindow(){
            Text="Service desk   /   SXCLAW UI";
            Font=new Font("Segoe UI",10);
            ForeColor=InkColor;
            ClientSize=new Size(980,644);
            BackColor=Color.FromArgb(241,245,248);
            AutoScaleMode=AutoScaleMode.None;
            FormBorderStyle=FormBorderStyle.FixedSingle;
            MaximizeBox=false;
            Heading(this,new Label {Text="Support inbox"},24,16,320,19);
            Put(this,pulse,816,24,76,30);
            Put(this,new SxAvatar {Text="Mia Chen",ForeColor=Accent},912,18,40,40);

            var insights=Put(this,new Panel {BackColor=Color.White},24,74,932,114);
            Put(insights,split,18,12,90,90);
            Heading(insights,summary,124,28,190,14);
            Caption(insights,"Tickets remaining",125,61,180);
            Put(insights,bars,354,18,214,56);
            Put(insights,barLabel,354,80,250,24).ForeColor=Muted;
            Put(insights,trend,672,18,234,56);
            Put(insights,dayLabel,672,80,234,24).ForeColor=Muted;
            bars.SelectionChanged+=delegate {UpdateLabels();};
            trend.SelectionChanged+=delegate {UpdateLabels();};
            split.SelectionChanged+=delegate {if(split.SelectedIndex>=0)filter.SelectedIndex=1+split.SelectedIndex;};

            var inbox=Put(this,new Panel {BackColor=Color.White},24,204,380,416);
            Put(inbox,filter,18,16,344,36);
            Caption(inbox,"Search",16,72,64);
            Put(inbox,search,84,62,278,34);
            Put(inbox,queue,12,112,356,256);
            Put(inbox,total,18,380,340,26).ForeColor=Muted;
            Put(this,editor,420,204,536,416);
            Heading(editor,title,20,17,498,14);
            Caption(editor,"Assigned to",22,65,168);
            Caption(editor,"Priority",217,65,80);
            Caption(editor,"Due date",312,65,170);
            Put(editor,owner,24,88,168,28);
            Put(editor,priority,219,88,68,28);
            Put(editor,due,314,88,198,28);
            Put(editor,new SxDivider { Text="Resolution notes",ForeColor=Accent },24,135,488,24);
            Put(editor,notes,24,167,488,100);
            Put(editor,closed,24,286,164,36);
            Put(editor,save,352,284,160,40);
            Put(editor,status,24,348,488,46);
            owner.Items.AddRange(new object[]{"Mia Chen","Jon Park","Anika Roy","Idris Cole"});
            string[] subjects={"Import customer list","Update shipping address","Check invoice total","Restore draft order",
                "Connect calendar","Review access request","Sync inventory","Change billing contact","Cancel duplicate order",
                "Review delivery window","Rebuild product index","Share monthly report"};
            for(int i=0;i<120;i++)tickets.Add(new Ticket {
                Id=1801+i,Title=subjects[i%subjects.Length],Owner=Convert.ToString(owner.Items[i%4])??"",
                Priority=1+((i%13)<5?i%5:(i*i/3+i)%5),Due=DateTime.Today.AddDays((i*7+i/5)%14),
                Closed=i%3==2,Note=i==0?"Validate the new columns before importing the customer list.":""
            });
            queue.SelectedIndexChanged+=delegate {LoadTicket();};
            filter.SelectedIndexChanged+=delegate {RefreshQueue();};
            search.QueryChanged+=delegate {RefreshQueue();};
            save.Click+=delegate {SaveTicket();};
            RefreshQueue();
            Recount();
        }
        private void UpdateLabels(){
            int b=bars.SelectedIndex,d=trend.SelectedIndex;
            barLabel.Text=b<0?"Priority   /   1 to 5":"Priority "+(b+1)+"   /   "+bars.Samples[b]+" tickets";
            dayLabel.Text=d<0?"Due in the next 14 days":DateTime.Today.AddDays(d).ToString("dd MMM")+"   /   "+trend.Samples[d]+" due";
        }
        private void Recount(){
            int open=tickets.Count(t=>!t.Closed);
            summary.Text=open+" open";
            split.Samples=new[]{open,tickets.Count-open};
            bars.Samples=Enumerable.Range(1,5).Select(p=>tickets.Count(t=>t.Priority==p)).ToArray();
            trend.Samples=Enumerable.Range(0,14).Select(i=>tickets.Count(t=>t.Due==DateTime.Today.AddDays(i))).ToArray();
            UpdateLabels();
        }
        private void RefreshQueue(){
            var current=queue.SelectedItem as Ticket;
            queue.BeginUpdate();
            try{
                queue.Items.Clear();
                foreach(var t in tickets){
                    if(filter.SelectedIndex!=0 && t.Closed!=(filter.SelectedIndex==2))continue;
                    if((t+" "+t.Owner).IndexOf(search.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0)queue.Items.Add(t);
                }
                queue.SelectedIndex=current!=null && queue.Items.Contains(current)?queue.Items.IndexOf(current):queue.Items.Count>0?0:-1;
            }finally{queue.EndUpdate();}
            total.Text=queue.Items.Count+" of "+tickets.Count+" tickets";
            LoadTicket();
        }
        private void LoadTicket(){
            var item=queue.SelectedItem as Ticket;
            editor.Enabled=item!=null;
            title.Text=item==null?"No matching ticket":item.ToString();
            notes.Text=item==null?"":item.Note;
            owner.SelectedIndex=item==null?-1:owner.Items.IndexOf(item.Owner);
            priority.Value=item==null?1:item.Priority;
            due.SelectedDate=item==null?null:item.Due;
            closed.Checked=item!=null && item.Closed;
            status.Text=item==null?"Clear the search or change the filter":"Changes stay in this session";
        }
        private void SaveTicket(){
            var item=queue.SelectedItem as Ticket;
            if(item==null)return;
            item.Note=notes.Text;
            item.Owner=owner.Text;
            item.Due=due.SelectedDate;
            item.Priority=(int)priority.Value;
            item.Closed=closed.Checked;
            RefreshQueue();
            Recount();
            status.Text="Saved #"+item.Id+" for this session";
        }

        private static void Require(bool ok,string message){
            if(!ok)throw new InvalidOperationException(message);
        }
        private static void Pump(int ms){
            var timer=Stopwatch.StartNew();
            while(timer.ElapsedMilliseconds<ms){Application.DoEvents();System.Threading.Thread.Sleep(6);}
        }
        internal void Verify(string image){
            Show();
            search.Focus();
            Pump(360);
            Require(queue.Items.Count==120 && pulse.IsAnimating && summary.Text=="80 open","Initial data");
            using(var bmp=new Bitmap(ClientSize.Width,ClientSize.Height)){
                using(var g=Graphics.FromImage(bmp))g.Clear(BackColor);
                foreach(Control control in Controls)control.DrawToBitmap(bmp,control.Bounds);
                bmp.Save(image,System.Drawing.Imaging.ImageFormat.Png);
            }
            int queries=0;
            search.QueryChanged+=delegate {queries++;};
            search.Text="#1";search.Text="#180";search.Text="#1801";
            Pump(420);
            Require(queue.Items.Count==1 && queries==1,"Debounced search");
            Require(notes.FindNext("columns") && notes.FindNext("columns") && !notes.FindNext("unlisted"),"Memo search");
            notes.Text="Verified";
            owner.SelectedIndex=2;
            priority.Value=5;
            closed.Checked=true;
            due.SelectedDate=null;
            save.PerformClick();
            Require(tickets[0].Owner=="Anika Roy" && !tickets[0].Due.HasValue && tickets[0].Priority==5 &&
                tickets[0].Note=="Verified" && tickets[0].Closed && summary.Text=="79 open","Save and refresh");
            bool moving=false;
            filter.Invalidated+=delegate {if(filter.DisplayIndex>0 && filter.DisplayIndex<1)moving=true;};
            filter.SelectedIndex=1;
            Require(queue.Items.Count==0 && !save.Enabled,"Empty filter");
            Pump(340);
            Require(moving && filter.DisplayIndex==1,"Segment transition");
            search.Clear();Pump(400);
            Require(queue.Items.Count==79,"Clear search");
            split.SelectedIndex=1;Pump(290);
            Require(queue.Items.Count==41 && filter.SelectedLabel=="Closed","Chart drill down");
            bars.SelectedIndex=1;trend.SelectedIndex=3;
            Require(barLabel.Text.Contains("Priority 2") && dayLabel.Text.Contains("due"),"Chart labels");
            var data=bars.Samples;
            data[0]=777;
            Require(bars.Samples[0]!=777,"Chart defensive copy");
            bool invalid=false;
            try{bars.Samples=new[]{-1};}catch(ArgumentOutOfRangeException){invalid=true;}
            Require(invalid,"Negative series");
            pulse.Hide();Require(!pulse.IsAnimating,"Hide indicator");
            pulse.Show();Require(pulse.IsAnimating,"Show indicator");
            using(var controls=new Panel {Size=new Size(830,350),BackColor=Color.White}){
                Controls.Add(controls);
                controls.BringToFront();
                var checks=Put(controls,new SxChecklist(),12,12,180,90);
                checks.Items.AddRange(new object[]{"Read","Build","Ship"});
                checks.CheckAll(true);
                Require(checks.CheckedItems.Count==3,"Select all");
                var tree=Put(controls,new SxTree(),204,12,166,110);
                tree.Nodes.Add("a","Team").Nodes.Add("b","Desk");
                Require(tree.Reveal("b") && !tree.Reveal("c") && tree.SelectedNode!=null && tree.SelectedNode.Text=="Desk","Tree reveal");
                var spin=Put(controls,new SxSpinner(),392,12,48,48);
                var skeleton=Put(controls,new SxSkeleton(),468,12,220,20);
                var rating=Put(controls,new SxRating(),390,80,160,34);
                var arc=Put(controls,new SxArc(),580,80,144,88);
                rating.Value=80;arc.Value=65;
                var switches=Put(controls,new TestSegments(),16,146,240,38);
                switches.Press(Keys.Right);
                Require(switches.SelectedIndex==1,"Segment keyboard");
                switches.Pick(220);
                Require(switches.SelectedLabel=="Month","Segment pointer");
                switches.Text="Short";
                Require(switches.SelectedIndex==0,"Segment clamp");
                Pump(330);
                Require(spin.IsAnimating && skeleton.IsAnimating && rating.DisplayFraction==.8 && arc.DisplayFraction==.65,"Indicator and gauges");
                using(var bmp=new Bitmap(830,350))controls.DrawToBitmap(bmp,controls.ClientRectangle);
                ToolkitMotion.Preference=MotionPreference.Off;
                Pump(110);
                Require(!spin.IsAnimating && !skeleton.IsAnimating && !pulse.IsAnimating,"Disable motion");
                filter.SelectedIndex=0;
                Require(filter.DisplayIndex==0,"Immediate segments");
                ToolkitMotion.Preference=MotionPreference.Full;
                Require(spin.IsAnimating && pulse.IsAnimating && skeleton.IsAnimating,"Global restart");
                spin.Motion=false;spin.Motion=true;
                Require(spin.IsAnimating,"Restart animation");
            }
            File.WriteAllText(image+".txt","ServiceDesk passed on CLR "+Environment.Version+
                ". 120 tickets, debounce, wrapped search, update, assignment, priority, null date, filters, empty state, drill down, input validation, tree, checklist, pointer, keyboard, motion, disposal.");
        }
        private sealed class TestSegments:SxSegments {
            internal void Press(Keys key){OnKeyDown(new KeyEventArgs(key));}
            internal void Pick(int x){OnMouseDown(new MouseEventArgs(MouseButtons.Left,1,x,12,0));}
        }
        [STAThread]private static int Main(string[] args){
            bool verify=args.Length==2 && args[0]=="--verify";
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if(verify){
                ToolkitMotion.Preference=MotionPreference.Full;
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            }
            try{
                using(var app=new QueueWindow()){
                    if(verify)app.Verify(args[1]);
                    else Application.Run(app);
                }
                return 0;
            }catch(Exception ex){
                if(!verify)throw;
                File.WriteAllText(args[1]+".txt",ex.ToString());
                return 1;
            }
        }
    }
}
