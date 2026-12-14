/*
 SXCLAW UI Toolkit for Windows Forms • 1.4
 MIT License
 Copyright (c) 2026 SXCLAW contributors

 Permission is hereby granted, free of charge, to any person obtaining a copy
 of this software and associated documentation files (the "Software"), to deal
 in the Software without restriction, including without limitation the rights
 to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 copies of the Software, and to permit persons to whom the Software is
 furnished to do so, subject to the following conditions:

 The above copyright notice and this permission notice shall be included in all
 copies or substantial portions of the Software.

 THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 SOFTWARE.
*/
using System;
using Timer = System.Windows.Forms.Timer;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace SXCLAW.UI {
    public enum MotionPreference { System, Full, Off }

    // Applications can expose this preference to their users. The default follows Windows.
    public static class ToolkitMotion {
        private static MotionPreference preference;
        internal static event Action Changed=delegate {};
        public static MotionPreference Preference {
            get{return preference;}
            set{if(preference!=value){preference=value;Changed();}}
        }
        internal static bool Enabled {
            get { return Preference==MotionPreference.Full ||
                (Preference==MotionPreference.System && SystemInformation.IsMenuAnimationEnabled); }
        }
    }

    internal static class Ink {
        internal static readonly Color Accent = Color.FromArgb(66, 87, 217);
        internal static readonly Color Dark = Color.FromArgb(26, 32, 46);
        internal static readonly Color Line = Color.FromArgb(223, 228, 238);
        internal static Color Mix(Color a, Color b, double t) {
            t = Math.Max(0, Math.Min(1,t));
            return Color.FromArgb((int)(a.R+(b.R-a.R)*t), (int)(a.G+(b.G-a.G)*t), (int)(a.B+(b.B-a.B)*t));
        }
        internal static void Fill(Graphics g, RectangleF r, float radius, Color color) {
            if(r.Width<=0 || r.Height<=0) return;
            float d=Math.Min(Math.Min(r.Width,r.Height),radius*2);
            using(var brush=new SolidBrush(color))
            using(var p=new GraphicsPath()) {
                if(d<2) { g.FillRectangle(brush,r); return; }
                p.AddArc(r.Left,r.Top,d,d,180,90);
                p.AddArc(r.Right-d,r.Top,d,d,270,90);
                p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);
                p.AddArc(r.Left,r.Bottom-d,d,d,90,90);
                p.CloseFigure();
                g.FillPath(brush,p);
            }
        }
        internal static void Label(Control c, Graphics g, string s, Rectangle r, Color color, bool start=false) {
            if(r.Width<1 || r.Height<1) return;
            TextRenderer.DrawText(g,s,c.Font,r,color,TextFormatFlags.NoPrefix|TextFormatFlags.SingleLine|
                TextFormatFlags.EndEllipsis|TextFormatFlags.VerticalCenter|(start?TextFormatFlags.Left:TextFormatFlags.HorizontalCenter));
        }
        internal static void Focus(Control c, Graphics g) {
            if(c.Focused && c.Width>10 && c.Height>10)
                ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(c.ClientRectangle,-4,-4),c.ForeColor,c.BackColor);
        }
        internal static void Background(Control c, Graphics g) {
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.Clear(c.Parent==null ? SystemColors.Control : c.Parent.BackColor);
        }
    }

    // Timers run only during transitions. Each control owns its timer.
    internal sealed class Tween : IDisposable {
        private readonly Control owner;
        private readonly Timer timer=new Timer { Interval=16 };
        private readonly System.Diagnostics.Stopwatch clock=new System.Diagnostics.Stopwatch();
        private double from, goal;
        internal double Current { get; private set; }
        internal bool Motion=true;
        internal Tween(Control control) {
            owner=control;
            timer.Tick+=delegate { Tick(); };
            control.Disposed+=delegate { Dispose(); };
            control.HandleDestroyed+=delegate { if(!owner.IsDisposed) Finish(); };
        }
        internal void Move(double target) {
            from=Current;
            goal=target;
            if(!Motion || !owner.IsHandleCreated || !owner.Visible || !ToolkitMotion.Enabled ||
               LicenseManager.UsageMode==LicenseUsageMode.Designtime || Math.Abs(from-goal)<0.001) {
                Finish();
                return;
            }
            clock.Restart();
            timer.Start();
        }
        private void Tick() {
            double t=Math.Min(1,clock.Elapsed.TotalMilliseconds/220.0);
            Current=goal+(from-goal)*Math.Pow(1-t,3);
            if(t>=1 || !owner.Visible || !Motion || !ToolkitMotion.Enabled) Finish();
            else owner.Invalidate();
        }
        internal void Finish() { timer.Stop(); clock.Reset(); Current=goal; owner.Invalidate(); }
        public void Dispose() { timer.Dispose(); }
    }

    [DefaultEvent("Click")]
    public class SxButton : Button {
        private readonly Tween hover;
        private bool down;
        [Category("SXCLAW"),DefaultValue(true)]
        public bool Motion { get {return hover.Motion;} set {hover.Motion=value; if(!value)hover.Finish();} }
        public SxButton() {
            hover=new Tween(this);
            FlatStyle=FlatStyle.Flat;
            FlatAppearance.BorderSize=0;
            UseVisualStyleBackColor=false;
            BackColor=Ink.Accent;
            ForeColor=Color.White;
            DoubleBuffered=true;
            Cursor=Cursors.Hand;
            Size=new Size(144,40);
        }
        protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);hover.Move(1);}
        protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);hover.Move(0);down=false;Invalidate();}
        protected override void OnMouseDown(MouseEventArgs e){base.OnMouseDown(e);down=e.Button==MouseButtons.Left;Invalidate();}
        protected override void OnMouseUp(MouseEventArgs e){down=false;Invalidate();base.OnMouseUp(e);}
        protected override void OnMouseCaptureChanged(EventArgs e){down=false;Invalidate();base.OnMouseCaptureChanged(e);}
        protected override void OnKeyDown(KeyEventArgs e){base.OnKeyDown(e);if(e.KeyCode==Keys.Space){down=true;Invalidate();}}
        protected override void OnKeyUp(KeyEventArgs e){down=false;Invalidate();base.OnKeyUp(e);}
        protected override void OnLostFocus(EventArgs e){down=false;Invalidate();base.OnLostFocus(e);}
        protected override void OnPaint(PaintEventArgs e) {
            var g=e.Graphics;
            Ink.Background(this,g);
            var box=ClientRectangle;
            if(down)box.Inflate(-2,-2);
            var fill=Enabled?Ink.Mix(BackColor,down?Color.Black:Color.White,down ? .2 : hover.Current*.13):SystemColors.ControlDark;
            Ink.Fill(g,box,9,fill);
            Ink.Label(this,g,Text,box,Enabled?ForeColor:SystemColors.ControlLightLight);
            Ink.Focus(this,g);
        }
    }

    [DefaultEvent("CheckedChanged")]
    public class SxSwitch : CheckBox {
        private readonly Tween slide;
        [Category("SXCLAW"),DefaultValue(true)]
        public bool Motion {get{return slide.Motion;}set{slide.Motion=value;if(!value)slide.Finish();}}
        public SxSwitch() {
            slide=new Tween(this);
            AutoSize=false;
            Cursor=Cursors.Hand;
            DoubleBuffered=true;
            Size=new Size(156,34);
            ForeColor=Ink.Dark;
            BackColor=Ink.Accent;
        }
        protected override void OnCheckedChanged(EventArgs e){slide.Move(Checked?1:0);base.OnCheckedChanged(e);}
        protected override void OnPaint(PaintEventArgs e) {
            var g=e.Graphics;
            Ink.Background(this,g);
            float h=Math.Min(24,Math.Min(Height-4,Width/2));
            if(h<6)return;
            float y=(Height-h)/2, w=h*1.8f;
            Ink.Fill(g,new RectangleF(1,y,w,h),h/2,Ink.Mix(Color.FromArgb(143,154,175),Enabled?BackColor:SystemColors.GrayText,slide.Current));
            Ink.Fill(g,new RectangleF(4+(w-h)*(float)slide.Current,y+3,h-6,h-6),h/2,Color.White);
            Ink.Label(this,g,Text,new Rectangle((int)w+9,0,Width-(int)w-9,Height),Enabled?ForeColor:SystemColors.GrayText,true);
            Ink.Focus(this,g);
        }
    }

    public class SxCard : Panel {
        public SxCard(){DoubleBuffered=true;BackColor=Color.White;Padding=new Padding(16);Size=new Size(280,168);}
        protected override void OnPaintBackground(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            Ink.Fill(e.Graphics,ClientRectangle,14,Ink.Mix(BackColor,Color.Gray,.22));
            Ink.Fill(e.Graphics,Rectangle.Inflate(ClientRectangle,-1,-1),13,BackColor);
        }
    }

    public class SxBadge : Label {
        public SxBadge(){AutoSize=false;DoubleBuffered=true;BackColor=Color.FromArgb(223,248,238);ForeColor=Color.FromArgb(12,104,76);Size=new Size(104,28);}
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            Ink.Fill(e.Graphics,ClientRectangle,Height/2,BackColor);
            Ink.Label(this,e.Graphics,Text,ClientRectangle,Enabled?ForeColor:SystemColors.GrayText);
        }
    }

    [DefaultProperty("Value"),DefaultEvent("ValueChanged")]
    public abstract class SxGauge : Control {
        private readonly Tween progress;
        private int current;
        [Category("SXCLAW"),DefaultValue(true)]
        public bool Motion {get{return progress.Motion;}set{progress.Motion=value;if(!value)progress.Finish();}}
        [Category("SXCLAW"),DefaultValue(0)]
        public int Value {
            get{return current;}
            set{
                int next=Math.Max(0,Math.Min(value,100));
                if(next==current)return;
                current=next;
                progress.Move(next/100.0);
                ValueChanged(this,EventArgs.Empty);
                if(IsHandleCreated)AccessibilityNotifyClients(AccessibleEvents.ValueChange,-1);
            }
        }
        public event EventHandler ValueChanged=delegate {};
        [Browsable(false)] public double DisplayFraction {get{return progress.Current;}}
        protected SxGauge() {
            progress=new Tween(this);
            SetStyle(ControlStyles.ResizeRedraw|ControlStyles.OptimizedDoubleBuffer|ControlStyles.UserPaint|
                ControlStyles.AllPaintingInWmPaint,true);
            BackColor=Ink.Line;
            ForeColor=Ink.Accent;
            AccessibleRole=AccessibleRole.ProgressBar;
            TabStop=false;
        }
        protected override AccessibleObject CreateAccessibilityInstance(){return new GaugeAccessibility(this);}
        private sealed class GaugeAccessibility : ControlAccessibleObject {
            private readonly SxGauge owner;
            public GaugeAccessibility(SxGauge gauge):base(gauge){owner=gauge;}
#if NET5_0_OR_GREATER
            [System.Diagnostics.CodeAnalysis.AllowNull]
#endif
            public override string Value {
                get{return owner.Value+"%";}
                set{int v;if(owner.Enabled && owner is SxSlider && int.TryParse((value??"").TrimEnd('%'),out v))owner.Value=v;}
            }
        }
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);
            Ink.Background(this,e.Graphics);
            if(Width>2 && Height>2)DrawGauge(e.Graphics,(float)progress.Current,Enabled?ForeColor:SystemColors.GrayText);
        }
        protected abstract void DrawGauge(Graphics g,float amount,Color accent);
    }

    public class SxMeter : SxGauge {
        public SxMeter(){Size=new Size(210,12);}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            Ink.Fill(g,ClientRectangle,Height/2f,BackColor);
            Ink.Fill(g,new RectangleF(0,0,Width*amount,Height),Height/2f,accent);
        }
    }

    public class SxRing : SxGauge {
        public SxRing(){Size=new Size(96,96);}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            int d=Math.Min(Width,Height);
            int w=Math.Max(2,d/10);
            if(d<8)return;
            var rect=new Rectangle((Width-d+w)/2+1,(Height-d+w)/2+1,d-w-2,d-w-2);
            using(var track=new Pen(BackColor,w))g.DrawEllipse(track,rect);
            using(var arc=new Pen(accent,w)){
                arc.StartCap=arc.EndCap=LineCap.Round;
                if(amount>0)g.DrawArc(arc,rect,-90,360*amount);
            }
            Ink.Label(this,g,Math.Round(amount*100)+"%",ClientRectangle,accent);
        }
    }

    public class SxSlider : SxGauge {
        public SxSlider(){Size=new Size(210,32);TabStop=true;AccessibleRole=AccessibleRole.Slider;Cursor=Cursors.Hand;}
        private void At(int x){
            if(Width<=20)return;
            Value=(int)Math.Round((x-10)*100.0/(Width-20));
        }
        protected override void OnMouseDown(MouseEventArgs e){
            base.OnMouseDown(e);
            if(e.Button==MouseButtons.Left){Focus();Capture=true;At(e.X);}
        }
        protected override void OnMouseMove(MouseEventArgs e){
            base.OnMouseMove(e);
            if(Capture && e.Button==MouseButtons.Left)At(e.X);
        }
        protected override bool IsInputKey(Keys key){
            switch(key & Keys.KeyCode){
                case Keys.Left:case Keys.Right:case Keys.Up:case Keys.Down:case Keys.Home:case Keys.End:return true;
                default:return base.IsInputKey(key);
            }
        }
        protected override void OnKeyDown(KeyEventArgs e){
            base.OnKeyDown(e);
            if(e.Handled)return;
            switch(e.KeyCode){
                case Keys.Home:Value=0;break;
                case Keys.End:Value=100;break;
                case Keys.Left:case Keys.Down:Value-=e.Shift?10:1;break;
                case Keys.Right:case Keys.Up:Value+=e.Shift?10:1;break;
                default:return;
            }
            e.Handled=true;
        }
        protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}
        protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            float y=Height/2f,w=Width-20,x=10+w*amount;
            Ink.Fill(g,new RectangleF(10,y-3,w,6),3,BackColor);
            Ink.Fill(g,new RectangleF(10,y-3,w*amount,6),3,accent);
            Ink.Fill(g,new RectangleF(x-9,y-9,18,18),9,accent);
            Ink.Fill(g,new RectangleF(x-4,y-4,8,8),4,Color.White);
            Ink.Focus(this,g);
        }
    }

    public class SxSteps : SxGauge {
        private int count=5;
        [Category("SXCLAW"), DefaultValue(5)]
        public int Steps {get{return count;}set{count=Math.Max(2,Math.Min(value,24));Invalidate();}}
        public SxSteps(){Size=new Size(224,28);}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            float slot=(float)Width/count, r=Math.Min(Height/2f-1,slot/3);
            if(r<1)return;
            float y=Height/2f;
            Ink.Fill(g,new RectangleF(slot/2,y-2,Width-slot,4),2,BackColor);
            Ink.Fill(g,new RectangleF(slot/2,y-2,(Width-slot)*amount,4),2,accent);
            for(int i=0;i<count;i++){
                float x=(i+.5f)*slot;
                var color=i<=amount*(count-1)?accent:BackColor;
                Ink.Fill(g,new RectangleF(x-r,y-r,r*2,r*2),r,color);
                if(r>=8)Ink.Label(this,g,(i+1).ToString(),new Rectangle((int)(x-r),0,(int)(2*r),Height),
                    color.GetBrightness()<.6?Color.White:Ink.Dark);
            }
        }
    }

    public class SxTrend : Control {
        private double[] samples=new double[0];
        [Browsable(false),DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public double[] Samples {
            get{return (double[])samples.Clone();}
            set{
                if(value==null || value.Length>10000)throw new ArgumentException("Provide up to 10,000 samples.");
                foreach(double p in value)if(double.IsInfinity(p)||double.IsNaN(p)||Math.Abs(p)>1e100)
                    throw new ArgumentException("Sample out of range.");
                samples=(double[])value.Clone();
                Invalidate();
            }
        }
        public SxTrend(){
            SetStyle(ControlStyles.ResizeRedraw|ControlStyles.OptimizedDoubleBuffer,true);
            BackColor=Color.White;ForeColor=Ink.Accent;TabStop=false;Size=new Size(264,106);
            AccessibleRole=AccessibleRole.Chart;
        }
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            if(Height<16 || Width<16)return;
            if(samples.Length<2){Ink.Label(this,g,"Add data to Samples",ClientRectangle,ForeColor);return;}
            double min=samples[0],max=min;
            foreach(double v in samples){min=Math.Min(min,v);max=Math.Max(max,v);}
            var pts=new PointF[samples.Length];
            for(int i=0;i<pts.Length;i++)pts[i]=new PointF(6+i*(Width-12f)/(pts.Length-1),
                6+(Height-12)*(max==min ? .5f : (float)((max-samples[i])/(max-min))));
            using(var area=new GraphicsPath())
            using(var fill=new LinearGradientBrush(ClientRectangle,Color.FromArgb(70,ForeColor),Color.FromArgb(2,ForeColor),90f))
            using(var pen=new Pen(ForeColor,2.5f)){
                area.AddLines(pts);
                area.AddLine(Width-6,Height,6,Height);
                area.CloseFigure();
                g.FillPath(fill,area);
                pen.LineJoin=LineJoin.Round;
                g.DrawLines(pen,pts);
                var end=pts[pts.Length-1];
                Ink.Fill(g,new RectangleF(end.X-4,end.Y-4,8,8),4,ForeColor);
            }
        }
    }

    public class SxGrid : DataGridView {
        public SxGrid(){
            DoubleBuffered=true;
            BorderStyle=BorderStyle.None;
            RowHeadersVisible=false;
            AllowUserToAddRows=false;
            AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill;
            EnableHeadersVisualStyles=false;
            ColumnHeadersHeight=36;
            ColumnHeadersBorderStyle=DataGridViewHeaderBorderStyle.None;
            CellBorderStyle=DataGridViewCellBorderStyle.SingleHorizontal;
            GridColor=Ink.Line;
            BackgroundColor=Color.White;
            RowTemplate.Height=34;
            DefaultCellStyle.BackColor=Color.White;
            DefaultCellStyle.ForeColor=Ink.Dark;
            DefaultCellStyle.SelectionBackColor=Color.FromArgb(227,233,255);
            DefaultCellStyle.SelectionForeColor=Ink.Dark;
            DefaultCellStyle.Padding=new Padding(8,0,0,0);
            AlternatingRowsDefaultCellStyle.BackColor=Color.FromArgb(248,250,254);
            ColumnHeadersDefaultCellStyle.BackColor=Ink.Dark;
            ColumnHeadersDefaultCellStyle.ForeColor=Color.White;
            ColumnHeadersDefaultCellStyle.SelectionBackColor=Ink.Dark;
            SelectionMode=DataGridViewSelectionMode.FullRowSelect;
            Size=new Size(320,160);
        }
    }
}


