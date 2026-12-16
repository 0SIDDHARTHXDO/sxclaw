import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'
import {mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

test('free toolkit installs once, nests controls, edits values and builds working WinForms code',async({},info)=>{
  test.skip(process.platform!=='win32')
  const root=await mkdtemp(join(tmpdir(),'SX Order Desk '))
  const project=join(root,'Desk.csproj')
  const file=join(root,'Desk.Designer.cs')
  await writeFile(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0-windows</TargetFramework><UseWindowsForms>true</UseWindowsForms><OutputType>Exe</OutputType><Nullable>enable</Nullable><ImplicitUsings>enable</ImplicitUsings><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>')
  await writeFile(file,`using System;
using System.Windows.Forms;
public partial class Desk : Form {
    private void InitializeComponent() {
        this.ClientSize = new System.Drawing.Size(828, 572);
        this.ResumeLayout(false);
    }
}`)
  await writeFile(join(root,'Program.cs'),`using System;
using System.Windows.Forms;
public partial class Desk {
    // Dispatch only to controls in this test form, without moving the user's keyboard focus.
    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SendMessageW")]
    private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr key, IntPtr data);
    private static void Press(Control control, Keys key) {
        if (!control.CanSelect || !control.TabStop) throw new InvalidOperationException(control.Name);
        SendMessage(control.Handle, 0x100, (IntPtr)(int)key, (IntPtr)1);
        SendMessage(control.Handle, 0x101, (IntPtr)(int)key, (IntPtr)unchecked((int)0xC0000001));
    }
    public Desk(){InitializeComponent();}
    [STAThread] public static int Main(){
        var timer = System.Diagnostics.Stopwatch.StartNew();
        using(var form=new Desk()){
            form.Show();
            Application.DoEvents();
            double shown = timer.Elapsed.TotalMilliseconds;
            if(form.sxButton1.Parent!=form.sxCard1 || form.sxButton1.Text!="Dispatch" || form.sxRing1.Value!=80 || form.sxRing1.Motion || form.sxRing1.ForeColor.G!=117)return 2;
            if(!form.sxSwitch1.Checked || form.Controls.Count!=12 || form.sxCard2.Controls.Count!=2 || form.sxBars1.Samples.Length!=12 || form.sxSegments1.SelectedLabel!="Day" || form.sxButton1.BackColor.G!=117 || form.sxCard1.Controls.Count!=2)return 4;
            if(form.sxTrend1.Samples.Length!=5 || form.sxTrend1.Samples[0]!=-2.5)return 5;
            form.sxTrend1.Samples=new double[]{-4,2,6,1};
            form.sxGrid1.Columns.Add("ref","Dispatch ID");
            form.sxGrid1.Rows.Add("SX-001");
            form.sxButton1.Click+=delegate { form.sxRing1.Value=100; };
            Press(form.sxSegments1, Keys.End);
            if (form.sxSegments1.SelectedLabel != "Month") return 6;
            Press(form.sxSegments1, Keys.Left);
            if (form.sxSegments1.SelectedLabel != "Week") return 7;
            Press(form.sxSlider1, Keys.Home);
            Press(form.sxSlider1, Keys.Right);
            if (form.sxSlider1.Value != 1) return 8;
            Press(form.sxButton1, Keys.Space);
            using var pixels = new System.Drawing.Bitmap(form.Width, form.Height);
            form.DrawToBitmap(pixels, form.ClientRectangle);
            timer.Restart();
            for (int i=0; i<10; i++) form.DrawToBitmap(pixels, form.ClientRectangle);
            Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new {
                shownMs = shown, renderMs = timer.Elapsed.TotalMilliseconds / 10
            }));
            return form.sxRing1.Value==100?0:3;
        }
    }
}`)
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.locator('.code-tree').getByText('Desk.Designer.cs',{exact:true}).click()
    await page.getByRole('button',{name:'Form layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows Forms layout'})
    await ui.getByText('Add control',{exact:true}).click()
    const setup=ui.locator('.sx-kit-setup')
    let original=''
    for(const choice of ['cancel','install','conflict','again']){
      if(choice==='again')await writeFile(join(root,'SXCLAW.UI.cs'),original)
      if(choice==='conflict')await writeFile(join(root,'SXCLAW.UI.cs'),original+'\n// Local edit')
      await app.app.evaluate(({dialog},{project,choice})=>{
        const {showOpenDialog,showMessageBox}=dialog
        dialog.showOpenDialog=(async()=>{
          dialog.showOpenDialog=showOpenDialog
          return {canceled:false,filePaths:[project]}
        }) as typeof showOpenDialog
        if(choice==='again'||choice==='conflict')return
        dialog.showMessageBox=(async(...args:unknown[])=>{
          dialog.showMessageBox=showMessageBox
          const prompt=args.at(-1) as {detail:string;defaultId:number;cancelId:number}
          if(prompt.defaultId!==0||prompt.cancelId!==0||!prompt.detail.includes(project)||!prompt.detail.includes('SXCLAW.UI.cs'))throw Error('Missing toolkit approval')
          return {response:choice==='install'?1:0,checkboxChecked:false}
        }) as typeof showMessageBox
      },{project,choice})
      await setup.getByRole('button').click()
      await expect(setup).toContainText(choice==='cancel'?'Cancelled':choice==='install'?'Added SXCLAW.UI.cs':choice==='again'?'already added':'Nothing was overwritten')
      if(choice==='cancel')expect(await readdir(root)).not.toContain('SXCLAW.UI.cs')
      if(choice==='install')original=await readFile(join(root,'SXCLAW.UI.cs'),'utf8')
      if(choice==='conflict')expect(await readFile(join(root,'SXCLAW.UI.cs'),'utf8')).toContain('// Local edit')
    }
    const search=ui.getByRole('searchbox',{name:'Search toolbox'})
    for(const [type,x,y] of [['SxCard',10,10],['SxButton',30,56],['SxSwitch',30,112],['SxRing',312,38],
      ['SxTrend',435,20],['SxGrid',16,204],['SxSteps',376,164],['SxBadge',376,207],
      ['SxMeter',376,259],['SxSlider',376,298],['SxSegments',20,381],['SxSearch',282,381],['SxPulse',522,381]] as const){
      await search.fill(type)
      await ui.getByRole('button',{name:type+' tool',exact:true}).dragTo(ui.locator('.ide-form-canvas'),{targetPosition:{x,y}})
      const control=ui.locator('[data-kind="'+type+'"]')
      await expect(control).toBeVisible()
      await control.click()
      if(type==='SxTrend'){
        await ui.getByLabel('Chart samples').fill('-2.5, 8, 3, 5, 12')
        await ui.getByRole('button',{name:'Apply style'}).click()
        await expect(control.locator('polyline')).toHaveCount(1)
      }
      if(type==='SxButton'){
        await ui.getByLabel('Control caption').fill('Dispatch')
        await ui.getByRole('button',{name:'Apply caption'}).click()
      }
      if(type==='SxSwitch'){
        await ui.getByLabel('Checked',{exact:true}).check()
        await ui.getByRole('button',{name:'Apply style'}).click()
      }
      if(type==='SxRing'){
        const value=ui.getByLabel('Toolkit value')
        await value.press('End')
        await value.press('PageDown')
        await value.press('PageDown')
        await ui.getByLabel('Toolkit accent').fill('#12755b')
        await ui.getByLabel('Motion',{exact:true}).uncheck()
        await ui.getByRole('button',{name:'Apply style'}).click()
        await expect(control).toHaveText('80%')
      }
    }
    await expect(ui.getByRole('button',{name:'Apply layout',exact:true})).toHaveCount(1)
    await search.fill('Sx')
    await ui.locator('.ide-form-scroll').evaluate(el=>el.scrollTo(0,0))
    await expect(ui.locator('.ide-form-canvas button[data-kind^="Sx"]')).toHaveCount(13)
    await ui.getByRole('button',{name:'Apply Jade accent'}).click()
    await expect(ui.getByRole('button',{name:'Apply Jade accent'})).toHaveAttribute('aria-pressed','true')
    await ui.getByRole('button',{name:'Disable motion (8)'}).click()
    await ui.getByRole('button',{name:'Enable motion (8)'}).click()
    await ui.locator('[data-kind="SxRing"]').click()
    await ui.getByLabel('Motion',{exact:true}).uncheck()
    await ui.getByRole('button',{name:'Apply style'}).click()
    await search.fill('Activity card')
    await ui.getByRole('button',{name:'Activity card tool',exact:true}).dragTo(ui.locator('.ide-form-canvas'),{targetPosition:{x:32,y:435}})
    await expect(ui.locator('[data-kind="SxBars"] rect')).toHaveCount(12)
    await search.fill('Sx')
    await ui.locator('.ide-form-scroll').evaluate(el=>el.scrollTo(0,0))
    await ui.screenshot({path:info.outputPath('toolkit-designer.png')})
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(file,'utf8')).toContain('this.sxCard1.Controls.Add(this.sxButton1);')
    await info.attach('generated form',{body:await readFile(file),contentType:'text/plain'})
    const exec=promisify(execFile)
    await exec('dotnet.exe',['build',project,'-p:NuGetAudit=false'],{cwd:root,windowsHide:true,timeout:90000}).catch(error=>{throw Error(error.stdout||error.message)})
    const repetitions = process.env.SXCLAW_WINDOWS_BENCH === '1' ? 5 : 1
    for (let round = 1; round <= repetitions; round++) {
      const { stdout } = await exec(join(root,'bin/Debug/net10.0-windows/Desk.exe'),[],{cwd:root,windowsHide:true,timeout:15000})
      const sample = JSON.parse(stdout.trim())
      expect(sample.shownMs).toBeGreaterThan(0)
      expect(sample.renderMs).toBeGreaterThan(0)
      console.log('Toolkit sample', JSON.stringify({round,...sample}))
    }
  }finally{await closeApp(app)}
})
