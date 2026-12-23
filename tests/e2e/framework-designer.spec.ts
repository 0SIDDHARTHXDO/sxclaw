import { pickDropdown } from './custom-select'
import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'
import {cp,mkdtemp,writeFile,readdir,copyFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

test('classic Framework WinForms uses a local designer without CoreCLR sidecar files',async({},info)=>{
  test.skip(process.platform!=='win32')
  const root=await mkdtemp(join(tmpdir(),'SX Classic Forms '))
  const out=join(root,'bin','Debug')
  await mkdir(out,{recursive:true})
  const guna=process.env.SXCLAW_TEST_GUNA48
  const type=guna?'Guna.UI2.WinForms.Guna2Button':'System.Windows.Forms.Button'
  if(guna)await copyFile(guna,join(out,'Guna.UI2.dll'))
  const source='using System.Windows.Forms; public class Inventory : Form {'+
    'public Inventory(){ Controls.Add(new '+type+' { Name="confirm", Text="Add item", Width=160 }); }'+
    '[System.STAThread] public static int Main(){using(var form=new Inventory())return form.Controls[0].Text=="Add item"?0:1;}}'
  await writeFile(join(root,'Inventory.cs'),source)
  await writeFile(join(root,'Inventory.csproj'),'<Project xmlns="http://schemas.microsoft.com/developer/msbuild/2003" ToolsVersion="4.0">'+
    '<PropertyGroup><TargetFrameworkVersion>v4.8</TargetFrameworkVersion><OutputType>WinExe</OutputType>'+
    '<AssemblyName>Inventory</AssemblyName><OutputPath>bin\\Debug</OutputPath></PropertyGroup><ItemGroup>'+
    '<Reference Include="System"/><Reference Include="System.Drawing"/><Reference Include="System.Windows.Forms"/>'+
    (guna?'<Reference Include="Guna.UI2"><HintPath>bin\\Debug\\Guna.UI2.dll</HintPath></Reference>':'')+
    '<Compile Include="Inventory.cs"/></ItemGroup><Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets"/></Project>')
  const compiler=join(process.env.SystemRoot!,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
  const exec=promisify(execFile)
  const exe=join(out,'Inventory.exe')
  await exec(compiler,['/nologo','/debug','/target:winexe','/out:'+exe,'/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
    ...(guna?['/r:'+join(out,'Guna.UI2.dll')]:[]),'Inventory.cs'],{cwd:root,windowsHide:true})
  await exec(exe,[],{cwd:root,windowsHide:true,timeout:30000})
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if(!catalog.ok)throw Error(catalog.error.message)
    const task=catalog.data.tasks.find(t=>t.id.startsWith('dotnet:designer:WinForms:'))
    if(!task)throw Error('Missing classic designer among '+catalog.data.tasks.map(t=>t.id).join(','))
    const capture=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),task.id)
    if(!capture.ok)throw Error(capture.error.message)
    await expect.poll(async()=> (await readdir(root)).find(f=>f.endsWith('.controls.json'))).toBeTruthy()
    const preview=(await readdir(root)).find(f=>f.endsWith('.controls.json'))!
    await page.locator('.code-tree').getByText(preview,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'Inventory'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    await pickDropdown(live.getByLabel('Inspect control'), 'confirm')
    const field=live.getByLabel('Text',{exact:true})
    await expect(field).toHaveValue('Add item')
    const old=await live.getByRole('img').getAttribute('src')
    await field.fill('Order received')
    await field.press('Enter')
    await expect.poll(()=>live.getByRole('img').getAttribute('src')).not.toBe(old)
    await live.getByRole('button',{name:'Undo property'}).click()
    await expect(field).toHaveValue('Add item')
    await live.getByRole('button',{name:'Load project designer'}).click()
    await expect(live.getByRole('button',{name:'Load project designer'})).toHaveCount(0)
    if(guna){
      const radius=live.getByLabel('Designer / BorderRadius',{exact:true})
      await expect(radius).toHaveValue('0')
      const prior=await live.getByRole('img').getAttribute('src')
      await radius.fill('12')
      await radius.press('Enter')
      await expect.poll(()=>live.getByRole('img').getAttribute('src')).not.toBe(prior)
      await expect(radius).toHaveValue('12')
      await live.getByRole('button',{name:'Focus designer'}).click()
      await expect(page.locator('dialog.sx-live-frame:modal')).toBeVisible()
      await live.screenshot({path:info.outputPath('guna48-actions.png')})
      await page.keyboard.press('Escape')
      await live.getByRole('button',{name:'Undo property'}).click()
      await expect(radius).toHaveValue('0')
    }
    await live.screenshot({path:info.outputPath(guna?'classic-guna.png':'classic-forms.png')})
    await live.getByRole('button',{name:'Stop designer'}).click()
    await writeFile(join(root,'Inventory.cs'),source+'\n// rebuild required')
    const updated=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    expect(updated.ok&&updated.data.tasks.some(t=>t.id===task.id)).toBe(false)
  }finally{await closeApp(app)}
})

test('classic Krypton .NET Framework designers resolve short assembly names and edit four controls',async({},info)=>{
  const source=process.env.SXCLAW_CLASSIC_PROJECT
  test.skip(process.platform!=='win32'||!source)
  const root=await mkdtemp(join(tmpdir(),'SX Classic Orders '))
  await cp(source!,root,{recursive:true,preserveTimestamps:true,filter:path=>!path.endsWith('obj')})
  await promisify(execFile)(join(root,'bin/Debug/net48/ClassicOrders.exe'),['--check'],{cwd:root,windowsHide:true,timeout:30000})
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if(!catalog.ok)throw Error(catalog.error.message)
    const task=catalog.data.tasks.find(t=>t.id.startsWith('dotnet:designer:WinForms:'))
    if(!task)throw Error('Missing classic designer')
    const capture=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),task.id)
    if(!capture.ok)throw Error(capture.error.message)
    await expect.poll(async()=> (await readdir(root)).find(f=>f.endsWith('.controls.json'))).toBeTruthy()
    const preview=(await readdir(root)).find(f=>f.endsWith('.controls.json'))!
    await page.locator('.code-tree').getByText(preview,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'Orders'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    await live.getByRole('button',{name:'Focus designer'}).click()
    for(const [control,property,original,value] of [
      ['confirm','Text','Place order','Send order'],
      ['reference','Multiline','False','True'],
      ['heading','Text','Order reference','Customer reference'],
      ['pickup','Checked','False','True']
    ] as const){
      await pickDropdown(live.getByLabel('Inspect control'), control)
      await live.getByRole('button',{name:'Load project designer'}).click()
      const field=live.getByLabel('Designer / '+property,{exact:true})
      if (property === 'Text') await expect(field).toHaveValue(original)
      else await expect(field).toHaveAttribute('data-value', original)
      if(property==='Text'){await field.fill(value);await field.press('Enter')}
      else await pickDropdown(field, value)
      if (property === 'Text') await expect(field).toHaveValue(value)
      else await expect(field).toHaveAttribute('data-value', value)
      await expect(live.getByRole('button',{name:'Undo property'})).toBeEnabled()
      if(control==='pickup')await live.screenshot({path:info.outputPath('krypton48-actions.png')})
      await live.getByRole('button',{name:'Undo property'}).click()
      if (property === 'Text') await expect(field).toHaveValue(original)
      else await expect(field).toHaveAttribute('data-value', original)
    }
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})