// SXCLAW UI 1.1 | Editors retain native IME, keyboard, clipboard and accessibility support.
namespace SXCLAW.UI {
    [DefaultEvent("QueryChanged")]
    public class SxSearch : UserControl {
        private readonly TextBox field = new TextBox { BorderStyle=BorderStyle.None, AccessibleName="Search text" };
        private readonly Button clear = new Button { Text="×", FlatStyle=FlatStyle.Flat, AccessibleName="Clear search", Cursor=Cursors.Hand, Visible=false };
        private readonly Timer debounce = new Timer { Interval=220 };
        public event EventHandler QueryChanged=delegate {};
        [Category("SXCLAW"),DefaultValue(220)]
        public int Delay {get{return debounce.Interval;}set{debounce.Interval=Math.Max(1,value);}}
        public SxSearch(){
            DoubleBuffered=true;
            BackColor=Color.White;
            ForeColor=Ink.Dark;
            clear.FlatAppearance.BorderSize=0;
            Controls.AddRange(new Control[]{field,clear});
            Size=new Size(220,36);
            field.TextChanged+=delegate {Text=field.Text;};
            field.KeyDown+=(sender,e)=>{
                if(e.KeyCode==Keys.Escape && Text.Length>0){Clear();e.SuppressKeyPress=true;}
            };
            field.GotFocus+=delegate {Invalidate();};
            field.LostFocus+=delegate {Invalidate();};
            clear.Click+=delegate {Clear();};
            debounce.Tick+=delegate {debounce.Stop();QueryChanged(this,EventArgs.Empty);};
        }
        public void Clear(){Text="";field.Focus();}
        protected override void OnTextChanged(EventArgs e){
            if(field!=null){
                if(field.Text!=Text)field.Text=Text;
                clear.Visible=Text.Length>0;
                debounce.Stop();
                if(!DesignMode)debounce.Start();
            }
            base.OnTextChanged(e);
        }
        protected override void OnLayout(LayoutEventArgs e){
            base.OnLayout(e);
            if(field==null)return;
            int side=Math.Min(Height,Width/3);
            field.SetBounds(10,Math.Max(0,(Height-field.PreferredHeight)/2),Math.Max(1,Width-side-12),field.PreferredHeight);
            clear.SetBounds(Width-side,0,side,Height);
        }
        protected override void OnBackColorChanged(EventArgs e){
            base.OnBackColorChanged(e);
            if(field!=null)field.BackColor=BackColor;
        }
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);
            using(var p=new Pen(ContainsFocus?Ink.Accent:Ink.Line,2))e.Graphics.DrawLine(p,0,Height-1,Width,Height-1);
        }
        protected override void Dispose(bool disposing){if(disposing)debounce.Dispose();base.Dispose(disposing);}
    }

    public class SxNumber : NumericUpDown {
        public SxNumber(){
            BorderStyle=BorderStyle.FixedSingle;
            ThousandsSeparator=true;
            Maximum=1000000;
            TextAlign=HorizontalAlignment.Right;
            Accelerations.Add(new NumericUpDownAcceleration(2,10));
            Accelerations.Add(new NumericUpDownAcceleration(5,100));
        }
    }

    public class SxDate : DateTimePicker {
        public SxDate(){
            Format=DateTimePickerFormat.Custom;
            CustomFormat="ddd, dd MMM yyyy";
            ShowCheckBox=true;
            CalendarTitleBackColor=Ink.Accent;
        }
        [Browsable(false),DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public DateTime? SelectedDate {
            get{return Checked?(DateTime?)Value.Date:null;}
            set{if(value.HasValue)Value=value.Value.Date;Checked=value.HasValue;}
        }
    }

    public class SxSelect : ComboBox {
        public SxSelect(){
            FlatStyle=FlatStyle.Flat;
            DropDownStyle=ComboBoxStyle.DropDownList;
            AutoCompleteSource=AutoCompleteSource.ListItems;
            AutoCompleteMode=AutoCompleteMode.SuggestAppend;
            MaxDropDownItems=12;
        }
    }

    public class SxMemo : RichTextBox {
        public SxMemo(){
            BorderStyle=BorderStyle.FixedSingle;
            DetectUrls=false;
            AcceptsTab=false;
            EnableAutoDragDrop=true;
            Size=new Size(260,108);
        }
        public bool FindNext(string term){
            if(String.IsNullOrEmpty(term))return false;
            int start=SelectionStart+SelectionLength;
            int found=Find(term,start,RichTextBoxFinds.None);
            if(found<0 && start>0)found=Find(term,0,RichTextBoxFinds.None);
            if(found<0)return false;
            ScrollToCaret();
            return true;
        }
    }

    public class SxList : ListBox {
        public SxList(){
            DrawMode=DrawMode.OwnerDrawFixed;
            ItemHeight=32;
            IntegralHeight=false;
            BorderStyle=BorderStyle.None;
            ForeColor=Ink.Dark;
        }
        protected override void OnDrawItem(DrawItemEventArgs e){
            if(e.Index<0 || e.Index>=Items.Count)return;
            bool selected=(e.State&DrawItemState.Selected)!=0;
            using(var b=new SolidBrush(selected?Ink.Mix(BackColor,Ink.Accent,.14):BackColor))e.Graphics.FillRectangle(b,e.Bounds);
            Ink.Label(this,e.Graphics,GetItemText(Items[e.Index])??"",Rectangle.Inflate(e.Bounds,-8,0),
                Enabled?(selected?Ink.Accent:ForeColor):SystemColors.GrayText,true);
            e.DrawFocusRectangle();
            base.OnDrawItem(e);
        }
    }

    public class SxTree : TreeView {
        public SxTree(){
            BorderStyle=BorderStyle.None;
            FullRowSelect=true;
            HideSelection=false;
            ShowLines=false;
            HotTracking=true;
            ItemHeight=26;
            PathSeparator="/";
        }
        public bool Reveal(string key){
            if(String.IsNullOrEmpty(key))return false;
            TreeNode[] matches=Nodes.Find(key,true);
            if(matches.Length==0)return false;
            SelectedNode=matches[0];
            SelectedNode.EnsureVisible();
            return true;
        }
    }

    public class SxChecklist : CheckedListBox {
        public SxChecklist(){
            CheckOnClick=true;
            IntegralHeight=false;
            BorderStyle=BorderStyle.None;
            ThreeDCheckBoxes=false;
        }
        public void CheckAll(bool value){
            BeginUpdate();
            try{for(int i=0;i<Items.Count;i++)SetItemChecked(i,value);}
            finally{EndUpdate();}
        }
    }

    [DefaultEvent("SelectedIndexChanged")]
    public class SxSegments : Control {
        private readonly Tween slide;
        private string[] labels=new string[]{""};
        private int selected;
        public event EventHandler SelectedIndexChanged=delegate {};
        [Category("SXCLAW"),DefaultValue(true)]
        public bool Motion {get{return slide.Motion;}set{slide.Motion=value;if(!value)slide.Finish();}}
        [Category("SXCLAW"),DefaultValue(0)]
        public int SelectedIndex {
            get{return selected;}
            set{
                int next=Math.Max(0,Math.Min(labels.Length-1,value));
                if(next==selected)return;
                selected=next;
                slide.Move(selected);
                SelectedIndexChanged(this,EventArgs.Empty);
                if(IsHandleCreated)AccessibilityNotifyClients(AccessibleEvents.ValueChange,-1);
            }
        }
        [Browsable(false)]public string SelectedLabel {get{return labels[selected].Trim();}}
        [Browsable(false)]public double DisplayIndex {get{return slide.Current;}}
        public SxSegments(){
            slide=new Tween(this);
            DoubleBuffered=true;
            ResizeRedraw=true;
            Size=new Size(240,36);
            Cursor=Cursors.Hand;
            ForeColor=Ink.Accent;
            BackColor=Color.FromArgb(237,240,247);
            AccessibleRole=AccessibleRole.Grouping;
            Text="Day|Week|Month";
        }
        protected override void OnTextChanged(EventArgs e){
            labels=Text.Split('|');
            SelectedIndex=selected;
            slide.Finish();
            Invalidate();
            base.OnTextChanged(e);
        }
        protected override bool IsInputKey(Keys key){
            switch(key&Keys.KeyCode){
                case Keys.Left: case Keys.Right: case Keys.Home: case Keys.End:return true;
                default:return base.IsInputKey(key);
            }
        }
        protected override void OnKeyDown(KeyEventArgs e){
            base.OnKeyDown(e);
            if(e.Handled)return;
            switch(e.KeyCode){
                case Keys.Left:SelectedIndex--;break;
                case Keys.Right:SelectedIndex++;break;
                case Keys.Home:SelectedIndex=0;break;
                case Keys.End:SelectedIndex=labels.Length-1;break;
                default:return;
            }
            e.Handled=true;
        }
        protected override void OnMouseDown(MouseEventArgs e){
            base.OnMouseDown(e);
            if(e.Button==MouseButtons.Left && Width>0){
                Focus();
                SelectedIndex=(int)((double)e.X*labels.Length/Width);
            }
        }
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            Ink.Fill(e.Graphics,ClientRectangle,9,BackColor);
            float w=(float)Width/labels.Length;
            Ink.Fill(e.Graphics,new RectangleF(2+(float)slide.Current*w,2,w-4,Height-4),7,Enabled?ForeColor:SystemColors.GrayText);
            for(int i=0;i<labels.Length;i++){
                double cover=Math.Max(0,1-Math.Abs(i-slide.Current));
                Ink.Label(this,e.Graphics,labels[i].Trim(),new Rectangle((int)(i*w),0,(int)w,Height),Ink.Mix(Ink.Dark,Color.White,cover));
            }
            Ink.Focus(this,e.Graphics);
        }
    }

    public class SxArc : SxGauge {
        public SxArc(){Size=new Size(140,88);}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            float d=Math.Min(Width-14,2*(Height-16));
            if(d<4)return;
            var rect=new RectangleF((Width-d)/2,(Height-d/2)/2,d,d);
            using(var p=new Pen(BackColor,Math.Min(10,d/8))){
                p.StartCap=p.EndCap=LineCap.Round;
                g.DrawArc(p,rect,180,180);
                p.Color=accent;
                if(amount>0)g.DrawArc(p,rect,180,180*amount);
            }
            Ink.Label(this,g,Math.Round(amount*100)+"%",new Rectangle(0,Height/2,Width,Height/2),Ink.Dark);
        }
    }

    // Five stars with fractional, keyboard-adjustable scores on the same scale as SxSlider.
    public class SxRating : SxSlider {
        public SxRating(){Size=new Size(152,32);}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            float w=Width/5f,r=Math.Min(Height,w)*.46f;
            using(var empty=new SolidBrush(BackColor))
            using(var filled=new SolidBrush(accent)){
                for(int i=0;i<5;i++){
                    PointF[] pts=new PointF[10];
                    for(int j=0;j<10;j++){
                        double angle=(j-2.5)*Math.PI/5;
                        float radius=j%2==0?r:r*.5f;
                        pts[j]=new PointF((i+.5f)*w+radius*(float)Math.Cos(angle),Height*.53f+radius*(float)Math.Sin(angle));
                    }
                    g.FillPolygon(empty,pts);
                    var state=g.Save();
                    g.SetClip(new RectangleF(0,0,amount*Width,Height),CombineMode.Intersect);
                    g.FillPolygon(filled,pts);
                    g.Restore(state);
                }
            }
            Ink.Focus(this,g);
        }
    }

    // All charts keep their own immutable copy of a bounded, nonnegative series.
    public abstract class SxSeries : Control {
        private readonly Tween reveal;
        private int[] data=new int[0];
        private int selected=-1;
        [Category("SXCLAW"),DefaultValue(true)]
        public bool Motion {get{return reveal.Motion;}set{reveal.Motion=value;if(!value)reveal.Finish();}}
        [Browsable(false),DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int[] Samples {
            get{return (int[])data.Clone();}
            set{
                if(value==null)throw new ArgumentNullException("value");
                if(value.Length>4096 || Array.Exists(value,n=>n<0))throw new ArgumentOutOfRangeException("value");
                data=(int[])value.Clone();
                SelectedIndex=-1;
                reveal.Move(0);reveal.Finish();reveal.Move(1);
                Invalidate();
            }
        }
        [Browsable(false),DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int SelectedIndex {
            get{return selected;}
            set{
                int next=Math.Max(-1,Math.Min(data.Length-1,value));
                if(selected==next)return;
                selected=next;
                Invalidate();
                SelectionChanged(this,EventArgs.Empty);
            }
        }
        public event EventHandler SelectionChanged=delegate {};
        protected SxSeries(){
            reveal=new Tween(this);
            DoubleBuffered=true;
            ResizeRedraw=true;
            BackColor=Color.White;
            ForeColor=Ink.Accent;
            AccessibleRole=AccessibleRole.Chart;
            Size=new Size(240,112);
        }
        protected override bool IsInputKey(Keys key){
            return (key&Keys.KeyCode)==Keys.Left || (key&Keys.KeyCode)==Keys.Right || base.IsInputKey(key);
        }
        protected override void OnKeyDown(KeyEventArgs e){
            base.OnKeyDown(e);
            if(e.Handled)return;
            switch(e.KeyCode){
                case Keys.Right:SelectedIndex++;break;
                case Keys.Left:SelectedIndex--;break;
                case Keys.Home:SelectedIndex=0;break;
                case Keys.End:SelectedIndex=data.Length-1;break;
                default:return;
            }
            e.Handled=true;
        }
        protected override void OnMouseDown(MouseEventArgs e){
            base.OnMouseDown(e);
            if(e.Button==MouseButtons.Left && Width>0 && Height>0){
                Focus();
                SelectedIndex=Hit(e.Location,data);
            }
        }
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);
            if(data.Length==0){Ink.Label(this,e.Graphics,"No data",ClientRectangle,SystemColors.GrayText);return;}
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            DrawSeries(e.Graphics,data,(float)reveal.Current);
            Ink.Focus(this,e.Graphics);
        }
        protected abstract int Hit(Point point,int[] values);
        protected abstract void DrawSeries(Graphics g,int[] values,float amount);
    }

    public class SxBars : SxSeries {
        protected override int Hit(Point point,int[] values){return (int)((double)point.X*values.Length/Width);}
        protected override void DrawSeries(Graphics g,int[] values,float amount){
            int max=1;
            foreach(int n in values)max=Math.Max(n,max);
            float step=(float)Width/values.Length;
            for(int i=0;i<values.Length;i++){
                float h=(Height-1)*amount*values[i]/max;
                Ink.Fill(g,new RectangleF(i*step+step*.1f,Height-h,step*.8f,h),4,
                    SelectedIndex<0 || SelectedIndex==i?ForeColor:Ink.Mix(BackColor,ForeColor,.28));
            }
        }
    }

    public class SxHeatmap : SxSeries {
        private int columns=7;
        [Category("SXCLAW"),DefaultValue(7)]
        public int Columns {get{return columns;}set{columns=Math.Max(1,Math.Min(256,value));Invalidate();}}
        protected override int Hit(Point point,int[] values){
            int rows=(values.Length+columns-1)/columns;
            int i=(int)((double)point.Y*rows/Height)*columns+(int)((double)point.X*columns/Width);
            return i<values.Length?i:-1;
        }
        protected override void DrawSeries(Graphics g,int[] values,float amount){
            int max=1;
            foreach(int n in values)max=Math.Max(n,max);
            float w=(float)Width/columns,h=(float)Height/((values.Length+columns-1)/columns);
            float gap=Math.Min(3,Math.Min(w,h)*.2f);
            for(int i=0;i<values.Length;i++){
                var cell=new RectangleF((i%columns)*w,(i/columns)*h,w-gap,h-gap);
                Ink.Fill(g,cell,4,i==SelectedIndex?Ink.Dark:Ink.Mix(BackColor,ForeColor,.1+.9*amount*values[i]/max));
            }
        }
    }

    public class SxDonut : SxSeries {
        public SxDonut(){Size=new Size(132,132);}
        private static long Total(int[] values){
            long sum=0;
            foreach(int n in values)sum+=n;
            return sum;
        }
        protected override int Hit(Point point,int[] values){
            double x=point.X-Width*.5,y=point.Y-Height*.5;
            double d=Math.Sqrt(x*x+y*y)/Math.Min(Width,Height);
            if(d<.32 || d>.49)return -1;
            double at=(Math.Atan2(x,-y)/(2*Math.PI)+1)%1*Total(values);
            for(int i=0;i<values.Length;i++){
                at-=values[i];
                if(at<0)return i;
            }
            return -1;
        }
        protected override void DrawSeries(Graphics g,int[] values,float amount){
            long sum=Total(values);
            float d=Math.Min(Width,Height)*.81f;
            if(d<3)return;
            var rect=new RectangleF((Width-d)*.5f,(Height-d)*.5f,d,d);
            using(var p=new Pen(Ink.Line,d*.21f)){
                g.DrawEllipse(p,rect);
                float start=-90;
                for(int i=0;i<values.Length && sum>0;i++){
                    float sweep=(float)(360.0*amount*values[i]/sum);
                    p.Color=i==SelectedIndex?Ink.Dark:Ink.Mix(ForeColor,BackColor,(i%5)*.17);
                    if(sweep>0)g.DrawArc(p,rect,start,sweep);
                    start+=sweep;
                }
            }
            Ink.Label(this,g,(SelectedIndex<0?sum:values[SelectedIndex]).ToString(),Rectangle.Inflate(ClientRectangle,-Width/5,0),Ink.Dark);
        }
    }

    // Continuous motion is scoped to a visible handle. Hidden tabs do not need frames.
    public abstract class SxIndicator : Control {
        private readonly Timer frames=new Timer { Interval=33 };
        private readonly System.Diagnostics.Stopwatch clock=new System.Diagnostics.Stopwatch();
        private bool motion=true;
        [Category("SXCLAW"),DefaultValue(true)]
        public bool Motion {get{return motion;}set{motion=value;SyncClock();Invalidate();}}
        [Browsable(false)]public bool IsAnimating {get{return frames.Enabled;}}
        protected SxIndicator(){
            TabStop=false;
            DoubleBuffered=true;
            ResizeRedraw=true;
            ForeColor=Ink.Accent;
            BackColor=Ink.Line;
            frames.Tick+=delegate {SyncClock();Invalidate();};
            VisibleChanged+=delegate {SyncClock();};
            EnabledChanged+=delegate {SyncClock();};
            HandleCreated+=delegate {ToolkitMotion.Changed+=MotionChanged;SyncClock();};
            HandleDestroyed+=delegate {ToolkitMotion.Changed-=MotionChanged;frames.Stop();clock.Reset();};
        }
        private void MotionChanged(){
            if(!IsHandleCreated || IsDisposed || Disposing)return;
            if(InvokeRequired){
                try{BeginInvoke(new Action(MotionChanged));}
                catch(InvalidOperationException){ /* Handle was released during the preference change. */ }
                return;
            }
            SyncClock();Invalidate();
        }
        private void SyncClock(){
            if(!IsHandleCreated || IsDisposed || Disposing || !Visible || !Enabled || !motion || DesignMode ||
                LicenseManager.UsageMode==LicenseUsageMode.Designtime || !ToolkitMotion.Enabled){
                frames.Stop();clock.Reset();
            }else if(!frames.Enabled){clock.Restart();frames.Start();}
        }
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            if(Width>2 && Height>2)DrawFrame(e.Graphics,(float)(clock.Elapsed.TotalSeconds/1.4%1));
        }
        protected override void Dispose(bool disposing){
            base.Dispose(disposing);
            if(disposing)frames.Dispose();
        }
        protected abstract void DrawFrame(Graphics g,float phase);
    }
    public class SxSpinner : SxIndicator {
        public SxSpinner(){Size=new Size(36,36);}
        protected override void DrawFrame(Graphics g,float phase){
            float d=Math.Min(Width,Height)*.8f;
            var rect=new RectangleF((Width-d)/2,(Height-d)/2,d,d);
            using(var p=new Pen(BackColor,d/8)){
                g.DrawEllipse(p,rect);
                p.Color=ForeColor;
                p.StartCap=p.EndCap=LineCap.Round;
                g.DrawArc(p,rect,phase*360-90,90+phase*140);
            }
        }
    }
    public class SxSkeleton : SxIndicator {
        public SxSkeleton(){Size=new Size(208,14);}
        protected override void DrawFrame(Graphics g,float phase){
            Ink.Fill(g,ClientRectangle,Height/2,BackColor);
            if(!IsAnimating)return;
            var area=new RectangleF(Width*(phase*1.6f-.6f),0,Width*.6f,Height);
            var state=g.Save();
            int edge=Math.Min(Width,Height)/2;
            g.SetClip(new Rectangle(edge,0,Width-2*edge,Height),CombineMode.Intersect);
            using(var brush=new LinearGradientBrush(area,BackColor,Color.White,0f)){
                brush.Blend=new Blend { Factors=new float[]{0,.85f,0},Positions=new float[]{0,.5f,1} };
                g.FillRectangle(brush,area);
            }
            g.Restore(state);
        }
    }
    public class SxPulse : SxIndicator {
        public SxPulse(){Size=new Size(108,28);}
        protected override void DrawFrame(Graphics g,float phase){
            float d=Math.Min(24,Math.Min(Width,Height));
            float r=d*(.45f+phase*.55f);
            var parent=Parent==null?SystemColors.Control:Parent.BackColor;
            Ink.Fill(g,new RectangleF((d-r)/2,(Height-r)/2,r,r),r,Ink.Mix(ForeColor,parent,.65+phase*.35));
            Ink.Fill(g,new RectangleF(d*.31f,(Height-d*.38f)/2,d*.38f,d*.38f),d,Enabled?ForeColor:SystemColors.GrayText);
            Ink.Label(this,g,Text,new Rectangle((int)d+2,0,Width-(int)d-2,Height),Ink.Dark,true);
        }
        protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
    }

    public class SxAvatar : Control {
        public SxAvatar(){DoubleBuffered=true;ResizeRedraw=true;Size=new Size(44,44);TabStop=false;ForeColor=Ink.Accent;}
        protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            int d=Math.Min(Height,Width);
            Ink.Fill(e.Graphics,new Rectangle((Width-d)/2,(Height-d)/2,d,d),d,Ink.Mix(Color.White,ForeColor,.16));
            string[] words=Text.Split(new[]{' '},StringSplitOptions.RemoveEmptyEntries);
            string initials=words.Length==0?"?":System.Globalization.StringInfo.GetNextTextElement(words[0]);
            if(words.Length>1)initials+=System.Globalization.StringInfo.GetNextTextElement(words[words.Length-1]);
            Ink.Label(this,e.Graphics,initials.ToUpperInvariant(),ClientRectangle,ForeColor);
        }
    }
    public class SxAlert : Control {
        public SxAlert(){
            DoubleBuffered=true;
            ResizeRedraw=true;
            Size=new Size(264,42);
            ForeColor=Ink.Accent;
            TabStop=false;
            AccessibleRole=AccessibleRole.Alert;
        }
        protected override void OnTextChanged(EventArgs e){
            base.OnTextChanged(e);Invalidate();
            if(IsHandleCreated)AccessibilityNotifyClients(AccessibleEvents.NameChange,-1);
        }
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            Ink.Fill(e.Graphics,ClientRectangle,7,Ink.Mix(Color.White,ForeColor,.09));
            Ink.Fill(e.Graphics,new Rectangle(0,0,4,Height),2,ForeColor);
            Ink.Label(this,e.Graphics,Text,Rectangle.Inflate(ClientRectangle,-12,0),Ink.Dark,true);
        }
    }
    public class SxDivider : Control {
        public SxDivider(){Size=new Size(220,20);TabStop=false;ResizeRedraw=true;ForeColor=Ink.Accent;DoubleBuffered=true;}
        protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            int x=Text.Length==0?0:Math.Min(Width,TextRenderer.MeasureText(Text,Font).Width+8);
            Ink.Label(this,e.Graphics,Text,new Rectangle(0,0,x,Height),ForeColor,true);
            using(var p=new Pen(Ink.Line))e.Graphics.DrawLine(p,x,Height/2,Width,Height/2);
        }
    }
}

