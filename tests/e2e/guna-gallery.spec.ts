import { pickDropdown } from './custom-select'
import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'
import {mkdtemp,writeFile,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

test('Guna gallery, consent, fresh form insertion, EXE and compiled controls',async({},info)=>{
  test.skip(process.platform!=='win32'||process.env.SXCLAW_QA_GUNA!=='1')
  test.setTimeout(240000)
  const root=await mkdtemp(join(tmpdir(),'SX Inventory '))
  const project=join(root,'Inventory.csproj')
  console.log('Project',root)
  await writeFile(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0-windows</TargetFramework><OutputType>Exe</OutputType><UseWindowsForms>true</UseWindowsForms></PropertyGroup></Project>')
  const file=join(root,'Entry.Designer.cs')
  await writeFile(file,`using System;
using System.Windows.Forms;
public class Entry: Form {
    public Entry(){InitializeComponent();}
    private void InitializeComponent()
    {
        Text = "Stock entry";
        ClientSize = new System.Drawing.Size(380, 250);
    }
    [STAThread] public static void Main(){
        using var f=new Entry();
        if(f.Controls.Count!=3)throw new Exception("Missing controls");
        foreach(Control c in f.Controls)Console.WriteLine(c.GetType().FullName);
        f.TopLevel=false;
        f.Visible=true;
        f.CreateControl();
        f.PerformLayout();
        f.Refresh();
        using var image=new System.Drawing.Bitmap(f.Width,f.Height);
        f.DrawToBitmap(image,new System.Drawing.Rectangle(0,0,f.Width,f.Height));
        image.Save("stock.png",System.Drawing.Imaging.ImageFormat.Png);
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
    await page.getByRole('tab',{name:'Tasks',exact:true}).click()
    const gallery=page.locator('.sx-package-gallery')
    await gallery.locator('summary').click()
    await gallery.getByRole('searchbox').fill('guna')
    const review=gallery.getByRole('button',{name:/Review Guna/})
    await gallery.screenshot({path:info.outputPath('gallery.png')})
    await review.click()
    const dialog=page.getByRole('dialog',{name:'Approve package resolution'})
    await dialog.getByRole('button',{name:'Cancel'}).click()
    expect(await readFile(project,'utf8')).not.toContain('Guna')
    await review.click()
    await dialog.getByRole('button',{name:'Approve and run'}).click()
    await expect.poll(async()=>{
      const state=await page.evaluate(()=>window.desktopApi.codetasks.getState())
      if(!state.ok)throw Error(state.error.message)
      const run=state.data.runs.find(r=>r.taskId.startsWith('nuget:controls:'))
      if(run?.state==='failed')throw Error(JSON.stringify(run))
      return run?.state
    },{timeout:60000}).toBe('passed')
    expect(await readFile(project,'utf8')).toContain('Guna.UI2.WinForms')
    await expect(review).toHaveCount(0)
    await page.locator('.code-tree').getByText('Entry.Designer.cs',{exact:true}).click()
    await page.getByRole('button',{name:'Form layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows Forms layout'})
    await ui.getByText('Add control',{exact:true}).click()
    for(const kind of ['Guna2TextBox','Guna2Button','Guna2ToggleSwitch']){
      await pickDropdown(ui.getByLabel('Control',{exact:true}), kind)
      await ui.getByRole('button',{name:'Insert '+kind}).click()
      await expect(ui.getByTitle(kind+' · '+kind[0]!.toLowerCase()+kind.slice(1)+'1')).toBeVisible()
    }
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(file,'utf8')).toContain('Guna2ToggleSwitch')
    await ui.screenshot({path:info.outputPath('form.png')})
    const exec=promisify(execFile)
    const options={cwd:root,windowsHide:true,timeout:35000}
    await exec('dotnet.exe',['build','--no-restore','--disable-build-servers'],options)
    const result=await exec(join(root,'bin/Debug/net10.0-windows/Inventory.exe'),[],options)
    expect(result.stdout).toContain('Guna.UI2.WinForms.Guna2Button')
    console.log(result.stdout)
    await info.attach('Form bitmap',{path:join(root,'stock.png'),contentType:'image/png'})
    const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if(!catalog.ok)throw Error(catalog.error.message)
    const task=catalog.data.tasks.find(t=>t.id.startsWith('dotnet:designer:WinForms:'))
    expect(task).toBeDefined()
    const capture=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),task!.id)
    if(!capture.ok)throw Error(capture.error.message)
    await expect.poll(async()=>(await readdir(root)).some(f=>f.endsWith('.controls.json')),{timeout:30000}).toBeTruthy()
    const fileName=(await readdir(root)).find(f=>f.endsWith('.controls.json'))!
    const body=JSON.parse(await readFile(join(root,fileName),'utf8'))
    const png=body.controls[0][1] as string
    await writeFile(info.outputPath('guna-compiled.png'),Buffer.from(png,'base64'))
    const painted=await page.evaluate(async data=>{
      const img=new Image()
      img.src='data:image/png;base64,'+data
      await img.decode()
      const ctx=document.createElement('canvas').getContext('2d')!
      ctx.canvas.width=img.width
      ctx.canvas.height=img.height
      ctx.drawImage(img,0,0)
      const rgba=ctx.getImageData(0,0,img.width,img.height).data
      let blue=0
      for(let i=0;i<rgba.length;i+=4)if(rgba[i+2]!>rgba[i]!+65 && rgba[i+3]===255)blue++
      return blue
    },png)
    expect(painted).toBeGreaterThan(400)
    await page.locator('.code-tree').getByText(fileName,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'Entry'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    await pickDropdown(live.getByLabel('Inspect control'), 'guna2Button1')
    const img=live.getByRole('img')
    const initial=await img.getAttribute('src')
    const field=live.getByLabel('Text',{exact:true})
    await expect(field).toHaveValue('Guna2Button')
    await field.fill('Create order')
    await field.press('Enter')
    await expect.poll(()=>img.getAttribute('src')).not.toBe(initial)
    await live.getByText('Export edited properties').click()
    await pickDropdown(live.getByLabel('Export format'), 'cs')
    await expect(live.getByLabel('Edited properties')).toHaveValue(/this\.guna2Button1[\s\S]*Create order/)
    const frame=await img.getAttribute('src')
    expect(frame).toMatch(/^data:image\/png;base64,iVBOR/u)
    await writeFile(info.outputPath('guna-child.png'),Buffer.from(frame!.split(',')[1]!,'base64'))
    await live.getByRole('button',{name:'Undo property'}).click()
    await expect(field).toHaveValue('Guna2Button')
    await live.getByRole('button',{name:'Load project designer'}).click()
    const radius=live.getByLabel('Designer / BorderRadius',{exact:true})
    await expect(radius).toHaveValue('6')
    const previous=await img.getAttribute('src')
    await radius.fill('14')
    await radius.press('Enter')
    await expect(live.getByLabel('BorderRadius',{exact:true})).toHaveValue('14')
    await expect.poll(()=>img.getAttribute('src')).not.toBe(previous)
    await live.getByRole('button',{name:'Focus designer'}).click()
    await expect(page.locator('dialog.sx-live-frame:modal')).toBeVisible()
    await live.screenshot({path:info.outputPath('guna-designer.png')})
    await page.keyboard.press('Escape')
    await expect(live.getByRole('button',{name:'Focus designer'})).toBeVisible()
    await live.getByRole('button',{name:'Undo property'}).click()
    await expect(radius).toHaveValue('6')
    await pickDropdown(live.getByLabel('Property group',{exact:true}), 'HoverState')
    const fill=live.getByLabel('FillColor',{exact:true})
    await fill.fill('RoyalBlue')
    await fill.press('Enter')
    await expect(fill).toHaveValue('RoyalBlue')
    const toggle=live.getByText('Export edited properties')
    if(!await live.getByLabel('Edited properties').isVisible())await toggle.click()
    await expect(live.getByLabel('Edited properties')).toHaveValue(/this\.guna2Button1\.HoverState.*FillColor/s)
    await live.getByRole('button',{name:'All properties'}).click()
    await expect(radius).toHaveValue('6')
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})

test('searches live NuGet, reviews one project and adds a non-curated package',async({},info)=>{
  test.skip(process.platform!=='win32'||process.env.SXCLAW_QA_GUNA!=='1')
  test.setTimeout(180000)
  const root=await mkdtemp(join(tmpdir(),'SX Catalog '))
  const file=join(root,'Store.csproj')
  await writeFile(file,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup></Project>')
  await writeFile(join(root,'Program.cs'),'using Newtonsoft.Json; System.Console.WriteLine(JsonConvert.SerializeObject(new {Items=42}));')
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.getByRole('tab',{name:'Tasks',exact:true}).click()
    await page.getByRole('button',{name:'Libraries & extensions',exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'Libraries and extensions'})
    await dialog.getByRole('button',{name:'Visual Studio extensions'}).click()
    await expect(dialog.getByRole('button',{name:'Choose Visual Studio VSIX…'})).toBeVisible()
    if(process.env.SXCLAW_TEST_INSTALLED_VS==='1'){
      await dialog.getByRole('button',{name:'Scan installed extensions'}).click()
      await expect(dialog).toContainText(/Local manifests · [1-9]/,{timeout:30000})
      await expect(dialog).toContainText('Microsoft')
    }
    await dialog.screenshot({path:info.outputPath('marketplace.png')})
    await dialog.getByRole('searchbox').fill('ReSharper')
    await dialog.getByRole('button',{name:'Search',exact:true}).click()
    const listing=dialog.getByRole('button',{name:'View JetBrains.ReSharper',exact:true})
    await expect(listing).toBeVisible({timeout:30000})
    await expect(dialog).toContainText('JetBrains')
    await dialog.screenshot({path:info.outputPath('listings.png')})
    await dialog.getByRole('button',{name:'Next',exact:true}).click()
    await expect(dialog).toContainText('Page 2',{timeout:30000})
    await expect(listing).toHaveCount(0)
    await dialog.getByRole('button',{name:'NuGet packages'}).click()
    await dialog.getByRole('searchbox').fill('Newtonsoft.Json')
    await dialog.getByRole('button',{name:'Search',exact:true}).click()
    const review=dialog.getByRole('button',{name:'Review Newtonsoft.Json',exact:true})
    try{await expect(review).toBeVisible({timeout:25000})}
    catch{throw Error((await dialog.innerText()).slice(0,500))}
    await expect(dialog.getByLabel('Target project')).toHaveValue('Store.csproj')
    await dialog.screenshot({path:info.outputPath('catalog.png')})
    await review.click()
    const network=page.getByRole('dialog',{name:'Approve package resolution'})
    await expect(network).toContainText('Newtonsoft.Json')
    expect(await readFile(file,'utf8')).not.toContain('Newtonsoft.Json')
    await network.getByRole('button',{name:'Approve and run'}).click()
    await expect.poll(()=>page.evaluate(async()=>{
      const result=await window.desktopApi.codetasks.getState()
      if(!result.ok)throw Error(result.error.message)
      const run=result.data.runs.find(r=>r.taskId.startsWith('nuget:controls:review:'))
      if(run?.state==='failed')throw Error(JSON.stringify(run))
      return run?.state
    }),{timeout:60000}).toBe('passed')
    expect(await readFile(file,'utf8')).toContain('Newtonsoft.Json')
    const {stdout}=await promisify(execFile)('dotnet.exe',['run','--no-restore'],{cwd:root,timeout:60000,windowsHide:true})
    expect(stdout).toContain('{"Items":42}')
  }finally{await closeApp(app)}
})

test('Krypton toolbox inserts a nested control by drag and compiles the saved form',async({},info)=>{
  const sample=process.env.SXCLAW_KRYPTON
  test.skip(process.platform!=='win32'||!sample)
  const root=await mkdtemp(join(tmpdir(),'SX Toolbox '))
  await writeFile(join(root,'BillingTile.cs'),'namespace Shop { public sealed class BillingTile : System.Windows.Forms.Label { public BillingTile(){Text="Order summary";} } }')
  await writeFile(join(root,'Dispatch.csproj'),await readFile(join(sample!,'KryptonOrders.csproj')))
  const file=join(root,'Entry.Designer.cs')
  await writeFile(file,`using System;
using System.Windows.Forms;
public class Entry: Form {
    public Entry(){InitializeComponent();}
    private void InitializeComponent()
    {
        ClientSize = new System.Drawing.Size(380, 250);
    }
    [STAThread] public static int Main(){
        using var f=new Entry();
        var child=f.Controls.Find("kryptonButton" + 1, true);
        return f.Controls.Count==2 && f.Controls[1] is Shop.BillingTile && child.Length==1 && child[0].Parent.Name=="panel" + 1 && child[0].Text=="Dispatch" ? 0 : 1;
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
    await page.locator('.code-tree').getByText('Entry.Designer.cs',{exact:true}).click()
    await page.getByRole('button',{name:'Form layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows Forms layout'})
    await ui.getByText('Add control',{exact:true}).click()
    const search=ui.getByRole('searchbox',{name:'Search toolbox'})
    await search.fill('Panel')
    await ui.getByRole('button',{name:'Panel tool',exact:true}).dblclick()
    await expect(ui.getByTitle('Panel · panel1')).toBeVisible()
    await search.fill('KryptonButton')
    const tool=ui.getByRole('button',{name:'KryptonButton tool',exact:true})
    await tool.dragTo(ui.locator('.ide-form-canvas'),{targetPosition:{x:32,y:50}})
    await expect(ui.getByTitle('KryptonButton · kryptonButton1')).toBeVisible()
    await ui.getByLabel('Control caption').fill('Dispatch')
    await ui.getByRole('button',{name:'Apply caption'}).click()
    await ui.getByLabel('Pin KryptonButton',{exact:true}).click()
    await ui.getByText('Choose items…',{exact:true}).click()
    const type=ui.getByLabel('Qualified control type')
    await type.fill('Shop.BillingTile()')
    await expect(ui.getByRole('button',{name:'Add to toolbox'})).toBeDisabled()
    await type.fill('Shop.BillingTile')
    await ui.getByRole('button',{name:'Add to toolbox'}).click()
    await search.fill('BillingTile')
    await ui.getByRole('button',{name:'Shop.BillingTile tool',exact:true}).dragTo(ui.locator('.ide-form-canvas'),{targetPosition:{x:225,y:40}})
    await expect(ui.getByTitle('BillingTile · customBillingTile1')).toBeVisible()
    await ui.getByTitle('KryptonButton · kryptonButton1').click()
    await search.fill('')
    await expect(ui.getByText('Favorites',{exact:false}).first()).toBeVisible()
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(file,'utf8')).toContain('panel1.Controls.Add(this.kryptonButton1)')
    await ui.locator('.sx-design-tools').evaluate(el=>el.scrollTop=0)
    await ui.screenshot({path:info.outputPath('toolbox.png')})
    const exec=promisify(execFile)
    const options={cwd:root,windowsHide:true,timeout:60000}
    await exec('dotnet.exe',['build','--disable-build-servers'],options)
    await exec(join(root,'bin/Debug/net10.0-windows/Dispatch.exe'),[],options)
  }finally{await closeApp(app)}
})


for(const designer of [false,true]) test(designer?'opens the requested form in the official designer after approval':'routes a saved form to the installed Visual Studio only after confirmation',async({},info)=>{
  test.skip(process.platform!=='win32'||process.env.SXCLAW_TEST_VENDOR_HOST!=='1')
  const root=await mkdtemp(join(tmpdir(),'SX Vendor Studio '))
  // Only set this after the publisher's licence has been accepted and configured
  // on this machine. The default test never restores a commercial package.
  const vendor=designer?process.env.SXCLAW_LICENSED_FORM_TEST:undefined
  if(vendor && !['DevExpress','ComponentOne'].includes(vendor))throw Error('Unknown vendor fixture')
  const control=vendor==='DevExpress'?'DevExpress.XtraEditors.SimpleButton':
    vendor==='ComponentOne'?'C1.Win.Input.C1Button':'System.Windows.Forms.Button'
  const reference=vendor==='DevExpress'?'<PackageReference Include="DevExpress.Win.Navigation" Version="26.1.7" />':
    vendor==='ComponentOne'?'<PackageReference Include="C1.Win.Input" Version="11.0.20262.845" />':''
  const project=join(root,designer?'OrderDesigner.csproj':'VendorCheck.csproj')
  const form=join(root,'OrderForm.cs')
  await writeFile(project,`<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0-windows</TargetFramework><OutputType>WinExe</OutputType><UseWindowsForms>true</UseWindowsForms></PropertyGroup><ItemGroup>${reference}<Compile Update="OrderForm.cs"><SubType>Form</SubType></Compile><Compile Update="OrderForm.Designer.cs"><DependentUpon>OrderForm.cs</DependentUpon></Compile></ItemGroup></Project>`)
  await writeFile(form,'using System.Windows.Forms; public partial class OrderForm : Form { public OrderForm(){ InitializeComponent(); } }')
  await writeFile(join(root,'OrderForm.Designer.cs'),`partial class OrderForm {
    private ${control} approve;
    private void InitializeComponent() {
      this.approve = new ${control}();
      this.SuspendLayout();
      this.approve.Text = "Approve";
      this.Controls.Add(this.approve);
      this.Text = "Order review";
      this.ResumeLayout(false);
    }
  }`)
  await writeFile(join(root,'Program.cs'),`using System;
using System.ComponentModel;
using System.Windows.Forms;
class Program {
  [STAThread] static int Main() {
    using(var form=new OrderForm()) {
      form.Show();
      Application.DoEvents();
      Control button=form.Controls[0];
      if(button.GetType().FullName!="${control}" || !button.IsHandleCreated || !button.Visible) return 1;
      var descriptor=TypeDescriptor.GetProperties(button)["Text"];
      if(descriptor==null || descriptor.IsReadOnly) return 2;
      descriptor.SetValue(button,"Confirmed");
      form.Refresh();
      return button.Text=="Confirmed"?0:3;
    }
  }
}`)
  if(designer){
    const run=promisify(execFile)
    await run('dotnet',['build',project,'-p:NuGetAudit=false'],{timeout:120000})
    await run(join(root,'bin/Debug/net10.0-windows/OrderDesigner.exe'),[],{timeout:30000})
    await info.attach('control-runtime',{body:control+' handle, visibility and Text change verified',contentType:'text/plain'})
  }
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.getByRole('tab',{name:'Tasks',exact:true}).click()
    await page.getByRole('button',{name:'Libraries & extensions',exact:true}).click()
    const ui=page.getByRole('dialog',{name:'Libraries and extensions'})
    await ui.getByRole('button',{name:'Visual Studio extensions'}).click()
    for(const approve of [false,true]){
      await app.app.evaluate(({dialog},{project,form,designer,approve})=>{
        const {showOpenDialog,showMessageBox}=dialog
        const picks=designer?[project,form]:[project]
        dialog.showOpenDialog=(async()=>{
          const choice=picks.shift()!
          if(!picks.length)dialog.showOpenDialog=showOpenDialog
          return {canceled:false,filePaths:[choice]}
        }) as typeof showOpenDialog
        dialog.showMessageBox=(async(...args:unknown[])=>{
          dialog.showMessageBox=showMessageBox
          const prompt=args.at(-1) as {detail:string;defaultId:number;cancelId:number}
          if(prompt.defaultId!==0||prompt.cancelId!==0||!prompt.detail.includes(project)||(designer&&!prompt.detail.includes(form))||!prompt.detail.endsWith('devenv.exe'))throw Error('Missing vendor approval')
          return {response:approve?1:0,checkboxChecked:false}
        }) as typeof showMessageBox
      },{project,form,designer,approve})
      await ui.getByRole('button',{name:designer?'Open form in Visual Studio designer\u2026':'Open project in Visual Studio…'}).click()
      const status=ui.getByRole('status')
      await expect(status).not.toHaveText(/Working/,{timeout:120000})
      await expect(status).toContainText(approve?(designer?'Designer view opened':'Sent to Visual Studio'):'Cancelled.')
    }
    if(designer){
      const getTitle=async()=> (await promisify(execFile)('powershell.exe',['-NoProfile','-Command',
        "Get-Process devenv -ErrorAction SilentlyContinue | Where-Object MainWindowTitle -Like 'OrderDesigner*OrderForm.cs*' | Select-Object -ExpandProperty MainWindowTitle"],{windowsHide:true})).stdout.trim()
      await expect.poll(getTitle).toContain('OrderForm.cs [Design]')
      await info.attach('designer-window',{body:await getTitle(),contentType:'text/plain'})
    }
    await ui.screenshot({path:info.outputPath('official-host.png')})
    await info.attach('test-project',{body:project,contentType:'text/plain'})
    // Check that the IDE actually creates its project state before SXCLAW exits.
    await expect.poll(async()=> (await readdir(root)).includes('.vs'),{timeout:90000,intervals:[1000]}).toBe(true)
    await expect.poll(async()=> (await readdir(root)).includes('obj'),{timeout:90000,intervals:[1000]}).toBe(true)
  }finally{await closeApp(app)}
})
