using System;
using Timer = System.Windows.Forms.Timer;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using SXCLAW.UI;

namespace StudioDesk {
    // A small batch processor. The dashboard and grid use the same underlying data.
    public sealed class Dashboard : Form {
        private readonly SxRing ring=new SxRing();
        private readonly SxTrend trend=new SxTrend();
        private readonly SxMeter meter=new SxMeter();
        private readonly SxSteps steps=new SxSteps();
        private readonly SxGrid grid=new SxGrid();
        private readonly SxSwitch auto=new SxSwitch();
        private readonly SxButton run=new SxButton();
        private readonly SxBadge badge=new SxBadge();
        private readonly SxSlider chunk=new SxSlider();
        private readonly Timer timer=new Timer { Interval=1000 };
        private readonly Label total=new Label();
        private readonly Label batch=new Label();
        private readonly double[] history=new double[12];
        private int completed=48;
        private readonly Color muted=Color.FromArgb(87,99,122);
        private readonly Color text=Color.FromArgb(24,32,51);

        private static T Place<T>(Control parent,T child,int x,int y,int width,int height) where T:Control {
            child.SetBounds(x,y,width,height);
            parent.Controls.Add(child);
            return child;
        }
        private Label Copy(Control parent,string label,int x,int y,int w,int size=10,bool bold=false){
            var l=new Label { Text=label,ForeColor=bold?text:muted,Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular) };
            return Place(parent,l,x,y,w,size*2+8);
        }
        public Dashboard(){
            Text="Studio Desk   /   Processing queue";
            Font=new Font("Segoe UI",10);
            BackColor=Color.FromArgb(242,245,251);
            ClientSize=new Size(920,612);
            AutoScaleMode=AutoScaleMode.None;
            FormBorderStyle=FormBorderStyle.FixedSingle;
            MaximizeBox=false;
            StartPosition=FormStartPosition.CenterScreen;

            Copy(this,"Processing queue",28,21,460,19,true);
            Copy(this,"Studio Desk   /   Local batch monitor",30,66,490);
            var motion=Place(this,new ComboBox(),540,38,196,32);
            motion.DropDownStyle=ComboBoxStyle.DropDownList;
            motion.AccessibleName="Motion preference";
            motion.Items.AddRange(new object[]{"Motion: Windows default","Motion: Full","Motion: Off"});
            motion.SelectedIndex=(int)ToolkitMotion.Preference;
            motion.SelectedIndexChanged+=delegate{ToolkitMotion.Preference=(MotionPreference)motion.SelectedIndex;};
            Place(this,badge,760,38,126,30);
            var left=Place(this,new SxCard(),28,110,432,176);
            Copy(left,"Completed jobs",22,21,210,11,true);
            Place(left,total,22,54,230,52);
            total.Font=new Font("Segoe UI",23,FontStyle.Bold);
            total.ForeColor=text;
            Place(left,meter,24,130,220,10).AccessibleName="Completed";
            Place(left,ring,286,34,108,108).AccessibleName="Completion percentage";
            var right=Place(this,new SxCard(),478,110,414,176);
            Copy(right,"Jobs per batch",22,21,250,11,true);
            Copy(right,"Last 12 runs",290,22,112);
            Place(right,trend,18,60,378,94).AccessibleName="Volume history";
            Array.Copy(new double[]{2,4,1,6,4,5,2,3,7,4,5,5},history,history.Length);

            Copy(this,"Work items",30,306,220,12,true);
            Place(this,grid,28,348,526,236);
            grid.AccessibleName="Work items";
            grid.ReadOnly=true;
            grid.Columns.Add("item","Batch");
            grid.Columns.Add("quantity","Jobs");
            grid.Columns.Add("state","Status");
            foreach(DataGridViewColumn col in grid.Columns)col.SortMode=DataGridViewColumnSortMode.NotSortable;
            for(int i=0;i<5;i++)grid.Rows.Add("Queue 0"+(i+1),"","");

            var settings=Place(this,new SxCard(),574,316,318,268);
            Copy(settings,"Batch settings",22,18,220,12,true);
            Place(settings,batch,22,60,262,24).ForeColor=muted;
            Place(settings,chunk,18,90,278,30).AccessibleName="Batch size";
            chunk.ValueChanged+=delegate{batch.Text="Process "+BatchSize+" jobs per run";};
            chunk.Value=40;
            Place(settings,steps,14,132,290,27).AccessibleName="Queue position";
            Place(settings,auto,22,166,240,34).Text="Auto advance";
            Place(settings,run,22,210,274,40);
            run.Click+=delegate { Advance(); };
            auto.CheckedChanged+=delegate {timer.Enabled=auto.Checked;};
            timer.Tick+=delegate { Advance(); };
            UpdateDashboard();
        }
        private int BatchSize {get{return Math.Max(1,chunk.Value/5);}}
        private void Advance(){
            int added=Math.Min(100-completed,BatchSize);
            completed=completed==100?0:completed+added;
            if(completed==100)auto.Checked=false;
            Array.Copy(history,1,history,0,history.Length-1);
            history[history.Length-1]=added;
            UpdateDashboard();
        }
        private void UpdateDashboard(){
            meter.Value=steps.Value=ring.Value=completed;
            trend.Samples=history;
            total.Text=completed+" / 100";
            badge.Text=completed==100?"Complete":"In progress";
            run.Text=completed==100?"Reset queue":"Run next batch";
            for(int i=0;i<5;i++){
                int count=Math.Max(0,Math.Min(20,completed-i*20));
                grid.Rows[i].Cells[1].Value=count+" / 20";
                grid.Rows[i].Cells[2].Value=count==20?"Completed":count==0?"Queued":"In progress";
            }
        }
        protected override void Dispose(bool disposing){if(disposing)timer.Dispose();base.Dispose(disposing);}
        private static void Check(bool pass,string message){if(!pass)throw new InvalidOperationException(message);}
        private static void Pump(int ms){
            var t=Stopwatch.StartNew();
            while(t.ElapsedMilliseconds<ms){Application.DoEvents();System.Threading.Thread.Sleep(8);}
        }
        private void Verify(string image){
            Show();
            Pump(300);
            using(var bmp=new Bitmap(ClientSize.Width,ClientSize.Height)){
                // Render each child inside the client area, excluding the Windows frame.
                using(var g=Graphics.FromImage(bmp))g.Clear(BackColor);
                foreach(Control control in Controls)control.DrawToBitmap(bmp,control.Bounds);
                bmp.Save(image,System.Drawing.Imaging.ImageFormat.Png);
            }
            int changes=0;
            ring.ValueChanged+=delegate {changes++;};
            run.PerformClick();
            Check(completed==56 && changes==1 && meter.Value==56 && steps.Value==56,"Click dispatch");
            Check(Convert.ToString(grid.Rows[2].Cells[1].Value)=="16 / 20","Grid data");
            bool sawMotion=false;
            for(int i=0;i<30;i++){
                Pump(10);
                if(ring.DisplayFraction>.48 && ring.DisplayFraction<.56)sawMotion=true;
            }
            Check(Math.Abs(ring.DisplayFraction-.56)<.001,"Animation finished");
            Check(sawMotion,"Intermediate frame");
            ToolkitMotion.Preference=MotionPreference.Off;
            ring.Value=61;
            Check(ring.DisplayFraction==.61,"App-wide motion disabled");
            ToolkitMotion.Preference=MotionPreference.Full;
            ring.Motion=false;
            ring.Value=190;
            Check(ring.Value==100 && ring.DisplayFraction==1,"Motion disabled");
            ring.Value=-10;
            Check(ring.Value==0,"Lower bound");
            var copy=trend.Samples;
            copy[0]=999;
            Check(trend.Samples[0]!=999,"Snapshot alias");
            try{trend.Samples=new[]{double.NaN};throw new InvalidOperationException("Invalid data accepted");}catch(ArgumentException){}
            // Exercise keyboard and pointer handlers without injecting global input.
            var flags=System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance;
            var key=typeof(SxSlider).GetMethod("OnKeyDown",flags);
            var mouse=typeof(SxSlider).GetMethod("OnMouseDown",flags);
            if(key==null||mouse==null)throw new InvalidOperationException("Input handlers missing");
            key.Invoke(chunk,new object[]{new KeyEventArgs(Keys.Home)});
            key.Invoke(chunk,new object[]{new KeyEventArgs(Keys.Right|Keys.Shift)});
            Check(chunk.Value==10,"Keyboard step");
            mouse.Invoke(chunk,new object[]{new MouseEventArgs(MouseButtons.Left,1,chunk.Width/2,8,0)});
            chunk.Capture=false;
            Check(chunk.Value==50,"Pointer midpoint");
            key.Invoke(chunk,new object[]{new KeyEventArgs(Keys.End)});
            Check(chunk.Value==100,"Keyboard end");
            auto.Checked=true;
            Pump(1200);
            Check(completed==76,"Timer progression");
            run.PerformClick();
            run.PerformClick();
            Check(completed==100 && !timer.Enabled && !auto.Checked && badge.Text=="Complete","Auto stop");
            run.PerformClick();
            Check(completed==0 && ring.Value==0,"Reset");
            using(var large=new SxGrid()){
                large.VirtualMode=true;
                large.Columns.Add("Id","Job");
                large.CellValueNeeded+=(sender,e)=>{ e.Value=e.RowIndex+1; };
                large.RowCount=100000;
                Check(Convert.ToInt32(large.Rows[99999].Cells[0].Value)==100000,"Virtual grid");
            }
            using(var rapid=new SxMeter()){
                Controls.Add(rapid);
                for(int i=0;i<1000;i++)rapid.Value=i%101;
                rapid.Value=37;
                Pump(300);
                Check(rapid.DisplayFraction==.37,"Latest target");
                rapid.Value=95;
            }
            Pump(300);
            System.IO.File.WriteAllText(image+".txt","10 controls, grid data, click, bounds, motion off, auto advance, auto stop, reset, keyboard and pointer handlers, 100000 virtual rows, 1000 progress updates and disposal during animation passed. Intermediate frame observed = "+sawMotion);
        }
        [STAThread] public static void Main(string[] args){
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if(args.Length==2 && args[0]=="--verify")ToolkitMotion.Preference=MotionPreference.Full;
            using(var dashboard=new Dashboard()){
                if(args.Length==2 && args[0]=="--verify")dashboard.Verify(args[1]);
                else Application.Run(dashboard);
            }
        }
    }
}