// Reporting and input controls. The source model remains private to the caller.
// A refresh materializes an indexed snapshot and draws only the selected page.
namespace SXCLAW.UI {
    using System.Collections.Generic;
    using System.Globalization;
    using System.Linq;
    using System.IO;

    [DefaultEvent("PageChanged")]
    public class SxPager : UserControl {
        private readonly SxButton previous=new SxButton {Text="‹",AccessibleName="Previous page"};
        private readonly SxButton next=new SxButton {Text="›",AccessibleName="Next page"};
        private readonly Label counter=new Label {TextAlign=ContentAlignment.MiddleCenter};
        private int index, pages=1;
        public event EventHandler PageChanged=delegate {};
        public SxPager(){
            Controls.AddRange(new Control[]{previous,counter,next});
            Size=new Size(190,34);
            previous.Click+=delegate {PageIndex--;};
            next.Click+=delegate {PageIndex++;};
            UpdateState();
        }
        protected override void OnLayout(LayoutEventArgs e){
            base.OnLayout(e);
            if(previous==null)return;
            int d=Math.Min(Width/3,Height);
            previous.SetBounds(0,0,d,Height);
            next.SetBounds(Width-d,0,d,Height);
            counter.SetBounds(d,0,Width-2*d,Height);
        }
        [Category("SXCLAW"),DefaultValue(1)]
        public int PageCount {
            get{return pages;}
            set{pages=Math.Max(1,value);PageIndex=index;UpdateState();}
        }
        [Category("SXCLAW"),DefaultValue(0)]
        public int PageIndex {
            get{return index;}
            set{
                int n=Math.Min(pages-1,Math.Max(value,0));
                if(n==index)return;
                index=n;
                UpdateState();
                PageChanged(this,EventArgs.Empty);
            }
        }
        private void UpdateState(){
            previous.Enabled=index>0;next.Enabled=index<pages-1;
            counter.Text=(index+1)+" / "+pages;
        }
    }

