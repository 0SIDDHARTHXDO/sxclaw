import { pickDropdown } from './custom-select'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('WinForms docking and resize preview match the compiled .NET control tree',async({},info)=>{
  const sdk=process.env.SXCLAW_TEST_WINFORMS_DOTNET
  test.skip(!sdk || process.platform!=='win32','Requires the Windows .NET desktop SDK')
  const root=await mkdtemp(join(tmpdir(),'sx-windows-resize-'))
  const path=join(root,'Orders.Designer.cs')
  const source=`using System.Drawing;
using System.Windows.Forms;
partial class Orders : Form {
    Panel body, toolbar;
    Button submit;
    void InitializeComponent() {
        SuspendLayout();
        AutoScaleMode = AutoScaleMode.None;
        ClientSize = new Size(320, 200);
        body = new Panel();
        body.Dock = DockStyle.Fill;
        body.Size = new Size(320, 170);
        toolbar = new Panel();
        toolbar.Size = new Size(320, 30);
        toolbar.Dock = DockStyle.Top; // keep this comment
        submit = new Button();
        submit.Location = new Point(220, 120);
        submit.Size = new Size(70, 30);
        submit.Text = "Submit";
        submit.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;
        body.Controls.Add(submit);
        Controls.Add(body);
        Controls.Add(toolbar);
        ResumeLayout(true);
    }
}`
  await writeFile(path,source)
  await writeFile(join(root,'Orders.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0-windows</TargetFramework><UseWindowsForms>true</UseWindowsForms></PropertyGroup></Project>')
  await writeFile(join(root,'Orders.cs'),`using System;
using System.Drawing;
partial class Orders {
  [STAThread] static void Main(){
    using var f=new Orders();
    f.InitializeComponent();
    f.ClientSize = new Size(450,240);
    f.PerformLayout();
    if(f.body.Controls["button1"] is not System.Windows.Forms.Button b || b.Text!="Button") throw new Exception("Missing button");
    Console.WriteLine($"{f.body.Top},{f.body.Width},{f.body.Height},{f.submit.Left + f.body.Left},{f.submit.Top + f.body.Top},{f.toolbar.Top}");
  }
}`)
  const r=await launchApp()
  try{
    const {page}=r
    await enterApp(page); await enterCode(page); await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.locator('.code-tree').getByText('Orders.Designer.cs',{exact:true}).click()
    await page.getByRole('button',{name:'Form layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows Forms layout'})
    await ui.getByTitle('Panel · toolbar').click()
    await pickDropdown(ui.getByLabel('Dock side'), 'Bottom')
    await ui.getByRole('button',{name:'Test resize'}).click()
    await ui.getByLabel('Preview width').fill('450')
    await ui.getByLabel('Preview height').fill('240')
    const layout=await ui.locator('.ide-form-canvas').evaluate(canvas=>{
      const get=(id:string)=>canvas.querySelector<HTMLButtonElement>('[title$="· '+id+'"]')!
      return [get('body').offsetTop,get('body').offsetWidth,get('body').offsetHeight,get('submit').offsetLeft,get('submit').offsetTop,get('toolbar').offsetTop].join(',')
    })
    expect(layout).toBe('0,450,210,350,160,210')
    await page.screenshot({path:info.outputPath('preview.png')})
    await ui.getByRole('button',{name:'Reset size'}).click()
    await expect(ui.getByLabel('Preview width')).toHaveValue('320')
    await ui.getByRole('button',{name:'Back to design'}).click()
    expect(await readFile(path,'utf8')).toBe(source)
    await page.locator('.code-save-button').click()
    await expect.poll(async()=> (await readFile(path,'utf8')).replaceAll('\r\n','\n')).toBe(source.replace('DockStyle.Top','DockStyle.Bottom'))
    const tools=ui.locator('.sx-design-tools')
    await tools.getByText('Add control', {exact:true}).click()
    await pickDropdown(tools.getByLabel('Container',{exact:true}), {label:'body'})
    await tools.getByRole('button',{name:'Insert Button'}).click()
    await expect(ui.getByTitle('Button · button1')).toBeVisible()
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(path,'utf8')).toContain('this.body.Controls.Add(this.button1);')
    const options={cwd:root,windowsHide:true,timeout:90000,env:{...process.env,MSBUILDDISABLENODEREUSE:'1'}}
    await promisify(execFile)(sdk!,['build','Orders.csproj','--disable-build-servers','-p:NuGetAudit=false'],options)
    const result=await promisify(execFile)(sdk!,[join(root,'bin/Debug/net10.0-windows/Orders.dll')],options)
    expect(result.stdout.trim()).toBe(layout)
  }finally{
    await closeApp(r)
    await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:300})
  }
})