    public class SxReportGrid : UserControl {
        private readonly SxSearch search=new SxSearch { AccessibleName="Filter rows" };
        private readonly SxPager pager=new SxPager();
        private readonly Label tally=new Label { TextAlign=ContentAlignment.MiddleLeft };
        private readonly SxGrid table=new SxGrid { ReadOnly=true,AllowUserToDeleteRows=false,MultiSelect=false };
        private string[] headers=new string[0];
        private string[][] rows=new string[0][];
        private int[] matches=new int[0];
        private int sortColumn=-1, pageSize=100;
        private bool descending, refreshing;
        private string activeFilter="";
        public event EventHandler ResultsChanged=delegate {};
        public SxReportGrid(){
            BackColor=Color.White;
            ForeColor=Ink.Dark;
            Controls.AddRange(new Control[]{search,pager,table,tally});
            Size=new Size(580,300);
            search.QueryChanged+=delegate {FilterText=search.Text;};
            pager.PageChanged+=delegate {if(!refreshing)RenderPage();};
            table.ColumnHeaderMouseClick+=(s,e)=>{
                if(e.ColumnIndex>=0 && e.Button==MouseButtons.Left)SortBy(e.ColumnIndex,sortColumn==e.ColumnIndex && !descending);
            };
        }
        protected override void OnLayout(LayoutEventArgs e){
            base.OnLayout(e);
            if(search==null)return;
            search.SetBounds(4,2,Math.Max(0,Width-8),34);
            table.SetBounds(0,40,Width,Math.Max(0,Height-82));
            int w=Math.Min(188,Width*2/3);
            pager.SetBounds(Width-w,Height-36,w,32);
            tally.SetBounds(6,Height-36,Math.Max(0,Width-w-12),32);
        }
        [Category("SXCLAW"),DefaultValue(100)]
        public int PageSize {
            get{return pageSize;}
            set{pageSize=Math.Max(1,Math.Min(value,500));RefreshResults();}
        }
        [Browsable(false)] public int MatchCount {get{return matches.Length;}}
        [Browsable(false)] public SxPager Pager {get{return pager;}}
        [Browsable(false)] public SxGrid Grid {get{return table;}}
        [Browsable(false),DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string FilterText {
            get{return activeFilter;}
            set{
                string next=value??"";
                if(search.Text!=next)search.Text=next;
                if(activeFilter==next)return;
                activeFilter=next;
                RefreshResults();
            }
        }
        public void SetRows(string[] columns,IEnumerable<string[]> source){
            if(columns==null || columns.Length<1 || columns.Length>128)throw new ArgumentException("Use 1 to 128 columns.");
            if(source==null)throw new ArgumentNullException("source");
            var list=new List<string[]>();
            foreach(var row in source){
                if(row==null || row.Length!=columns.Length)throw new ArgumentException("Row width must match the supplied headers.");
                list.Add(Array.ConvertAll(row,v=>v??""));
            }
            headers=Array.ConvertAll(columns,v=>v??"");
            rows=list.ToArray();
            sortColumn=-1;
            table.Rows.Clear();
            table.Columns.Clear();
            for(int i=0;i<headers.Length;i++){
                int id=table.Columns.Add("col"+i,headers[i]);
                table.Columns[id].SortMode=DataGridViewColumnSortMode.Programmatic;
            }
            RefreshResults();
        }
        private void Validate(int column){
            if(column<0 || column>=headers.Length)throw new ArgumentOutOfRangeException("column");
        }
        public void SortBy(int column,bool reverse){
            Validate(column);
            sortColumn=column;descending=reverse;
            RefreshResults();
        }
        private static bool Number(string value,out decimal amount){
            return decimal.TryParse(value,NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out amount);
        }
        private void RefreshResults(){
            string term=activeFilter.Trim();
            matches=Enumerable.Range(0,rows.Length).Where(i=>term.Length==0 ||
                Array.Exists(rows[i],v=>v.IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0)).ToArray();
            if(sortColumn>=0){
                var keys=new decimal[rows.Length];
                bool numeric=Array.TrueForAll(matches,i=>Number(rows[i][sortColumn],out keys[i]));
                Array.Sort(matches,(a,b)=>{
                    int cmp=numeric?keys[a].CompareTo(keys[b]):StringComparer.OrdinalIgnoreCase.Compare(rows[a][sortColumn],rows[b][sortColumn]);
                    return cmp==0?a.CompareTo(b):descending?-cmp:cmp;
                });
            }
            refreshing=true;
            try{
                pager.PageCount=matches.Length==0?1:(matches.Length-1)/pageSize+1;
                pager.PageIndex=0;
            }finally{refreshing=false;}
            RenderPage();
            ResultsChanged(this,EventArgs.Empty);
        }
        private void RenderPage(){
            table.SuspendLayout();
            try{
                table.Rows.Clear();
                int start=pager.PageIndex*pageSize;
                for(int i=start;i<Math.Min(matches.Length,start+pageSize);i++)
                    table.Rows.Add(Array.ConvertAll(rows[matches[i]],v=>(object)v));
                foreach(DataGridViewColumn column in table.Columns)
                    column.HeaderCell.SortGlyphDirection=column.Index!=sortColumn?SortOrder.None:
                        descending?SortOrder.Descending:SortOrder.Ascending;
                tally.Text=matches.Length.ToString("N0")+" rows";
            }finally{table.ResumeLayout();}
        }
        public IEnumerable<string[]> MatchingRows(){
            var snapshot=rows;
            return matches.Select(i=>(string[])snapshot[i].Clone());
        }
        public Dictionary<string,decimal> TotalsBy(int groupColumn,int valueColumn){
            Validate(groupColumn);Validate(valueColumn);
            var totals=new Dictionary<string,decimal>(StringComparer.Ordinal);
            foreach(int i in matches){
                string key=rows[i][groupColumn];
                decimal n,current;
                if(!Number(rows[i][valueColumn],out n))throw new FormatException("Expected a decimal with a dot at source row "+(i+1));
                totals.TryGetValue(key,out current);
                totals[key]=current+n;
            }
            return totals;
        }
        // Quote every field, escape quotes and neutralize spreadsheet formulas.
        private static string Cell(string value){
            string trimmed=value.TrimStart();
            decimal n;
            if(trimmed.Length>0 && "=+-@".IndexOf(trimmed[0])>=0 && !Number(value,out n))value="'"+value;
            return "\""+value.Replace("\"","\"\"")+"\"";
        }
        public void WriteCsv(TextWriter writer){
            if(writer==null)throw new ArgumentNullException("writer");
            writer.WriteLine(String.Join(",",Array.ConvertAll(headers,Cell)));
            foreach(int i in matches)writer.WriteLine(String.Join(",",Array.ConvertAll(rows[i],Cell)));
        }
    }

    public class SxCalendar : MonthCalendar {
        public SxCalendar(){
            MaxSelectionCount=31;
            ShowWeekNumbers=true;
            FirstDayOfWeek=Day.Monday;
            TitleBackColor=Ink.Accent;
            TitleForeColor=Color.White;
        }
        public void HighlightDates(IEnumerable<DateTime> dates){
            BoldedDates=dates.Select(d=>d.Date).Distinct().ToArray();
            UpdateBoldedDates();
        }
    }

    public class SxMask : MaskedTextBox {
        public SxMask(){
            BorderStyle=BorderStyle.FixedSingle;
            Mask="00/00/0000";
            ResetOnSpace=true;
            TextMaskFormat=MaskFormat.ExcludePromptAndLiterals;
            HidePromptOnLeave=true;
            Size=new Size(160,24);
        }
        public bool TryReadDate(out DateTime value){
            value=DateTime.MinValue;
            return MaskCompleted && DateTime.TryParseExact(Text,"ddMMyyyy",CultureInfo.InvariantCulture,DateTimeStyles.None,out value);
        }
    }
    public class SxChoice : RadioButton {
        public SxChoice(){
            Appearance=Appearance.Button;
            TextAlign=ContentAlignment.MiddleCenter;
            FlatStyle=FlatStyle.Flat;
            FlatAppearance.BorderSize=1;
            FlatAppearance.BorderColor=Ink.Line;
            FlatAppearance.CheckedBackColor=Ink.Mix(Color.White,Ink.Accent,.14);
            ForeColor=Ink.Accent;
            BackColor=Color.White;
            Cursor=Cursors.Hand;
            Size=new Size(126,34);
        }
        protected override void OnForeColorChanged(EventArgs e){
            base.OnForeColorChanged(e);
            FlatAppearance.CheckedBackColor=Ink.Mix(Color.White,ForeColor,.14);
        }
    }
    public class SxInspector : PropertyGrid {
        public SxInspector(){
            PropertySort=PropertySort.CategorizedAlphabetical;
            HelpVisible=true;
            ToolbarVisible=true;
            LineColor=Ink.Line;
            ViewForeColor=Ink.Dark;
            Size=new Size(300,310);
        }
        public void Inspect(params object[] selected){
            SelectedObjects=selected;
            Refresh();
        }
    }

    public class SxBanner : Control {
        public SxBanner(){DoubleBuffered=true;ResizeRedraw=true;ForeColor=Ink.Accent;BackColor=Ink.Dark;TabStop=false;Size=new Size(320,56);}
        protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
        protected override void OnPaint(PaintEventArgs e){
            if(Width<=0 || Height<=0)return;
            using(var brush=new LinearGradientBrush(ClientRectangle,BackColor,ForeColor,0f))
                e.Graphics.FillRectangle(brush,ClientRectangle);
            Ink.Label(this,e.Graphics,Text,Rectangle.Inflate(ClientRectangle,-16,0),Color.White,true);
        }
    }
    public class SxMarquee : SxIndicator {
        public SxMarquee(){Size=new Size(244,10);AccessibleRole=AccessibleRole.ProgressBar;}
        protected override void DrawFrame(Graphics g,float phase){
            Ink.Fill(g,ClientRectangle,Height/2,BackColor);
            float w=Width*.32f;
            float at=(float)(.5-.5*Math.Cos(phase*2*Math.PI));
            Ink.Fill(g,new RectangleF((Width-w)*at,0,w,Height),Height/2,ForeColor);
        }
    }

    // Dual-thumb interval. Space selects the other thumb. Arrow keys adjust by one or ten.
    [DefaultEvent("RangeChanged")]
    public class SxRange : Control {
        private int lower=20,upper=80;
        private bool high;
        private readonly Tween lowSlide,highSlide;
        public event EventHandler RangeChanged=delegate {};
        public SxRange(){
            DoubleBuffered=true;
            ResizeRedraw=true;
            ForeColor=Ink.Accent;
            BackColor=Ink.Line;
            Size=new Size(240,44);
            AccessibleRole=AccessibleRole.Slider;
            lowSlide=new Tween(this);highSlide=new Tween(this);
            lowSlide.Move(.2);highSlide.Move(.8);
        }
        [DefaultValue(true),Category("SXCLAW")]
        public bool Motion {
            get{return lowSlide.Motion;}
            set{lowSlide.Motion=highSlide.Motion=value;if(!value){lowSlide.Finish();highSlide.Finish();}}
        }
        [DefaultValue(20),Category("SXCLAW")]
        public int Lower {get{return lower;}set{SetRange(Math.Min(value,upper),upper);}}
        [DefaultValue(80),Category("SXCLAW")]
        public int Upper {get{return upper;}set{SetRange(lower,Math.Max(value,lower));}}
        public void SetRange(int start,int end){
            int a=Math.Max(0,Math.Min(start,100)),b=Math.Max(0,Math.Min(end,100));
            if(a>b)throw new ArgumentException("The start must be at or below the end.");
            if(a==lower && b==upper)return;
            lower=a;upper=b;
            lowSlide.Move(a*.01);highSlide.Move(b*.01);
            if(Capture){lowSlide.Finish();highSlide.Finish();}
            AccessibleDescription=lower+" to "+upper;
            RangeChanged(this,EventArgs.Empty);
        }
        private int At(int x){return (int)Math.Round((x-10)*100.0/Math.Max(1,Width-20));}
        private void MoveThumb(int n){if(high)Upper=n;else Lower=n;}
        protected override void OnMouseDown(MouseEventArgs e){
            base.OnMouseDown(e);
            if(e.Button!=MouseButtons.Left)return;
            Focus();Capture=true;
            int n=At(e.X);
            high=lower==upper?n>=upper:Math.Abs(n-upper)<Math.Abs(n-lower);
            MoveThumb(n);Invalidate();
        }
        protected override void OnMouseMove(MouseEventArgs e){
            base.OnMouseMove(e);
            if(Capture && e.Button==MouseButtons.Left)MoveThumb(At(e.X));
        }
        protected override bool IsInputKey(Keys key){
            return (key&Keys.KeyCode)==Keys.Left || (key&Keys.KeyCode)==Keys.Right || base.IsInputKey(key);
        }
        protected override void OnKeyDown(KeyEventArgs e){
            base.OnKeyDown(e);
            if(e.Handled)return;
            int step=e.Shift?10:1,n=high?upper:lower;
            switch(e.KeyCode){
                case Keys.Space:high=!high;Invalidate();break;
                case Keys.Left:MoveThumb(n-step);break;
                case Keys.Right:MoveThumb(n+step);break;
                case Keys.Home:MoveThumb(0);break;
                case Keys.End:MoveThumb(100);break;
                default:return;
            }
            e.Handled=true;
        }
        protected override void OnPaint(PaintEventArgs e){
            Ink.Background(this,e.Graphics);
            float y=Height/2f;
            float a=10+(Width-20)*(float)lowSlide.Current,b=10+(Width-20)*(float)highSlide.Current;
            Color active=Enabled?ForeColor:SystemColors.GrayText;
            Ink.Fill(e.Graphics,new RectangleF(10,y-3,Width-20,6),3,BackColor);
            Ink.Fill(e.Graphics,new RectangleF(a,y-3,b-a,6),3,active);
            foreach(float x in new[]{a,b}){
                Ink.Fill(e.Graphics,new RectangleF(x-9,y-9,18,18),9,active);
                if(!Focused || (high?b:a)!=x)Ink.Fill(e.Graphics,new RectangleF(x-5,y-5,10,10),5,Color.White);
            }
            Ink.Focus(this,e.Graphics);
        }
    }
    public class SxTimeline : SxGauge {
        public SxTimeline(){Size=new Size(200,128);Text="Request|Review|Approve|Ship";}
        protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
        protected override void DrawGauge(Graphics g,float amount,Color accent){
            string[] steps=Text.Split('|');
            int count=steps.Length;
            float dy=(float)Height/count;
            Ink.Fill(g,new RectangleF(11,dy/2,2,Height-dy),1,BackColor);
            Ink.Fill(g,new RectangleF(11,dy/2,2,(Height-dy)*amount),1,accent);
            for(int i=0;i<count;i++){
                bool done=i<=amount*(count-1);
                Ink.Fill(g,new RectangleF(6,(i+.5f)*dy-6,12,12),6,done?accent:BackColor);
                Ink.Label(this,g,steps[i],new Rectangle(26,(int)(i*dy),Width-28,(int)dy),done?accent:Ink.Dark,true);
            }
        }
    }
}

namespace SXCLAW.UI {
    using System.Collections.Generic;
    using System.Linq;
    using System.Globalization;
    using System.Text;
    using System.IO;

#if NET5_0_OR_GREATER || SXCLAW_XLSX
    using System.IO.Compression;
#endif
    // A bounded decimal worksheet. No script host, external links or expression execution.
    internal sealed class SheetMath {
        private readonly string input;
        private readonly Func<int,decimal> resolve;
        private int pos;
        internal SheetMath(string text, Func<int,decimal> lookup) {
            input=text.ToUpperInvariant();resolve=lookup;
        }
        private bool Eat(char c) {
            while(pos<input.Length && char.IsWhiteSpace(input[pos]))pos++;
            if(pos>=input.Length || input[pos]!=c)return false;
            pos++;return true;
        }
        private void Require(char c) { if(!Eat(c))throw new FormatException("#ERROR!"); }
        private int Reference() {
            Eat(' ');
            int c=pos<input.Length?input[pos++]-'A':-1;
            int r=0;
            while(pos<input.Length && input[pos]>='0' && input[pos]<='9'){
                r=r*10+input[pos++]-'0';
                if(r>100)throw new FormatException("#REF!");
            }
            if(c<0||c>=26||r==0)throw new FormatException("#REF!");
            return (r-1)*26+c;
        }
        internal static int Address(string name) {
            var math=new SheetMath(name,i=>0);
            int n=math.Reference();
            if(math.pos!=name.Length)throw new FormatException("#REF!");
            return n;
        }
        private decimal Primary(int depth){
            if(depth>40)throw new FormatException("#LIMIT!");
            if(Eat('-'))return -Primary(depth+1);
            if(Eat('+'))return Primary(depth+1);
            if(Eat('(')){var v=Expression(depth+1);Require(')');return v;}
            if(pos>=input.Length)throw new FormatException("#ERROR!");
            int start=pos;
            if(input[pos]>='A'&&input[pos]<='Z'){
                while(pos<input.Length&&input[pos]>='A'&&input[pos]<='Z')pos++;
                if(pos-start==1){pos=start;return resolve(Reference());}
                string op=input.Substring(start,pos-start);
                if(op!="SUM"&&op!="MIN"&&op!="MAX"&&op!="AVERAGE")throw new FormatException("#NAME?");
                Require('(');int a=Reference();Require(':');int b=Reference();Require(')');
                decimal result=0;int count=0;
                for(int y=Math.Min(a/26,b/26);y<=Math.Max(a/26,b/26);y++)
                    for(int x=Math.Min(a%26,b%26);x<=Math.Max(a%26,b%26);x++){
                        decimal v=resolve(y*26+x);
                        result=op=="MIN"?(count==0?v:Math.Min(result,v)):op=="MAX"?(count==0?v:Math.Max(result,v)):result+v;
                        count++;
                    }
                return op=="AVERAGE"?result/count:result;
            }
            while(pos<input.Length && (char.IsDigit(input[pos])||input[pos]=='.'))pos++;
            decimal value;
            if(!decimal.TryParse(input.Substring(start,pos-start),NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out value))throw new FormatException("#VALUE!");
            return value;
        }
        private decimal Product(int d) {
            decimal v=Primary(d);
            while(true){if(Eat('*'))v*=Primary(d);else if(Eat('/'))v/=Primary(d);else return v;}
        }
        private decimal Expression(int d) {
            decimal v=Product(d);
            while(true){if(Eat('+'))v+=Product(d);else if(Eat('-'))v-=Product(d);else return v;}
        }
        internal decimal Evaluate(){
            decimal v=Expression(0);
            if(pos!=input.Length)throw new FormatException("#ERROR!");
            return v;
        }
    }

    public class SxSheet : UserControl {
        private readonly SxGrid cells=new SxGrid{Dock=DockStyle.Fill,AllowUserToDeleteRows=false,RowHeadersVisible=true,
            AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.None,SelectionMode=DataGridViewSelectionMode.CellSelect,MultiSelect=false};
        private readonly TextBox bar=new TextBox{Dock=DockStyle.Top,AccessibleName="Cell value or formula",MaxLength=512};
        private readonly string[] raw=Enumerable.Repeat("",2600).ToArray();
        private readonly Dictionary<int,decimal> cache=new Dictionary<int,decimal>();
        private readonly HashSet<int> pending=new HashSet<int>();
        private readonly Dictionary<int,string> errors=new Dictionary<int,string>();
        private int budget;
        public SxSheet(){
            Size=new Size(560,280);Controls.Add(cells);Controls.Add(bar);
            for(char c='A';c<='Z';c++){
                int col=cells.Columns.Add(c.ToString(),c.ToString());
                cells.Columns[col].SortMode=DataGridViewColumnSortMode.NotSortable;
                ((DataGridViewTextBoxColumn)cells.Columns[col]).MaxInputLength=512;
            }
            cells.Rows.Add(100);
            for(int r=0;r<100;r++)cells.Rows[r].HeaderCell.Value=(r+1).ToString();
            cells.CellEnter+=(s,e)=>bar.Text=raw[e.RowIndex*26+e.ColumnIndex];
            cells.CellBeginEdit+=(s,e)=>cells[e.ColumnIndex,e.RowIndex].Value=raw[e.RowIndex*26+e.ColumnIndex];
            cells.CellEndEdit+=(s,e)=>Set(e.RowIndex*26+e.ColumnIndex,Convert.ToString(cells[e.ColumnIndex,e.RowIndex].Value)??"");
            bar.KeyDown+=(s,e)=>{
                if(cells.CurrentCell==null)return;
                int i=cells.CurrentCell.RowIndex*26+cells.CurrentCell.ColumnIndex;
                if(e.KeyCode==Keys.Enter){Set(i,bar.Text);cells.Focus();e.SuppressKeyPress=true;}
                if(e.KeyCode==Keys.Escape){bar.Text=raw[i];e.SuppressKeyPress=true;}
            };
        }
        public void SetCell(string address,string value){Set(SheetMath.Address(address),value);}
        public string Formula(string address){return raw[SheetMath.Address(address)];}
        public string Display(string address){
            int i=SheetMath.Address(address);return Convert.ToString(cells[i%26,i/26].Value)??"";
        }
        private void Set(int index,string value){
            if(value==null||value.Length>512)throw new ArgumentException("Enter up to 512 characters.");
            raw[index]=value;
            Recalculate(index);
        }
        private void Recalculate(int index){
            cache.Clear();errors.Clear();budget=150000;
            for(int i=0;i<raw.Length;i++){
                if(index>=0&&i!=index&&!raw[i].StartsWith("=",StringComparison.Ordinal))continue;
                string text=raw[i];
                if(text.StartsWith("=",StringComparison.Ordinal)){
                    try{text=Read(i).ToString("G29",CultureInfo.InvariantCulture);}
                    catch(FormatException e){text=e.Message;}
                }
                cells[i%26,i/26].Value=text;
            }
            if(cells.CurrentCell!=null)bar.Text=raw[cells.CurrentCell.RowIndex*26+cells.CurrentCell.ColumnIndex];
        }
#if NET5_0_OR_GREATER || SXCLAW_XLSX
        private const string SheetNs="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        private const string RelNs="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        private const string PackageNs="http://schemas.openxmlformats.org/package/2006/relationships";
        private static void Part(ZipArchive archive,string path,string xml){
            using(var stream=archive.CreateEntry(path).Open())
            using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(xml);
        }
        // Export a single sheet. Only formulas evaluated by SheetMath are emitted as formulas.
        public void WriteXlsx(Stream destination){
            if(!cells.EndEdit())throw new InvalidOperationException("Finish the current edit first.");
            var xml=new StringBuilder("<worksheet xmlns=\""+SheetNs+"\"><sheetData>");
            for(int row=0;row<100;row++){
                xml.Append("<row r=\"").Append(row+1).Append("\">");
                for(int col=0;col<26;col++){
                    int i=row*26+col;
                    string value=raw[i];
                    if(value.Length==0)continue;
                    string address=((char)('A'+col)).ToString()+(row+1);
                    xml.Append("<c r=\"").Append(address).Append("\"");
                    string escaped=System.Security.SecurityElement.Escape(System.Xml.XmlConvert.VerifyXmlChars(value))??"";
                    decimal number;
                    if(value[0]=='='&&cache.TryGetValue(i,out number)){
                        xml.Append("><f>").Append(escaped.Substring(1)).Append("</f><v>").Append(number.ToString(CultureInfo.InvariantCulture)).Append("</v>");
                    }else if(value[0]=='='){
                        throw new InvalidDataException("Resolve the formula error at "+address+" before exporting.");
                    }else if(decimal.TryParse(value,NumberStyles.Float,CultureInfo.InvariantCulture,out number)
                        && number.ToString(CultureInfo.InvariantCulture)==value && value.Length<=15){
                        xml.Append("><v>").Append(value).Append("</v>");
                    }else{
                        xml.Append(" t=\"inlineStr\"><is><t xml:space=\"preserve\">").Append(escaped).Append("</t></is>");
                    }
                    xml.Append("</c>");
                }
                xml.Append("</row>");
            }
            xml.Append("</sheetData></worksheet>");
            using(var book=new ZipArchive(destination,ZipArchiveMode.Create,true)){
                Part(book,"[Content_Types].xml","<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>");
                Part(book,"_rels/.rels","<Relationships xmlns=\""+PackageNs+"\"><Relationship Id=\"rId1\" Type=\""+RelNs+"/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");
                Part(book,"xl/workbook.xml","<workbook xmlns=\""+SheetNs+"\" xmlns:r=\""+RelNs+"\"><sheets><sheet name=\"Forecast\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>");
                Part(book,"xl/_rels/workbook.xml.rels","<Relationships xmlns=\""+PackageNs+"\"><Relationship Id=\"rId1\" Type=\""+RelNs+"/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>");
                Part(book,"xl/worksheets/sheet1.xml",xml.ToString());
            }
        }
        private static System.Xml.XmlDocument ReadPart(ZipArchive book,string name){
            var entry=book.GetEntry(name);
            if(entry==null||entry.Length>8388608)throw new InvalidDataException("Missing or oversized worksheet part.");
            var settings=new System.Xml.XmlReaderSettings{DtdProcessing=System.Xml.DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=8388608};
            var doc=new System.Xml.XmlDocument{XmlResolver=null};
            using(var stream=entry.Open())
            using(var reader=System.Xml.XmlReader.Create(stream,settings)){
                while(reader.Read()){
                    if(reader.Depth>32)throw new InvalidDataException("Unexpected workbook nesting.");
                }
            }
            using(var stream=entry.Open())
            using(var reader=System.Xml.XmlReader.Create(stream,settings))doc.Load(reader);
            return doc;
        }
        private static string TextOf(System.Xml.XmlElement cell,string field){
            var item=cell[field,SheetNs];return item==null?"":item.InnerText;
        }
        public void ReadXlsx(Stream source){
            if(!source.CanSeek || source.Length>16777216)throw new InvalidDataException("Select an XLSX file up to 16 MB.");
            var next=Enumerable.Repeat("",raw.Length).ToArray();
            var seen=new HashSet<int>();
            using(var book=new ZipArchive(source,ZipArchiveMode.Read,true)){
                if(book.Entries.Count>128 || book.Entries.Any(e=>e.FullName.EndsWith(".bin",StringComparison.OrdinalIgnoreCase)))
                    throw new InvalidDataException("Use a small workbook without macros or embedded objects.");
                var wb=ReadPart(book,"xl/workbook.xml").GetElementsByTagName("sheet",SheetNs);
                if(wb.Count!=1)throw new InvalidDataException("Select a single-sheet workbook.");
                string id=wb.Cast<System.Xml.XmlElement>().Single().GetAttribute("id",RelNs);
                var rel=ReadPart(book,"xl/_rels/workbook.xml.rels").GetElementsByTagName("Relationship",PackageNs)
                    .Cast<System.Xml.XmlElement>().SingleOrDefault(x=>x.GetAttribute("Id")==id);
                if(id==""||rel==null||rel.GetAttribute("Type")!=RelNs+"/worksheet"||rel.GetAttribute("TargetMode")=="External")
                    throw new InvalidDataException("Expected an internal worksheet.");
                string target=rel.GetAttribute("Target");
                target=target.StartsWith("/",StringComparison.Ordinal)?target.Substring(1):"xl/"+target;
                if(!target.StartsWith("xl/worksheets/",StringComparison.Ordinal)||target.Contains(".."))throw new InvalidDataException("Invalid sheet location.");
                var shared=new List<string>();
                if(book.GetEntry("xl/sharedStrings.xml")!=null){
                    foreach(System.Xml.XmlElement s in ReadPart(book,"xl/sharedStrings.xml").GetElementsByTagName("si",SheetNs)){
                        if(shared.Count>=2600)throw new InvalidDataException("Too many shared strings.");
                        shared.Add(s.InnerText);
                    }
                }
                foreach(System.Xml.XmlElement cell in ReadPart(book,target).GetElementsByTagName("c",SheetNs)){
                    int i=SheetMath.Address(cell.GetAttribute("r"));
                    if(!seen.Add(i))throw new InvalidDataException("Duplicate cell.");
                    string kind=cell.GetAttribute("t");
                    var formula=cell["f",SheetNs];
                    string text=TextOf(cell,"v");
                    if(formula!=null){
                        if(formula.HasAttributes || formula.InnerText.Length==0)throw new InvalidDataException("Shared or array formulas are unsupported.");
                        text="="+formula.InnerText;
                    }else{
                        if(kind=="s"){
                            int index;
                            if(!int.TryParse(text,out index)||index<0||index>=shared.Count)throw new InvalidDataException("Invalid shared string.");
                            text=shared[index];
                        }else if(kind=="inlineStr")text=TextOf(cell,"is");
                        else if(kind!="n"&&kind!=""&&kind!="str")throw new InvalidDataException("Only numbers, plain text and simple formulas are supported.");
                        if(text.StartsWith("=",StringComparison.Ordinal))throw new InvalidDataException("Literal text beginning with = cannot be imported as a formula.");
                    }
                    if(text.Length>512)throw new InvalidDataException("A cell exceeds 512 characters.");
                    next[i]=text;
                }
            }
            cells.CancelEdit();
            Array.Copy(next,raw,next.Length);
            Recalculate(-1);
        }
#endif
        private decimal Read(int i){
            decimal v;
            if(--budget<0 || pending.Count>64)throw new FormatException("#LIMIT!");
            if(cache.TryGetValue(i,out v))return v;
            if(errors.ContainsKey(i))throw new FormatException(errors[i]);
            if(!pending.Add(i))throw new FormatException("#CYCLE!");
            try{
                string t=raw[i];
                if(t.Length==0)v=0;
                else if(t[0]=='=')v=new SheetMath(t.Substring(1),Read).Evaluate();
                else if(!decimal.TryParse(t,NumberStyles.Float,CultureInfo.InvariantCulture,out v))throw new FormatException("#VALUE!");
                cache[i]=v;return v;
            }catch(DivideByZeroException){throw new FormatException(errors[i]="#DIV/0!");}
            catch(OverflowException){throw new FormatException(errors[i]="#NUM!");}
            catch(FormatException e){errors[i]=e.Message;throw;}
            finally{pending.Remove(i);}
        }
    }

    public class SxPivot : UserControl {
        private readonly SxReportGrid grid=new SxReportGrid{Dock=DockStyle.Fill};
        private readonly ComboBox mode=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Width=108,AccessibleName="Aggregation"};
        private readonly Button swap=new Button{Text="Swap axes",AutoSize=true};
        private readonly Label summary=new Label{AutoSize=true,Padding=new Padding(5,6,0,0)};
        private readonly List<Tuple<string,string,decimal>> data=new List<Tuple<string,string,decimal>>();
        private bool flip;
        public SxPivot(){
            Size=new Size(580,320);
            var toolbar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=36,AutoScroll=true,WrapContents=false};
            toolbar.Controls.AddRange(new Control[]{mode,swap,summary});
            Controls.Add(grid);Controls.Add(toolbar);
            mode.Items.AddRange(new object[]{"Sum","Count","Average","Min","Max"});mode.SelectedIndex=0;
            mode.SelectedIndexChanged+=delegate{Render();};swap.Click+=delegate{SwapAxes();};
        }
        [Browsable(false)] public SxReportGrid Results {get{return grid;}}
        [DefaultValue("Sum")] public string Aggregate{
            get{return mode.Text;}
            set{if(!mode.Items.Contains(value))throw new ArgumentException("Choose Sum, Count, Average, Min or Max.");mode.SelectedItem=value;}
        }
        public void SwapAxes(){flip=!flip;Render();}
        public void SetRows(IEnumerable<Tuple<string,string,decimal>> source){
            var items=source.ToList();
            if(items.Any(x=>x==null||x.Item1==null||x.Item2==null))throw new ArgumentException("Specify both keys.");
            if(items.Select(x=>x.Item2).Distinct().Take(127).Count()>126)throw new ArgumentException("Limit columns to 126 distinct keys.");
            data.Clear();data.AddRange(items);flip=false;
            swap.Enabled=data.Select(x=>x.Item1).Distinct().Take(127).Count()<127;Render();
        }
        private string Total(IEnumerable<Tuple<string,string,decimal>> items){
            if(!items.Any())return "";
            try{
                decimal n=mode.Text=="Count"?items.Count():mode.Text=="Average"?items.Average(x=>x.Item3):
                    mode.Text=="Min"?items.Min(x=>x.Item3):mode.Text=="Max"?items.Max(x=>x.Item3):items.Sum(x=>x.Item3);
                return n.ToString("G29",CultureInfo.InvariantCulture);
            }catch(OverflowException){return "#NUM!";}
        }
        private void Render(){
            if(flip&&!swap.Enabled){flip=false;throw new InvalidOperationException("Too many distinct keys for columns.");}
            Func<Tuple<string,string,decimal>,string> column=x=>flip?x.Item1:x.Item2;
            var keys=data.Select(column).Distinct().OrderBy(k=>k,StringComparer.Ordinal).ToArray();
            var rows=new List<string[]>();
            foreach(var group in data.GroupBy(x=>flip?x.Item2:x.Item1).OrderBy(g=>g.Key,StringComparer.Ordinal)){
                var lookup=group.ToLookup(column);
                rows.Add(new[]{group.Key}.Concat(keys.Select(k=>Total(lookup[k]))).Concat(new[]{Total(group)}).ToArray());
            }
            grid.SetRows(new[]{"Group"}.Concat(keys).Concat(new[]{"Overall"}).ToArray(),rows);
            summary.Text=data.Count.ToString("N0")+" records   ·   Overall "+Total(data);
        }
    }

    public class SxScheduler : UserControl {
        private readonly MonthCalendar calendar=new MonthCalendar{MaxSelectionCount=1,Dock=DockStyle.Left};
        private readonly ListBox list=new ListBox{Dock=DockStyle.Fill,AccessibleName="Appointments",HorizontalScrollbar=true};
        private readonly SortedDictionary<DateTime,Tuple<DateTime,string>> appointments=new SortedDictionary<DateTime,Tuple<DateTime,string>>();
        private readonly List<DateTime> shown=new List<DateTime>();
        private readonly Button edit=new Button{Text="Edit"}, remove=new Button{Text="Remove"};
        public event EventHandler ScheduleChanged=delegate{};
        public SxScheduler(){
            Size=new Size(560,240);
            var pane=new Panel{Dock=DockStyle.Fill,Padding=new Padding(8)};
            var actions=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=35,AutoScroll=true,WrapContents=false};
            var add=new Button{Text="New"};
            actions.Controls.AddRange(new Control[]{add,edit,remove});
            pane.Controls.Add(list);pane.Controls.Add(actions);Controls.Add(pane);Controls.Add(calendar);
            calendar.DateChanged+=delegate{RenderDay();};
            list.SelectedIndexChanged+=delegate{edit.Enabled=remove.Enabled=list.SelectedIndex>=0;};
            add.Click+=delegate{Change(false);};edit.Click+=delegate{Change(true);};
            list.DoubleClick+=delegate{if(edit.Enabled)Change(true);};
            remove.Click+=delegate{
                if(list.SelectedIndex>=0 && MessageBox.Show(this,"Remove this appointment?","Schedule",MessageBoxButtons.YesNo)==DialogResult.Yes)
                    Cancel(shown[list.SelectedIndex]);
            };
            RenderDay();
        }
        [Browsable(false)] public int AppointmentCount {get{return appointments.Count;}}
        public void Book(DateTime start,DateTime finish,string name){SaveEntry(start,finish,name,null);}
        public void Reschedule(DateTime original,DateTime start,DateTime finish,string name){
            if(!appointments.ContainsKey(original))throw new ArgumentException("Select an existing appointment.");
            SaveEntry(start,finish,name,original);
        }
        private readonly Dictionary<DateTime,Guid> eventIds=new Dictionary<DateTime,Guid>();
        // Materialize occurrences so that moving or cancelling one is independent of the others.
        public void BookSeries(DateTime start,DateTime finish,string title,int everyDays,int count){
            if(count<1||count>366||everyDays<1||everyDays>365)
                throw new ArgumentException("Use 1 to 366 occurrences and an interval of 1 to 365 days.");
            for(int i=0;i<count;i++)CheckEntry(start.AddDays(i*everyDays),finish.AddDays(i*everyDays),title,null);
            for(int i=0;i<count;i++){
                DateTime key=start.AddDays(i*everyDays);
                appointments.Add(key,Tuple.Create(finish.AddDays(i*everyDays),title.Trim()));
                eventIds.Add(key,Guid.NewGuid());
            }
            calendar.SetDate(start);UpdateDates();
        }
        private static void CalendarLine(StringBuilder output,string line){
            int bytes=0;
            for(int i=0;i<line.Length;){
                int n=char.IsSurrogatePair(line,i)?2:1;
                int size=Encoding.UTF8.GetByteCount(line.Substring(i,n));
                if(bytes+size>75){output.Append("\r\n ");bytes=1;}
                output.Append(line,i,n);bytes+=size;i+=n;
            }
            output.Append("\r\n");
        }
        public string ToICalendar(){
            var result=new StringBuilder("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//SXCLAW//Scheduler//EN\r\n");
            const string stamp="yyyyMMdd'T'HHmmss";
            foreach(var appt in appointments){
                result.Append("BEGIN:VEVENT\r\nUID:").Append(eventIds[appt.Key].ToString("N")).Append("@sxclaw.local\r\n");
                CalendarLine(result,"DTSTAMP:"+DateTime.UtcNow.ToString(stamp,CultureInfo.InvariantCulture)+"Z");
                CalendarLine(result,"DTSTART:"+appt.Key.ToString(stamp,CultureInfo.InvariantCulture));
                CalendarLine(result,"DTEND:"+appt.Value.Item1.ToString(stamp,CultureInfo.InvariantCulture));
                CalendarLine(result,"SUMMARY:"+appt.Value.Item2.Replace("\\","\\\\").Replace(";","\\;").Replace(",","\\,")
                    .Replace("\r\n","\n").Replace("\r","\n").Replace("\n","\\n"));
                result.Append("END:VEVENT\r\n");
            }
            return result.Append("END:VCALENDAR\r\n").ToString();
        }
        private void CheckEntry(DateTime start,DateTime finish,string name,DateTime? original){
            if(string.IsNullOrWhiteSpace(name)||name.Length>120||finish<=start||finish.Date!=start.Date||
                start.Date<calendar.MinDate.Date||start.Date>calendar.MaxDate.Date)
                throw new ArgumentException("Enter a title and a valid time range within one day.");
            if(appointments.Any(a=>a.Key!=original && a.Key<finish && a.Value.Item1>start))
                throw new ArgumentException("This time overlaps another appointment.");
        }
        private void SaveEntry(DateTime start,DateTime finish,string name,DateTime? original){
            CheckEntry(start,finish,name,original);
            Guid uid=original.HasValue?eventIds[original.Value]:Guid.NewGuid();
            if(original.HasValue){appointments.Remove(original.Value);eventIds.Remove(original.Value);}
            eventIds.Add(start,uid);
            appointments.Add(start,Tuple.Create(finish,name.Trim()));
            calendar.SetDate(start);UpdateDates();
        }
        public bool Cancel(DateTime start){
            if(!appointments.Remove(start))return false;
            eventIds.Remove(start);
            UpdateDates();return true;
        }
        public IEnumerable<Tuple<DateTime,DateTime,string>> Entries(){
            return appointments.Select(p=>Tuple.Create(p.Key,p.Value.Item1,p.Value.Item2)).ToArray();
        }
        private void UpdateDates(){
            calendar.BoldedDates=appointments.Keys.Select(x=>x.Date).Distinct().ToArray();
            calendar.UpdateBoldedDates();RenderDay();ScheduleChanged(this,EventArgs.Empty);
        }
        private void RenderDay(){
            list.Items.Clear();shown.Clear();edit.Enabled=remove.Enabled=false;
            foreach(var item in appointments.Where(x=>x.Key.Date==calendar.SelectionStart.Date)){
                shown.Add(item.Key);
                list.Items.Add(item.Key.ToString("HH:mm")+" – "+item.Value.Item1.ToString("HH:mm")+"   "+item.Value.Item2);
            }
        }
        private void Change(bool editing){
            var from=editing?shown[list.SelectedIndex]:calendar.SelectionStart.Date.AddHours(9);
            var to=editing?appointments[from].Item1:from.AddMinutes(30);
            using(var dlg=new Form{Text="Appointment",ClientSize=new Size(360,editing?160:206),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
                var title=new TextBox{Text=editing?appointments[from].Item2:"",MaxLength=120,AccessibleName="Title",Bounds=new Rectangle(14,15,330,30)};
                var day=new DateTimePicker{Value=from,Format=DateTimePickerFormat.Short,AccessibleName="Date",Bounds=new Rectangle(14,55,120,30)};
                var start=new DateTimePicker{Value=from,Format=DateTimePickerFormat.Custom,CustomFormat="HH:mm",ShowUpDown=true,AccessibleName="Start",Bounds=new Rectangle(145,55,90,30)};
                var end=new DateTimePicker{Value=to,Format=start.Format,CustomFormat=start.CustomFormat,ShowUpDown=true,AccessibleName="End",Bounds=new Rectangle(250,55,90,30)};
                var repeat=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Repeat",Bounds=new Rectangle(14,100,120,30)};
                repeat.Items.AddRange(new[]{"Once","Daily","Weekly"});repeat.SelectedIndex=0;
                var count=new NumericUpDown{Minimum=2,Maximum=366,Value=4,Enabled=false,AccessibleName="Occurrences",Bounds=new Rectangle(145,100,70,30)};
                repeat.SelectedIndexChanged+=delegate{count.Enabled=repeat.SelectedIndex!=0;};
                if(!editing)dlg.Controls.AddRange(new Control[]{repeat,count,new Label{Text="occurrences",AutoSize=true,Location=new Point(225,104)}});
                var save=new Button{Text="Save",Bounds=new Rectangle(244,editing?102:148,100,34)};
                save.Click+=delegate{
                    try{
                        DateTime a=day.Value.Date.AddHours(start.Value.Hour).AddMinutes(start.Value.Minute);
                        DateTime b=day.Value.Date.AddHours(end.Value.Hour).AddMinutes(end.Value.Minute);
                        if(!editing && repeat.SelectedIndex>0)BookSeries(a,b,title.Text,repeat.SelectedIndex==1?1:7,(int)count.Value);
                        else SaveEntry(a,b,title.Text,editing?(DateTime?)from:null);
                        dlg.DialogResult=DialogResult.OK;
                    } catch(ArgumentException error){MessageBox.Show(dlg,error.Message);}
                };
                dlg.Controls.AddRange(new Control[]{title,day,start,end,save});dlg.AcceptButton=save;dlg.ShowDialog(this);
            }
        }
    }

    public class SxReportDesigner : UserControl {
        private readonly CheckedListBox fields=new CheckedListBox{Dock=DockStyle.Left,Width=150,CheckOnClick=true,AccessibleName="Visible fields"};
        private readonly TextBox heading=new TextBox{Text="Report",Width=145,AccessibleName="Report title"};
        private readonly SxReportGrid preview=new SxReportGrid{Dock=DockStyle.Fill};
        private string[][] rows=new string[0][];
        private string[] columns=new string[0];
        private readonly List<int> order=new List<int>();
        private bool changing;
        private readonly ComboBox groupField=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Group by",Width=128};
        private readonly ComboBox totalField=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Sum column",Width=128};
        public SxReportDesigner(){
            Size=new Size(640,340);
            var tools=new FlowLayoutPanel{Dock=DockStyle.Top,Height=42,AutoScroll=true,WrapContents=false};
            Button up=new Button{Text="Move up"},down=new Button{Text="Move down",Width=95},export=new Button{Text="Save HTML",Width=100};
            tools.Controls.AddRange(new Control[]{heading,up,down,export,groupField,totalField});
            Controls.Add(preview);Controls.Add(fields);Controls.Add(tools);
            fields.ItemCheck+=(s,e)=>{
                if(changing)return;
                if(e.NewValue!=CheckState.Checked && fields.CheckedItems.Count==1){e.NewValue=CheckState.Checked;return;}
                Render(e.Index,e.NewValue==CheckState.Checked);
            };
            up.Click+=delegate{MoveField(-1);};down.Click+=delegate{MoveField(1);};
            export.Click+=delegate{
                if(order.Count==0)return;
                using(var file=new SaveFileDialog{Filter="Web page|*.html",DefaultExt="html",OverwritePrompt=true}){
                    if(file.ShowDialog(this)!=DialogResult.OK)return;
                    try{File.WriteAllText(file.FileName,ToHtml(),new UTF8Encoding(false));}
                    catch(InvalidOperationException ex){MessageBox.Show(this,ex.Message);}
                    catch(IOException ex){MessageBox.Show(this,ex.Message);}catch(UnauthorizedAccessException ex){MessageBox.Show(this,ex.Message);}
                }
            };
        }
        [DefaultValue("Report")] public string ReportTitle{get{return heading.Text;}set{heading.Text=value;}}
        public void SetRows(string[] headers,IEnumerable<string[]> source){
            if(headers.Length<1||headers.Length>128)throw new ArgumentException("Use 1 to 128 columns.");
            var data=source.Select(row=>row.Length==headers.Length?(string[])row.Clone():new string[0]).ToArray();
            if(data.Any(x=>x.Length==0))throw new ArgumentException("Check column count.");
            columns=Array.ConvertAll(headers,h=>h??"");rows=data;
            groupField.Items.Clear();totalField.Items.Clear();
            groupField.Items.Add("No groups");totalField.Items.Add("No sum");
            foreach(var column in columns){groupField.Items.Add("By "+column);totalField.Items.Add("Sum "+column);}
            groupField.SelectedIndex=totalField.SelectedIndex=0;
            SetFields(Enumerable.Range(0,columns.Length).ToArray());
        }
        public void SetFields(params int[] selected){
            if(selected.Length==0||selected.Distinct().Count()!=selected.Length||selected.Any(i=>i<0||i>=columns.Length))
                throw new ArgumentException("Choose distinct source columns.");
            changing=true;
            try{
                fields.Items.Clear();order.Clear();order.AddRange(selected.Concat(Enumerable.Range(0,columns.Length).Except(selected)));
                foreach(int i in order)fields.Items.Add(columns[i],selected.Contains(i));
            }finally{changing=false;}
            Render(-1,false);
        }
        private void MoveField(int direction){
            int i=fields.SelectedIndex,j=i+direction;
            if(i<0||j<0||j>=order.Count)return;
            var selected=Selected(-1,false);int first=order[i];order[i]=order[j];order[j]=first;
            changing=true;
            try{
                foreach(int k in new[]{i,j}){fields.Items[k]=columns[order[k]];fields.SetItemChecked(k,selected.Contains(order[k]));}
                fields.SelectedIndex=j;
            }finally{changing=false;}
            Render(-1,false);
        }
        private int[] Selected(int index,bool next){
            return order.Where((col,i)=>i==index?next:fields.GetItemChecked(i)).ToArray();
        }
        private void Render(int index,bool next){
            var ids=Selected(index,next);
            preview.SetRows(ids.Select(i=>columns[i]).ToArray(),rows.Select(row=>ids.Select(i=>row[i]).ToArray()));
        }
        public void GroupBy(int group,int amount){
            if(group<0||amount<0||group>=columns.Length||amount>=columns.Length||group==amount)
                throw new ArgumentException("Choose a grouping field and a different numeric field.");
            groupField.SelectedIndex=group+1;totalField.SelectedIndex=amount+1;
        }
        private static void AppendRow(StringBuilder html,string[] row){
            html.Append("<tr>");
            foreach(string cell in row)html.Append("<td>").Append(System.Net.WebUtility.HtmlEncode(cell)).Append("</td>");
            html.Append("</tr>");
        }
        public string ToHtml(){
            if(order.Count==0)throw new InvalidOperationException("Add report data first.");
            var html=new StringBuilder("<!doctype html><html><head><meta charset=utf-8><title>");
            string title=System.Net.WebUtility.HtmlEncode(heading.Text);
            html.Append(title).Append("</title><style>body{font:14px system-ui;color:#1a202e;margin:4%}table{width:100%;border-collapse:collapse}th,td{padding:8px;text-align:left;border-bottom:1px solid #dde1e8}th{color:#3349bd}tr{break-inside:avoid}tr:nth-child(even){background:#f4f6fb}</style></head><body><h1>").Append(title).Append("</h1><table><thead><tr>");
            var ids=Selected(-1,false).ToArray();
            foreach(int i in ids)html.Append("<th>").Append(System.Net.WebUtility.HtmlEncode(columns[i])).Append("</th>");
            html.Append("</tr></thead><tbody>");
            int group=groupField.SelectedIndex-1,amount=totalField.SelectedIndex-1;
            if(group<0&&amount<0){
                foreach(var row in preview.MatchingRows())AppendRow(html,row);
            }else{
                int g=Array.IndexOf(ids,group),a=Array.IndexOf(ids,amount);
                if(g<0||a<0||g==a)throw new InvalidOperationException("Select two different visible fields for grouping and summing.");
                decimal total=0;
                try{
                    foreach(var section in preview.MatchingRows().GroupBy(row=>row[g])){
                        decimal subtotal=0;
                        foreach(var row in section){
                            decimal value;
                            if(!decimal.TryParse(row[a],NumberStyles.Number,CultureInfo.InvariantCulture,out value))
                                throw new InvalidOperationException("Check the numeric values in "+columns[amount]+".");
                            subtotal+=value;AppendRow(html,row);
                        }
                        total+=subtotal;
                        html.Append("<tr><th colspan=").Append(ids.Length).Append(">Subtotal &middot; ")
                            .Append(System.Net.WebUtility.HtmlEncode(section.Key)).Append(" &mdash; ")
                            .Append(subtotal.ToString(CultureInfo.InvariantCulture)).Append("</th></tr>");
                    }
                }catch(OverflowException){throw new InvalidOperationException("Report total is outside the supported decimal range.");}
                html.Append("<tr><th colspan=").Append(ids.Length).Append(">Grand total &mdash; ")
                    .Append(total.ToString(CultureInfo.InvariantCulture)).Append("</th></tr>");
            }
            return html.Append("</tbody></table></body></html>").ToString();
        }
    }

    public class SxGradientPanel : Panel {
        private readonly Timer clock=new Timer{Interval=16};
        private double phase;
        private bool hover,animate=true;
        public SxGradientPanel(){
            DoubleBuffered=true;ResizeRedraw=true;Size=new Size(300,160);BackColor=Ink.Dark;ForeColor=Ink.Accent;
            clock.Tick+=delegate{Advance();};
        }
        [DefaultValue(true)] public bool Motion {
            get{return animate;}
            set{animate=value;Advance();}
        }
        protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);hover=true;Advance();}
        protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);hover=false;Advance();}
        private void Advance(){
            double goal=hover?1:0;
            if(!animate||!ToolkitMotion.Enabled||Math.Abs(goal-phase)<.01){phase=goal;clock.Stop();}
            else{phase+=(goal-phase)*.23;clock.Start();}
            Invalidate();
        }
        protected override void OnPaintBackground(PaintEventArgs e){
            if(Width==0||Height==0)return;
            using(var brush=new LinearGradientBrush(ClientRectangle,BackColor,ForeColor,25f+(float)phase*40))
                e.Graphics.FillRectangle(brush,ClientRectangle);
        }
        protected override void Dispose(bool disposing){if(disposing)clock.Dispose();base.Dispose(disposing);}
    }

    public class SxColorPicker : Button {
        private Color selected=Ink.Accent;
        public event EventHandler ColorChanged=delegate{};
        public SxColorPicker(){
            Size=new Size(130,36);FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;Cursor=Cursors.Hand;RefreshColor();
        }
        [Category("SXCLAW"),DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public Color SelectedColor{
            get{return selected;}
            set{
                if(value.A!=255)throw new ArgumentException("Choose an opaque color.");
                if(value.ToArgb()==selected.ToArgb())return;
                selected=value;RefreshColor();ColorChanged(this,EventArgs.Empty);
            }
        }
        private static double Linear(int channel){
            double v=channel/255d;return v<=.04045?v/12.92:Math.Pow((v+.055)/1.055,2.4);
        }
        private void RefreshColor(){
            BackColor=selected;
            ForeColor=.2126*Linear(selected.R)+.7152*Linear(selected.G)+.0722*Linear(selected.B)>.179?Color.Black:Color.White;
            Text="#"+(selected.ToArgb()&0xffffff).ToString("X6");
        }
        protected override void OnClick(EventArgs e){
            using(var dialog=new ColorDialog{Color=selected,FullOpen=true})
                if(dialog.ShowDialog(this)==DialogResult.OK)SelectedColor=dialog.Color;
            base.OnClick(e);
        }
    }
}
